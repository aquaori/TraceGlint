// Actual short Chromium transport checks for explicit path-only query metadata.
// No query contents or frame payloads exported; independent fixture truth.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync,mkdtempSync,realpathSync,lstatSync,unlinkSync,rmdirSync} from 'node:fs'
import {join,dirname} from 'node:path'
import type {Duplex} from 'node:stream'
import {createServer,type IncomingMessage} from 'node:http'
import type {AddressInfo} from 'node:net'
import {once} from 'node:events'
import type {Page} from 'playwright-core'
import {fixture,target} from './browser.ts'
import {bin,cli} from './client.ts'
import {openEvidenceReader,parseSealedSummary,EvidenceError} from '../sdk/evidence.mjs'
const hash=createHash('sha256').update(readFileSync(bin)).digest('hex')
const dir=mkdtempSync(join(realpathSync.native('output'),'m23-query-metadata-')),files:string[]=[]
const save=(name:string,v:unknown)=>{const p=join(dir,name);writeFileSync(p,JSON.stringify(v),{flag:'wx'});files.push(p);return p}
const sockets:Duplex[]=[],received:number[]=[]
const upgrade=(q:IncomingMessage,socket:Duplex)=>{
 const key=q.headers['sec-websocket-key']
 const u=new URL(q.url??'/','http://127.0.0.1')
 if(!['/events','/other'].includes(u.pathname)||u.searchParams.get('token')!=='FAKE_SECRET'||typeof key!=='string'){socket.destroy();return}
 const accept=createHash('sha1').update(key+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')
 socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+accept+'\r\n\r\n')
 sockets.push(socket);let pending=Buffer.alloc(0)
 socket.on('data',(b:Buffer)=>{pending=Buffer.concat([pending,b]);while(pending.length>=6){const len=pending[1]&127;if(len>=126||!(pending[1]&128)){socket.destroy();return}
  if(pending.length<6+len)return
  const op=pending[0]&15;pending=pending.subarray(6+len);if(op===8){socket.end(Buffer.from([0x88,0]));return}if(op===1||op===2)received.push(len)
 }})
 }
