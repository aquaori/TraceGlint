// A real socket attempt, numeric CDP handshake and close, not inferred from frames.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {setTimeout as delay} from 'node:timers/promises'
import {createRequire} from 'node:module'
import {join,resolve} from 'node:path'
import {mkdtempSync,unlinkSync,rmdirSync} from 'node:fs'
import type {Duplex} from 'node:stream'
import type {Page} from 'playwright-core'
import {fixture,target} from './browser.ts'
import {bin,cli} from './client.ts'
import {openEvidenceReader} from '../sdk/evidence.mjs'
const hash=createHash('sha256').update(readFileSync(bin)).digest('hex')
const accepted:Duplex[]=[], server:number[]=[]
const lab=await fixture((_,r)=>r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,">fixture'),(q,s)=>{
 s.on('error',()=>{}) // browser may reset a rejected handshake or closing fixture socket
 const u=new URL(q.url!,'http://127.0.0.1')
 if(u.searchParams.has('reject')){server.push(503);s.end('HTTP/1.1 503 Service Unavailable\r\nX-Test: FAKE_SECRET\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');return}
 const key=q.headers['sec-websocket-key'];assert.equal(typeof key,'string')
 const accept=createHash('sha1').update(key+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')
 server.push(101);accepted.push(s);s.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+accept+'\r\nX-Test: FAKE_SECRET\r\n\r\n')
 s.on('data',(b:Buffer)=>{if((b[0]&15)===8)s.end(Buffer.from([0x88,0]))})
})
const raw=await lab.page.context().newCDPSession(lab.page)
type Channel={status:number|null,closed:boolean,messages:number}
const observed=new Map<string,Channel>(),wire=new Map<string,number>(),http=new Map<string,number>(),errors=new Set<string>(),wsErrors=new Set<string>()
raw.on('Network.webSocketCreated',p=>{const u=new URL(p.url);if(u.origin===lab.origin.replace('http:','ws:')&&u.pathname==='/events')observed.set(p.requestId,{status:null,closed:false,messages:0})})
raw.on('Network.webSocketHandshakeResponseReceived',p=>{const c=observed.get(p.requestId);if(c)c.status=p.response.status})
raw.on('Network.webSocketClosed',p=>{const c=observed.get(p.requestId);if(c)c.closed=true})
raw.on('Network.webSocketFrameReceived',p=>{const c=observed.get(p.requestId);if(c&&[1,2].includes(p.response.opcode))c.messages++})
raw.on('Network.webSocketFrameSent',p=>{const c=observed.get(p.requestId);if(c&&[1,2].includes(p.response.opcode))c.messages++})
// Independent raw CDP only: check whether this Chromium supplies a second
// numeric status on the same request identity. Never record arbitrary errors or headers.
raw.on('Network.responseReceivedExtraInfo',p=>{if(observed.has(p.requestId))wire.set(p.requestId,p.statusCode)})
raw.on('Network.responseReceived',p=>{if(observed.has(p.requestId))http.set(p.requestId,p.response.status)})
raw.on('Network.loadingFailed',p=>{if(observed.has(p.requestId))errors.add(p.requestId)})
raw.on('Network.webSocketFrameError',p=>{if(observed.has(p.requestId))wsErrors.add(p.requestId)})
await raw.send('Network.enable')
const open=async(page:Page,path:string,closeAfter:boolean)=>page.evaluate(async({path,closeAfter})=>{
 const s=new WebSocket(location.origin.replace('http:','ws:')+path)
 const w=window as any;w.lastSocket=s;w.got=0;s.onmessage=()=>w.got++
 const outcome=await new Promise<string>(r=>{s.onopen=()=>r('open');s.onerror=()=>r('error')})
 if(closeAfter||outcome==='error'){if(s.readyState!==WebSocket.CLOSED)await new Promise<void>(r=>{s.onclose=()=>r();if(s.readyState===WebSocket.OPEN)s.close()})}
 return outcome
},{path,closeAfter})
let session=''
const report:any={}
try{
 session=cli('',['attach','--port',String(lab.port)]).result.session;const call=(args:string[],code=0)=>cli(session,args,code).result
 call(['bind',(await target(lab.page)).targetId])
 const id=String(call(['start','20','--stream','/events','--allow-query-metadata']).run)
 assert.equal(await open(lab.page,'/other?secret=FAKE_SECRET',true),'open')
 assert.equal(await open(lab.sibling,'/events?secret=FAKE_SECRET',true),'open')
 assert.equal(await open(lab.page,'/events?secret=FAKE_SECRET',true),'open')
 assert.equal(await open(lab.page,'/events?reject=1&secret=FAKE_SECRET',false),'error')
 assert.equal(await open(lab.page,'/events?secret=FAKE_SECRET',false),'open')
 accepted.at(-1)!.write(Buffer.from([0x81,3,65,66,67]))
 await lab.page.waitForFunction(()=> (window as any).got===1)
 // Leave this socket open at seal: null is not a close time or guarantee of live state.
 await delay(150)
 const end=call(['stop',id]);assert.equal(end.coverage.transport.admittedChannels,3)
 const q=call(['query',id,'transport.channels'])
 const expected=[...observed.values()]
 assert.equal(expected.length,3);assert.equal(q.sourceComplete,true)
 assert.deepEqual(server,[101,101,101,503,101])
 assert.deepEqual(q.rows.map((r:any)=>({status:r.handshakeStatus,closed:r.closedAtMs!==null,messages:r.retainedMessages})),expected)
 assert.deepEqual(expected.map(r=>r.messages),[0,0,1]);assert.equal(expected[0].status,101);assert.equal(expected[0].closed,true);assert.equal(expected[2].status,101);assert.equal(expected[2].closed,false)
 // A failed HTTP upgrade may lack a CDP response. Do not substitute server truth.
 assert.ok(expected[1].status===503||expected[1].status===null)
 assert.deepEqual(q.rows.map((r:any)=>r.errorCount>0),[false,true,false])
 assert.deepEqual(q.rows.map((r:any)=>r.errorAtMs!==null),[false,true,false])
 assert.ok(q.rows[1].errorAtMs>=q.rows[1].atMs&&q.rows[1].errorAtMs<=q.rows[1].closedAtMs)
 assert.deepEqual([...observed.keys()].slice(0,3).map(id=>wsErrors.has(id)),[false,true,false])
 for(const [i,r] of q.rows.entries()){assert.equal(r.channel,i+1);assert.ok(Number.isSafeInteger(r.atMs));if(r.handshakeAtMs!==null)assert.ok(r.handshakeAtMs>=r.atMs);if(r.closedAtMs!==null)assert.ok(r.closedAtMs>=r.atMs)}
 const projection='let attempt = transport.channels | where channel == 2 | first handshakeStatus,retainedMessages,errorCount\nassert rejected: attempt.handshakeStatus == 503\nassert transportError: attempt.errorCount >= 1\nreturn {status:attempt.handshakeStatus,messages:attempt.retainedMessages,errors:attempt.errorCount}'
 const e=call(['glint-program',id,'metadata',projection],expected[1].status===null?5:0)
 assert.equal(e.verdict,expected[1].status===null?'unknown':'pass');assert.equal(e.result.status,expected[1].status);assert.equal(e.result.messages,0);assert.equal(e.assertions[1].verdict,'pass')
 const reader=await openEvidenceReader({executable:bin,sha256:hash,session,runs:[Number(id)],adHocRuns:[Number(id)]})
 try{const schema=await reader.glintCatalog(Number(id));assert.equal(schema.sources['transport.channels']!.handshakeStatus,'number');const result=await reader.runGlint(Number(id),projection);assert.deepEqual(result.result,e.result);assert.equal(result.verdict,e.verdict)}finally{reader.close()}
 let actualMcp=false
 if(process.env.TRACEGLINT_TEST_MCP==='1'){
  const prefix=resolve(process.env.TRACEGLINT_MCP_PREFIX??'output/m6-official-mcp-oracle'),req=createRequire(join(prefix,'package.json')),{Client}=req('@modelcontextprotocol/client'),{StdioClientTransport}=req('@modelcontextprotocol/client/stdio')
  const d=mkdtempSync(join(resolve('output'),'m29-mcp-')),grant=join(d,'grant.json')
  writeFileSync(grant,JSON.stringify({schema:'traceglint.mcp.sealed-session.v1',executable:bin,sha256:hash,runs:[{id:Number(id),adHocProgram:true}],allowProjectedValues:false}),{flag:'wx'})
  const client=new Client({name:'traceglint-ws-oracle',version:'0.1.0'},{versionNegotiation:{mode:'legacy'}})
  const transport=new StdioClientTransport({command:process.execPath,args:[join(prefix,'node_modules','traceglint-evidence-mcp','server.mjs'),'--session-manifest',grant],env:{TRACEGLINT_SESSION:session},stderr:'pipe'})
  try{await client.connect(transport);const catalog=await client.callTool({name:'traceglint_glint_schema',arguments:{ref:'r1'}});assert.ok(!catalog.isError,JSON.stringify(catalog));assert.equal(catalog.structuredContent.sources['transport.channels'].errorCount,'number')
   const result=await client.callTool({name:'traceglint_run_glint',arguments:{ref:'r1',source:projection}});assert.ok(!result.isError,JSON.stringify(result));assert.deepEqual(result.structuredContent.result,e.result);assert.equal(result.structuredContent.verdict,e.verdict);actualMcp=true
  }finally{try{await client.close()}finally{unlinkSync(grant);rmdirSync(d)}}
 }
 const strict=String(call(['start','20','--stream','/events']).run)
 // Scope denied: old socket not used or closed while this run is active.
 assert.equal(await open(lab.page,'/events?secret=FAKE_SECRET',true),'open')
 const denied=call(['stop',strict],5);const dq=call(['query',strict,'transport.channels'],5);assert.equal(dq.rows.length,0);assert.equal(dq.sourceComplete,false);assert.equal(denied.coverage.transport.urlScopeExcludedChannels,1)
 const unarmed=String(call(['start','20']).run);call(['stop',unarmed])
 assert.equal(call(['query',unarmed,'transport.channels'],5).error.code,'NOT_CAPTURED')
 const absent=call(['glint-program',unarmed,'metadata','let a = transport.channels | count\nassert none: a.count == 0\nreturn a.count'],5);assert.equal(absent.verdict,'unknown')
 assert.ok(!JSON.stringify({end,q,e,denied,dq}).includes('FAKE_SECRET'))
 Object.assign(report,{end,channels:q.rows,rawIndependent:expected,rawOtherStatus:[...observed.keys()].slice(0,3).map(id=>({wireStatus:wire.get(id)??null,httpStatus:http.get(id)??null,httpLoadingFailed:errors.has(id),webSocketError:wsErrors.has(id)})),serverStatus:server,program:e.verdict,actualMcp,excluded:dq.sourceComplete,notCaptured:absent.verdict})
 const path='output/m29-ws-channels-'+Date.now()+'.json';writeFileSync(path,JSON.stringify({utc:new Date().toISOString(),sha256:hash,report},null,2)+'\n',{flag:'wx'});console.log(path,JSON.stringify(report.channels))
}finally{try{if(session)cli(session,['detach'])}finally{await raw.detach();await lab.close()}}
