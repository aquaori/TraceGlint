import {createServer} from 'node:http'
import {once} from 'node:events'
import type {AddressInfo} from 'node:net'
import {promisify} from 'node:util'
import {execFile} from 'node:child_process'
import {resolve} from 'node:path'
import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {bin} from './client.ts'
export async function recordedTrace(slow=true){
 let truth:any=null
 const server=createServer((req,res)=>{
  if(req.url==='/worker.js'){res.writeHead(200,{'Content-Type':'text/javascript'});res.end('function workerHot(ms){const s=performance.now();while(performance.now()-s<ms){}return performance.now()-s}onmessage=e=>{performance.mark("tg.worker.start");const actual=workerHot(e.data);performance.mark("tg.worker.end");postMessage(actual)}');return}
  if(req.url==='/evidence'&&req.method==='POST'){let s='';req.on('data',b=>{if(s.length<8192)s+=b});req.on('end',()=>{truth=JSON.parse(s);res.writeHead(204).end()});return}
  res.writeHead(200,{'Content-Type':'text/html'});res.end('<link rel="icon" href="data:,"><canvas width="128" height="128"></canvas><script>const g=document.querySelector("canvas").getContext("2d");function mainHot(ms){const t=performance.now();while(performance.now()-t<ms){}return performance.now()-t}const worker=new Worker("/worker.js");const p=new Promise(r=>worker.onmessage=e=>r(e.data));const frames=[];let main=0;function frame(t){performance.mark("tg.frame");frames.push(t);g.fillStyle=frames.length%2?"red":"blue";g.fillRect(0,0,128,128);if(frames.length===1){performance.mark("tg.window.start");worker.postMessage(170)}if(frames.length===6){performance.mark("tg.busy.start");main=mainHot('+String(slow?90:4)+');performance.mark("tg.busy.end")}if(frames.length<15){requestAnimationFrame(frame)}else{performance.mark("tg.window.end");p.then(workerMs=>fetch("/evidence",{method:"POST",body:JSON.stringify({mainMs:main,workerMs,gaps:frames.slice(1).map((v,i)=>v-frames[i])})}))}}setTimeout(()=>requestAnimationFrame(frame),100)</script>')
 })
 server.listen(0,'127.0.0.1');await once(server,'listening');const origin='http://127.0.0.1:'+(server.address() as AddressInfo).port
 const stamp=Date.now(),file=resolve('output/m4-'+(slow?'slow':'control')+'-'+stamp+'.trace.json');let report:any
 try{
  const r=await promisify(execFile)(bin,['trace-record',origin+'/drag','2',file,'--local-raw'],{timeout:30000,windowsHide:true,maxBuffer:8192});report=JSON.parse(r.stdout)
  assert.equal(report.status,'ok');assert.equal(report.sandboxDisabled,false);assert.ok(truth?.workerMs>=160&&truth?.mainMs>=(slow?80:3))
  const bytes=readFileSync(file);assert.equal(bytes.length,report.bytes)
  const trace=JSON.parse(bytes.toString('utf8'));assert.ok(trace.traceEvents?.length>50)
  const digest=createHash('sha256').update(bytes).digest('hex')
  return {file,digest,trace,report,truth,slow}
 }finally{server.closeAllConnections();server.close()}
}
if(process.argv.includes('--smoke')){
 const {file,digest,trace,report,truth}=await recordedTrace()
 const names=[...new Set(trace.traceEvents.map((e:any)=>e.name))].filter(x=>typeof x==='string'&&/Frame|Profile|Task|^tg\.|TracingStartedInBrowser/.test(x)).slice(0,100)
 const sample=(name:string)=>{const x=trace.traceEvents.find((x:any)=>x.name===name);return x?{ph:x.ph,args:Object.keys(x.args??{}),data:Object.keys(x.args?.data??{}),cpu:Object.keys(x.args?.data?.cpuProfile??{})}:null}
 const doc={file,digest,report,truth,names,series:['Profile','ProfileChunk','DrawFrame','BeginFrame','FramePresented','TracingStartedInBrowser'].map(n=>[n,sample(n)])}
 writeFileSync(file.replace('.trace.json','.oracle.json'),JSON.stringify(doc,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(doc))
}
