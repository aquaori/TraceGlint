// Actual foreground launcher, independently driven real Chromium and a
// disposable HTTP app. Private ready/session data never enters the receipt.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {createConnection,type AddressInfo} from 'node:net'
import {createHash,randomUUID} from 'node:crypto'
import {copyFileSync,existsSync,mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync,writeFileSync} from 'node:fs'
import {basename,dirname,join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawn,execFile,spawnSync,type ChildProcess} from 'node:child_process'
import {promisify} from 'node:util'
import {once} from 'node:events'
import {createInterface} from 'node:readline'
import {setTimeout as delay} from 'node:timers/promises'
import {chromium,type Browser} from 'playwright-core'
import {bin} from './client.ts'
import {target} from './browser.ts'
import {openInvestigation} from '../sdk/evidence.mjs'

const hash=createHash('sha256').update(readFileSync(bin)).digest('hex')
const out=realpathSync.native('output'),dir=mkdtempSync(join(out,'m39-launch ')),exe=join(dir,'traceglint.exe')
const base=realpathSync.native(tmpdir()),profiles=()=>readdirSync(base).filter(x=>/^traceglint-profile-[a-f0-9]{32}$/.test(x)).sort(),baseline=profiles()
copyFileSync(bin,exe)
const exec=promisify(execFile)
const parentEnv=Object.fromEntries(Object.entries(process.env).filter(([k])=>!['path','traceglint_session'].includes(k.toLowerCase())))
const env={...parentEnv,Path:join(process.env.SystemRoot??'C:\\Windows','System32')+';'+(process.env.SystemRoot??'C:\\Windows'),TRACEGLINT_SESSION:'PRIVATE_IGNORE_SESSION_CANARY'}
const children=new Set<ChildProcess>(),clients=new Set<Browser>()
let status=409,writes=0,stored=0,loads=0,decoys=0
const other=createServer((q,r)=>r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,">other local origin'))
other.listen(0,'127.0.0.1');await once(other,'listening')
const otherOrigin='http://127.0.0.1:'+(other.address() as AddressInfo).port
const app=createServer((q,r)=>{
 r.setHeader('Cache-Control','no-store')
 if(q.url==='/redirect'){r.writeHead(302,{Location:otherOrigin+'/'}).end();return}
 if(q.url==='/same'){r.writeHead(302,{Location:'/app'}).end();return}
 if(q.url==='/save'&&q.method==='POST'){writes++;if(status===204)stored++;r.writeHead(status).end();return}
 if(q.url==='/decoy-work'){decoys++;r.writeHead(503).end();return}
 loads++;r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><button>Save</button><output>'+stored+'</output><script>document.querySelector("button").onclick=async()=>{const r=await fetch("/save",{method:"POST"});await r.text();if(r.status===409)console.error("independent rejection");document.querySelector("output").textContent=r.status===204?"Saved":"Rejected"}</script>')
})
app.listen(0,'127.0.0.1');await once(app,'listening')
const appOrigin='http://127.0.0.1:'+(app.address() as AddressInfo).port
const quote=(x:string)=>"'"+x.replaceAll("'","''")+"'"
async function ownedExeCount(){const {stdout}=await exec('powershell.exe',['-NoProfile','-NonInteractive','-Command','@(Get-Process -Name traceglint -ErrorAction SilentlyContinue | Where-Object Path -eq '+quote(exe)+').Count'],{windowsHide:true,timeout:6000});return Number(stdout.trim())}
async function ownedMemory(parentPid:number){
 const {stdout}=await exec('powershell.exe',['-NoProfile','-NonInteractive','-Command','@(Get-Process -Name traceglint -ErrorAction SilentlyContinue | Where-Object Path -eq '+quote(exe)+' | Select-Object Id,WorkingSet64,PrivateMemorySize64) | ConvertTo-Json -Compress'],{windowsHide:true,timeout:6000})
 const rows=JSON.parse(stdout);assert.equal(rows.length,2)
 return {processes:rows.map((p:any)=>({role:p.Id===parentPid?'foreground':'guardian',workingSetBytes:p.WorkingSet64,privateBytes:p.PrivateMemorySize64})),workingSetBytes:rows.reduce((sum:number,p:any)=>sum+p.WorkingSet64,0),privateBytes:rows.reduce((sum:number,p:any)=>sum+p.PrivateMemorySize64,0)}
}
async function ownedChromeCount(profile:string){assert.match(profile,/^traceglint-profile-[a-f0-9]{32}$/);const {stdout}=await exec('powershell.exe',['-NoProfile','-NonInteractive','-Command','@(Get-CimInstance Win32_Process -Filter '+quote("Name='chrome.exe' AND CommandLine LIKE '%"+profile+"%'")+').Count'],{windowsHide:true,timeout:6000});return Number(stdout.trim())}
const deadline=<T>(p:Promise<T>,ms:number,reason:string)=>new Promise<T>((resolve,reject)=>{const timeout=setTimeout(()=>reject(Error(reason)),ms);p.then(v=>{clearTimeout(timeout);resolve(v)},e=>{clearTimeout(timeout);reject(e)})})
async function call(session:string,args:string[],codes:number|number[]=0){
 let output='',code=0;try{output=(await exec(exe,args,{env:{...env,TRACEGLINT_SESSION:session},windowsHide:true,timeout:30000,maxBuffer:16384})).stdout}
 catch(e){const x=e as {code?:number,stdout?:string};if(typeof x.code!=='number')throw Error('CLI process failure');code=x.code;output=x.stdout??''}
 // Never print a session even on assertion failure.
 assert.ok(!output.includes(session)||session==='');const v=JSON.parse(output)
 assert.ok((Array.isArray(codes)?codes:[codes]).includes(code),args[0]+' unexpected exit '+code+' '+String(v.error?.code))
 return v
}
async function launch(path:string,ttl:number){
 const now=performance.now(),child=spawn(exe,['launch',path,'--ttl',String(ttl)],{env,windowsHide:true,stdio:['ignore','pipe','ignore']})
 children.add(child);const ended=once(child,'close');ended.then(()=>children.delete(child),()=>children.delete(child));ended.catch(()=>{})
 const lines=createInterface({input:child.stdout!})[Symbol.asyncIterator]()
 const first=await deadline(lines.next(),20000,'launch ready timeout');assert.equal(first.done,false)
 const ready=JSON.parse(first.value!)
 assert.ok(typeof ready.session==='string'&&ready.state==='ready','failed to launch scoped test page: '+String(ready.error?.code))
 assert.equal(ready.origin,appOrigin);assert.equal(ready.pid,child.pid);assert.equal(ready.ttlSeconds,ttl)
 assert.equal(ready.headless,true);assert.equal(ready.scope,'exact-owned-test-page-metadata')
 assert.ok(!ready.session.includes('PRIVATE_IGNORE_SESSION_CANARY'))
 const diff=profiles().filter(x=>!baseline.includes(x));assert.equal(diff.length,1);const profile=diff[0]
 assert.equal(dirname(realpathSync.native(join(base,profile))),base)
 const finished=async()=>{const next=await deadline(lines.next(),20000,'launch closure timeout');assert.equal(next.done,false);const closure=JSON.parse(next.value!);assert.ok(!Object.hasOwn(closure,'session'));const [code]=await ended;assert.equal(code,0);assert.deepEqual(await lines.next(),{value:undefined,done:true});return closure}
 return {child,ready,profile,elapsedMs:performance.now()-now,ended,finished}
}
const unavailable=async(port:number)=>new Promise<boolean>(resolve=>{const sock=createConnection({host:'127.0.0.1',port},()=>{sock.destroy();resolve(false)});sock.setTimeout(1000,()=>{sock.destroy();resolve(true)});sock.once('error',()=>resolve(true))})
async function checkGone(profile:string,port:number,ipc:number){
 const due=Date.now()+15000
 while(Date.now()<due&&existsSync(join(base,profile)))await delay(50)
 assert.equal(existsSync(join(base,profile)),false)
 for(let n=0;n<15;n++){if(await ownedExeCount()===0&&await ownedChromeCount(profile)===0)break;await delay(100)}
 assert.equal(await ownedExeCount(),0);assert.equal(await ownedChromeCount(profile),0)
 assert.equal(await unavailable(port),true);assert.equal(await unavailable(ipc),true)
 assert.deepEqual(profiles(),baseline)
}
async function invalid(args:string[],expected:string,customEnv=env){
 let result:any,code=0;try{result=JSON.parse((await exec(exe,args,{env:customEnv,windowsHide:true,timeout:25000,maxBuffer:16384})).stdout)}
 catch(e){const x=e as {code?:number,stdout?:string};if(typeof x.code!=='number')throw Error('unexpected child failure');code=x.code;result=JSON.parse(x.stdout??'{}')}
 assert.equal(code,2);assert.equal(result.error?.code,expected);assert.ok(!Object.hasOwn(result,'session'))
 assert.deepEqual(profiles(),baseline);assert.equal(await ownedExeCount(),0)
 return result.error.code
}
let report:any
try{
 assert.equal(JSON.parse(spawnSync(exe,['help','launch'],{env,encoding:'utf8',windowsHide:true}).stdout).status,'ok')
 const denied=[]
 for(const raw of ['https://127.0.0.1:8123/','http://127.0.0.1/','http://example.invalid:8123/','http://127.0.0.1:8123@example.invalid/'])denied.push(await invalid(['launch',raw],'LAUNCH_URL'))
 denied.push(await invalid(['launch',appOrigin,'--ttl','601'],'LAUNCH_TTL'))
 // No outbound request; this is another synthetic loopback origin.
 denied.push(await invalid(['launch',appOrigin+'/redirect'],'LAUNCH_NAVIGATION'))
 const blocked=join(dir,'not-a-profile-directory.txt');writeFileSync(blocked,'ordinary file',{flag:'wx'})
 const badEnv=Object.fromEntries(Object.entries(env).filter(([k])=>!['temp','tmp'].includes(k.toLowerCase()))) as typeof env
 denied.push(await invalid(['launch',appOrigin], 'BROWSER_STARTUP',{...badEnv,TEMP:blocked,TMP:blocked} as typeof env))
 console.log('invalid input, wrong origin and blocked profile rejected; no owner left')
 const normal=await launch(appOrigin+'/same',60),r=normal.ready,s=r.session,ipc=Number(s.split('.')[0])
 assert.ok(await ownedChromeCount(normal.profile)>0);assert.equal(await ownedExeCount(),2)
 const idleMemory=await ownedMemory(r.pid)
 const b=await chromium.connectOverCDP('http://127.0.0.1:'+r.browserPort);clients.add(b)
 const ctx=b.contexts()[0],page=ctx.pages().find(p=>p.url()===appOrigin+'/app')!
 assert.ok(page);assert.equal((await target(page)).targetId,r.targetId);assert.equal(await page.locator('output').innerText(),'0')
 assert.deepEqual((await call(s,['status'])).binding,[r.targetId,appOrigin]);const visible=await call(s,['visibility','button']);assert.equal(visible.result,'no-supported-blocker-observed');assert.equal(visible.cleanup,true);assert.equal(visible.target,r.targetId);assert.equal((await call(s,['issues'],2)).error.code,'LAUNCH_SCOPE');assert.equal((await call(s,['coverage'],2)).error.code,'LAUNCH_SCOPE')
 const sibling=await ctx.newPage();await sibling.goto(appOrigin+'/app')
 const siblingTarget=(await target(sibling)).targetId
 const inv=await call(s,['pages']);assert.equal(inv.matched,1);assert.equal(inv.returned,1);assert.equal(inv.pages[0].targetId,r.targetId);assert.ok(!JSON.stringify(inv).includes(siblingTarget))
 for(const params of [['bind',siblingTarget],['start','10','--read-code','/save'],['start','10','--include-origin',otherOrigin],['start','10','--worker-http','/worker.js'],['worker-http','1'],['source-stack','1'],['sandbox-open',appOrigin,'10'],['storage-snapshot','local','score','--integer'],['storage-snapshot','local','score','--json','"number"','--allow-projected-values'],['storage-diff','old','new','--allow-projected-values'],['capture-arm',randomUUID(),siblingTarget,appOrigin,'5','network']]){
  assert.equal((await call(s,params,2)).error.code,'LAUNCH_SCOPE')
 }
 assert.equal((await call(s,['start','300'],2)).error.code,'LAUNCH_TTL')
 const run=String((await call(s,['start','15'])).run)
 assert.equal(await sibling.evaluate(async()=>{const r=await fetch('/decoy-work');return r.status}),503)
 await page.getByRole('button',{name:'Save'}).click();await page.getByText('Rejected',{exact:true}).waitFor()
 const sealed=await call(s,['stop',run]);assert.equal(sealed.coverage.requests,1);assert.equal(sealed.coverage.console,1);assert.equal(sealed.cleanup,true)
 const failed=await call(s,['inspect','errors',run]);assert.deepEqual(failed.result,{httpErrors:1,transportFailures:0,consoleErrors:1,consoleExceptions:0})
 assert.equal(writes,1);assert.equal(stored,0);assert.equal(decoys,1)
 // Exact owner grant through the unchanged SDK direct protocol.
 status=204
 const sdk=await openInvestigation({executable:exe,sha256:hash,session:s,targetId:r.targetId,origin:appOrigin,sources:'network',maxSeconds:10,allowAdHocProgram:true})
 try{assert.equal((await sdk.arm()).state,'armed');await page.getByRole('button',{name:'Save'}).click();await page.getByText('Saved',{exact:true}).waitFor();assert.equal((await sdk.stop()).state,'done');const summary=await sdk.summary();assert.equal(summary.counts.requests,1);assert.equal(summary.counts.httpErrors,0);assert.equal(summary.counts.console,null);const g=await sdk.runGlint('let n = requests | where status == 204 | count\nassert once: n.count == 1\nreturn n.count');assert.equal(g.verdict,'pass');assert.equal(g.result,1)}finally{await sdk.close()}
 const retainedMemory=await ownedMemory(r.pid)
 assert.equal(stored,1);assert.equal(writes,2);await page.reload();assert.equal(await page.locator('output').innerText(),'1')
 // Existing authorized page changes to a second synthetic origin: no rebind
 // or new capture, nor exposure of that new origin in the page inventory.
 await page.goto(otherOrigin)
 const scope=await call(s,['pages'],5);assert.deepEqual(scope.pages,[])
 assert.equal((await call(s,['start','10'],4)).error.code,'STALE_REF')
 assert.equal((await call(s,['bind',r.targetId],2)).error.code,'LAUNCH_SCOPE')
 const detached=await call(s,['detach']);assert.equal(detached.ownerClosing,true);assert.equal(detached.browserClosed,false)
 const closed=await normal.finished();assert.deepEqual(closed,{status:'ok',state:'closed',reason:'detached',captureCleanupConfirmed:true,browserClosed:true})
 await b.close().catch(()=>{});clients.delete(b)
 await checkGone(normal.profile,r.browserPort,ipc)
 console.log('normal actual app, SDK and detach passed; all owned ports and profiles closed')
 const expiry=await launch(appOrigin+'/app',3),t=performance.now()
 const timed=await expiry.finished(),elapsed=performance.now()-t
 assert.deepEqual(timed,{status:'ok',state:'closed',reason:'ttl',captureCleanupConfirmed:true,browserClosed:true})
 assert.ok(elapsed>=2200&&elapsed<16000)
 await checkGone(expiry.profile,expiry.ready.browserPort,Number(expiry.ready.session.split('.')[0]))
 console.log('foreground TTL cleanup passed')
 const forced=await launch(appOrigin+'/app',45),fr=forced.ready
 assert.equal((await call(fr.session,['start','15','--sources','network'])).state,'armed')
 assert.equal(forced.child.kill('SIGKILL'),true)
 const [exit,signal]=await forced.ended;assert.ok(exit!==0||signal!==null)
 await checkGone(forced.profile,fr.browserPort,Number(fr.session.split('.')[0]))
 console.log('forced owner cleanup passed')
 report={utc:new Date().toISOString(),sha256:hash,bytes:readFileSync(bin).length,readyMs:normal.elapsedMs,isolatedChildPathNoNodeOrRust:true,ownerMemory:{idle:idleMemory,retained:retainedMemory},scopeDenied:denied,privateReadyNotSaved:true,actualHttp:[409,204],app:{writes,stored,decoys,loads,reloadConfirmed:true},firstCapture:failed.result,typedSdkExistingApi:true,wrongTargetAndOriginDenied:true,exactTargetPages:true,detach:closed,ttl:{seconds:3,elapsedMs:elapsed,closure:timed},forcedKillWithActiveRunCleanup:true,allOwnerPortsClosed:true,allOwnerProfilesRemoved:true,originalProfilesUnchanged:true}
}finally{
 for(const child of children){if(child.exitCode===null&&child.signalCode===null){child.kill('SIGKILL');await once(child,'exit').catch(()=>{})}}
 for(const b of clients)await b.close().catch(()=>{})
 app.close();app.closeAllConnections();other.close();other.closeAllConnections()
 if(existsSync(dir)&&await ownedExeCount()===0){const exact=realpathSync.native(dir);assert.equal(dirname(exact),out);assert.ok(basename(exact).startsWith('m39-launch '));rmSync(exact,{recursive:true,force:false,maxRetries:3,retryDelay:100})}
}
assert.equal(existsSync(dir),false)
const receipt='output/m39-launch-'+Date.now()+'.json';writeFileSync(receipt,JSON.stringify(report,null,2)+'\n',{flag:'wx'});console.log(receipt,JSON.stringify(report))