const lab=await fixture((q,r)=>r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,">fixture'),upgrade)
const foreign=createServer((q,r)=>r.writeHead(404).end());foreign.on('upgrade',upgrade);foreign.listen(0,'127.0.0.1');await once(foreign,'listening')
const foreignOrigin='ws://127.0.0.1:'+(foreign.address() as AddressInfo).port
const send=(s:Duplex,op:number,b:Buffer)=>{assert.ok(b.length<126);s.write(Buffer.concat([Buffer.from([128|op,b.length]),b]))}
async function connect(page:Page,path='/events',otherOrigin:string|null=null){
 const i=sockets.length;await page.evaluate(async ({path,otherOrigin})=>{const w=window as any;w.got=[];const s=new WebSocket((otherOrigin??location.origin.replace('http:','ws:'))+path+'?token=FAKE_SECRET');w.sock=s;s.binaryType='arraybuffer';s.onmessage=e=>w.got.push(typeof e.data==='string'?e.data:new Uint8Array(e.data).length);await new Promise<void>((r,j)=>{s.onopen=()=>r();s.onerror=()=>j(Error('connect'))})},{path,otherOrigin});assert.ok(sockets[i]);return sockets[i]
}
async function close(page:Page){await page.evaluate(async()=>{const s=(window as any).sock;if(s.readyState<2)await new Promise<void>(r=>{s.onclose=()=>r();s.close()})})}
let session=''
const report:any[]=[]
try{
 session=cli('',['attach','--port',String(lab.port)]).result.session;const call=(args:string[],code=0)=>cli(session,args,code).result
 await call(['bind',(await target(lab.page)).targetId])
 const strict=String(call(['start','20','--stream','/events']).run)
 const q=await connect(lab.page);send(q,1,Buffer.from('FAKE_SECRET'));await lab.page.waitForFunction(()=> (window as any).got.length===1);await close(lab.page)
 const stopped=call(['stop',strict],5);assert.equal(stopped.coverage.transport.urlScopeExcludedChannels,1);assert.equal(stopped.coverage.transport.rows,0);assert.equal(stopped.coverage.transport.gaps,0)
 const strictExport=call(['export',strict],5);assert.equal(strictExport.coverage.transportUrlExcluded,1);assert.equal(strictExport.status,'partial')
 const strictCoverage=call(['query',strict,'run.coverage | where sourceName == "transport.messages" | select sourceExclusions,observedRows'],5);assert.deepEqual(strictCoverage.rows,[{sourceExclusions:1,observedRows:0}])
 assert.equal((await parseSealedSummary(JSON.stringify(strictExport))).scope.queryMetadataAllowed,false)
 const allowed=String(call(['start','20','--stream','/events','--allow-query-metadata']).run)
 const other=await connect(lab.page,'/other');send(other,1,Buffer.from('unrelated'));await lab.page.waitForFunction(()=> (window as any).got.length===1);await close(lab.page)
 const cross=await connect(lab.page,'/events',foreignOrigin);send(cross,1,Buffer.from('another origin'));await lab.page.waitForFunction(()=> (window as any).got.length===1);await close(lab.page)
 const peer=await connect(lab.sibling);send(peer,1,Buffer.from('another page'));await lab.sibling.waitForFunction(()=> (window as any).got.length===1);await close(lab.sibling)
 const real=await connect(lab.page);send(real,1,Buffer.from('FAKE_SECRET'));send(real,2,Buffer.from([1,2,3,4,5]));await lab.page.waitForFunction(()=> (window as any).got.length===2)
 await lab.page.evaluate(()=> (window as any).sock.send('actual client'));await close(lab.page)
 const end=call(['stop',allowed]);assert.equal(end.coverage.transport.admittedChannels,1);assert.equal(end.coverage.transport.urlScopeExcludedChannels,0)
 const capture=call(['query',allowed,'transport.messages | select direction,format,bytes,decode'])
 assert.deepEqual(capture.rows,[{direction:'received',format:'text',bytes:11,decode:'not_requested'},{direction:'received',format:'binary',bytes:5,decode:'not_requested'},{direction:'sent',format:'text',bytes:13,decode:'not_requested'}]);assert.deepEqual(received,[13])
 const e=call(['export',allowed]);assert.equal(e.scope.contract,8);assert.equal(e.scope.queryMetadataAllowed,true);assert.equal(e.coverage.transportUrlExcluded,0)
 assert.equal(call(['compare',strict,allowed],2).error.code,'INCOMPARABLE_SCOPE')
 assert.equal(call(['start','20','--stream','/events','--allow-query-metadata','--json-id','op'],2).error.code,'INVALID_INPUT')
 const empty=String(call(['start','20','--stream','/events','--allow-query-metadata']).run);call(['stop',empty]);const cmp=call(['compare',allowed,empty]);assert.equal(cmp.comparisonContract,'traceglint.bound-scope.v8')
 const reader=await openEvidenceReader({executable:bin,sha256:hash,session,runs:[Number(strict),Number(allowed),Number(empty)]})
 try{
  const s=await reader.summary(Number(allowed));assert.equal(s.scope.queryMetadataAllowed,true);assert.equal(s.coverage.transportUrlExcluded,0);assert.equal((await reader.compare(Number(allowed),Number(empty))).status,'ok')
  await assert.rejects(reader.compare(Number(strict),Number(allowed)),(e:any)=>e instanceof EvidenceError&&e.code==='INCOMPARABLE_SCOPE')
 }finally{reader.close()}
 const checks=save('checks.json',[{metric:'httpErrors',op:'eq',value:0}])
 const bundle=call(['case-bundle',allowed,checks]);assert.equal(cli('',['case-replay',save('allowed.json',bundle)]).result.verdict,'pass')
 const strictCase=call(['case-bundle',strict,checks],5);assert.equal(cli('',['case-replay',save('strict.json',strictCase)],5).result.verdict,'unknown')
 const forged=structuredClone(bundle);delete forged.summary.scope.queryMetadataAllowed;assert.equal(cli('',['case-replay',save('forged.json',forged)],2).result.error.code,'INVALID_EVIDENCE')
 const bad=structuredClone(e);delete bad.coverage.transportUrlExcluded;assert.throws(()=>parseSealedSummary(JSON.stringify(bad)))
 const fakeComplete={...strictExport,status:'ok'};assert.throws(()=>parseSealedSummary(JSON.stringify(fakeComplete)))
 // Already-running socket: no backfill of request identity after start.
 const pre=await connect(lab.page),late=String(call(['start','20','--stream','/events','--allow-query-metadata']).run)
 send(pre,1,Buffer.from('after arm, before connection witnessed'));await lab.page.waitForFunction(()=> (window as any).got.length===1);await close(lab.page)
 const lateEnd=call(['stop',late],5);assert.ok(lateEnd.coverage.transport.gaps>0);assert.equal(lateEnd.coverage.transport.rows,0)
 report.push({strict:stopped,strictCoverage:strictCoverage.rows,explicit: end,metadata:capture.rows,export:e,late:lateEnd,otherPathOriginAndPageExcluded:true,combinedProjectionDenied:true,scopeComparisonDenied:true,privacyNoQueryOrPayload:true})
 const path='output/m23-query-metadata-'+Date.now()+'.json';writeFileSync(path,JSON.stringify({utc:new Date().toISOString(),sha256:hash,report},null,2)+'\n',{flag:'wx'});console.log(path,'strict exclusion partial, explicit query metadata exact, late socket unknown, SDK/case scope verified')
}finally{
 try{if(session)cli(session,['detach'])}finally{await lab.close();for(const s of sockets)s.destroy();await new Promise<void>(r=>foreign.close(()=>r()));for(const p of files){assert.ok(lstatSync(p).isFile()&&!lstatSync(p).isSymbolicLink()&&dirname(realpathSync.native(p))===realpathSync.native(dir));unlinkSync(p)}rmdirSync(dir)}
}
