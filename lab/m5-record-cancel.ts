// Windows-owned child only. Keep test environment isolated and identify the recording
// browser by BOTH its ancestry and the newly generated exact UUID temp profile.
import assert from 'node:assert/strict'
import {spawn,execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {createHash} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import {tmpdir} from 'node:os'
import {dirname,resolve,basename} from 'node:path'
import {mkdtempSync,readFileSync,writeFileSync,existsSync,realpathSync,readdirSync,rmSync} from 'node:fs'
import type {AddressInfo} from 'node:net'
import {chromium} from 'playwright-core'
import {bin} from './client.ts'
const ps=promisify(execFile),dir=resolve(mkdtempSync('output/m5-cancel-')),file=resolve(dir,'unfinished.trace.json'),base=realpathSync(tmpdir())
const own=(p:string)=>{assert.equal(dirname(realpathSync(p)).toLowerCase(),base.toLowerCase());assert.match(basename(p),/^traceglint-profile-[0-9a-f]{32}$/)}
let ready=false;const server=createServer((q,r)=>{ready=true;r.writeHead(200,{'Content-Type':'text/html','Content-Security-Policy':"default-src 'none'"}).end('<p>owned cancellation fixture</p>')});server.listen(0,'127.0.0.1');await once(server,'listening');const url='http://127.0.0.1:'+(server.address() as AddressInfo).port+'/cancel'
const p=spawn(bin,['trace-record',url,'10',file,'--local-raw'],{stdio:['ignore','ignore','ignore'],windowsHide:true});let prof='',pid=0
const child=async(n:number)=>{assert.ok(Number.isInteger(n)&&n>0);const {stdout}=await ps('powershell.exe',['-NoProfile','-NonInteractive','-Command',`@(Get-CimInstance Win32_Process -Filter 'ParentProcessId = ${n}' | Select-Object ProcessId,Name,CommandLine) | ConvertTo-Json -Compress`],{windowsHide:true,timeout:8000});if(!stdout.trim())return [];const o=JSON.parse(stdout);return Array.isArray(o)?o:[o]}
try{for(let i=0;i<150&&!ready;i++)await delay(40);assert.ok(ready);assert.ok(p.pid)
 let recordingToolProcesses:null|unknown[]=null;let cs=await child(p.pid!);const g=cs.find(x=>String(x.Name).toLowerCase()==='traceglint.exe'&&String(x.CommandLine).includes('__profile_guard'));if(g){const helper=Number(g.ProcessId);assert.ok(Number.isSafeInteger(helper)&&helper>0);const list=[p.pid!,helper];const stats=await ps('powershell.exe',['-NoProfile','-NonInteractive','-Command','@(Get-Process -Id '+list.join(',')+' | Select-Object Id,WorkingSet64,PrivateMemorySize64,PeakWorkingSet64) | ConvertTo-Json -Compress'],{windowsHide:true,timeout:6500});recordingToolProcesses=JSON.parse(stats.stdout).map((x:any)=>({ownedRole:Number(x.Id)===helper?'recording-only-guardian':'requesting-CLI',workingSetBytes:x.WorkingSet64,privateBytes:x.PrivateMemorySize64,osPeakWorkingSetBytesSoFar:x.PeakWorkingSet64}));cs=await child(helper);}const chrome=cs.find(c=>String(c.Name).toLowerCase()==='chrome.exe'&&String(c.CommandLine).includes('traceglint-profile-'));assert.ok(chrome);pid=Number(chrome.ProcessId)
 const name=String(chrome.CommandLine).match(/traceglint-profile-[a-f0-9]{32}/)?.[0];assert.ok(name);prof=resolve(base,name!);own(prof);assert.ok(existsSync(resolve(prof,'DevToolsActivePort')))
 const ended=once(p,'exit');p.kill('SIGKILL');await ended;
 const alive=()=>{try{process.kill(pid,0);return true}catch{return false}};for(let i=0;i<60&&(alive()||existsSync(prof));i++)await delay(75)
 const browserSurvives=alive(),profileSurvives=existsSync(prof),leftovers=readdirSync(dir);assert.ok(!existsSync(file),'partial final-name publication')
 const result={utc:new Date().toISOString(),sha256:createHash('sha256').update(readFileSync(bin)).digest('hex'),forceTerminatedOwnCli:true,recordingToolProcesses,recordingBrowserSurvives:browserSurvives,ownedProfileSurvives:profileSurvives,destinationPublished:existsSync(file),partialSpoolCount:leftovers.filter(x=>/^\.tg-[a-f0-9]{32}\.partial$/.test(x)).length}
 const evidence='output/m5-record-cancel-'+Date.now()+'.json';writeFileSync(evidence,JSON.stringify(result,null,2)+'\n',{flag:'wx'});console.log(evidence,result)
 if(browserSurvives&&profileSurvives){own(prof);const port=Number(readFileSync(resolve(prof,'DevToolsActivePort'),'utf8').split('\n')[0]);const br=await chromium.connectOverCDP('http://127.0.0.1:'+port);const s=await br.newBrowserCDPSession();const info=await s.send('SystemInfo.getProcessInfo');assert.ok(info.processInfo.some(v=>v.type==='browser'&&v.id===pid));await s.send('Browser.close').catch(()=>{});await br.close().catch(()=>{});for(let i=0;i<60&&alive();i++)await delay(75);assert.ok(!alive(),'own recorder not cleaned')}
 if(existsSync(prof)&&!alive()){own(prof);rmSync(prof,{recursive:true,force:false,maxRetries:4,retryDelay:100})}
 assert.ok(!browserSurvives&&!profileSurvives,'abrupt CLI exit left its private recording browser or profile behind')
}finally{if(p.exitCode===null&&p.signalCode===null)p.kill();server.closeAllConnections();server.close()}