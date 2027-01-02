// New independent usability holdout, unrelated to the note example.
// Actual browser, local HTTP responses and private randomized UI oracle.
import assert from 'node:assert/strict'
import {createHash,randomInt,randomUUID} from 'node:crypto'
import {createServer,type IncomingMessage,type ServerResponse} from 'node:http'
import type {AddressInfo} from 'node:net'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'
import {copyFileSync,existsSync,lstatSync,mkdirSync,readFileSync,readdirSync,realpathSync,rmSync,writeFileSync} from 'node:fs'
import {basename,dirname,join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {fixture,target} from './browser.ts'
import {bin,attach} from './client.ts'

assert.ok(process.env.TRACEGLINT_BIN)
const selfTest=process.argv.includes('--self-test');assert.ok(process.argv.slice(2).every(x=>x==='--self-test'))
const out=realpathSync.native('output'),id=Date.now()+'-'+randomUUID().slice(0,8)
const kit=join(out,'m65-filter-kit-'+id),scratch=join(out,'m65-filter-scratch-'+id),admin=join(out,'m65-filter-admin-'+id),receipt=join(out,'m65-filter-'+id+'.json')
const sha=(v:Buffer|string)=>createHash('sha256').update(v).digest('hex'),nativeSHA=sha(readFileSync(bin))
for(const d of [kit,scratch,admin])mkdirSync(d)
const save=(path:string,v:string|Buffer)=>writeFileSync(path,v,{flag:'wx'})
const source=join(kit,'app','filter.js');mkdirSync(dirname(source))
const buggy=`const filter=document.querySelector('#group'), output=document.querySelector('#result'), status=document.querySelector('#status');
async function show(group){
  status.textContent='Loading';
  try{
    const response=await fetch('/api/groups/'+group);
    if(!response.ok) throw Error('Search failed');
    const data=await response.json();
    output.dataset.group=data.group;
    output.dataset.count=String(data.count);
    output.textContent=data.group+' has '+data.count+' items';
    status.textContent='Ready';
  }catch{status.textContent='Search failed'}
}
filter.addEventListener('change',()=>show(filter.value));
`
const reference=buggy.replace('async function show(group){','let request=0;\nasync function show(group){\n  const epoch=++request;').replace('    output.dataset.group','    if(epoch!==request)return;\n    output.dataset.group').replace("}catch{status.textContent='Search failed'}","}catch{if(epoch===request)status.textContent='Search failed'}")
save(source,buggy);copyFileSync(bin,join(kit,'traceglint.exe'))
for(const rel of ['README.md','docs/save-investigation.md','docs/agent-entry.md','docs/launch.md','docs/glint-quickstart.md','skills/traceglint/SKILL.md','skills/traceglint/references/network.md','sdk/evidence.mjs','sdk/evidence.d.mts','examples/save-investigation.mjs']){
 const p=join(kit,rel);mkdirSync(dirname(p),{recursive:true});copyFileSync(rel,p)
}
const task=`You are investigating a small local stock-catalog web app. Users report that changing the group filter can show the wrong group/count. Determine what actually happens using TraceGlint on the supplied isolated page, then make the smallest source repair that preserves the application's normal behavior. Do not assume any specific cause or use an unrelated mock instead of the browser.

Use only this KIT, the authorized scratch and the existing isolated app/browser. Only app/filter.js may be edited. The other KIT files are read-only; do not inspect the canonical repo, private host/scorer, other agents or other projects. Do not open the personal browser, install/get tools, access external networks or run the note example (it is just the developer guide's unrelated instructional source). You may use the native CLI, optional Glint or the copied SDK in a scratch script; no forced choice. All browser actions go through the provided neutral driver; no raw browser instrumentation/eval or other browser.

1. Get the existing isolated page's exact endpoint/target with driver.mjs open. First reproduce with TraceGlint armed, via driver.mjs act once. Seal before inspecting or reloading. Save actual evidence JSON (requests/outcomes/other evidence that supports your diagnosis) in scratch, together with the visible result.
2. Inspect only the allowed app source, make the minimal repair and run driver.mjs reset, which reloads the SAME isolated page/target. Then arm/act/seal again; verify the latest selection and displayed stock count, not HTTP status alone. Keep the same explicitly authorized native attachment if useful. The driver does NOT arm or query TraceGlint for you.
3. Write scratch/answers.json with {diagnosis, before:{ui:<actual driver state>, evidenceFiles:[<names of actual JSON outputs saved in scratch>]}, after:{ui:<actual driver state>, evidenceFiles:[...]}, tools:<your choices>, notes:<any incomplete evidence or errors>}. Preserve actual full JSON tool output when practical. Detach only your own TraceGlint daemon(s); leave the app browser to its host. End before the stated deadline.

Use the KIT README and Agent Skill, in particular docs/save-investigation.md and actual focused CLI help if needed. You need not read the entire catalog. Prefer node tg.mjs ... (a transparent CLI runner forwarding stdout/stderr exactly), so actual command/time/exit/output counts can be measured; it is optional, other entry paths are allowed. Keep private session values in the environment, not answers or logs. All task data is synthetic, local, and disposable.
`
save(join(kit,'TASK.md'),task)
save(join(kit,'TOOLS.md'),`node driver.mjs open|act|read|reset. open returns public isolated target/port and UI; act performs the actual group-change operation once; read reads the visible UI without changing it; reset reloads the same page after the source edit, no capture running. It is not a TraceGlint tool. node tg.mjs ARGS proxies the exact native CLI in the KIT and records coarse timing, command family, exit status and byte count; inherits the caller's private session. You may call the executable/SDK directly if the transparent runner is unsuitable (those calls are not metered). Browser, broker and daemon all loopback; do not invent any other authority. Read the first-use guide in docs/save-investigation.md, especially the section on your own existing isolated page. The app's code is in app/filter.js, the only editable file. Save all answers and analysis scripts in scratch.`)
const driver=`import {readFileSync} from 'node:fs';const cfg=JSON.parse(readFileSync(new URL('READY.json',import.meta.url),'utf8'));const [verb,...extra]=process.argv.slice(2);if(extra.length||!['open','act','read','reset'].includes(verb)){console.error('driver open|act|read|reset');process.exit(2)}const r=await fetch(cfg.broker,{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+cfg.key},body:JSON.stringify({verb})});console.log(await r.text());if(!r.ok)process.exitCode=2;`
const wrapper=`import {readFileSync} from 'node:fs';import {fileURLToPath} from 'node:url';import {spawnSync} from 'node:child_process';import {createHash} from 'node:crypto';const cfg=JSON.parse(readFileSync(new URL('READY.json',import.meta.url),'utf8')),args=process.argv.slice(2),t=performance.now(),p=spawnSync(fileURLToPath(new URL('traceglint.exe',import.meta.url)),args,{encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:16384,env:process.env});if(p.stdout)process.stdout.write(p.stdout);if(p.stderr)process.stderr.write(p.stderr);let digest=null,errorCode=null,responseStatus=null;try{const j=JSON.parse(p.stdout);if(!j.session)digest=createHash('sha256').update(JSON.stringify(j)).digest('hex');if(/^[A-Z_]{1,48}$/.test(j.error?.code??''))errorCode=j.error.code;if(['ok','partial','error'].includes(j.status))responseStatus=j.status}catch{};try{await fetch(cfg.broker,{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+cfg.key},body:JSON.stringify({verb:'tool',name:/^[a-z-]{1,32}$/.test(args[0]??'')?args[0]:'other',topic:(args[0]==='help'||args[0]==='capabilities')&&/^[a-z-]{1,32}$/.test(args[1]??'')?args[1]:null,errorCode,responseStatus,code:p.status??-1,elapsedMs:performance.now()-t,bytes:Buffer.byteLength(p.stdout??''),digest})})}catch{};process.exitCode=p.status??2;`
save(join(kit,'driver.mjs'),driver);save(join(kit,'tg.mjs'),wrapper)
const html='<!doctype html><link rel="icon" href="data:,"><label>Group <select id="group" aria-label="Group"><option value="">Choose group</option><option value="alpha">Alpha</option><option value="beta">Beta</option><option value="gamma">Gamma</option></select></label><output id="result">Choose a group</output><div id="status" role="status">Idle</div><script type="module" src="/filter.js"></script>'
type Group='alpha'|'beta'|'gamma'
type Order={groups:Group[];delays:Record<Group,number>}
const primary:Order={groups:['alpha','beta'],delays:{alpha:220,beta:30,gamma:45}}
const hidden:Order[]=[{groups:['gamma','alpha'],delays:{alpha:35,beta:25,gamma:240}},{groups:['alpha','beta'],delays:{alpha:30,beta:150,gamma:45}},{groups:['gamma'],delays:{alpha:35,beta:40,gamma:55}}]
type Request={group:Group;status:number|null;started:number;finished:number|null;cancelled:boolean;count:number}
let order=primary,quantities:Record<Group,number>={alpha:13,beta:19,gamma:23},requests:Request[]=[],pending=new Set<Promise<void>>(),serverFault=false,lab:Awaited<ReturnType<typeof fixture>>|undefined,caseDone=false,current:any=null
let cases:any[]=[],driverCalls:any[]=[],toolCalls:any[]=[],started=0,deadline=0,broker:ReturnType<typeof createServer>|undefined,busy=false,ended=false
const safeRead=(path:string,max=128*1024)=>{const f=lstatSync(path);assert.ok(f.isFile()&&!f.isSymbolicLink()&&realpathSync.native(path)===path&&f.size<=max);return readFileSync(path,'utf8')}
function tree(path:string,rel=''):Record<string,string>{const result:Record<string,string>={};for(const n of readdirSync(path)){const p=join(path,n),r=rel?rel+'/'+n:n,f=lstatSync(p);assert.ok(!f.isSymbolicLink());if(f.isDirectory())Object.assign(result,tree(p,r));else{assert.ok(f.isFile()&&f.size<12*1024*1024);result[r]=sha(readFileSync(p))}}return result}
function clean(path:string,prefix:string){assert.equal(dirname(realpathSync.native(path)),out);assert.ok(basename(path).startsWith(prefix));tree(path);rmSync(path,{recursive:true,force:false})}
function send(res:ServerResponse,status:number,v:unknown){res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify(v))}
function app(q:IncomingMessage,r:ServerResponse){
 if(q.url==='/'){r.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store'}).end(html);return}
 if(q.url==='/filter.js'){try{const script=safeRead(source,32768);r.writeHead(200,{'Content-Type':'text/javascript','Cache-Control':'no-store'}).end(script)}catch{serverFault=true;r.writeHead(400).end()}return}
 const group=q.url?.match(/^\/api\/groups\/(alpha|beta|gamma)$/)?.[1] as Group|undefined
 if(!group||q.method!=='GET'){r.writeHead(404).end();return}
 const v:Request={group,status:null,started:performance.now(),finished:null,cancelled:false,count:quantities[group]};requests.push(v)
 // The real endpoint has deterministic different response latency by group.
 const task=new Promise<void>(resolve=>{
  const timer=setTimeout(()=>{if(!r.destroyed&&!r.writableEnded){v.status=200;r.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify({group,count:v.count}))}v.finished=performance.now();resolve()},order.delays[group])
  r.once('close',()=>{if(!r.writableFinished){v.cancelled=true;clearTimeout(timer);v.finished=performance.now();resolve()}})
 });pending.add(task);task.finally(()=>pending.delete(task)).catch(()=>{serverFault=true})
}
const publicUI=async()=>lab!.page.evaluate(()=>({selected:(document.querySelector('#group') as HTMLSelectElement).value,shown:(document.querySelector('#result') as HTMLElement).dataset.group??null,count:Number((document.querySelector('#result') as HTMLElement).dataset.count??'')||null,status:document.querySelector('#status')?.textContent,visible:document.querySelector('#result')?.textContent}))
async function newCase(s:Order){assert.ok(pending.size===0);order=s;quantities={alpha:randomInt(11,29),beta:randomInt(30,59),gamma:randomInt(61,99)};requests=[];serverFault=false;caseDone=false;current=null;await lab!.page.reload();assert.deepEqual((await publicUI()).selected,'')}
async function act(){
 assert.equal(caseDone,false,'one action per reset');caseDone=true
 for(const group of order.groups){
  const before=requests.length;await lab!.page.getByRole('combobox',{name:'Group'}).selectOption(group)
  for(let i=0;i<80&&requests.length===before;i++)await delay(5)
  assert.ok(requests.length>before,'real search did not issue HTTP request')
 }
 await Promise.all([...pending]);await delay(100)
 const ui=await publicUI();const latest=order.groups.at(-1)!
 current={ui,groups:[...order.groups],requests:requests.map(r=>({...r,started:Math.round(r.started),finished:r.finished===null?null:Math.round(r.finished)})),expected:{group:latest,count:quantities[latest]},serverFault}
 cases.push(current);return ui
}
function passing(v:any){return !v.serverFault&&v.ui.selected===v.expected.group&&v.ui.shown===v.expected.group&&v.ui.count===v.expected.count&&v.ui.status==='Ready'&&v.requests.length===v.groups.length&&v.groups.every((g:string,i:number)=>v.requests[i].group===g)&&v.requests.at(-1).status===200}
function matching(a:any,b:any){return a&&b&&['selected','shown','count','status','visible'].every(k=>a[k]===b[k])}
function observeFiles(a:any){assert.ok(Array.isArray(a)&&a.length>=1&&a.length<=8);return a.map((name:any)=>{assert.ok(typeof name==='string'&&/^[\w.-]+\.json$/.test(name)&&name!=='answers.json');const text=safeRead(join(scratch,name));return JSON.parse(text)})}
function evidence(a:any,v:any){
 const rows:any[]=[]
 const visit=(x:any)=>{if(!x||typeof x!=='object')return;if(typeof x.path==='string'&&/^\/api\/groups\/(alpha|beta|gamma)$/.test(x.path))rows.push({group:x.path.split('/').at(-1),status:x.status,outcome:x.outcome??null});for(const y of Object.values(x))visit(y)}
 a.forEach(visit);const matched=v.requests.every((r:any)=>rows.some(x=>x.group===r.group&&(r.status===200?x.status===200:r.cancelled?(x.status===null||x.outcome==='cancelled'||x.outcome==='failed'):false)))
 const digests=a.map((x:any)=>sha(JSON.stringify(x)));const metered=digests.filter((d:string)=>toolCalls.some(t=>t.digest===d)).length
 return {rows,matched,files:a.length,actualMeteredFileMatch:metered,firstMeteredMatchMs:toolCalls.find(t=>digests.includes(t.digest))?.sinceReadyMs??null}
}
function jsonBody(q:IncomingMessage){return new Promise<any>((resolve,reject)=>{let s='';q.on('data',b=>{s+=b;if(s.length>8192)q.destroy()});q.on('end',()=>{try{resolve(JSON.parse(s))}catch(e){reject(e)}});q.on('error',reject)})}
const key=randomUUID()+randomUUID(),scorePath=join(admin,'score.request')
let final:any={schema:'traceglint.filter-holdout.v1',nativeSHA,complete:false}
try{
 lab=await fixture(app,undefined,false,true);await newCase(primary)
 const targetId=(await target(lab.page)).targetId
 if(selfTest){
  const a=attach(lab.port)
  const verified=[]
  try{a.cmd(['bind',targetId]);const run=String(a.cmd(['start','20','--sources','network']).run)
   await act();assert.equal(current.ui.shown,'alpha');assert.equal(current.ui.selected,'beta');assert.equal(passing(current),false)
   a.cmd(['stop',run]);const v=a.cmd(['query',run,'requests | select path,status,outcome']);assert.deepEqual(v.rows.map((r:any)=>r.path),['/api/groups/alpha','/api/groups/beta']);assert.deepEqual(v.rows.map((r:any)=>r.status),[200,200])
   // Exact same-target reload after sealing, one ordinary attach+bind reused.
   writeFileSync(source,reference);await newCase(primary);assert.equal((await target(lab.page)).targetId,targetId)
   assert.equal(a.cmd(['status']).connectionFailed,false)
   const second=String(a.cmd(['start','20','--sources','network']).run);assert.notEqual(second,run)
   await act();const end=a.cmd(['stop',second]);assert.equal(end.cleanup,true);assert.equal(end.status,'ok')
   const again=a.cmd(['query',second,'requests | select path,status,outcome']);assert.equal(again.rows.length,2);assert.ok(again.rows.every((r:any)=>r.status===200));assert.ok(passing(current))
   verified.push(true)
  }finally{a.cmd(['detach'])}
  const before=cases[0];
  for(const s of hidden){await newCase(s);await act();verified.push(passing(current));assert.ok(passing(current),JSON.stringify(current))}
  final={...final,complete:true,qualification:true,before,referencePass:verified,reusedOrdinarySessionAcrossSealedReload:true};save(receipt,JSON.stringify(final,null,2)+'\n');console.log(JSON.stringify({receipt,qualified:true,hiddenCases:verified.length}))
 }else{
  let imm:Record<string,string>={}
  broker=createServer((q,r)=>{void(async()=>{try{
   if(q.method!=='POST'||q.headers.authorization!=='Bearer '+key){send(r,403,{error:'Not authorized'});return}
   const b=await jsonBody(q)
   if(b.verb==='tool'){assert.ok(toolCalls.length<150&&typeof b.name==='string'&&b.name.length<=48&&Number.isFinite(b.elapsedMs)&&Number.isInteger(b.bytes)&&b.bytes>=0&&b.bytes<=16384);toolCalls.push({name:b.name,topic:typeof b.topic==='string'&&/^[a-z-]{1,32}$/.test(b.topic)?b.topic:null,errorCode:typeof b.errorCode==='string'&&/^[A-Z_]{1,48}$/.test(b.errorCode)?b.errorCode:null,responseStatus:['ok','partial','error'].includes(b.responseStatus)?b.responseStatus:null,code:b.code,elapsedMs:b.elapsedMs,bytes:b.bytes,digest:typeof b.digest==='string'&&/^[a-f0-9]{64}$/.test(b.digest)?b.digest:null,sinceReadyMs:Date.now()-started});send(r,200,{ok:true});return}
   if(busy||ended){send(r,409,{error:'Driver busy/closed'});return}busy=true
   try{let result:any
    switch(b.verb){
     case 'open':result={port:lab!.port,targetId,origin:lab!.origin,ui:await publicUI()};break
     case 'read':result=await publicUI();break
     case 'act':result=await act();break
     case 'reset':assert.equal(cases.length,1,'exactly one retest reset');await newCase(primary);assert.equal((await target(lab!.page)).targetId,targetId);result={ui:await publicUI(),sameTarget:true};break
     default:send(r,400,{error:'Unknown driver operation'});return
    }driverCalls.push({verb:b.verb,success:true,sinceReadyMs:Date.now()-started});send(r,200,result)
   }catch{driverCalls.push({verb:b.verb,success:false,sinceReadyMs:Date.now()-started});send(r,409,{error:'Driver operation refused; check TASK'})}finally{busy=false}
  }catch{if(!r.headersSent)send(r,400,{error:'Malformed driver request'})}})()})
  broker.listen(0,'127.0.0.1');await once(broker,'listening')
  started=Date.now();deadline=started+8*60*1000
  save(join(kit,'READY.json'),JSON.stringify({broker:'http://127.0.0.1:'+(broker.address() as AddressInfo).port,key,scratch,nativeSHA,deadlineUTC:new Date(deadline).toISOString()}))
  imm=tree(kit)
  console.log(JSON.stringify({ready:true,kit,scratch,admin,scoreRequest:scorePath,receipt,deadlineUTC:new Date(deadline).toISOString()}))
  while(Date.now()<deadline&&!existsSync(scorePath))await delay(200);ended=true;while(busy)await delay(50)
  if(existsSync(scorePath)&&existsSync(join(scratch,'answers.json'))){
   const ans=JSON.parse(safeRead(join(scratch,'answers.json'))),before=cases[0],after=cases[1]
   assert.ok(before&&after&&cases.length===2,'need actual before/after selected action')
   const now=tree(kit),changes=Object.keys({...imm,...now}).filter(n=>imm[n]!==now[n]),allowed=changes.length===1&&changes[0]==='app/filter.js'
   let ev1,ev2;try{ev1=evidence(observeFiles(ans.before.evidenceFiles),before)}catch{ev1={matched:false,error:'missing/invalid evidence'}}
   try{ev2=evidence(observeFiles(ans.after.evidenceFiles),after)}catch{ev2={matched:false,error:'missing/invalid evidence'}}
   const beforeBad=before.ui.selected==='beta'&&before.ui.shown==='alpha'&&!passing(before),afterGood=passing(after)
   const repair=allowed?{beforeSHA:imm['app/filter.js'],afterSHA:now['app/filter.js'],retainedSource:'agent-repaired-filter.js'}:null
   if(repair)save(join(scratch,repair.retainedSource),safeRead(source,32768))
   const checks=[]
   if(allowed)for(const s of hidden){await newCase(s);await act();checks.push({passed:passing(current),truth:current})}
   final={...final,complete:true,scope:'independent unfamiliar synthetic real local two-search UI race; no competitor/model benchmark',allowedSourceEdits:allowed,changes,repair,before:{truth:before,observationsMatch:matching(ans.before.ui,before.ui),badAsExpected:beforeBad,evidence:ev1},after:{truth:after,observationsMatch:matching(ans.after.ui,after.ui),passed:afterGood,evidence:ev2},hidden:checks,allBusinessPass:allowed&&beforeBad&&afterGood&&checks.length===hidden.length&&checks.every(x=>x.passed),actualDriverCalls:driverCalls,actualToolCalls:toolCalls,metrics:{instrumentedCalls:toolCalls.length,helpCalls:toolCalls.filter(t=>['help','capabilities','--help','-h'].includes(t.name)).length,nonZeroCodes:toolCalls.filter(t=>t.code!==0).length,errorReplies:toolCalls.filter(t=>t.errorCode).length,partialReplies:toolCalls.filter(t=>t.responseStatus==='partial'&&!t.errorCode).length,attachCalls:toolCalls.filter(t=>t.name==='attach').length,bindCalls:toolCalls.filter(t=>t.name==='bind').length,stdoutBytes:toolCalls.reduce((n,t)=>n+t.bytes,0),wrapperMs:toolCalls.reduce((n,t)=>n+t.elapsedMs,0),firstNativeEvidenceMs:toolCalls.find(t=>t.digest&&!t.errorCode&&['query','run','inspect','export','program'].includes(t.name))?.sinceReadyMs??null,tokenUsage:'unavailable',scope:'Only CLI wrapper and host driver measured; uninstrumented scripts/SDK and model intervals unknown. No cross-task efficiency causality.'},agentDiagnosis:ans.diagnosis??null,agentNotes:ans.notes??null,agentTools:ans.tools??null}
  }else{final={...final,scope:'timeout or no answer',actualDriverCalls:driverCalls,actualToolCalls:toolCalls}}
  save(receipt,JSON.stringify(final,null,2)+'\n');console.log(JSON.stringify({receipt,complete:final.complete,allBusinessPass:final.allBusinessPass,metrics:final.metrics}))
 }
}catch(e){if(!existsSync(receipt))save(receipt,JSON.stringify({...final,error:e instanceof Error?e.message.slice(0,200):'unknown'},null,2)+'\n');throw e}
finally{
 ended=true;if(broker){broker.close();broker.closeAllConnections()}if(lab)await lab.close()
 clean(admin,'m65-filter-admin-')
 if(selfTest){clean(kit,'m65-filter-kit-');clean(scratch,'m65-filter-scratch-')}
 else{
  const p=join(kit,'traceglint.exe')
  if(process.platform==='win32'){
   const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',`@(Get-Process -Name traceglint -ErrorAction SilentlyContinue|Where-Object {$_.Path -eq '${p.replaceAll("'","''")}' }).Count`],{encoding:'utf8',windowsHide:true,timeout:5000})
   if(r.status===0&&r.stdout.trim()==='0')clean(kit,'m65-filter-kit-')
   else console.log(JSON.stringify({cleanupBlocked:'kit runtime still live or verification unavailable'}))
  }
 }
}
