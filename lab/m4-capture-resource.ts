// Compare matched own empty-profile page + fixture allocations + explicit GC.
// Only the real heap-snapshot operation differs. The prestarted monitor samples
// exactly the fixture's known Chrome PIDs and our own resident daemon PID.
import {spawn} from 'node:child_process'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve,basename} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {fixture,target} from './browser.ts'
import {oracle} from './m3-oracle.ts'
import {attach,bin} from './client.ts'
const rows:any[]=[]
async function sampler(ids:number[],daemon:number){
 assert.ok(ids.length<80&&ids.length>0&&[...ids,daemon].every(x=>Number.isSafeInteger(x)&&x>0))
 const code=`$ErrorActionPreference='Stop';$ids=@(${ids.join(',')});$d=${daemon};$w=[Diagnostics.Stopwatch]::StartNew();Write-Output 'READY';for($i=0;$i -lt 48;$i++){ $ps=@(Get-Process -Id $ids -ErrorAction SilentlyContinue);$b=0L;$c=0L;foreach($p in $ps){$b+=$p.WorkingSet64;$c+=$p.PrivateMemorySize64};$r=Get-Process -Id $d;$line=@($w.ElapsedMilliseconds,$ps.Count,$b,$c,$r.WorkingSet64,$r.PrivateMemorySize64);Write-Output ($line -join ',');[Threading.Thread]::Sleep(20)}`
 const proc=spawn('powershell.exe',['-NoProfile','-NonInteractive','-Command',code],{stdio:['ignore','pipe','pipe'],windowsHide:true})
 let data='',err='',go:()=>void=()=>{};const ready=new Promise<void>(r=>go=r)
 proc.stdout.setEncoding('utf8').on('data',s=>{data+=s;if(data.includes('READY'))go()});proc.stderr.setEncoding('utf8').on('data',s=>err+=s)
 const done=new Promise<number[][]>((res,rej)=>{proc.on('error',rej).on('close',c=>{if(c!==0)return rej(Error(err));res(data.trim().split(/\r?\n/).filter(l=>l!=='READY').map(l=>l.split(',').map(Number)))})});done.catch(()=>{})
 await Promise.race([ready,done.then(()=>{throw Error('monitor quit before ready')})]);return doneWrap(done)
}
function doneWrap(done:Promise<number[][]>){return {done}}
for(const mode of ['control','capture','capture','control']){
 const lab=await fixture((_q,r)=>r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><script>class ResourceRow{constructor(i){this.a=Array(24).fill(i)}}window.fill=()=>window.rows=Array.from({length:3500},(_,i)=>new ResourceRow(i))</script>'));const a=attach(lab.port),b=await lab.browser.newBrowserCDPSession()
 try{
  await a.asyncCmd(['bind',(await target(lab.page)).targetId]);const l=await a.asyncCmd(['sandbox-open',lab.origin+'/','90']),o=await oracle(b,l.target);assert.equal(await o.run('window.fill().length'),3500);await o.send('HeapProfiler.enable');await o.send('HeapProfiler.collectGarbage');await delay(800)
  const ids=(await b.send('SystemInfo.getProcessInfo')).processInfo.map(p=>p.id);const mon=await sampler(ids,a.pid);await delay(150)
  const start=performance.now();let bytes=0
  if(mode==='capture'){const file=resolve('output/m4-resource-'+Date.now()+'.heapsnapshot');const s=await a.asyncCmd(['heap-record',l.lease,file,'--local-raw','--gc']);bytes=s.bytes}else await o.send('HeapProfiler.collectGarbage')
  const elapsed=performance.now()-start;const samples=await mon.done
  assert.ok(samples.length===48&&samples.every(s=>s.length===6&&s.every(Number.isFinite))&&samples.every(s=>s[1]===ids.length))
  const base=samples[0],last=samples.at(-1)!,max=(i:number)=>Math.max(...samples.map(s=>s[i]))
  rows.push({mode,elapsedMs:elapsed,rawBytes:bytes,sampleWindowMs:last[0],browserPidCount:ids.length,samples:samples.length,chromeSum:{startWs:base[2],peakWs:max(2),endWs:last[2],startPrivate:base[3],peakPrivate:max(3),endPrivate:last[3]},daemon:{startWs:base[4],peakWs:max(4),endWs:last[4],startPrivate:base[5],peakPrivate:max(5),endPrivate:last[5]}})
  await o.close();await a.asyncCmd(['sandbox',l.lease,'close'])
 }finally{await b.detach();await a.asyncCmd(['detach']);await lab.close()}
}
const exe=readFileSync(bin),file='output/m4-capture-resource-'+Date.now()+'.json';writeFileSync(file,JSON.stringify({utc:new Date().toISOString(),sha256:createHash('sha256').update(exe).digest('hex'),bytes:exe.length,rows,scope:'ABBA, two runs per condition. All arms same fresh profile, resident, 3500-object page and explicit GC; capture additionally records raw heap. Sampled Windows process sums, including shared WS; not JS heap size, a peak upper bound, or native DevTools comparison.'},null,2)+'\n',{flag:'wx'});console.log(basename(file),rows.map(r=>[r.mode,r.rawBytes,r.chromeSum.peakWs-r.chromeSum.startWs,r.daemon.peakWs]))
