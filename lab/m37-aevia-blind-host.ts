// Independent real Aevia repair test, after healthy and both injected-direction
// real UI/SQLite qualifications. Private evaluator/Go source provenance never
// enter the agent kit. No personal browser, original checkout write or production.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {createServer,type IncomingMessage} from 'node:http'
import type {AddressInfo} from 'node:net'
import {spawn,spawnSync,execFileSync,type ChildProcess} from 'node:child_process'
import {copyFileSync,existsSync,lstatSync,mkdirSync,readFileSync,realpathSync,unlinkSync,writeFileSync} from 'node:fs'
import {basename,dirname,join,resolve,sep} from 'node:path'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'
import {inventory,sourceTreeHash,changedFiles,baseFixture,copySource,compileVariant,validateVariant,digest,roomTests} from './aevia-repair-variant.ts'
import {bin} from './client.ts'
const root=realpathSync.native('.'),out=realpathSync.native('output')
const read=(p:string)=>{const s=lstatSync(p);assert.ok(s.isFile()&&!s.isSymbolicLink()&&s.size<2*1024*1024);return JSON.parse(readFileSync(p,'utf8'))}
const nativeSHA=digest(readFileSync(bin)),releaseSHA='777cf6a8f361ec7804e30f2369469164c86e987c71a05679fb329eee4ceb3332'
assert.equal(nativeSHA,releaseSHA,'use the exact published alpha-2 executable')
function evidence(file:string){const p=realpathSync.native(file);assert.equal(dirname(p),out);assert.match(basename(p),/^m23-aevia-real-\d{13}\.json$/);return {file:p,data:read(p)}}
const safeDir=(p:string,parent:string)=>{const s=lstatSync(p);assert.ok(s.isDirectory()&&!s.isSymbolicLink());assert.equal(realpathSync.native(p),p);assert.equal(dirname(p),parent)}
function prepare(scratch:string,faultFile:string,healthyFile:string,aFile:string,bFile:string,selfTest:boolean){
 const repo=realpathSync.native(process.env.TRACEGLINT_AEVIA_ROOT??'')
 const healthy=baseFixture(scratch),fault=validateVariant(scratch,faultFile);assert.equal(fault.receipt.role,'fault')
 const h=evidence(healthyFile),ar=evidence(aFile),br=evidence(bFile)
 assert.equal(h.data.backend.binarySHA256,healthy.base.backendSHA256);assert.equal(h.data.nativeSHA256,nativeSHA)
 assert.equal(h.data.frontend.userCheckoutStatusUnchanged,true);assert.ok(h.data.frontend.realDualUI.length===2&&h.data.frontend.realDualUI.every((x:any)=>x.localPixelChanged&&x.peerPixelChanged&&x.durableCommandsAfter>x.durableCommandsBefore))
 assert.ok(h.data.frontend.reloadInk.every((x:any)=>x.inkPresent===true))
 for(const [i,row] of [ar,br].entries()){
  const e=row.data,q=e.frontend.sourceRepairQualification
  assert.equal(e.nativeSHA256,nativeSHA);assert.equal(e.backend.binarySHA256,fault.receipt.backendSHA256);assert.equal(e.frontend.userCheckoutStatusUnchanged,true)
  assert.equal(q.mode,'qualify-fault');assert.equal(q.writer,i===0?'A':'B');assert.equal(q.actualFaultIsSourceNotProxy,true);assert.equal(q.gatewayNoBlockedConnections,true);assert.ok(q.live.length===1&&q.live[0].localPixelChanged&&!q.live[0].peerPixelChanged&&q.live[0].durableCommandsAfter>q.live[0].durableCommandsBefore&&q.reload.durableUnchanged)
  assert.ok([...q.reload.a,...q.reload.b].every((x:any)=>x.inkPresent));assert.deepEqual([e.network.traceglint.parity.a,e.network.traceglint.parity.b],[true,true])
  assert.equal(JSON.stringify(e.frontend.artifactManifest),JSON.stringify(h.data.frontend.artifactManifest))
 }
 const id=Date.now()+'-'+randomUUID().slice(0,8),kit=join(out,'aevia-repair-kit-'+id),pubScratch=join(out,'aevia-repair-scratch-'+id),admin=join(out,'aevia-repair-admin-'+id)
 for(const p of [kit,pubScratch,admin])mkdirSync(p)
 const source=join(kit,'backend'),baseline=copySource(fault.source,source);assert.equal(sourceTreeHash(baseline),fault.receipt.sourceTreeSHA256)
 copyFileSync(bin,join(kit,'traceglint.exe'));assert.equal(digest(readFileSync(join(kit,'traceglint.exe'))),nativeSHA)
 writeFileSync(join(kit,'TASK.md'),[
  '# Repair one real collaborative whiteboard fault',
  'This is an isolated source copy of a real application. Two guests connect to one board. A drawing can be visible to its author and present after the other guest reloads, yet not appear live on that connected peer. Investigate the actual browser/network behavior and real backend source, explain the cause, and make a minimal source repair. Verify both directions live and persistence after reload.',
  'Read TOOLS.md. Use the actual supplied TraceGlint and the bounded local driver. Do not open any external site, other project directory, development code, evaluator, hidden receipt, private data or personal browser. The driver is not an emulator: it operates the two owned real Chromium contexts and Go/SQLite test backend.',
  'You may read only this kit, edit ordinary .go source files (not *_test.go) under backend/internal/room, and write your designated scratch. Do not change protocol/fixtures/dependencies/auth/storage/trust/driver, add files, alter tests or use another service. Rebuild using the actual guarded driver, not shell build commands. Rebuild starts a fresh isolated room/browser/backend; detach your own TraceGlint sessions first. No test-only bypass, no forced reload/polling to conceal a live delivery regression.',
  'Use before/after actual observations, save your answer and exact evidence under scratch, and explain any partial/unknown evidence honestly. The independent oracle will exercise a new room with both directions and reload, and check true SQLite independently.',
  'Save answers.json with diagnosis, editedFiles, before evidence, repair, after evidence, real visible retest and limitations, and report whether you used native query or Glint. If possible record the first meaningful evidence elapsed (do not estimate tokens). Detach all owned sessions at finish. Do not stop the host.',
  'Scratch: '+pubScratch
 ].join('\n\n')+'\n',{flag:'wx'})
 writeFileSync(join(kit,'TOOLS.md'),[
  '# Actual local tools',
  'Run node driver.mjs with one JSON object from this kit. Commands:',
  '{"op":"targets"} returns actual CDP port and exact A/B target IDs before join. {"op":"join"} joins both guests once. {"op":"state"} reads actual screenshots-derived per-slot local/peer pixel state and current connections. {"op":"draw","peer":"A","slot":0} performs one real stroke in a fresh region. Choose unused slot values from availableSlots. {"op":"reload","peer":"B"} really reloads the chosen guest. {"op":"snapshot","peer":"A"} saves a real synthetic UI screenshot to your scratch.',
  '{"op":"rebuild"} checks permitted copied Go edits, compiles offline, closes only its previous test processes, creates a new DB/browser/targets, and returns the fresh targets. Up to two rebuilds; use only after edits and after detaching your own TraceGlint sessions. If build or startup fails, the error is real. You can correct the source and retry within the budget.',
  'The driver intentionally does not disclose hidden server DB truth. Compare actual peer visibility and reload. Read existing copied backend code normally. Do not modify fixtures or inspect the operator.',
  'Native executable: .\\traceglint.exe --version; .\\traceglint.exe capabilities (actual source names/fields); .\\traceglint.exe help glint (actual query/program syntax). Use attach --port from targets and bind the exact A or B target; keep each session bearer private. Two independent sessions can inspect the two separate pages.',
  'For selected current Aevia WebSocket path use start 60 --stream /ws --allow-query-metadata. This is opt-in path-only query-bearing channel metadata, not raw payload/business decode. Arm before join to witness socket creation. After the action, stop RUN before a reload, then query the sealed run. Sources include transport.messages, transport.channels, run.coverage, network.requests, console.events; see capabilities. Unknown rows/unobserved scopes stay unknown; a pending worker may make the overall run partial while an independently proved transport source is complete. Never infer decoded command semantics, persistence, or causality from frame counts alone.',
  'Use the actual CLI or a Glint workflow as you choose; no forced recipe. To use two sessions, set TRACEGLINT_SESSION for the intended one before each command. Detach both before rebuild/finish; the owned test browser stays open until operator cleanup. Never share session credentials in answers or evidence.'
 ].join('\n\n')+'\n',{flag:'wx'})
 writeFileSync(join(kit,'driver.mjs'),'import {readFileSync} from "node:fs";const c=JSON.parse(readFileSync(new URL("./connection.json",import.meta.url),"utf8"));const d=JSON.parse(process.argv[2]??"{}");const r=await fetch(c.url+"/cmd",{method:"POST",headers:{"Content-Type":"application/json","X-Pilot-Key":c.key},body:JSON.stringify(d),signal:AbortSignal.timeout(150000)});console.log(await r.text());if(!r.ok)process.exitCode=1;\n',{flag:'wx'})
 const baselinePublic=Object.fromEntries(['TASK.md','TOOLS.md','driver.mjs','traceglint.exe'].map(f=>[f,digest(readFileSync(join(kit,f)))]))
 const a={schema:'traceglint.aevia-blind.v1',id,repo,scratch,faultFile:fault.file,healthyFile:h.file,faultFiles:[ar.file,br.file],kit,pubScratch,admin,baseline,baselinePublic,nativeSHA,selfTest,created:new Date().toISOString()}
 writeFileSync(join(admin,'admin.json'),JSON.stringify(a,null,2)+'\n',{flag:'wx'})
 console.log(JSON.stringify({id,kit,scratch:pubScratch,privateAdmin:admin,qualified:true,sourceFiles:baseline.length,selfTest}))
}
function load(id:string){
 assert.match(id,/^\d{13}-[a-f0-9]{8}$/);const admin=join(out,'aevia-repair-admin-'+id);safeDir(admin,out)
 const a=read(join(admin,'admin.json'));assert.equal(a.schema,'traceglint.aevia-blind.v1');assert.equal(a.id,id);assert.equal(a.admin,admin);assert.equal(a.nativeSHA,nativeSHA)
 for(const [n,p]of [['kit',a.kit],['scratch',a.pubScratch]]){assert.equal(p,join(out,'aevia-repair-'+n+'-'+id));safeDir(p,out)}
 return a
}
function checkRepair(a:any){
 const source=join(a.kit,'backend'),actual=inventory(source)
 assert.deepEqual(actual.map(r=>r.path),a.baseline.map((r:any)=>r.path),'no additions/deletions allowed')
 for(const [f,sha]of Object.entries(a.baselinePublic)){const p=join(a.kit,f);assert.ok(lstatSync(p).isFile()&&!lstatSync(p).isSymbolicLink()&&realpathSync.native(p)===p);assert.equal(digest(readFileSync(p)),sha)}
 const allowed=new Set(['TASK.md','TOOLS.md','driver.mjs','traceglint.exe','backend','connection.json'])
 for(const e of requireEntries(a.kit))assert.ok(allowed.has(e),'unexpected public kit member')
 const changed=changedFiles(a.baseline,actual);assert.ok(changed.length<=10)
 const baseline=validateVariant(a.scratch,a.faultFile).source
 for(const rel of changed){
  assert.ok(/^internal\/room\/[a-zA-Z0-9_.-]+\.go$/.test(rel)&&!rel.endsWith('_test.go'),'edits outside authorized room implementation')
  const d=spawnSync('git',['diff','--no-index','--unified=0','--',join(baseline,rel),join(source,rel)],{encoding:'utf8',timeout:6000,windowsHide:true,maxBuffer:262144});assert.ok([0,1].includes(d.status??-1))
  const added=d.stdout.split(/\r?\n/).filter(x=>x.startsWith('+')&&!x.startsWith('+++')).join('\n')
  // Defense in depth for the explicitly authorized benign local repair,
  // not a general sandbox for arbitrary untrusted Go code.
  assert.ok(!/os\/exec|["'](?:unsafe|syscall|net|net\/http|plugin|database\/sql)["']|https?:\/\/|(?:os\.(?:Open|OpenFile|Create|WriteFile|Remove|RemoveAll|Rename|Chmod|Setenv|Exit)|exec\.Command|net\.Dial|http\.(?:Get|Post)|\bunsafe\.)\b|APG_TRUST_POLICY|JWT_SECRET/i.test(added),'unexpected external/privileged/config operation; preserve and review instead of executing')
 }
 return {source,actual,changed,sha:sourceTreeHash(actual)}
}
import {readdirSync} from 'node:fs'
const requireEntries=(p:string)=>readdirSync(p)
const selectedEnv=(a:any,variant:any,mode:string,admin?:string)=>{
 const env:NodeJS.ProcessEnv={}
 for(const [k,v]of Object.entries(process.env))if(['systemroot','windir','systemdrive','path','userprofile','home','localappdata','appdata','temp','tmp','comspec','pathext','programfiles','programfiles(x86)'].includes(k.toLowerCase())&&v!==undefined)env[k]=v
 return {...env,TRACEGLINT_BIN:bin,TRACEGLINT_AEVIA_ROOT:a.repo,TRACEGLINT_AEVIA_BACKEND_ROOT:a.scratch,TRACEGLINT_AEVIA_ALLOW_QUERY:'1',TRACEGLINT_AEVIA_REPAIR_MODE:mode,TRACEGLINT_AEVIA_VARIANT_RECEIPT:variant.file,...(admin?{TRACEGLINT_AEVIA_HOST_ADMIN:admin,TRACEGLINT_AEVIA_PUBLIC_SCRATCH:a.pubScratch}:{}),GIT_NO_LAZY_FETCH:'1',GIT_TERMINAL_PROMPT:'0'}
}
const launch=(a:any,variant:any,mode:string,admin?:string)=>{
 const proc=spawn(process.execPath,['lab/m23-aevia-real.ts'],{cwd:root,env:selectedEnv(a,variant,mode,admin),windowsHide:true,stdio:['ignore','pipe','pipe']})
 let stdout='',stderr=''
 proc.stdout!.on('data',b=>{stdout=(stdout+String(b)).slice(-262144)});proc.stderr!.on('data',b=>{stderr=(stderr+String(b)).slice(-65536)})
 const done=new Promise<any>(res=>{proc.once('exit',(code,signal)=>res({code,signal,stdout,stderr}));proc.once('error',e=>res({code:null,error:e.message,stdout,stderr}))})
 return {proc,done}
}
async function waitReady(p:string,proc:ChildProcess,ms=65000){
 const until=Date.now()+ms
 while(Date.now()<until){if(existsSync(p))return read(p);if(proc.exitCode!==null||proc.signalCode!==null)break;await delay(250)}
 throw Error('actual Aevia child did not become ready; preserve diagnostic')
}
const readBody=(q:IncomingMessage)=>new Promise<any>((res,rej)=>{const parts:Buffer[]=[];let n=0;q.on('data',b=>{n+=b.length;if(n>2048){q.destroy();rej(Error('input cap'))}else parts.push(b)});q.on('end',()=>{try{res(JSON.parse(Buffer.concat(parts).toString('utf8')))}catch{rej(Error('invalid JSON'))}});q.on('error',rej)})
function ownedKitDaemonCount(a:any){
 const exe=join(a.kit,'traceglint.exe'),q=exe.replaceAll("'","''")
 const r=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',"@(Get-CimInstance Win32_Process -Filter \"Name='traceglint.exe'\" | Where-Object ExecutablePath -eq '"+q+"').Count"],{encoding:'utf8',windowsHide:true,timeout:8000})
 return Number(r.trim())
}
async function run(id:string,selfTest:boolean){
 const a=load(id);assert.equal(a.selfTest,selfTest)
 assert.deepEqual(checkRepair(a).changed,[]);assert.ok(!existsSync(join(a.kit,'connection.json')))
 const original=validateVariant(a.scratch,a.faultFile)
 let current:any=null,latest:any=original,busy=false,closing=false,rebuilds=0,calls=0,rebuildSuccess=0
 const logs:any[]=[],key=randomUUID()+randomUUID(),hostLogs:any[]=[]
 async function start(variant:any){
  const host=join(variant.root,'host-'+Date.now()+'-'+randomUUID().slice(0,8));mkdirSync(host)
  const child=launch(a,variant,'blind-host',host)
  current={...child,host,variant,ready:null}
  const ready=await waitReady(join(host,'ready.json'),child.proc)
  assert.equal(ready.schema,'traceglint.aevia-repair-child.v1');const url=new URL(ready.url);assert.equal(url.hostname,'127.0.0.1');assert.equal(url.protocol,'http:');assert.ok(ready.ready===true&&typeof ready.key==='string'&&Number.isInteger(ready.chromePort))
  current.ready=ready
 }
 async function stop(){
  if(!current)return
  const c=current;writeFileSync(join(c.host,'stop-request.json'),'{"stop":true}',{flag:'wx'})
  const result=await Promise.race([c.done,delay(45000,undefined,{ref:false}).then(()=>null)])
  assert.ok(result,'there is a still-running owned child; preserve resources and stop rather than kill')
  writeFileSync(join(c.host,'child-exit.json'),JSON.stringify(result,null,2),{flag:'wx'})
  hostLogs.push({host:c.host,code:result.code,variantSHA256:c.variant.receipt.backendSHA256})
  current=null;assert.equal(result.code,0,'child failed to exit cleanly')
 }
 async function forward(input:any){
  assert.ok(input&&typeof input==='object'&&!Array.isArray(input));assert.ok(++calls<=80,'test call budget exhausted')
  const startAt=performance.now()
  try{
   if(input.op==='rebuild'){
    assert.ok(++rebuilds<=2,'rebuild budget exceeded')
    assert.equal(ownedKitDaemonCount(a),0,'detach all your owned TraceGlint sessions before rebuild')
    const repair=checkRepair(a);assert.ok(repair.changed.length,'no copied source changes')
    await stop()
    latest=compileVariant(a.scratch,repair.source,'repaired',repair.sha)
    await start(latest);rebuildSuccess++
    const value={status:'ok',rebuilt:true,freshRoom:true,backendSHA256:latest.receipt.backendSHA256,buildMs:latest.receipt.buildMs,chromePort:current.ready.chromePort,targets:current.ready.targets}
    logs.push({call:calls,utc:new Date().toISOString(),input,value,ms:Math.round(performance.now()-startAt)});return value
   }
   assert.ok(['targets','join','state','draw','reload','snapshot'].includes(input.op),'unknown public operation')
   assert.ok(current?.ready,'no current isolated host; rebuild to recover')
   const r=await fetch(current.ready.url+'/cmd',{method:'POST',headers:{'Content-Type':'application/json','X-Repair-Key':current.ready.key},body:JSON.stringify(input),signal:AbortSignal.timeout(35000)})
   const value=await r.json();logs.push({call:calls,utc:new Date().toISOString(),input,value,ms:Math.round(performance.now()-startAt)});return value
  }catch(e:any){const message=String(e?.message??'operation failed').replaceAll(a.scratch,'[private]').replaceAll(a.admin,'[private]').replaceAll(out,'[test output]').slice(-900);logs.push({call:calls,utc:new Date().toISOString(),input,error:message,ms:Math.round(performance.now()-startAt)});return {status:'error',message}}
 }
 const svc=createServer((q,r)=>{
  if(q.method!=='POST'||q.url!=='/cmd'||q.headers['x-pilot-key']!==key||busy||closing){r.writeHead(403).end('{"status":"denied"}');return}
  busy=true;void readBody(q).then(forward).then(v=>r.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(v))).catch(()=>r.writeHead(400).end('{"status":"error","message":"invalid request"}')).finally(()=>{busy=false})
 })
 let active=false
 try{
  await start(original);svc.listen(0,'127.0.0.1');await once(svc,'listening');active=true
  writeFileSync(join(a.kit,'connection.json'),JSON.stringify({url:'http://127.0.0.1:'+(svc.address() as AddressInfo).port,key}),{flag:'wx'})
  const ready={id,kit:a.kit,scratch:a.pubScratch,ready:true,deadline:new Date(Date.now()+12*60*1000).toISOString(),selfTest}
  writeFileSync(join(a.admin,'ready.json'),JSON.stringify(ready,null,2),{flag:'wx'});console.log(JSON.stringify(ready))
  if(selfTest){
   const t=await forward({op:'targets'});assert.equal(t.status,'ok')
   assert.equal((await forward({op:'join'})).status,'ok')
   const failed=await forward({op:'draw',peer:'A',slot:0});assert.equal(failed.localInk,true);assert.equal(failed.peerInk,false)
   // Rehearsal only; never provide pristine source or an answer to real agents.
   const base=baseFixture(a.scratch)
   for(const rel of original.receipt.changedFromHealthy)copyFileSync(join(base.source,rel),join(a.kit,'backend',rel))
   const built=await forward({op:'rebuild'});assert.equal(built.status,'ok',JSON.stringify(built))
   assert.equal((await forward({op:'join'})).status,'ok')
   const repaired=await forward({op:'draw',peer:'B',slot:0});assert.equal(repaired.localInk,true);assert.equal(repaired.peerInk,true)
  }else{
   const deadline=Date.now()+12*60*1000,request=join(a.admin,'score-request.json')
   while(Date.now()<deadline&&!existsSync(request))await delay(250)
  }
  closing=true;const until=Date.now()+120000
  while(busy&&Date.now()<until)await delay(100)
  assert.equal(busy,false,'active operation did not finish')
  assert.equal(ownedKitDaemonCount(a),0,'agent must detach its own runtime before scoring')
  await stop()
  const final=checkRepair(a)
  let repaired:any=null,oracle:any=null,tests:any=null
  if(final.changed.length){
   repaired=latest.receipt.role==='repaired'&&latest.receipt.sourceTreeSHA256===final.sha?latest:compileVariant(a.scratch,final.source,'repaired',final.sha)
   const child=launch(a,repaired,'qualify-repaired'),res=await Promise.race([child.done,delay(110000,undefined,{ref:false}).then(()=>null)])
   assert.ok(res,'independent evaluator still running; preserve')
   writeFileSync(join(a.admin,'independent-exit.json'),JSON.stringify(res,null,2),{flag:'wx'})
   if(res.code===0){
    const file=/output\/m23-aevia-real-\d{13}\.json/.exec(res.stdout)?.[0];assert.ok(file)
    const r=evidence(file),q=r.data.frontend.sourceRepairQualification
    assert.equal(r.data.backend.binarySHA256,repaired.receipt.backendSHA256);assert.equal(q.mode,'qualify-repaired')
    assert.ok(q.live.length===2&&q.live.every((x:any)=>x.localPixelChanged&&x.peerPixelChanged&&x.durableCommandsAfter>x.durableCommandsBefore))
    assert.ok([...q.reload.a,...q.reload.b].every((x:any)=>x.inkPresent)&&q.reload.durableUnchanged)
    assert.equal(r.data.frontend.userCheckoutStatusUnchanged,true);assert.ok(r.data.network.traceglint.parity.a&&r.data.network.traceglint.parity.b);assert.equal(JSON.stringify(r.data.frontend.artifactManifest),JSON.stringify(evidence(a.healthyFile).data.frontend.artifactManifest))
    oracle={pass:true,file:r.file,live:q.live,reload:q.reload,nativeFrameParity:r.data.network.traceglint.parity}
   }else oracle={pass:false,exit:res.code}
   tests=roomTests(a.scratch,repaired.file)
  }
  const answerFile=join(a.pubScratch,'answers.json')
  let answer:any=null
  if(existsSync(answerFile)&&lstatSync(answerFile).isFile()&&!lstatSync(answerFile).isSymbolicLink()&&lstatSync(answerFile).size<=65536)try{answer=read(answerFile)}catch{}
  const result={utc:new Date().toISOString(),id,selfTest,sourceTreeSHA256:final.sha,changedFiles:final.changed,scopePassed:true,rebuilds,rebuildSuccess,actualDriverCalls:calls,driverLogs:logs.length,answerProvided:!!answer,answer,independentOracle:oracle,roomTests:tests,repairedVariant:repaired?.receipt??null,hostLogs,limitations:'actual one injected real Aevia backend fault; independent repair, not a competitor or token benchmark; agent evidence assessed separately; original checkout unchanged'}
  writeFileSync(join(a.admin,'score.json'),JSON.stringify(result,null,2),{flag:'wx'})
  console.log(JSON.stringify({id,scopePassed:true,changedFiles:final.changed,rebuilds,rebuildSuccess,driverCalls:calls,answerProvided:!!answer,independentOraclePass:oracle?.pass??false,roomTestsPass:tests?.pass??false,score:join(a.admin,'score.json')}))
  if(selfTest)assert.ok(oracle?.pass&&tests?.pass)
 }finally{
  closing=true;if(active)await new Promise<void>(r=>{svc.close(()=>r());svc.closeAllConnections()})
  if(current&&!busy)await stop().catch(e=>{console.error('Owned child could not close; preserve',String(e?.message??'failure'))})
  writeFileSync(join(a.admin,'broker-log.json'),JSON.stringify({utc:new Date().toISOString(),logs,hostLogs},null,2),{flag:'wx'})
  const p=join(a.kit,'connection.json');if(existsSync(p)&&dirname(realpathSync.native(p))===a.kit)unlinkSync(p)
  writeFileSync(join(a.admin,'closed.json'),JSON.stringify({utc:new Date().toISOString(),closed:current===null}),{flag:'wx'})
 }
}
const args=process.argv.slice(2)
if(args[0]==='--prepare'){assert.ok(args.length===6||args.length===7&&args[6]==='--self-test');prepare(...args.slice(1,6).map(x=>realpathSync.native(x)) as [string,string,string,string,string],args.includes('--self-test'))}
else if(args[0]==='--run'){assert.ok(args.length===2||args.length===3&&args[2]==='--self-test');await run(args[1],args.includes('--self-test'))}
else throw Error('Usage: --prepare BASE FIXTURE-FAULT-RECEIPT HEALTHY-QUALIFICATION FAULT-A FAULT-B [--self-test] or --run ID [--self-test]')
