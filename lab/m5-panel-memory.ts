// Matched single-page Chrome process totals, Windows x64. Native DevTools must
// display BOTH synthetic sentinels or its arm is not a comparison at all.
import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {setTimeout as delay} from 'node:timers/promises'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {fixture,target} from './browser.ts'
import {attach,bin} from './client.ts'
import {panel} from './m5-native.ts'
const ps=promisify(execFile),sha=createHash('sha256').update(readFileSync(bin)).digest('hex'),rows=[] as any[],order=['baseline','tool','native','native','tool','baseline'] as const
for (const mode of order){let hits=0
 const lab=await fixture((q,r)=>{r.setHeader('Cache-Control','no-store');if(q.url?.startsWith('/op/')||q.url==='/m5-known-endpoint'){hits++;r.writeHead(200).end('ok');return}r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><output>ready</output>')},undefined,mode==='native',true)
 try{const b=await lab.browser.newBrowserCDPSession(),native=mode==='native'?await panel(lab.browser):null,a=mode==='tool'?attach(lab.port):null;let finished=false
 try{if(a)await a.asyncCmd(['bind',(await target(lab.page)).targetId]);if(native)await native.select('network')
 const metrics=async()=>{const ids=(await b.send('SystemInfo.getProcessInfo')).processInfo.map(v=>v.id);assert.ok(ids.length>=2&&ids.length<100&&ids.every(v=>Number.isInteger(v)&&v>0))
 const list=[...ids,...a?[a.pid]:[]];const cmd='@(Get-Process -Id '+list.join(',')+' -ErrorAction SilentlyContinue | Select-Object Id,WorkingSet64,PrivateMemorySize64,PeakWorkingSet64) | ConvertTo-Json -Compress'
 const r=await ps('powershell.exe',['-NoProfile','-NonInteractive','-Command',cmd],{windowsHide:true,timeout:8000});const parsed=JSON.parse(r.stdout),rs=(Array.isArray(parsed)?parsed:[parsed]) as any[],chr=rs.filter(v=>ids.includes(v.Id)),d=rs.find(v=>v.Id===a?.pid)
 assert.ok(chr.length>=2);return {chromeCount:chr.length,workingSet:chr.reduce((n,v)=>n+v.WorkingSet64,0),privateBytes:chr.reduce((n,v)=>n+v.PrivateMemorySize64,0),toolWorkingSet:d?.WorkingSet64??0,toolPrivate:d?.PrivateMemorySize64??0,toolOSPeakWorkingSet:d?.PeakWorkingSet64??0}}
 let stable=0;await delay(1300);let idle=await metrics();for(let i=0;i<18&&stable<2;i++){await delay(350);const next=await metrics();stable=next.chromeCount===idle.chromeCount&&Math.abs(next.privateBytes-idle.privateBytes)<5*1048576?stable+1:0;idle=next}assert.ok(stable>=2,mode+' browser did not settle')
 const id=a?String((await a.asyncCmd(['start','80'])).run):null
 const armed=await metrics();await lab.page.evaluate(async()=>{await(await fetch('/m5-known-endpoint')).text();console.log('m5-bounded-demo')})
 let nativeProof=null
 if(native){const network=await native.visibleText('m5-known-endpoint');await native.select('console');const consoleSeen=await native.visibleText('m5-bounded-demo');assert.ok(network&&consoleSeen,JSON.stringify({network,consoleSeen}));nativeProof={nativeVisibleNetworkSentinel:network,nativeVisibleConsoleSentinel:consoleSeen,when:'first events of same trial before list virtualization'};await native.select('network')}
 await lab.page.evaluate(async()=>{for(let j=0;j<60;j++){if(j>0)await(await fetch('/op/'+j)).text();for(let i=0;i<16;i++)console.log({j,i})}document.querySelector('output')!.textContent='60 complete'})
 assert.equal(hits,60);assert.equal(await lab.page.locator('output').textContent(),'60 complete')
 await delay(250);const observed=await metrics();let proof:any=null
 if(a&&id){const end=await a.asyncCmd(['stop',id]);assert.equal(end.coverage.requests,60);assert.equal(end.coverage.console,961);assert.equal((await a.asyncCmd(['query',id,'network.requests | where path == "/m5-known-endpoint" | count'])).rows[0].count,1);proof={requests:end.coverage.requests,console:end.coverage.console}}
 if(native)proof=nativeProof
 await delay(250);const retained=await metrics();rows.push({mode,chrome:lab.browser.version(),idle,armed,observed,retained,proof,workload:{requests:60,consoleEvents:961,postcondition:'60 complete'}});console.log(mode,'finished')
 if(a){await a.asyncCmd(['detach']);finished=true}
 }finally{if(a&&!finished)await a.asyncCmd(['detach']);if(native)await native.close();await b.detach()}
 }finally{await lab.close()}
}
const f='output/m5-panel-memory-'+Date.now()+'.json';writeFileSync(f,JSON.stringify({utc:new Date().toISOString(),sha256:sha,version:'same installed stock Chromium frontend; single owned page, sandbox enabled, WebSocket origin rules not changed',design:'BCNN CB counterbalanced, two per arm, unblinded; startup/allocator/noise, summed working sets can double-count shared pages; not GUI/controller/retention parity',rows},null,2)+'\n',{flag:'wx'});console.log(f,rows.map(r=>[r.mode,Math.round((r.observed.privateBytes+r.observed.toolPrivate)/1048576),Math.round((r.observed.workingSet+r.observed.toolWorkingSet)/1048576)]))
