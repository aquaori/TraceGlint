import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {fixture,target} from './browser.ts'
import {attach,bin} from './client.ts'
const lab=await fixture((q,r)=>{
 if(q.url?.startsWith('/worker.js'))return r.writeHead(200,{'Content-Type':'text/javascript'}).end('self.onmessage=e=>self.postMessage(e.data)')
 return r.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store'}).end('<link rel="icon" href="data:,">target fixture')
})
try{
 const p=lab.page,other=await p.context().newPage();await other.goto(lab.origin);const a=attach(lab.port)
 try{
  await a.asyncCmd(['bind',(await target(p)).targetId])
  async function spawn(page:typeof p){
    return page.evaluate(async()=>{const w=new Worker('/worker.js?FAKE_SECRET');(window as any).fixtureWorker=w;return new Promise<number>((resolve,reject)=>{w.onmessage=e=>resolve(e.data);w.onerror=()=>reject(Error('worker failed'));w.postMessage(17)})})
  }
  async function frame(page:typeof p){
    await page.evaluate(()=>new Promise<void>(resolve=>{const f=document.createElement('iframe');f.id='f';f.src='/frame?v=FAKE_SECRET';f.onload=()=>resolve();document.body.append(f)}))
  }
  assert.equal(await spawn(p),17)
  await frame(p)
  const run=String((await a.asyncCmd(['start','60','--targets'])).run)
  await spawn(other);await frame(other)
  await p.evaluate(()=>{(window as any).fixtureWorker.terminate()})
  assert.equal(await spawn(p),17)
  await p.locator('iframe').evaluate(el=>new Promise<void>(resolve=>{const f=el as HTMLIFrameElement;f.onload=()=>resolve();f.src='/frame?v=2'}))
  await p.locator('iframe').evaluate(e=>e.remove())
  let pending=0
  for(let i=0;i<8;i++){pending=(await a.asyncCmd(['status'])).runs.at(-1).coverage.pending;if(!pending)break;await new Promise(r=>setTimeout(r,60))}
  const stop=await a.asyncCmd(['stop',run],pending?5:0);assert.equal(stop.cleanup,true);assert.equal(stop.coverage.generations.gaps,0)
  const partial=stop.status==='partial'?5:0
  const pendingRows=(await a.asyncCmd(['query',run,'network.requests | where outcome == "pending" | select path,outcome'],partial)).rows
  assert.ok(pendingRows.every((r:any)=>r.path==='/worker.js'));assert.equal(pendingRows.length,stop.coverage.pending)
  const rs=(await a.asyncCmd(['query',run,'targets.events'],partial)).rows
  const workers=rs.filter((r:any)=>r.kind==='dedicated-worker'),frames=rs.filter((r:any)=>r.kind==='frame')
  assert.deepEqual(workers.map((r:any)=>r.event),['first-seen','detached','first-seen'])
  assert.equal(workers[0].phase,'at-arm/or-earlier-unknown');assert.equal(workers[1].instance,workers[0].instance);assert.notEqual(workers[2].instance,workers[0].instance)
  assert.deepEqual(frames.map((r:any)=>r.event),['first-seen','new-document','detached'])
  assert.deepEqual(frames.map((r:any)=>r.generation),[1,2,2]);assert.equal(frames[0].instance,frames[2].instance)
  const echo=await p.evaluate(()=>new Promise<number>(res=>{const w=(window as any).fixtureWorker;w.onmessage=(e:MessageEvent)=>res(e.data);w.postMessage(29)}));assert.equal(echo,29)
  assert.equal(await other.locator('iframe').count(),1)
  const sign=(r:any)=>({kind:r.kind,instance:r.instance,generation:r.generation,event:r.event,phase:r.phase})
  const doc={utc:new Date().toISOString(),chrome:lab.browser.version(),sha256:createHash('sha256').update(readFileSync(bin)).digest('hex'),overallStatus:stop.status,pendingMainSessionWorkerRequests:pendingRows.length,frameEvents:frames.map(sign),workerEvents:workers.map(sign),sameContextDecoyNotIncluded:true,workerStillResponsiveAfterStop:echo,preArmHistory:'unknown'}
  const file='output/m2-targets-'+Date.now()+'.json';mkdirSync('output',{recursive:true});writeFileSync(file,JSON.stringify(doc,null,2)+'\n',{flag:'wx'});console.log(file,JSON.stringify(doc))
 }finally{await a.asyncCmd(['detach']);await other.close()}
}finally{await lab.close()}
