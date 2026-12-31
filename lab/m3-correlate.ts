// T17/T18: separate actual transport, cooperating application, and PNG oracle.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import type {Duplex} from 'node:stream'
import {readFileSync,writeFileSync} from 'node:fs'
import {fixture,target} from './browser.ts'
import {attach,bin} from './client.ts'
const clients:Duplex[]=[]
const lab=await fixture((q,r)=>{
 if(q.url==='/worker.js'){r.writeHead(200,{'Content-Type':'text/javascript','Cache-Control':'no-store'});r.end('onmessage=e=>postMessage(e.data)');return}
 r.writeHead(200,{'Content-Type':'text/html'}).end('<style>*{margin:0}canvas{width:32px;height:32px;display:block}</style><link rel="icon" href="data:,"><canvas id="canvas" width="32" height="32"></canvas><canvas id="green" width="32" height="32"></canvas><script>const paint=(n,c)=>{let g=document.getElementById(n).getContext("2d");g.fillStyle=c;g.fillRect(0,0,32,32)};paint("canvas","black");paint("green","#00ff00")</script>')
},(q,s)=>{const key=q.headers['sec-websocket-key'];if(typeof key!=='string'||q.url!=='/messages'){s.destroy();return}const accept=createHash('sha1').update(key+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');s.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+accept+'\r\n\r\n');clients.push(s);s.on('data',(b:Buffer)=>{if((b[0]&15)===8)s.end(Buffer.from([0x88,0]))})})
const sha=(b:Buffer)=>createHash('sha256').update(b).digest('hex')
const send=(s:Duplex,op:number)=>{const d=Buffer.from(JSON.stringify({op}));s.write(Buffer.concat([Buffer.from([129,d.length]),d]))}
try{
 const a=attach(lab.port),p=lab.page,docCases:any[]=[]
 try{
  await a.asyncCmd(['bind',(await target(p)).targetId])
  for(const mode of ['missing','late','decoy','no-visible-change','ledger-gap','worker-retry','worker-gap']){
   const worker=mode.startsWith('worker'),op=42
   await p.evaluate(()=>{(window as any).paintReset?.();const ctx=(document.querySelector('#canvas') as HTMLCanvasElement).getContext('2d')!;ctx.fillStyle='black';ctx.fillRect(0,0,32,32)})
   const shot=async(id='#canvas')=>sha(await p.locator(id).screenshot({animations:'disabled',timeout:4000}))
   const blank=await shot(),green=await shot('#green');assert.notEqual(blank,green)
   const run=String((await a.asyncCmd(['start','40','--correlate','/messages',String(op)])).run)
   const ci=clients.length
   await p.evaluate(async({mode,op})=>{
    const w=window as any;let seq=0,did=false;w.n=0;w.applied=0;w.acks=[];w.gen=1
    const mk=(phase:string,g=0)=>console.debug('traceglint.application.v1',op,++seq,g,phase)
    w.mark=mk;mk('begin')
    const getWorker=()=>{const x=new Worker('/worker.js');x.onmessage=e=>{w.acks.push(e.data);mk('workerAck',e.data.g);if(!did){did=true;mk('applied');w.applied++}else mk('duplicate',e.data.g)};return x}
    if(mode.startsWith('worker'))w.worker=getWorker()
    w.replace=()=>{w.worker.terminate();w.gen++;if(mode==='worker-gap'){seq++;mk('gap',w.gen)}w.worker=getWorker()}
    const socket=new WebSocket(location.origin.replace('http:','ws:')+'/messages');w.sock=socket
    socket.onmessage=e=>{const v=JSON.parse(e.data);w.n++;if(v.op!==op)return;mk('decoded')
     if(mode.startsWith('worker')){w.worker.postMessage({op,g:w.gen});return}
     if(mode==='ledger-gap')seq++;
     mk('applied');w.applied++
     if(mode==='late'||mode==='no-visible-change'){mk('scheduled');w.finishPaint=()=>new Promise<void>(done=>requestAnimationFrame(()=>{const ctx=(document.querySelector('#canvas') as HTMLCanvasElement).getContext('2d')!;ctx.fillStyle=mode==='late'?'#00ff00':'black';ctx.fillRect(0,0,32,32);mk('paintCallback');done()}))}
    };await new Promise<void>((r,j)=>{socket.onopen=()=>r();socket.onerror=()=>j(Error('fixture open'))})
   },{mode,op})
   const s=clients[ci];assert.ok(s)
   send(s,mode==='decoy'?97:42);await p.waitForFunction(()=>(window as any).n===1);if(worker)await p.waitForFunction(()=>(window as any).acks.length===1)
   const early=await shot();assert.equal(early,blank)
   if(worker){await p.evaluate(()=>(window as any).replace());send(s,42);await p.waitForFunction(()=>(window as any).acks.length===2)}
   if(mode==='late'||mode==='no-visible-change')await p.evaluate(()=>(window as any).finishPaint())
   const late=await shot();assert.equal(late,mode==='late'?green:blank)
   const truth=await p.evaluate(async({worker})=>{const w=window as any;w.mark('end');if(worker)w.worker.terminate();await new Promise<void>(r=>{w.sock.onclose=()=>r();w.sock.close()});return {apply:w.applied,acks:w.acks}}, {worker})
   const stop=await a.asyncCmd(['stop',run],mode.endsWith('gap')?5:worker?[0,5]:0)
   const v=await a.asyncCmd(['correlate',run],stop.status==='partial'?5:0)
   if(worker&&!mode.endsWith('gap')&&stop.status==='partial'){assert.ok(stop.coverage.pending>0);assert.equal(stop.coverage.sourceDrops.console,0);assert.equal(stop.coverage.transport.gaps,0)}
   assert.equal(v.transport.matchingPhysicalFrames,worker?2:mode==='decoy'?0:1)
   assert.equal(v.application.applyCountObserved,truth.apply)
   assert.equal(v.application.closedContinuousWindow,!mode.endsWith('gap'))
   assert.deepEqual(v.application.workerAcknowledgements.map((x:any)=>x.appGeneration),worker?[1,2]:[])
   if(worker){assert.equal(v.application.duplicateDecisionsObserved,1);assert.equal(v.lifetime.dedicatedWorkersFirstSeen,2);assert.deepEqual(truth.acks.map((x:any)=>[x.op,x.g]),[[42,1],[42,2]])}
   assert.equal(v.application.schedule,mode==='late'||mode==='no-visible-change'?'observed':mode.endsWith('gap')?'unknown':'not-reported-in-closed-interval')
   assert.match(v.visiblePixels,/unknown/)
   docCases.push({mode,coverage:stop.status,frames:v.transport.matchingPhysicalFrames,apply:truth.apply,schedule:v.application.schedule,workerGenerations:v.application.workerAcknowledgements.map((x:any)=>x.appGeneration),seenWorkerTargets:v.lifetime.dedicatedWorkersFirstSeen,continuous:v.application.closedContinuousWindow,visual:{initial:blank,early,late,independentGreen:green,earlyMatches:'initial',lateMatches:late===green?'green':'initial'}})
  }
  const bytes=readFileSync(bin),doc={utc:new Date().toISOString(),sha256:sha(bytes),bytes:bytes.length,chrome:lab.browser.version(),cases:docCases};const dest='output/m3-correlate-'+Date.now()+'.json';writeFileSync(dest,JSON.stringify(doc,null,2)+'\n',{flag:'wx'});console.log(dest,docCases.map(x=>x.mode+':'+x.coverage).join(' '))
 }finally{await a.asyncCmd(['detach'])}
}finally{await lab.close()}
