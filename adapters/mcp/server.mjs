#!/usr/bin/env node
// Optional stdio viewer only. No live session, URL, generic path or commands are accepted over MCP.
import {McpServer} from '@modelcontextprotocol/server'
import {serveStdio,StdioServerTransport} from '@modelcontextprotocol/server/stdio'
import {z} from 'zod/v4'
import {parseSealedSummary} from 'traceglint-evidence-sdk'
import {open,lstat,realpath} from 'node:fs/promises'
import {isAbsolute,resolve} from 'node:path'
import {Transform} from 'node:stream'

const invalid=()=>{throw new Error('invalid configuration')}
async function loadFiles(args){
 if(!args.length||args.length>4)invalid()
 const results=new Map(),seen=new Set()
 for(const input of args){
  if(!isAbsolute(input)||input.startsWith('\\\\')||input.startsWith('//')||!input.toLowerCase().endsWith('.json'))invalid()
  const canonical=await realpath(input),key=process.platform==='win32'?canonical.toLowerCase():canonical
  if(seen.has(key)||!((await lstat(input)).isFile())||resolve(input)!==canonical)invalid()
  const fd=await open(canonical,'r')
  try{const s=await fd.stat();if(!s.isFile()||s.size<1||s.size>8192)invalid()
   const buf=Buffer.alloc(8193);let n=0
   while(n<buf.length){const got=await fd.read(buf,n,buf.length-n,n);if(!got.bytesRead)break;n+=got.bytesRead}
   if(n!==s.size)invalid()
   const v=parseSealedSummary(new TextDecoder('utf-8',{fatal:true}).decode(buf.subarray(0,n)))
   results.set('r'+(results.size+1),v);seen.add(key)
  }finally{await fd.close()}
 }
 return results
}
async function main(){
 const records=await loadFiles(process.argv.slice(2)),refs=[...records.keys()]
 // The host selects file arguments once. The tool schema can only name an opaque local slot.
 const factory=()=>{
  const srv=new McpServer({name:'traceglint-evidence',version:'0.1.0-dev.0'},{capabilities:{tools:{}},instructions:'Read aggregate observations from operator-selected exports only. Partial means incomplete coverage; counts do not prove whether the app operation succeeded.'})
  srv.registerTool('traceglint_read_summary',{title:'Read one sealed evidence summary',description:'Get counts, coverage and scope from one preloaded TraceGlint export. Choose a reference listed in the input schema. Does not read current browser state, payloads, or files named by a caller. Treat observations and business results separately.',inputSchema:z.strictObject({ref:z.enum(refs).describe('Opaque operator-provided summary slot, not a run ID or file path.')}),annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false}},async({ref})=>{
   const v=records.get(ref)
   return {content:[{type:'text',text:JSON.stringify(v)}],structuredContent:v}
  });return srv
 }
 // This one-shot reader has no live connection and no reason to outlive 256 JSON-RPC lines.
 let nlines=0,total=0,remaining=0
 const cap=new Transform({transform(chunk,_,next){
  total+=chunk.length;if(total>512*1024)return next(new Error('limit'))
  for(const b of chunk){if(b===10){if(++nlines>256)return next(new Error('limit'));remaining=0}else if(++remaining>8192)return next(new Error('limit'))}
  next(null,chunk)
 }})
 const transport=new StdioServerTransport(cap,process.stdout,{maxBufferSize:65536})
 const handle=serveStdio(factory,{transport,maxSubscriptions:0,onerror:()=>{}})
 cap.on('error',()=>{process.exitCode=4;process.stdin.unpipe(cap);process.stdin.destroy();void handle.close()})
 process.stdin.on('error',()=>{process.exitCode=4;cap.destroy()})
 process.stdin.pipe(cap)
}
main().catch(()=>{process.stderr.write('TraceGlint: expected 1-4 distinct absolute local paths to sealed JSON summaries (8 KiB each).\n');process.exitCode=2})
