// Short, matched interference experiment on actual headless Chromium.
// Four balanced within-profile arms; one fresh profile per block. No daily browser.
import assert from 'node:assert/strict'
import {execFile,fork,type ChildProcess} from 'node:child_process'
import {promisify} from 'node:util'
import {setTimeout as delay} from 'node:timers/promises'
import {once} from 'node:events'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {fixture,target} from './browser.ts'
import {attach,bin} from './client.ts'
assert.equal(process.platform,'win32')
const exec=promisify(execFile)
type Arm='off'|'attached'|'cdp-sink'|'traceglint'|'network-only'|'console-only'
type Load='ordinary'|'high'
const selective=process.env.TRACEGLINT_M20_SELECTIVE==='1'
const schedules:Arm[][]=selective?[
 ['off','network-only','traceglint','console-only'],
 ['network-only','console-only','off','traceglint'],
 ['console-only','traceglint','network-only','off'],
 ['traceglint','off','console-only','network-only']
]:[
 ['off','attached','traceglint','cdp-sink'],
 ['attached','cdp-sink','off','traceglint'],
 ['cdp-sink','traceglint','attached','off'],
 ['traceglint','off','cdp-sink','attached']
]
const profile=process.env.TRACEGLINT_M16_PACED==='1'?'paced':'burst'
const loads=profile==='paced'
 ?{ordinary:{frames:240,logs:1,requestsPerFrame:1,requestEvery:12},high:{frames:240,logs:20,requestsPerFrame:2,requestEvery:4}}
 :{ordinary:{frames:60,logs:4,requestsPerFrame:1,requestEvery:3},high:{frames:60,logs:80,requestsPerFrame:2,requestEvery:1}}
