// Small Windows ABBA before/after screen, not equivalent to a native DevTools
// panel. The browser-level process inventory is common to BOTH arms.
import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {setTimeout as delay} from 'node:timers/promises'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {fixture,target} from './browser.ts'
import {attach,bin} from './client.ts'
assert.equal(process.platform,'win32')
const ps=promisify(execFile)
async function accounting(chromeIds:number[],daemon?:number){
 const ids=[...new Set([...chromeIds,...(daemon?[daemon]:[])])]
 assert.ok(ids.length>0&&ids.length<80&&ids.every(n=>Number.isSafeInteger(n)&&n>0))
 const command='@(Get-Process -Id '+ids.join(',')+' -ErrorAction SilentlyContinue | Select-Object Id,WorkingSet64,PrivateMemorySize64,PeakWorkingSet64,CPU) | ConvertTo-Json -Compress'
 const {stdout}=await ps('powershell.exe',['-NoProfile','-NonInteractive','-Command',command],{windowsHide:true,timeout:10000})
 const data=JSON.parse(stdout);const rs=(Array.isArray(data)?data:[data]) as {Id:number,WorkingSet64:number,PrivateMemorySize64:number,PeakWorkingSet64:number,CPU:number}[]
 const browser=rs.filter(r=>chromeIds.includes(r.Id))
 const d=rs.find(r=>r.Id===daemon)
 return {chrome:{reportedProcessCount:chromeIds.length,observedProcessCount:browser.length,sumWorkingSetBytes:browser.reduce((n,r)=>n+r.WorkingSet64,0),sumPrivateBytes:browser.reduce((n,r)=>n+r.PrivateMemorySize64,0)},daemon:d?{workingSetBytes:d.WorkingSet64,privateBytes:d.PrivateMemorySize64,osPeakWorkingSetBytes:d.PeakWorkingSet64,cpuSeconds:d.CPU}:null}
}
const rows:unknown[]=[]
let version=''
for(const mode of ['control','observer','observer','control'] as const){
 let count=0;const lab=await fixture((q,r)=>{if(q.url?.startsWith('/job/')){count++;r.writeHead(200,{'Cache-Control':'no-store'}).end('ok');return}r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,">fixture')})
 try{
  version=lab.browser.version()
  const probe=await lab.browser.newBrowserCDPSession()
  const metric=async(daemon?:number)=>{const ids=(await probe.send('SystemInfo.getProcessInfo')).processInfo.map(p=>p.id);return accounting(ids,daemon)}
  // Do not confuse asynchronous Chrome startup with observer overhead. Wait for near-stable private commit at the same process count in all four arms.
  await delay(2200);let baseline=await metric();let stable=0;for(let n=0;n<12&&stable<2;n++){await delay(300);const next=await metric();stable=next.chrome.observedProcessCount===baseline.chrome.observedProcessCount&&Math.abs(next.chrome.sumPrivateBytes-baseline.chrome.sumPrivateBytes)<4*1048576?stable+1:0;baseline=next}assert.equal(stable,2,"Browser startup did not settle within the predeclared window");const a=mode==='observer'?attach(lab.port):null
  let detached=false
  try{
   if(a){a.cmd(['bind',(await target(lab.page)).targetId])}
   await delay(200);const idle=await metric(a?.pid)
   const run=a?String(a.cmd(['start','60']).run):null
   const armed=await metric(a?.pid)
   const job=()=>lab.page.evaluate(async()=>{for(let k=0;k<60;k++){await(await fetch('/job/'+k)).text();for(let j=0;j<16;j++)console.log({phase:k,step:j})}})
   await job();assert.equal(count,60)
   const loaded=await metric(a?.pid)
   if(a&&run){const end=a.cmd(['stop',run]);assert.equal(end.coverage.console,960);assert.equal(end.coverage.requests,60);assert.equal(end.cleanup,true)}
   await delay(200);const retained=await metric(a?.pid)
   if(a){a.cmd(['detach']);detached=true}
   await delay(200);const after=await metric()
   rows.push({mode,baseline,idle,armed,loaded,retained,after,workload:{http:60,objectLogs:960}})
  }finally{if(a&&!detached)a.cmd(['detach']);await probe.detach()}
 }finally{await lab.close()}
}
const bytes=readFileSync(bin);const file='output/resident-'+Date.now()+'.json';mkdirSync('output',{recursive:true});writeFileSync(file,JSON.stringify({utc:new Date().toISOString(),chrome:version,sha256:createHash('sha256').update(bytes).digest('hex'),bytes:bytes.length,rows,notes:['Warmup: 2.2 s minimum plus two consecutive changes below 4 MiB private commit and identical process count; two fresh browser profiles per arm, ABBA order; Chrome process inventory common to both conditions.','Working-set summation across Chrome processes double-counts shared pages. Private bytes are committed memory, not RSS.','Daemon OS peak is a process lifetime figure, not a sampled peak. Chrome snapshots not a peak. No JS heap or native DevTools comparison here.']},null,2)+'\n',{flag:'wx'});console.log(file,JSON.stringify(rows.map((r:any)=>({mode:r.mode,idleDaemon:r.idle.daemon,loadedDaemon:r.loaded.daemon,chromeWorkingSetChange:r.retained.chrome.sumWorkingSetBytes-r.baseline.chrome.sumWorkingSetBytes,chromePrivateChange:r.retained.chrome.sumPrivateBytes-r.baseline.chrome.sumPrivateBytes}))))
