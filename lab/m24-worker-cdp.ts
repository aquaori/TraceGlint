// Independent CDP target/session receipt audit. No user profile or production,
// no payload/headers retained, no changes to TraceGlint in this diagnostic.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {setTimeout as delay} from 'node:timers/promises'
import {fixture,target} from './browser.ts'
import {attach,bin} from './client.ts'
const sha=createHash('sha256').update(readFileSync(bin)).digest('hex')
type Event={target:'page'|'worker';method:string;request:string|null;path:string|null;type:string|null;status:number|null;hasFrame:boolean}
const cases:any[]=[]
const paths=['/worker.js','/worker-fetch','/page-fetch']
async function run(mode:'page-only'|'worker-live'|'worker-paused'|'native'){
 const served:Record<string,number>={},finished:Record<string,number>={}
 const lab=await fixture((q,r)=>{
  const p=q.url??'';r.setHeader('Cache-Control','no-store')
  if(paths.includes(p)){served[p]=(served[p]??0)+1;r.on('finish',()=>finished[p]=(finished[p]??0)+1)}
  if(p==='/worker.js'){r.writeHead(200,{'Content-Type':'application/javascript'});r.end('postMessage({ready:9});onmessage=async()=>{const r=await fetch("/worker-fetch");postMessage({status:r.status,text:await r.text()})}');return}
  if(p==='/worker-fetch'||p==='/page-fetch'){r.writeHead(200,{'Content-Type':'text/plain'});r.end(p==='/worker-fetch'?'child-data':'main-data');return}
  r.writeHead(200,{'Content-Type':'text/html'});r.end('<link rel="icon" href="data:,"><main>owned worker diagnostic</main>')
 },undefined,false,true)
 const launch=()=>lab.page.evaluate(async()=>{const w=new Worker('/worker.js');(window as any).auditWorker=w;return await new Promise<any>((resolve,reject)=>{w.onmessage=e=>resolve(e.data);w.onerror=()=>reject(Error('fixture worker init'))})})
 const work=()=>lab.page.evaluate(async()=>{const w=(window as any).auditWorker;const child=await new Promise<any>((resolve,reject)=>{w.onmessage=(e:MessageEvent)=>resolve(e.data);w.onerror=()=>reject(Error('fixture worker fetch'));w.postMessage(1)});const r=await fetch('/page-fetch');return{child,main:{status:r.status,text:await r.text()}}})
 const verify=(v:any)=>assert.deepEqual(v,{child:{status:200,text:'child-data'},main:{status:200,text:'main-data'}})
 try{
  const id=(await target(lab.page)).targetId
  if(mode==='native'){
   const a=attach(lab.port)
   try{await a.asyncCmd(['bind',id]);const n=String((await a.asyncCmd(['start','20','--targets'])).run);assert.deepEqual(await launch(),{ready:9});verify(await work());await delay(100)
    const seal=await a.asyncCmd(['stop',n],[0,5]),nw=await a.asyncCmd(['query',n,'network.requests | select path,method,status,outcome,seq'],[0,5]),g=await a.asyncCmd(['query',n,'targets.events'],[0,5])
    assert.equal(nw.rows.find((v:any)=>v.path==='/page-fetch').status,200);assert.deepEqual(served,finished)
    cases.push({mode,backend:served,finished,rows:nw.rows,coverage:seal.coverage,state:seal.state,status:seal.status,workerLifetimes:g.rows.filter((r:any)=>r.kind==='dedicated-worker').length})
   }finally{await a.asyncCmd(['detach'])}
   return
  }
  const version=await fetch('http://127.0.0.1:'+lab.port+'/json/version',{signal:AbortSignal.timeout(3000)}).then(r=>r.json()) as any
  const endpoint=String(version.webSocketDebuggerUrl)
  assert.ok(endpoint.startsWith('ws://127.0.0.1:'+lab.port+'/devtools/browser/')&&/^[a-f0-9-]+$/i.test(endpoint.split('/').at(-1)!))
  const socket=new WebSocket(endpoint)
  let serial=0,pageSession='',childSession='',childAttached=false,childWaiting=false,workerEnabled=false,workerEnableError=false,childEnableDone:Promise<void>|undefined
  const pending=new Map<number,{resolve:(v:any)=>void,reject:(e:Error)=>void,timer:ReturnType<typeof setTimeout>}>(),events:Event[]=[]
  const call=(method:string,params:object={},sid?:string)=>new Promise<any>((resolve,reject)=>{const n=++serial,timer=setTimeout(()=>{pending.delete(n);reject(Error('CDP timeout '+method))},5000);pending.set(n,{resolve,reject,timer});socket.send(JSON.stringify({id:n,method,params,...(sid?{sessionId:sid}:{})}))})
  await new Promise<void>((resolve,reject)=>{const t=setTimeout(()=>reject(Error('CDP open timeout')),3000);socket.addEventListener('open',()=>{clearTimeout(t);resolve()},{once:true});socket.addEventListener('error',()=>{clearTimeout(t);reject(Error('CDP open failed'))},{once:true})})
  function add(v:any,target:'page'|'worker'){
   const p=v.params??{};if(!['Network.requestWillBeSent','Network.responseReceived','Network.responseReceivedExtraInfo','Network.loadingFinished','Network.loadingFailed','Network.requestServedFromCache'].includes(v.method))return
   assert.ok(events.length<1024)
   let path:string|null=null;try{const u=new URL(p.request?.url??p.response?.url??'');if(u.origin===lab.origin&&paths.includes(u.pathname))path=u.pathname}catch{}
   events.push({target,method:v.method,request:typeof p.requestId==='string'?createHash('sha256').update(p.requestId).digest('hex').slice(0,16):null,path,type:typeof p.type==='string'?p.type:null,status:Number.isInteger(p.response?.status)?p.response.status:Number.isInteger(p.statusCode)?p.statusCode:null,hasFrame:typeof p.frameId==='string'&&p.frameId.length>0})
  }
  socket.addEventListener('message',e=>{
   if(typeof e.data!=='string')return
   const v=JSON.parse(e.data)
   if(Number.isInteger(v.id)){const p=pending.get(v.id);if(p){pending.delete(v.id);clearTimeout(p.timer);if(v.error)p.reject(Error('CDP rejection'));else p.resolve(v.result)}return}
   if(v.sessionId===pageSession&&v.method==='Target.attachedToTarget'&&v.params?.targetInfo?.type==='worker'){
    childAttached=true;childSession=v.params.sessionId;childWaiting=v.params.waitingForDebugger===true
    childEnableDone=(async()=>{try{await call('Network.enable',{maxPostDataSize:0},childSession);workerEnabled=true}catch{workerEnableError=true}finally{if(childWaiting)await call('Runtime.runIfWaitingForDebugger',{},childSession).catch(()=>{})}})()
    childEnableDone.catch(()=>{})
    return
   }
   if(v.sessionId===pageSession)add(v,'page')
   else if(childSession&&v.sessionId===childSession)add(v,'worker')
  })
  try{
   pageSession=(await call('Target.attachToTarget',{targetId:id,flatten:true})).sessionId
   await call('Page.enable',{},pageSession);await call('Network.enable',{maxPostDataSize:0},pageSession)
   if(mode!=='page-only')await call('Target.setAutoAttach',{autoAttach:true,waitForDebuggerOnStart:mode==='worker-paused',flatten:true,filter:[{type:'worker'},{exclude:true}]},pageSession)
   assert.deepEqual(await launch(),{ready:9})
   if(childEnableDone)await childEnableDone
   verify(await work());await delay(150)
   await call('Page.getFrameTree',{},pageSession)
   const scriptIds=new Set(events.filter(e=>e.path==='/worker.js').map(e=>e.request))
   const normalized=events.filter(e=>e.path!==null||events.some(m=>m.path!==null&&m.request===e.request))
   const childScript=normalized.filter(e=>scriptIds.has(e.request))
   const workerFetch=normalized.filter(e=>e.path==='/worker-fetch')
   const pageControl=normalized.find(e=>e.path==='/page-fetch'&&e.method==='Network.responseReceived')
   assert.ok(pageControl?.status===200&&normalized.some(e=>e.request===pageControl.request&&e.target==='page'&&e.method==='Network.loadingFinished'))
   assert.deepEqual(served,finished)
   cases.push({mode,backend:served,finished,childAttached,childWaiting,workerEnabled,workerEnableError,scriptEvents:childScript,workerFetchTargets:workerFetch.map(e=>e.target),events:normalized,scriptFinishedOnPage:childScript.some(e=>e.target==='page'&&e.method==='Network.loadingFinished'),scriptFinishedOnWorker:childScript.some(e=>e.target==='worker'&&e.method==='Network.loadingFinished'),scriptResponseOnWorker:childScript.some(e=>e.target==='worker'&&e.method==='Network.responseReceived')})
  }finally{
   if(childSession&&childWaiting)await call('Runtime.runIfWaitingForDebugger',{},childSession).catch(()=>{})
   if(pageSession)await call('Target.detachFromTarget',{sessionId:pageSession}).catch(()=>{})
   socket.close()
   for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('observer disposed'))}pending.clear()
  }
 }finally{await lab.close()}
}
for(const mode of ['native','page-only','worker-live','worker-paused'] as const)await run(mode)
const receipt='output/m24-worker-cdp-'+Date.now()+'.json';writeFileSync(receipt,JSON.stringify({utc:new Date().toISOString(),sha256:sha,cases,limitations:'Fresh isolated synthetic worker. Paused arm is an explicit test-only CDP experiment, not a product capture guarantee. Independent server finish + worker message prove actual resource use, never synthesize absent CDP terminal events.'},null,2)+'\n',{flag:'wx'})
console.log(receipt,JSON.stringify(cases.map(v=>({mode:v.mode,backend:v.backend,nativeRows:v.rows,nativeStatus:v.status,childAttached:v.childAttached,childWaiting:v.childWaiting,workerEnabled:v.workerEnabled,scriptEvents:v.scriptEvents,workerFetchTargets:v.workerFetchTargets,scriptFinishedOnPage:v.scriptFinishedOnPage,scriptFinishedOnWorker:v.scriptFinishedOnWorker}))))
