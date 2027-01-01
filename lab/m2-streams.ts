// Tiny synthetic local origin sends predetermined frames only. Actual Chromium
// WebSocket/EventSource APIs and CDP, not Playwright route interception.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {once} from 'node:events'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import type {Duplex} from 'node:stream'
import type {Page} from 'playwright-core'
import {fixture,target} from './browser.ts'
import {attach,bin} from './client.ts'
const sockets:Duplex[]=[]
const outbound:Buffer[]=[]
const lab=await fixture((q,r)=>{
 if(q.url==='/events'){r.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store'});r.end('data: {"op":77,"private":"FAKE_SECRET"}\n\n');return}
 r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,">stream fixture')
},(q,socket)=>{
 const key=q.headers['sec-websocket-key']
 if(q.url!=='/events'||typeof key!=='string'){socket.destroy();return}
 const accept=createHash('sha1').update(key+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')
 socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+accept+'\r\n\r\n')
 sockets.push(socket);let data=Buffer.alloc(0)
 socket.on('data',(b:Buffer)=>{
   data=Buffer.concat([data,b])
   while(data.length>=6){
    const n=data[1]&127
    if(n>=126||!(data[1]&128)){socket.destroy();return}
    if(data.length<6+n)return
    const op=data[0]&15,chunk=Buffer.from(data.subarray(6,6+n));for(let i=0;i<n;i++)chunk[i]^=data[2+i%4]
    data=data.subarray(6+n)
    if(op===8){socket.end(Buffer.from([0x88,0]));return}
    if(op===1)outbound.push(chunk)
   }
 })
})
const send=(s:Duplex,opcode:number,data:Buffer)=>{assert.ok(data.length<126);s.write(Buffer.concat([Buffer.from([128|opcode,data.length]),data]))}
async function connect(p:Page){
 const idx=sockets.length;await p.evaluate(async()=>{const w=window as any;w.got=[];const ws=new WebSocket(location.origin.replace('http:','ws:')+'/events');w.ws=ws;ws.binaryType='arraybuffer';ws.onmessage=e=>w.got.push(typeof e.data==='string'?e.data:new Uint8Array(e.data).length);await new Promise<void>((res,rej)=>{ws.onopen=()=>res();ws.onerror=()=>rej(Error('fixture connect failed'))})});assert.ok(sockets[idx]);return sockets[idx]
}
async function closeWS(p:Page){await p.evaluate(async()=>{const ws=(window as any).ws;if(ws.readyState<2)await new Promise<void>(r=>{ws.onclose=()=>r();ws.close()})})}
try{
 const {page,sibling}=lab,a=attach(lab.port),b=attach(lab.port),results:unknown[]=[]
 try{
  await a.asyncCmd(['bind',(await target(page)).targetId]);await b.asyncCmd(['bind',(await target(sibling)).targetId])
  for(const decode of [false,true]){
   const serverBefore=outbound.length
   const args=['start','30','--stream','/events',...(decode?['--json-id','op']:[])]
   const run=String((await a.asyncCmd(args)).run),decoyRun=String((await b.asyncCmd(args)).run)
   const wrong=await connect(sibling),right=await connect(page)
   const from=(n:number)=>Buffer.from(JSON.stringify({op:n,pad:'FAKE_SECRET'}))
   send(wrong,2,from(98));send(right,2,from(42));send(right,2,from(99));send(right,2,from(42))
   send(right,2,Buffer.from('[{"op":3},{"op":42}]'));send(right,2,Buffer.from([255,0,1]))
   await page.waitForFunction(()=>(window as any).got.length===5);await sibling.waitForFunction(()=>(window as any).got.length===1)
   await page.evaluate(()=>{(window as any).ws.send(JSON.stringify({op:18,private:'FAKE_SECRET'}))})
   await page.evaluate(()=>new Promise<void>((resolve,reject)=>{const s=new EventSource('/events');s.onmessage=()=>{s.close();resolve()};s.onerror=()=>{s.close();reject(Error('fixture SSE failed'))}}))
   await closeWS(page);await closeWS(sibling)
   const end=await a.asyncCmd(['stop',run]);await b.asyncCmd(['stop',decoyRun])
   assert.equal(end.coverage.transport.fenced,false);assert.equal(end.coverage.transport.gaps,0)
   const messages=(await a.asyncCmd(['query',run,'transport.messages'])).rows
   const decoys=(await b.asyncCmd(['query',decoyRun,'transport.messages'])).rows
   assert.equal(messages.length,7);assert.equal(decoys.length,1)
   assert.equal(outbound.length-serverBefore,1);assert.equal(JSON.parse(outbound.at(-1)!.toString()).op,18)
   assert.ok(messages.slice(0,3).every((r:any)=>r.bytes===from(42).length&&r.format==='binary'))
   const direction=await a.asyncCmd(['query',run,'messages | group direction'])
   const format=await a.asyncCmd(['query',run,'messages | group format'])
   assert.deepEqual(direction.rows,[{bucket:'received',count:6},{bucket:'sent',count:1}])
   assert.deepEqual(format.rows,[{bucket:'binary',count:5},{bucket:'text',count:2}])
   assert.deepEqual((await a.asyncCmd(['query',run,'transport.messages | group direction'])).rows,direction.rows)
   const projected=messages.map((r:any)=>r.operations)
   if(!decode)assert.ok(projected.every((v:any)=>v===null))
   else{
    assert.deepEqual(projected,[[42],[99],[42],[3,42],null,[18],[77]]);assert.deepEqual(decoys[0].operations,[98])
    assert.equal(messages[4].decode,'unknown');assert.equal(messages[5].direction,'sent');assert.equal(messages[6].transport,'sse')
   }
   results.push({decode,primary:messages.length,other:decoys.length,equalBinaryLength:from(42).length,projections:projected,direction:direction.rows,format:format.rows,applicationReceipt:'not established'})
  }
  const r=String((await a.asyncCmd(['start','30','--stream','/events'])).run)
  await page.evaluate(async()=>{const e=document.createElement('iframe');e.src='/';await new Promise<void>(resolve=>{e.onload=()=>resolve();document.body.append(e)})})
  const closed=await a.asyncCmd(['stop',r],5);assert.equal(closed.coverage.transport.fenced,true)
  assert.equal((await a.asyncCmd(['start','30','--stream','/events'],3)).error.code,'UNSUPPORTED')
  await page.locator('iframe').evaluate(e=>e.remove())
  const normal=String((await a.asyncCmd(['start'])).run);await a.asyncCmd(['stop',normal]);await a.asyncCmd(['query',normal,'transport.messages'],5)
  const doc={chrome:lab.browser.version(),utc:new Date().toISOString(),sha256:createHash('sha256').update(readFileSync(bin)).digest('hex'),results,guards:['new iframe fences run','preexisting iframe refuses arm','no hidden collection on ordinary capture']}
  const file='output/m2-streams-'+Date.now()+'.json';mkdirSync('output',{recursive:true});writeFileSync(file,JSON.stringify(doc,null,2)+'\n',{flag:'wx'});console.log(file,JSON.stringify(results))
 }finally{try{await a.asyncCmd(['detach'])}finally{await b.asyncCmd(['detach'])}}
}finally{await lab.close()}
