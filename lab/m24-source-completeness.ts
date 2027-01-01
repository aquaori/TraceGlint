// Real separated source-completeness oracle. A deliberately unfinished HTTP
// response does not imply missing WS frames or console events, but global
// partial, generic gaps, scope changes, losses and unfinished capture stay unknown.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync,mkdtempSync,realpathSync,lstatSync,unlinkSync,rmdirSync} from 'node:fs'
import {join,dirname,resolve} from 'node:path'
import {createRequire} from 'node:module'
import {createServer,type ServerResponse} from 'node:http'
import {once} from 'node:events'
import type {AddressInfo} from 'node:net'
import type {Duplex} from 'node:stream'
import {setTimeout as delay} from 'node:timers/promises'
import type {Page} from 'playwright-core'
import {fixture,target} from './browser.ts'
import {bin,cli} from './client.ts'
import {openEvidenceReader} from '../sdk/evidence.mjs'
const hash=createHash('sha256').update(readFileSync(bin)).digest('hex')
const holds:ServerResponse[]=[],sockets:Duplex[]=[],truth={holdStarted:0,holdFinished:0,framesSent:0}
const lab=await fixture((q,r)=>{
 r.setHeader('Cache-Control','no-store')
 if(q.url==='/hold'){truth.holdStarted++;r.on('finish',()=>truth.holdFinished++);r.writeHead(200,{'Content-Type':'text/plain'});r.write('opening');holds.push(r);return}
 r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><main>fixture only</main>')
},(q,s)=>{
 const u=new URL(q.url??'/','http://localhost'),key=q.headers['sec-websocket-key']
 if(u.pathname!=='/events'||typeof key!=='string'){s.destroy();return}
 const accept=createHash('sha1').update(key+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')
 s.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+accept+'\r\n\r\n');sockets.push(s)
 // Document navigation/cancellation deliberately destroys the upgraded TCP stream.
 // The fixture records and tolerates only the expected peer-reset/closed-pipe errors.
 s.on('error',(error:NodeJS.ErrnoException)=>{if(!['ECONNRESET','EPIPE','ECONNABORTED'].includes(error.code??''))throw error})
 s.on('data',(b:Buffer)=>{if((b[0]&15)===8)s.end(Buffer.from([0x88,0]))})
})
const external=createServer((q,r)=>r.writeHead(200,{'Content-Type':'text/html'}).end('<main>isolated foreign origin</main>'));external.listen(0,'127.0.0.1');await once(external,'listening');const other='http://127.0.0.1:'+(external.address() as AddressInfo).port
const startHold=async(p:Page)=>{const old=truth.holdFinished;assert.equal(await p.evaluate(async()=>{const r=await fetch('/hold');(window as any).hold=r;return r.status}),200);assert.equal(truth.holdFinished,old)}
const release=async(p:Page)=>{for(const r of holds.splice(0)){if(!r.destroyed&&!r.writableEnded)r.end('done')}if(!p.isClosed())await p.evaluate(async()=>{try{await (window as any).hold?.text()}catch{}}).catch(()=>{})}
const connect=async(p:Page,query=false)=>{const i=sockets.length;await p.evaluate(async query=>{const w=window as any;w.got=[];const s=new WebSocket(location.origin.replace('http:','ws:')+'/events'+(query?'?token=FAKE_SECRET':''));w.sock=s;s.binaryType='arraybuffer';s.onmessage=e=>w.got.push(typeof e.data==='string'?e.data:new Uint8Array(e.data).length);await new Promise<void>((r,j)=>{s.onopen=()=>r();s.onerror=()=>j(Error('socket failed'))})},query);assert.ok(sockets[i]);return sockets[i]}
const send=async(p:Page,s:Duplex)=>{s.write(Buffer.concat([Buffer.from([0x81,2]),Buffer.from('ok')]));s.write(Buffer.from([0x82,3,1,2,3]));truth.framesSent+=2;await p.waitForFunction(()=> (window as any).got.length===2);assert.deepEqual(await p.evaluate(()=> (window as any).got),['ok',3])}
const close=async(p:Page)=>{if(!p.isClosed())await p.evaluate(async()=>{const s=(window as any).sock;if(s&&s.readyState<2)await new Promise<void>(r=>{s.onclose=()=>r();s.close()})}).catch(()=>{})}
const good='let w = transport.messages | count\nlet c = console.events | where level == "info" | count\nassert frames: w.count == 2\nassert logs: c.count == 1\nreturn {frames:w.count,logs:c.count}'
const mixed='let w = transport.messages | count\nlet c = console.events | where level == "info" | count\nlet h = network.requests | where path == "/hold" | count\nassert frames: w.count == 2\nassert logs: c.count == 1\nassert http: h.count == 1\nreturn {frames:w.count,logs:c.count,httpObserved:h.count}'
let session=''
const report:any[]=[]
try{
 session=cli('',['attach','--port',String(lab.port)]).result.session
 const p=lab.page,id=(await target(p)).targetId,call=(args:string[],code=0)=>cli(session,args,code).result
 call(['bind',id])
 const arm=(ttl='20',extra:string[]=[])=>String(call(['start',ttl,'--stream','/events',...extra]).run)
 const q=(run:string,src:string)=>call(['query',run,src+' | count'],5)
 const proof=(run:string,source:string,known:boolean)=>{const r=q(run,source);assert.equal(r.runStatus,'partial');assert.equal(r.status,'partial');assert.equal(r.sourceComplete,known);assert.equal(r.sourceStatus,known?'ok':'partial');assert.equal(r.completenessBasis,known?'isolated-pending-http':'incomplete');return r}
 const action=async(s:Duplex)=>{await startHold(p);await send(p,s);await p.evaluate(()=>console.info('actual info'))}
 const first=arm();const s=await connect(p);await action(s)
 // Same-document route change preserves frame and loader; not a real document navigation.
 await p.evaluate(()=>history.pushState(null,'','/same-document'))
 const ended=call(['stop',first],5)
 assert.equal(ended.state,'done');assert.equal(ended.status,'partial');assert.equal(ended.cleanup,true);assert.equal(ended.coverage.pending,1);assert.equal(ended.coverage.gaps,0);assert.equal(ended.coverage.dropped,0);assert.equal(ended.epoch,1);assert.equal(truth.holdFinished,0)
 const t=proof(first,'transport.messages',true),c=proof(first,'console.events',true),network=proof(first,'network.requests',false)
 assert.equal(t.rows[0].count,2);assert.equal(c.rows[0].count,1)
 const batch=call(['batch',first,JSON.stringify([{source:'transport.messages',steps:['count']},{source:'network.requests',steps:['count']}])],5)
 assert.equal(batch.status,'partial');assert.deepEqual(batch.results.map((x:any)=>[x.sourceStatus,x.sourceComplete,x.completenessBasis]),[['ok',true,'isolated-pending-http'],['partial',false,'incomplete']])
 const coverage=call(['query',first,'run.coverage | select sourceName,sourceComplete,completenessBasis'],5)
 const ti=coverage.rows.find((x:any)=>x.sourceName==='transport.messages');assert.equal(ti.sourceComplete,true);assert.equal(ti.completenessBasis,'isolated-pending-http')
 const known=call(['glint-program',first,'metadata',good],5);assert.equal(known.verdict,'pass');assert.equal(known.status,'partial');assert.equal(known.runStatus,'partial');assert.deepEqual(known.result,{frames:2,logs:1})
 const combined=call(['glint-program',first,'metadata',mixed],5);assert.equal(combined.verdict,'unknown');assert.deepEqual(combined.assertions.map((v:any)=>v.verdict),['pass','pass','unknown']);assert.equal(combined.runStatus,'partial')
 const contradiction=call(['glint-program',first,'metadata',good.replace('w.count == 2','w.count == 3')],1);assert.equal(contradiction.verdict,'fail');assert.equal(contradiction.status,'partial')
 const imported=call(['program',first,JSON.stringify({let:[{name:'w',view:t.ref}],assert:[{name:'both',left:{from:'w',row:0,field:'count'},op:'==',right:{literal:2}}],return:{from:'w',row:0,field:'count'}})],5);assert.equal(imported.verdict,'pass');assert.equal(imported.runStatus,'partial')
 const reader=await openEvidenceReader({executable:bin,sha256:hash,session,runs:[Number(first)],adHocRuns:[Number(first)]})
 try{
  const count=await reader.count(Number(first),{source:'console.events'});assert.equal(count.observed,1);assert.equal(count.sourceStatus,'ok');assert.equal(count.status,'partial');assert.equal(count.completenessBasis,'isolated-pending-http')
  const agg=await reader.aggregate(Number(first),{source:'console.events',group:'level'});assert.equal(agg.sourceComplete,true);assert.equal(agg.status,'partial')
  const n=await reader.count(Number(first),{source:'network.requests'});assert.equal(n.sourceComplete,false)
  const program=await reader.runGlint(Number(first),good);assert.equal(program.verdict,'pass');assert.equal(program.runStatus,'partial');assert.equal(program.metadataSourceBasis?.['transport.messages'],'isolated-pending-http')
  console.log('positive source-local proof passed; independent pending HTTP/WS/Console')
  report.push({positive:{end:ended,coverage:coverage.rows,batch:batch.results,transport:t.rows,console:c.rows,network:network.rows,known,combined,contradiction,imported,sdk:{count,agg,network:n,program},heldActuallyUnfinished:true,sameDocumentRoute:true}})
 }finally{reader.close()}
 if(process.env.TRACEGLINT_TEST_MCP==='1'){
  const prefix=resolve(process.env.TRACEGLINT_MCP_PREFIX??'output/m6-official-mcp-oracle'),req=createRequire(join(prefix,'package.json')),{Client}=req('@modelcontextprotocol/client'),{StdioClientTransport}=req('@modelcontextprotocol/client/stdio')
  const out=realpathSync.native('output'),dir=mkdtempSync(join(out,'m24-mcp-')),manifest=join(dir,'manifest.json')
  assert.equal(dirname(realpathSync.native(dir)),out)
  writeFileSync(manifest,JSON.stringify({schema:'traceglint.mcp.sealed-session.v1',executable:bin,sha256:hash,runs:[{id:Number(first),adHocProgram:true}],allowProjectedValues:false}),{flag:'wx'})
  const client=new Client({name:'traceglint-source-completeness-oracle',version:'0.1.0'},{versionNegotiation:{mode:'legacy'}})
  const transport=new StdioClientTransport({command:process.execPath,args:[join(prefix,'node_modules','traceglint-evidence-mcp','server.mjs'),'--session-manifest',manifest],env:{TRACEGLINT_SESSION:session},stderr:'pipe'})
  try{
   await client.connect(transport)
   const run=async(source:string)=>{const x=await client.callTool({name:'traceglint_run_glint',arguments:{ref:'r1',source}});assert.ok(!x.isError,JSON.stringify(x));return x.structuredContent}
   const g=await run(good),m=await run(mixed),f=await run(good.replace('w.count == 2','w.count == 3'))
   assert.equal(g.status,'partial');assert.equal(g.runStatus,'partial');assert.equal(g.verdict,'pass');assert.deepEqual(g.result,{frames:2,logs:1})
   assert.equal(g.metadataSourceBasis['transport.messages'],'isolated-pending-http')
   assert.equal(m.verdict,'unknown');assert.deepEqual(m.assertions.map((x:any)=>x.verdict),['pass','pass','unknown']);assert.equal(f.verdict,'fail');assert.equal(f.runStatus,'partial')
   report.push({mcp:{protocol:client.getNegotiatedProtocolVersion(),good:g,mixed:m,contradiction:f}})
  }finally{try{await client.close()}finally{assert.ok(lstatSync(manifest).isFile()&&!lstatSync(manifest).isSymbolicLink()&&dirname(realpathSync.native(manifest))===realpathSync.native(dir));unlinkSync(manifest);rmdirSync(dir)}}
 }
 await release(p);await close(p)
 // No creation witnessed even if there are no frames: the local proof
 // requires at least one admitted transport channel.
 const none=arm();await startHold(p);const noEnd=call(['stop',none],5);assert.equal(noEnd.coverage.transport.admittedChannels,0)
 proof(none,'transport.messages',false);proof(none,'console.events',true);await release(p);report.push({unwitnessedChannel:noEnd})
 // Late subscription creates a real protocol coverage gap.
 const lateSocket=await connect(p),late=arm('20',['--allow-query-metadata']);await action(lateSocket)
 const l=call(['stop',late],5);assert.ok(l.coverage.transport.gaps>0);proof(late,'transport.messages',false);proof(late,'console.events',false);await release(p);await close(p);report.push({lateSocket:l})
 // A witnessed but ungranted URL cannot be confused with complete metadata.
 const strict=arm(),strictSocket=await connect(p,true);await action(strictSocket)
 const sx=call(['stop',strict],5);assert.equal(sx.coverage.transport.urlScopeExcludedChannels,1);proof(strict,'transport.messages',false);proof(strict,'console.events',false);await release(p);await close(p);report.push({urlExcluded:sx})
 // Any retention loss defeats even otherwise independent source proof.
 const drop=arm(),dropSocket=await connect(p);await action(dropSocket)
 await p.evaluate(()=>{for(let i=0;i<4100;i++)console.info('bounded synthetic')})
 const dr=call(['stop',drop],5);assert.ok(dr.coverage.dropped>0);proof(drop,'transport.messages',false);proof(drop,'console.events',false);await release(p);await close(p);report.push({dropped:dr})
 // A true document navigation is not a same-document route.
 const nav=arm(),navSocket=await connect(p);await action(navSocket);await p.reload();const nv=call(['stop',nav],5);assert.equal(nv.epoch,2);assert.equal(nv.coverage.transport.fenced,true)
 proof(nav,'transport.messages',false);proof(nav,'console.events',false);await release(p);report.push({navigation:nv})
 const cancel=arm(),cancelSocket=await connect(p);await action(cancelSocket);const cx=call(['cancel',cancel],5);assert.equal(cx.state,'cancelled')
 proof(cancel,'transport.messages',false);proof(cancel,'console.events',false);await release(p);await close(p);report.push({cancelled:cx})
 const expire=arm('1'),expireSocket=await connect(p);await action(expireSocket);await delay(1250);const ex=call(['stop',expire],5);assert.equal(ex.state,'expired')
 proof(expire,'transport.messages',false);proof(expire,'console.events',false);await release(p);await close(p);report.push({expired:ex})
 const cross=arm(),crossSocket=await connect(p);await action(crossSocket);await p.goto(other);const cr=call(['stop',cross],5);assert.equal(cr.state,'scope_changed')
 proof(cross,'transport.messages',false);proof(cross,'console.events',false);await release(p);report.push({scopeChanged:cr})
 assert.ok(truth.holdStarted>=8&&truth.framesSent>=12)
 const receipt='output/m24-source-completeness-'+Date.now()+'.json';writeFileSync(receipt,JSON.stringify({utc:new Date().toISOString(),sha256:hash,truth,report},null,2)+'\n',{flag:'wx'});console.log(receipt,'actual pending HTTP + independent WS/Console known, scope/global loss negatives unknown; all run status partial')
}finally{
 try{if(session)cli(session,['detach'])}finally{for(const r of holds.splice(0))if(!r.destroyed&&!r.writableEnded)r.end();for(const s of sockets)s.destroy();await lab.close();await new Promise<void>(r=>external.close(()=>r()))}
}
