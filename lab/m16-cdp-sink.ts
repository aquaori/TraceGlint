// Independent, separate-process CDP sink for a disposable local benchmark.
// No application actions, raw content retention, credentials, or global browser.
import assert from 'node:assert/strict'
const port=Number(process.argv[2]),target=process.argv[3]
assert.ok(Number.isInteger(port)&&port>0&&port<65536&&/^[a-f0-9]+$/i.test(target))
let ws:WebSocket|undefined,serial=0,armed=false,session='',logs=0,finished=0,requests=0,events=0,bytes=0
let waiting=new Map<number,{resolve:(v:any)=>void,reject:(e:Error)=>void,timer:ReturnType<typeof setTimeout>}>()
function call(method:string,params:object={},sid?:string){
 return new Promise<any>((resolve,reject)=>{
  const id=++serial,timer=setTimeout(()=>{waiting.delete(id);reject(Error('CDP sink timeout'))},5000)
  waiting.set(id,{resolve,reject,timer});ws!.send(JSON.stringify({id,method,params,...(sid?{sessionId:sid}:{})}))
 })
}
function fail(){if(process.connected)process.send?.({kind:'error'});ws?.close();process.exitCode=1;process.disconnect?.()}
try{
 const response=await fetch('http://127.0.0.1:'+port+'/json/version',{signal:AbortSignal.timeout(3000)})
 const endpoint=(await response.json()).webSocketDebuggerUrl
 assert.ok(typeof endpoint==='string'&&endpoint.startsWith('ws://127.0.0.1:'+port+'/devtools/browser/')&&/^[-a-f0-9]+$/i.test(endpoint.split('/').at(-1)??''))
 ws=new WebSocket(endpoint)
 await new Promise<void>((resolve,reject)=>{const t=setTimeout(()=>reject(Error('CDP open timeout')),3000);ws!.addEventListener('open',()=>{clearTimeout(t);resolve()},{once:true});ws!.addEventListener('error',()=>{clearTimeout(t);reject(Error('CDP open failed'))},{once:true})})
 ws.addEventListener('message',e=>{
  try{
   assert.equal(typeof e.data,'string')
   const v=JSON.parse(e.data)
   if(v.id!==undefined){const p=waiting.get(v.id);if(p){waiting.delete(v.id);clearTimeout(p.timer);if(v.error)p.reject(Error('CDP command rejected'));else p.resolve(v.result)}return}
   if(!armed||v.sessionId!==session)return
   events++;bytes+=Buffer.byteLength(e.data)
   if(v.method==='Runtime.consoleAPICalled')logs++
   if(v.method==='Network.requestWillBeSent')requests++
   if(v.method==='Network.loadingFinished')finished++
  }catch{fail()}
 })
 session=(await call('Target.attachToTarget',{targetId:target,flatten:true})).sessionId
 await call('Page.enable',{},session)
 await call('Page.getFrameTree',{},session)
 await call('Network.enable',{maxPostDataSize:0},session)
 await call('Runtime.enable',{},session)
 await call('Page.getFrameTree',{},session)
 armed=true;process.send?.({kind:'ready'})
 process.once('message',async m=>{
  try{
   assert.deepEqual(m,{kind:'seal'})
   await call('Page.getFrameTree',{},session)
   armed=false
   await call('Target.detachFromTarget',{sessionId:session})
   process.send?.({kind:'sealed',logs,requests,finished,events,wireBytes:bytes},()=>{ws!.close();process.disconnect?.()})
  }catch{fail()}
 })
 process.once('disconnect',()=>{ws?.close()})
}catch{fail()}
