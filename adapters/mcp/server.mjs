#!/usr/bin/env node
// Optional, operator-selected stdio evidence reader. Never exposes browser control or caller paths.
import {McpServer} from '@modelcontextprotocol/server'
import {serveStdio,StdioServerTransport} from '@modelcontextprotocol/server/stdio'
import {z} from 'zod/v4'
import {parseSealedSummary,openEvidenceReader,EvidenceError} from 'traceglint-evidence-sdk'
import {open,lstat,realpath} from 'node:fs/promises'
import {isAbsolute,resolve} from 'node:path'
import {Transform} from 'node:stream'

const invalid=()=>{throw new Error('invalid configuration')}
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)
const nameOk=x=>typeof x==='string'&&/^[A-Za-z][A-Za-z0-9_]{0,31}$/.test(x)&&!['prototype','constructor'].includes(x)
const annotations={readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}
const err=(code,location)=>({isError:true,content:[{type:'text',text:JSON.stringify({status:'error',code,...(location?{location}:{})})}]})
function reply(v){
 const response={content:[{type:'text',text:JSON.stringify(v)}],structuredContent:v}
 // MCP duplicates its structured result in the compatibility text content.
 return Buffer.byteLength(JSON.stringify(response))<=8192?response:err('MCP_OUTPUT_LIMIT')
}
async function guarded(fn){
 try{return reply(await fn())}catch(e){return e instanceof EvidenceError?err(e.code,e.location):err('EVIDENCE_UNAVAILABLE')}
}
async function localText(input,limit){
 if(!isAbsolute(input)||input.startsWith('\\\\')||input.startsWith('//')||!input.toLowerCase().endsWith('.json'))invalid()
 const canonical=await realpath(input)
 if(!((await lstat(input)).isFile())||resolve(input)!==canonical)invalid()
 const fd=await open(canonical,'r')
 try{const s=await fd.stat();if(!s.isFile()||s.size<1||s.size>limit)invalid()
  const buf=Buffer.alloc(limit+1);let n=0
  while(n<buf.length){const got=await fd.read(buf,n,buf.length-n,n);if(!got.bytesRead)break;n+=got.bytesRead}
  if(n!==s.size)invalid()
  return {key:process.platform==='win32'?canonical.toLowerCase():canonical,text:new TextDecoder('utf-8',{fatal:true}).decode(buf.subarray(0,n))}
 }finally{await fd.close()}
}
async function loadFiles(args){
 if(!args.length||args.length>4)invalid()
 const results=new Map(),seen=new Set()
 for(const input of args){
  const {key,text}=await localText(input,8192)
  if(seen.has(key))invalid()
  results.set('r'+(results.size+1),parseSealedSummary(text));seen.add(key)
 }
 return results
}
const manifestShape=z.strictObject({
 schema:z.literal('traceglint.mcp.sealed-session.v1'),
 executable:z.string(),sha256:z.string(),
 runs:z.array(z.strictObject({id:z.number().int().positive(),programs:z.array(z.string()).max(8).optional(),metadataQuery:z.boolean().optional(),adHocProgram:z.boolean().optional()})).min(1).max(4),
 programs:z.record(z.string(),z.unknown()).optional(),allowProjectedValues:z.boolean().optional()
})
async function sessionMode(path){
 const {text}=await localText(path,32768),cfg=manifestShape.parse(JSON.parse(text))
 const raw=cfg.programs??{},names=Object.keys(raw),ids=new Set(),granted=new Set(),runs=new Map()
 if(names.length>8||!names.every(k=>nameOk(k)&&object(raw[k])))invalid()
 for(const r of cfg.runs){
  if(!Number.isSafeInteger(r.id)||ids.has(r.id))invalid()
  const p=r.programs??[]
  if(new Set(p).size!==p.length||!p.every(k=>names.includes(k)))invalid()
  p.forEach(k=>granted.add(k));ids.add(r.id);runs.set('r'+(runs.size+1),{id:r.id,programs:new Set(p),metadata:r.metadataQuery===true,dynamic:r.adHocProgram===true})
 }
 if(granted.size!==names.length)invalid()
 // A secret is passed through the trusted host environment, never an MCP argument or file.
 const session=process.env.TRACEGLINT_SESSION
 delete process.env.TRACEGLINT_SESSION
 const reader=await openEvidenceReader({executable:cfg.executable,sha256:cfg.sha256,session,runs:[...ids],adHocRuns:[...runs.values()].filter(v=>v.dynamic).map(v=>v.id),programs:raw,allowProjectedValues:cfg.allowProjectedValues===true,transport:'ipc'})
 try{
  // The connection and every run must actually be sealed at initialization.
  for(const id of ids)await reader.summary(id)
 }catch(e){reader.close();throw e}
 return {runs,reader,names}
}
function base(instructions){
 return new McpServer({name:'traceglint-evidence',version:'0.1.0-dev.0'},{capabilities:{tools:{}},instructions})
}
const refSchema=refs=>z.enum(refs).describe('Opaque operator-provided slot; not a run ID or path.')
function offlineFactory(records){
 const refs=[...records.keys()]
 const srv=base('Read operator-selected frozen observations. Partial means incomplete coverage; counts do not prove whether the app operation succeeded.')
 srv.registerTool('traceglint_read_summary',{title:'Read one sealed evidence summary',description:'Get counts, coverage and scope from one preloaded TraceGlint export.',inputSchema:z.strictObject({ref:refSchema(refs)}),annotations},async({ref})=>reply(records.get(ref)))
 return srv
}
const fields=['seq','epoch','atMs','status','wireStatus','durationMs','bytes','hop','outcome','method','failureKind','responseMatches','level']
const predicate=z.strictObject({field:z.enum(fields),op:z.enum(['==','!=','<','<=','>','>=']),value:z.union([z.number().nonnegative().max(Number.MAX_SAFE_INTEGER),z.boolean(),z.string().max(64)])})
function liveFactory({runs,reader,names}){
 const refs=[...runs.keys()],programRefs=refs.filter(r=>runs.get(r).programs.size>0),metaRefs=refs.filter(r=>runs.get(r).metadata),dynamicRefs=refs.filter(r=>runs.get(r).dynamic)
 const srv=base('Read sealed observations from an operator-owned TraceGlint daemon. Only the listed slots and granted operations are available. A partial observation or passing transport assertion does not prove an application postcondition.')
 srv.registerTool('traceglint_read_summary',{title:'Read one sealed evidence summary',description:'Get scoped counts and coverage. An evicted or unavailable run is not an empty result.',inputSchema:z.strictObject({ref:refSchema(refs)}),annotations},async({ref})=>guarded(()=>reader.summary(runs.get(ref).id)))
 if(programRefs.length){
  const grants=programRefs.map(r=>r+'='+[...runs.get(r).programs].join(', ')).join('; ')
  srv.registerTool('traceglint_run_program',{title:'Run a granted frozen evidence program',description:'Execute a registered read-only recipe on its sealed run; returns structured values and tri-state assertions. Available pairs: '+grants+'.',inputSchema:z.strictObject({ref:refSchema(programRefs),program:z.enum(names).describe('Name of an operator-registered recipe.')}),annotations},async({ref,program})=>{
   const r=runs.get(ref);if(!r.programs.has(program))return err('PROGRAM_NOT_GRANTED')
   return guarded(()=>reader.runProgram(r.id,program))
  })
 }
 if(dynamicRefs.length){
  srv.registerTool('traceglint_glint_schema',{title:'Discover admitted Glint syntax and fields',description:'Return actual scalar field types and bounded program grammar for an ad-hoc-enabled sealed slot. No browser access, capture or new value permission.',inputSchema:z.strictObject({ref:refSchema(dynamicRefs)}),annotations},async({ref})=>guarded(()=>reader.glintCatalog(runs.get(ref).id)))
  srv.registerTool('traceglint_run_glint',{title:'Run a newly authored sealed Glint program',description:'Compose retained observations in the explicitly granted sealed slot. Syntax: let failures = network.requests | where status >= 500 | count; assert once: failures.count == 1; return {failures: failures.count}. Use traceglint_glint_schema for types. No new capture, watch, project, browser action, imported view or arbitrary execution. Projected actual values need both operator grant and explicit allow projected values. Partial means unknown, not pass.',inputSchema:z.strictObject({ref:refSchema(dynamicRefs),source:z.string().min(1).max(4096).describe('Bounded Glint source text, not a filename, JavaScript or command.')}),annotations},async({ref,source})=>guarded(()=>reader.runGlint(runs.get(ref).id,source)))
 }
 if(metaRefs.length){
  srv.registerTool('traceglint_query_metadata',{title:'Count or summarize sealed metadata',description:'Count retained network/console records with an optional typed filter, or request a group/statistic. Excluded, dropped, and unknown data are not evidence of absence.',inputSchema:z.strictObject({
   ref:refSchema(metaRefs),source:z.enum(['network.requests','console.events']),
   where:predicate.optional().describe('One scalar filter on a field of this source; use exact typed values.'),
   group:z.enum(['statusClass','method','outcome','level']).optional(),
   summarize:z.enum(['bytes','durationMs']).optional(),
   window:z.tuple([z.number().int().nonnegative().max(300000),z.number().int().nonnegative().max(300000)]).optional().describe('Half-open run-relative milliseconds; only for group/statistic.')
  }),annotations},async({ref,source,where,group,summarize,window})=>{
   if(group&&summarize||window&&!group&&!summarize)return err('INVALID_PLAN')
   const r=runs.get(ref),q={source,...(where?{where}:{})}
   return guarded(()=>group||summarize?reader.aggregate(r.id,{...q,...(group?{group}:{summarize}),...(window?{window}:{})}):reader.count(r.id,q))
  })
 }
 return srv
}
async function main(){
 const args=process.argv.slice(2)
 const live=args[0]==='--session-manifest'
 let state
 if(live){if(args.length!==2)invalid();state=await sessionMode(args[1])}
 else state=await loadFiles(args)
 const factory=()=>live?liveFactory(state):offlineFactory(state)
 const close=()=>{if(live)state.reader.close()}
 // Bound stdin frames, total input and work; the native read API also bounds its own wire frames.
 let nlines=0,total=0,remaining=0
 const cap=new Transform({transform(chunk,_,next){
  total+=chunk.length;if(total>512*1024)return next(new Error('limit'))
  for(const b of chunk){if(b===10){if(++nlines>256)return next(new Error('limit'));remaining=0}else if(++remaining>8192)return next(new Error('limit'))}
  next(null,chunk)
 }})
 const transport=new StdioServerTransport(cap,process.stdout,{maxBufferSize:65536})
 const handle=serveStdio(factory,{transport,maxSubscriptions:0,onerror:()=>{}})
 cap.on('error',()=>{close();process.exitCode=4;process.stdin.unpipe(cap);process.stdin.destroy();void handle.close()})
 process.stdin.on('error',()=>{close();process.exitCode=4;cap.destroy()})
 process.stdin.once('end',close)
 process.stdin.pipe(cap)
}
main().catch(e=>{const code=e instanceof EvidenceError?e.code:'INVALID_CONFIGURATION';process.stderr.write('TraceGlint: '+code+'. Use 1-4 absolute local summary paths, or --session-manifest with a sealed run grant and private host session.\n');process.exitCode=2})
