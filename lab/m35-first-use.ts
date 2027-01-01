// Fresh standalone executable, no Rust/Node on the child PATH. The demo is
// the actual documented entry, not a lab's Playwright action recipe.
import assert from 'node:assert/strict'
import {copyFileSync,mkdtempSync,realpathSync,readFileSync,writeFileSync,readdirSync,existsSync,mkdirSync,rmSync} from 'node:fs'
import {join,dirname,basename} from 'node:path'
import {tmpdir} from 'node:os'
import {spawn,spawnSync,execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {once} from 'node:events'
import {setTimeout as wait} from 'node:timers/promises'
import {createHash} from 'node:crypto'
import {bin} from './client.ts'
const out=realpathSync.native('output'),dir=mkdtempSync(join(out,'fresh TraceGlint demo ')),exe=join(dir,'traceglint.exe'),temp=realpathSync.native(tmpdir())
const profiles=()=>readdirSync(temp).filter(x=>/^traceglint-profile-[a-f0-9]{32}$/.test(x)).sort()
const sha=createHash('sha256').update(readFileSync(bin)).digest('hex'),baseline=profiles()
const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!['path','traceglint_session'].includes(k.toLowerCase())))
const childEnv={...env,Path:join(process.env.SystemRoot??'C:\\Windows','System32')+';'+(process.env.SystemRoot??'C:\\Windows'),TRACEGLINT_SESSION:'DEMO_IGNORE_PRIVATE_CANARY'}
const ps=promisify(execFile)
const quote=(x:string)=>"'"+x.replaceAll("'","''")+"'"
async function ownExeCount(){
 const {stdout}=await ps('powershell.exe',['-NoProfile','-NonInteractive','-Command','@(Get-Process -Name traceglint -ErrorAction SilentlyContinue | Where-Object Path -eq '+quote(exe)+').Count'],{windowsHide:true,timeout:6000})
 return Number(stdout.trim())
}
async function ownChromeCount(profile:string){
 assert.match(profile,/^traceglint-profile-[0-9a-f]{32}$/)
 const filter="Name='chrome.exe' AND CommandLine LIKE '%"+profile+"%'"
 const {stdout}=await ps('powershell.exe',['-NoProfile','-NonInteractive','-Command','@(Get-CimInstance Win32_Process -Filter '+quote(filter)+').Count'],{windowsHide:true,timeout:6000})
 return Number(stdout.trim())
}
function run(args:string[]){
 const start=performance.now(),r=spawnSync(exe,args,{cwd:dir,env:childEnv,encoding:'utf8',timeout:30000,windowsHide:true})
 assert.ok(!r.error);assert.equal(r.status,0,r.stdout+r.stderr);assert.ok(!r.stdout.includes('DEMO_IGNORE_PRIVATE_CANARY'));assert.ok(!r.stderr.includes('DEMO_IGNORE_PRIVATE_CANARY'))
 return {result:JSON.parse(r.stdout),elapsedMs:performance.now()-start}
}
let report:any,child:ReturnType<typeof spawn>|undefined
try{
 copyFileSync(bin,exe);mkdirSync(join(dir,'examples'));copyFileSync('examples/mini-timeline.json',join(dir,'examples','mini-timeline.json'))
 const doctor=run(['doctor']);assert.equal(doctor.result.binary.sha256,sha);assert.equal(doctor.result.chrome.systemExecutableFound,true);assert.equal(doctor.result.sessionInspected,false)
 assert.deepEqual(profiles(),baseline,'doctor should not create a profile')
 const offline=run(['trace-window','examples/mini-timeline.json','1','7','1000','1100']);assert.equal(offline.result.observedInstrumentedWallUnionUs,80)
 // Force failure in only this child's temporary directory (a regular file).
 // No system Chrome/profile/permissions change. The guard must fail honestly.
 const blocked=join(dir,'temp-is-a-file.txt');writeFileSync(blocked,'not a directory',{flag:'wx'})
 const badEnv=Object.fromEntries(Object.entries(childEnv).filter(([k])=>!['temp','tmp'].includes(k.toLowerCase())))
 const failure=spawnSync(exe,['demo'],{cwd:dir,env:{...badEnv,TEMP:blocked,TMP:blocked},encoding:'utf8',timeout:30000,windowsHide:true})
 assert.ok(!failure.error);assert.equal(failure.status,2,failure.stdout+failure.stderr)
 const refused=JSON.parse(failure.stdout);assert.equal(refused.status,'error');assert.equal(refused.error.code,'BROWSER_STARTUP');assert.match(refused.error.next,/Chromium.*temporary/i)
 assert.equal(await ownExeCount(),0);assert.deepEqual(profiles(),baseline)
 const demo=run(['demo']);const r=demo.result
 assert.equal(r.result.before.observed.httpStatus,409);assert.equal(r.result.before.independentApp.storedRecords,0);assert.equal(r.result.after.observed.httpStatus,204)
 assert.deepEqual(r.result.independentReload,{documentLoads:2,storedRecords:1,visibleState:'Saved'})
 assert.deepEqual(r.cleanup,{fixtureStopped:true,privateBrowserClosed:true,temporaryProfileRemoved:true})
 assert.equal(await ownExeCount(),0);assert.deepEqual(profiles(),baseline)
 // Kill the actual user-entry demo as soon as its new unique temp profile exists.
 // Other Chrome profiles and all other processes remain untouched.
 child=spawn(exe,['demo'],{cwd:dir,env:childEnv,stdio:'ignore',windowsHide:true})
 const ended=once(child,'exit');let owned:string|undefined
 const until=Date.now()+10000
 while(Date.now()<until&&child.exitCode===null&&child.signalCode===null){
   const diff=profiles().filter(x=>!baseline.includes(x));assert.ok(diff.length<=1)
   if(diff.length===1){owned=diff[0];break}
   await wait(15)
 }
 assert.ok(owned&&child.pid,'actual demo did not start a private profile before exit')
 const ownedPath=join(temp,owned);assert.equal(dirname(realpathSync.native(ownedPath)),temp)
 assert.equal(child.kill('SIGKILL'),true);const [exit,signal]=await ended;assert.ok(exit!==0||signal!==null)
 const deadline=Date.now()+15000
 while(Date.now()<deadline&&existsSync(ownedPath))await wait(50)
 assert.equal(existsSync(ownedPath),false,'guardian left a private profile after abrupt parent death')
 let exeCount=await ownExeCount(),chromeCount=await ownChromeCount(owned)
 for(let i=0;(exeCount||chromeCount)&&i<20;i++){await wait(100);exeCount=await ownExeCount();chromeCount=await ownChromeCount(owned)}
 assert.equal(exeCount,0,'owned demo process remains');assert.equal(chromeCount,0,'owned private Chrome process remains')
 assert.deepEqual(profiles(),baseline)
 report={utc:new Date().toISOString(),sha256:sha,bytes:readFileSync(exe).length,doctor:doctor.result,offlineTutorial:{wallUnionUs:offline.result.observedInstrumentedWallUnionUs},demo:r,doctorMs:doctor.elapsedMs,demoMs:demo.elapsedMs,cleanChildPathNoNodeOrRust:true,ignoredSessionCanary:true,startupFailure:{exitCode:failure.status,code:refused.error.code,noOwnedProcess:true,profileInventoryUnchanged:true},forceKilledActualDemo:true,ownedBrowserSurvives:false,ownedProfileSurvives:false,ownedDemoProcesses:exeCount,profileInventoryUnchanged:true,limitations:'Existing Windows VM/laptop system Chrome and CRT, system-only child PATH; not clean OS install or other platforms.'}
}finally{
 if(child?.exitCode===null&&child.signalCode===null){child.kill('SIGKILL');await once(child,'exit').catch(()=>{})}
 if(existsSync(dir)&&await ownExeCount()===0){const d=realpathSync.native(dir);assert.equal(dirname(d),out);assert.ok(basename(d).startsWith('fresh TraceGlint demo '));rmSync(d,{recursive:true,force:false,maxRetries:3,retryDelay:100})}
}
assert.equal(existsSync(dir),false);report.temporaryCopyRemoved=true
const receipt='output/m35-first-use-'+Date.now()+'.json';writeFileSync(receipt,JSON.stringify(report,null,2)+'\n',{flag:'wx'});console.log(receipt,'doctor, offline tutorial, real demo from isolated path, abrupt demo cleanup')
