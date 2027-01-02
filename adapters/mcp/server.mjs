#!/usr/bin/env node
// Optional operator-selected stdio reader or explicit one-use observation grant.
// No arbitrary browser control, caller paths, page selection or bearer tool arguments.
import {McpServer} from '@modelcontextprotocol/server'
import {serveStdio,StdioServerTransport} from '@modelcontextprotocol/server/stdio'
import {z} from 'zod/v4'
import {parseSealedSummary,openEvidenceReader,openInvestigation,EvidenceError} from 'traceglint-evidence-sdk'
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
// Separate, intentional grant; never extend the privileges of sealed-session mode.
const investigationShape=z.strictObject({
 schema:z.literal('traceglint.mcp.investigation.v1'),
 executable:z.string(),sha256:z.string(),
 targetId:z.string(),origin:z.string(),sources:z.enum(['both','network','console']),
 maxSeconds:z.number().int().min(1).max(60),allowAdHocProgram:z.boolean().optional()
})
async function investigationMode(path){
 const {text}=await localText(path,8192),cfg=investigationShape.parse(JSON.parse(text))
 const session=process.env.TRACEGLINT_SESSION
 delete process.env.TRACEGLINT_SESSION
 const investigation=await openInvestigation({executable:cfg.executable,sha256:cfg.sha256,session,targetId:cfg.targetId,origin:cfg.origin,sources:cfg.sources,maxSeconds:cfg.maxSeconds,allowAdHocProgram:cfg.allowAdHocProgram===true})
 const pending=new Set();let closing=false,closed
 const perform=fn=>{
  if(closing)return Promise.resolve(err('CLOSED'))
  const p=guarded(fn);pending.add(p);void p.then(()=>pending.delete(p),()=>pending.delete(p));return p
 }
 const close=()=>{
  if(closed)return closed
  closing=true
  return closed=(async()=>{
   // An EOF can arrive while an arm request is awaiting its reply.
   // Let that one bounded request settle, then cancel only this ticket.
   await Promise.allSettled([...pending])
   try{const final=await investigation.close();if(final.cleanup===false){process.stderr.write('TraceGlint: CLEANUP_INCOMPLETE\n');process.exitCode=4}}
   catch(e){process.stderr.write('TraceGlint: '+(e instanceof EvidenceError?e.code:'CLEANUP_INCOMPLETE')+'\n');process.exitCode=4}
  })()
 }
 return {investigation,perform,close,sources:cfg.sources,maxSeconds:cfg.maxSeconds,allowAdHocProgram:cfg.allowAdHocProgram===true}
}
function investigationFactory({investigation,perform,sources,maxSeconds,allowAdHocProgram}){
 const srv=base('One operator-granted isolated page investigation, '+sources+' metadata, at most '+maxSeconds+' seconds. Arm before the separately authorized application action, then seal and inspect. The tool cannot act on the page. Null unobserved counts are not zero. Never re-arm after a lost reply; inspect the same grant or cancel it.')
 const observe={readOnlyHint:false,destructiveHint:false,idempotentHint:false,openWorldHint:false}
 const finish={...observe,idempotentHint:true}
 const exampleSeconds=Math.min(maxSeconds,20),exampleWait=Math.min(exampleSeconds*1000,5000)
 const example=sources==='console'
  ?'investigate within '+exampleSeconds+'s observe console; watch console.events within '+exampleWait+'ms | where level == "error" | min 1 | select level | retain 1; then let n = console.events | where level == "error" | count; return n.count'
  :'investigate within '+exampleSeconds+'s observe network; watch network.requests within '+exampleWait+'ms | where status >= 500 | min 1 | select method,status | retain 1; then let n = network.requests | where status >= 500 | count; return n.count'
 const planField=z.string().min(1).max(4096).optional().describe('Metadata Glint plan; optional watch, then a sealed program. Example: '+example+'. No values, view refs or actions. For older builds, omit s/ms (capture seconds, watch milliseconds).')
 srv.registerTool('traceglint_begin_investigation',{title:'Arm the granted investigation',description:'Begin the one permitted observation before the separate test driver acts. '+(allowAdHocProgram?'Prefer a single Glint plan to observe, optionally watch and automatically analyze when finished. It can narrow but not increase the granted sources/time. ':'')+'Returns ready state. No prior history.',inputSchema:z.strictObject({seconds:z.number().int().min(1).max(maxSeconds).optional().describe('Observation duration; defaults to grant maximum. Omit when submitting a plan.'),...(allowAdHocProgram?{plan:planField}:{})}),annotations:observe},async({seconds,plan})=>perform(()=>{if(plan!==undefined){if(seconds!==undefined)throw new EvidenceError('INVALID_INPUT');return investigation.beginPlan(plan)}return investigation.arm(seconds)}))
 srv.registerTool('traceglint_investigation_status',{title:'Check the same investigation',description:'Read current state and the plan’s watch, including recovery after a lost arm reply.',inputSchema:z.strictObject(allowAdHocProgram?{waitMs:z.number().int().min(0).max(5000).optional().describe('Optional bounded wait on this plan’s watch, not an action.')}:{ }),annotations},async({waitMs})=>perform(()=>{if(investigation.hasPlan)return investigation.planStatus(waitMs);if(waitMs!==undefined)throw new EvidenceError('NOT_CAPTURED');return investigation.status()}))
 srv.registerTool('traceglint_finish_investigation',{title:'Finish or cancel the investigation',description:'Seal after the action; for a submitted plan returns its watch witness and frozen structured analysis together. Cancel incomplete work (also fences delayed arm). Never closes browser or host daemon.',inputSchema:z.strictObject({mode:z.enum(['stop','cancel']).describe('stop after the action; cancel for incomplete or abandoned observation.')}),annotations:finish},async({mode})=>perform(()=>mode==='stop'?(investigation.hasPlan?investigation.finishPlan():investigation.stop()):investigation.cancel()))
 srv.registerTool('traceglint_investigation_summary',{title:'Read the sealed investigation summary',description:'Counts and coverage for the finished observation. Null counts were not collected; incomplete data is not proof of absence.',inputSchema:z.strictObject({}),annotations},async()=>perform(()=>investigation.summary()))
 if(allowAdHocProgram){
  srv.registerTool('traceglint_investigation_glint_schema',{title:'Discover allowed Glint fields',description:'Read the static metadata field and syntax catalog for the sealed investigation. Check its actual source coverage separately.',inputSchema:z.strictObject({}),annotations},async()=>perform(()=>investigation.glintCatalog()))
  srv.registerTool('traceglint_investigation_glint',{title:'Analyze the sealed investigation with Glint',description:'Compose retained metadata into typed values and tri-state assertions. For example: let n = network.requests | count; return n.count. No new capture, browser action, actual-value projection, or imported view.',inputSchema:z.strictObject({source:z.string().min(1).max(4096).describe('Bounded Glint program source, not JavaScript or a file path.')}),annotations},async({source})=>perform(()=>investigation.runGlint(source)))
 }
 return srv
}
function base(instructions){
 return new McpServer({name:'traceglint-evidence',version:'0.1.0-alpha-4'},{capabilities:{tools:{}},instructions})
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
 const live=args[0]==='--session-manifest',investigate=args[0]==='--investigation-manifest'
 let state
 if(live||investigate){if(args.length!==2)invalid();state=await (investigate?investigationMode(args[1]):sessionMode(args[1]))}
 else state=await loadFiles(args)
 const factory=()=>investigate?investigationFactory(state):live?liveFactory(state):offlineFactory(state)
 const close=()=>{if(investigate)return state.close();if(live)state.reader.close()}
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