const html=`<!doctype html><meta charset=utf-8><link rel="icon" href="data:,"><canvas width=640 height=360></canvas><output>0</output><script>
const canvas=document.querySelector("canvas"),out=document.querySelector("output"),ctx=canvas.getContext("2d");
window.m16=async cfg=>{
 const intervals=[],work=[],latency=[],network=[];let previous=null,count=0,attempts=0,finished=0,logs=0;
 // Drawing and updates are deterministic functions of frame index, not elapsed time.
 const t0=performance.now();
 for(let f=0;f<cfg.frames;f++)await new Promise(resolve=>requestAnimationFrame(ts=>{
  const begin=performance.now();if(previous!==null)intervals.push(ts-previous);previous=ts;
  ctx.fillStyle="#10243b";ctx.fillRect(0,0,640,360);
  for(let j=0;j<120;j++){ctx.fillStyle=j%2?"#70aee8":"#e8b063";ctx.fillRect((j*29+f*3)%632,(j*17+f)%352,8,8)}
  out.textContent=String(++count);
  for(let j=0;j<cfg.logs;j++){console.log({phase:"synthetic",frame:f,index:j});logs++}
  if(f%cfg.requestEvery===0)for(let j=0;j<cfg.requestsPerFrame;j++){
   attempts++;const a=performance.now();network.push(fetch("/api/job",{cache:"no-store"}).then(async r=>{if(!r.ok||await r.text()!=="ok")throw Error("fixture response");latency.push(performance.now()-a);finished++}))
  }
  work.push(performance.now()-begin);resolve()
 }));
 const renderingMs=performance.now()-t0;await Promise.all(network);
 const pixel=ctx.getImageData(0,0,1,1).data;
 return {frames:count,logs,attempts,finished,totalMs:performance.now()-t0,renderingMs,intervals,work,latency,visible:out.textContent,pixel:[...pixel]}
};
</script>`
type Metric={cpuSeconds:number,workingSetBytes:number,privateBytes:number,peakWorkingSetBytes:number}
async function snapshot(ids:number[],observer?:number){
 const all=[...new Set([...ids,...(observer?[observer]:[])])]
 assert.ok(all.length>0&&all.length<80&&all.every(v=>Number.isSafeInteger(v)&&v>0))
 const command='@(Get-Process -Id '+all.join(',')+' -ErrorAction SilentlyContinue | Select-Object Id,CPU,WorkingSet64,PrivateMemorySize64,PeakWorkingSet64) | ConvertTo-Json -Compress'
 const {stdout}=await exec('powershell.exe',['-NoProfile','-NonInteractive','-Command',command],{timeout:8000,windowsHide:true})
 const raw=JSON.parse(stdout),rows=Array.isArray(raw)?raw:[raw]
 const map=new Map<number,Metric>(rows.map((v:any)=>[v.Id,{cpuSeconds:v.CPU,workingSetBytes:v.WorkingSet64,privateBytes:v.PrivateMemorySize64,peakWorkingSetBytes:v.PeakWorkingSet64}]))
 const sum=(a:Metric[])=>({cpuSeconds:a.reduce((s,x)=>s+x.cpuSeconds,0),workingSetBytes:a.reduce((s,x)=>s+x.workingSetBytes,0),privateBytes:a.reduce((s,x)=>s+x.privateBytes,0),peakWorkingSetBytes:a.reduce((s,x)=>s+x.peakWorkingSetBytes,0)})
 return {ids,observed:ids.filter(id=>map.has(id)),browser:sum(ids.flatMap(id=>map.has(id)?[map.get(id)!]:[])),observer:observer?map.get(observer)??null:null}
}
function metric(xs:number[]){
 const a=[...xs].sort((x,y)=>x-y);assert.ok(a.length>0&&a.every(Number.isFinite))
 const p=(v:number)=>a[Math.max(0,Math.ceil(a.length*v)-1)]
 return {count:a.length,p50:p(.5),p95:p(.95),p99:p(.99),max:a[a.length-1],mean:a.reduce((s,x)=>s+x,0)/a.length}
}
function next(child:ChildProcess,kind:string){
 return new Promise<any>((resolve,reject)=>{
  const t=setTimeout(()=>end(Error('sink '+kind+' timeout')),8000)
  const end=(e:Error|null,v?:any)=>{clearTimeout(t);child.off('message',message);child.off('exit',exit);child.off('error',error);e?reject(e):resolve(v)}
  const message=(v:any)=>v?.kind===kind?end(null,v):v?.kind==='error'?end(Error('sink rejected')):undefined
  const exit=()=>end(Error('sink exited before '+kind))
  const error=()=>end(Error('sink process error'))
  child.on('message',message);child.once('exit',exit);child.once('error',error)
 })
}
const rows:any[]=[],hash=createHash('sha256').update(readFileSync(bin)).digest('hex')
let chrome=''
for(let block=0;block<schedules.length;block++){
 let hits=0
 const lab=await fixture((q,r)=>{r.setHeader('Cache-Control','no-store');if(q.url==='/api/job'){hits++;r.writeHead(200,{'Content-Type':'text/plain'}).end('ok');return}r.writeHead(200,{'Content-Type':'text/html'}).end(html)},undefined,false,true)
 try{
  chrome=lab.browser.version()
  const probe=await lab.browser.newBrowserCDPSession()
  try{
   const sample=async(pid?:number)=>snapshot((await probe.send('SystemInfo.getProcessInfo')).processInfo.map(x=>x.id),pid)
   // Test ordinary/high in alternating order to balance both temperature and browser age.
   for(const load of (block%2===0?['ordinary','high']:['high','ordinary']) as Load[]){
    for(const arm of schedules[block]){
     await lab.page.reload()
     // Semi-warm JS, canvas and local HTTP, with no logs before arming.
     await lab.page.evaluate(async()=> (window as any).m16({frames:8,logs:0,requestsPerFrame:1,requestEvery:4}))
     await delay(200)
     const id=(await target(lab.page)).targetId,config=loads[load]
     let api:ReturnType<typeof attach>|undefined,child:ChildProcess|undefined,run:string|undefined,coverage:any=null,sealMs=0
     try{
      if(arm==='attached'||arm==='traceglint'||arm==='network-only'||arm==='console-only'){
       api=attach(lab.port);await api.asyncCmd(['bind',id])
       if(arm!=='attached')run=String((await api.asyncCmd(['start','30',...(arm==='network-only'?['--sources','network']:arm==='console-only'?['--sources','console']:[])])).run)
      }else if(arm==='cdp-sink'){
       child=fork('lab/m16-cdp-sink.ts',[String(lab.port),id],{env:{...process.env,TRACEGLINT_SESSION:undefined},stdio:['ignore','ignore','ignore','ipc'],windowsHide:true})
       await next(child,'ready')
      }
      const wallStart=performance.now(),before=await sample(api?.pid??child?.pid),baseline=hits
      const result=await lab.page.evaluate(c=>(window as any).m16(c),config)
      const expected=config.frames/config.requestEvery*config.requestsPerFrame
      assert.equal(result.frames,config.frames);assert.equal(result.visible,String(config.frames));assert.equal(result.logs,config.frames*config.logs)
      assert.equal(result.attempts,expected);assert.equal(result.finished,expected);assert.equal(hits-baseline,expected)
      let pixel=[16,36,59,255];for(let j=0;j<120;j++){const f=config.frames-1;if((j*29+f*3)%632===0&&(j*17+f)%352===0)pixel=j%2?[112,174,232,255]:[232,176,99,255]}
      assert.deepEqual(result.pixel,pixel)
      await delay(100)
      const after=await sample(api?.pid??child?.pid),wallMs=performance.now()-wallStart
      if(api&&run){
       const st=performance.now(),end=await api.asyncCmd(['stop',run], [0,5]);sealMs=performance.now()-st;run=undefined
       coverage={state:end.state,status:end.status,cleanup:end.cleanup,...end.coverage}
       assert.equal(end.state,'done');assert.equal(end.cleanup,true)
       if(arm==='console-only'){assert.equal(end.coverage.requests,null);assert.equal(end.coverage.sourceDrops.network,null)}
       else assert.equal(end.coverage.requests+end.coverage.sourceDrops.network,expected)
       if(arm==='network-only'){assert.equal(end.coverage.console,null);assert.equal(end.coverage.sourceDrops.console,null)}
       else assert.equal(end.coverage.console+end.coverage.sourceDrops.console,result.logs)
       if(load==='ordinary'||arm==='network-only'){assert.equal(end.status,'ok');assert.equal(end.coverage.dropped,0)}
       else{assert.ok(end.status==='partial'&&end.coverage.sourceDrops.console>0,'over-limit burst must report drops')}
      }else if(child){
       const started=performance.now(),sealed=next(child,'sealed');child.send({kind:'seal'});coverage=await sealed;sealMs=performance.now()-started
       assert.equal(coverage.requests,expected);assert.equal(coverage.finished,expected);assert.equal(coverage.logs,result.logs)
       if(child.exitCode===null)await Promise.race([once(child,'exit'),delay(4000)]);assert.equal(child.exitCode,0)
      }
      const stableIds=JSON.stringify([...before.observed].sort())===JSON.stringify([...after.observed].sort())&&before.ids.length===before.observed.length&&after.ids.length===after.observed.length
      const work={totalMs:result.totalMs,renderingMs:result.renderingMs,frameIntervals:metric(result.intervals),frameWork:metric(result.work),responseLatency:metric(result.latency),over25:result.intervals.filter((v:number)=>v>25).length,over50:result.intervals.filter((v:number)=>v>50).length,logs:result.logs,requests:expected,serverHits:hits-baseline,visible:result.visible,rawFrameIntervals:result.intervals,rawFrameWork:result.work,rawResponseLatency:result.latency}
      rows.push({block,load,arm,work,coverage,before,after,wallMs,sealMs,browserProcessSetStable:stableIds,browserCpuDelta:stableIds?after.browser.cpuSeconds-before.browser.cpuSeconds:null,observerCpuDelta:before.observer&&after.observer?after.observer.cpuSeconds-before.observer.cpuSeconds:null,browserPrivateDelta:stableIds?after.browser.privateBytes-before.browser.privateBytes:null})
      console.log(JSON.stringify({block,load,arm,ms:Math.round(work.totalMs),frameP95:Math.round(work.frameIntervals.p95*10)/10,slow:work.over25,requestP95:Math.round(work.responseLatency.p95*10)/10,browserCPU:rows.at(-1).browserCpuDelta,observerCPU:rows.at(-1).observerCpuDelta,drops:coverage?.dropped??0}))
     }finally{
      if(api){if(run)await api.asyncCmd(['cancel',run],[0,5]).catch(()=>{});await api.asyncCmd(['detach'])}
      if(child&&child.exitCode===null){child.kill();await Promise.race([once(child,'exit'),delay(2000)])}
     }
     await delay(250)
    }
   }
  }finally{await probe.detach()}
 }finally{await lab.close()}
}
const median=(values:number[])=>{const a=[...values].sort((x,y)=>x-y),n=a.length;return n%2?a[(n-1)/2]:(a[n/2-1]+a[n/2])/2}
const paired=(load:Load,arm:Arm,field:(r:any)=>number|null)=>{
 const diffs=rows.filter(r=>r.load===load&&r.arm===arm).map(r=>{const a=field(r),b=field(rows.find(x=>x.block===r.block&&x.load===load&&x.arm==='off'));return a===null||b===null?null:a-b}).filter((v):v is number=>v!==null)
 return {n:diffs.length,median:diffs.length?median(diffs):null,min:diffs.length?Math.min(...diffs):null,max:diffs.length?Math.max(...diffs):null}
}
const summary=(['ordinary','high'] as Load[]).flatMap(load=>(selective?(['off','traceglint','network-only','console-only'] as Arm[]):(['off','attached','cdp-sink','traceglint'] as Arm[])).map(arm=>{
 const a=rows.filter(r=>r.load===load&&r.arm===arm),med=(f:(r:any)=>number)=>median(a.map(f))
 return {load,arm,n:a.length,pageMs:med(r=>r.work.totalMs),frameP95:med(r=>r.work.frameIntervals.p95),frameWorkP95:med(r=>r.work.frameWork.p95),responseP95:med(r=>r.work.responseLatency.p95),over25:med(r=>r.work.over25),over50:med(r=>r.work.over50),pairedPageDelta:paired(load,arm,r=>r.work.totalMs),pairedFrameP95Delta:paired(load,arm,r=>r.work.frameIntervals.p95),pairedRequestP95Delta:paired(load,arm,r=>r.work.responseLatency.p95),pairedBrowserCpuDelta:paired(load,arm,r=>r.browserCpuDelta),observerCpu:a[0].observerCpuDelta===null?null:med(r=>r.observerCpuDelta),observerWS:a[0].after.observer===null?null:med(r=>r.after.observer.workingSetBytes),observerPrivate:a[0].after.observer===null?null:med(r=>r.after.observer.privateBytes),browserPrivateDelta:paired(load,arm,r=>r.browserPrivateDelta)}
}))
const file=(selective?'output/m20-interference-':'output/m16-interference-')+Date.now()+'.json';mkdirSync('output',{recursive:true});writeFileSync(file,JSON.stringify({utc:new Date().toISOString(),chrome,sha256:hash,bytes:readFileSync(bin).length,profile,selective,schedules,loads,rows,summary,limitations:['Four balanced arm positions, four fresh profiles; paired within block; alternating ordinary/high order. Page workload is fixed frame count, not fixed elapsed throughput.',selective?'All arms use the same Playwright and measurement connection. The selective arms open Page and only one of Network/Runtime in TraceGlint; unselected events are not recorded, and no conclusions are drawn from missing sources.':'All arms use Playwright and a common measurement CDP connection. The sink independently opens Page/Network/Runtime domains on a separate Node child; it parses messages and counts events. CDP browser work cannot be separated perfectly from transport/client scheduling.','Actual page timings exclude arm/seal and OS sampling; CPU counters include sample window and 100ms settle; browser process-set discontinuities are unknown. Working-set sums double-count shared pages. No native DevTools comparison, rendering on headless test only.','High load is short and exceeds 4096 console rows when console is enabled; loss must be explicit. No long-duration/continuous overhead guarantee, battery or thermal estimate.']},null,2)+'\n',{flag:'wx'});console.log(file,JSON.stringify(summary))
