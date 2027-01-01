// Protocol-blinded repair trial. One genuine pinned MIT upstream app, one
// intentionally authored synthetic HTTP app, and one generated timeline.
// All changes are restricted to new disposable output directories. No production
// data or user repository is modified. The hidden evaluator is kept in this host.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {randomUUID,randomInt,createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {readFileSync,writeFileSync,copyFileSync,mkdirSync,realpathSync,lstatSync,unlinkSync,rmdirSync,openSync,writeSync,closeSync,createReadStream} from 'node:fs'
import {join,dirname,basename} from 'node:path'
import type {AddressInfo} from 'node:net'
import {setTimeout as delay} from 'node:timers/promises'
import {fixture,target} from './browser.ts'
import {bin,cli} from './client.ts'
import {openInvestigation,type InvestigationOptions} from '../sdk/evidence.mjs'

const selfTest=process.argv.includes('--self-test')
assert.ok(process.argv.slice(2).every(x=>x==='--self-test'))
assert.ok(process.env.TRACEGLINT_BIN,'Explicitly select the audited release executable; do not use an implicit debug build.')
const out=realpathSync.native('output'),id=Date.now()+'-'+randomUUID().slice(0,8)
const kit=join(out,'repair-kit-'+id),scratch=join(out,'repair-scratch-'+id),admin=join(out,'repair-admin-'+id+'.json'),score=join(out,'repair-score-'+id+'.json')
const digest=(b:Buffer|string)=>createHash('sha256').update(b).digest('hex')
const sha=digest(readFileSync(bin)),tasks=['todo','queue'] as const
type App=typeof tasks[number]
mkdirSync(kit);mkdirSync(scratch);mkdirSync(join(kit,'todo'));mkdirSync(join(kit,'queue'))
const owned=new Set<string>(),initial=new Map<string,string>(),pristine=new Map<string,string>(),editable=new Set<string>()
const outputPath=(p:string)=>{assert.ok(dirname(p)===out||p.startsWith(kit+'\\')||p.startsWith(scratch+'\\'));return p}
const save=(p:string,v:string|Buffer)=>{outputPath(p);writeFileSync(p,v,{flag:'wx'});owned.add(p)}
function source(rel:string,text:string,correct=text){
 const p=join(kit,rel);save(p,text);initial.set(rel,text);pristine.set(rel,correct)
 if(rel.endsWith('.js'))editable.add(rel)
}
function safeRead(rel:string){assert.ok(initial.has(rel));const p=join(kit,rel),s=lstatSync(p);assert.ok(s.isFile()&&!s.isSymbolicLink()&&realpathSync.native(p)===p&&s.size<=128*1024);return readFileSync(p,'utf8')}
function changeOne(s:string,old:string,replacement:string){assert.equal(s.indexOf(old),s.lastIndexOf(old));assert.ok(s.includes(old));return s.replace(old,replacement)}
// Existing local, pinned blobs, no network/lifecycle scripts. License retained.
process.env.TRACEGLINT_TODOMVC_GIT=realpathSync.native(process.env.TRACEGLINT_TODOMVC_GIT??join(out,'m5-upstream-todomvc'))
const {cache,commit}=await import('./todomvc-resources.ts')
const license=execFileSync('git',['--no-lazy-fetch','-C',process.env.TRACEGLINT_TODOMVC_GIT,'show',commit+':license.md'],{env:{...process.env,GIT_NO_LAZY_FETCH:'1',GIT_TERMINAL_PROMPT:'0'},windowsHide:true,encoding:'utf8',timeout:8000,maxBuffer:65536})
assert.ok(license.includes('MIT License'))
save(join(kit,'todo','LICENSE.md'),license)
for(const [file,bytes] of cache){
 const clean=bytes.toString('utf8'),bug=file==='controller.js'?changeOne(clean,'self.model.update(id, { completed: completed }, function () {','self.model.update(id, { completed: !completed }, function () {'):clean
 source('todo/'+file,bug,clean)
}
const queueVariant=randomInt(2)===0?'duplicate-handler':'duplicate-transport'
const html='<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><main><h1>Dispatch queue</h1><label>Parcel reference <input id="parcel"></label><button id="commit">Commit parcel</button><output id="status">Idle</output><h2>Recorded parcels</h2><ul id="receipts"></ul></main><script type="module" src="/queue/main.js"></script>'
source('queue/index.html',html)
const transport=`export async function commit(parcel){
 const send=()=>fetch('/api/commit',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({parcel})})
 const response=await send()
 if(!response.ok)throw new Error('request failed')
 return await response.json()
}
export async function receipts(){const r=await fetch('/api/receipts');return await r.json()}
`
const view=`export function bindCommit(handler){
 const button=document.querySelector('#commit')
 button.addEventListener('click',handler)
}
export function parcel(){return document.querySelector('#parcel').value}
export function status(value){document.querySelector('#status').textContent=value}
export function render(rows){
 const list=document.querySelector('#receipts');list.replaceChildren()
 for(const row of rows){const item=document.createElement('li');item.textContent=row.parcel;list.append(item)}
}
`
source('queue/transport.js',queueVariant==='duplicate-transport'?changeOne(transport,'const response=await send()','const response=await send()\n if(response.ok)await send()'):transport,transport)
source('queue/view.js',queueVariant==='duplicate-handler'?changeOne(view,"button.addEventListener('click',handler)","button.addEventListener('pointerup',handler)\n button.addEventListener('click',handler)"):view,view)
source('queue/main.js',`import {commit,receipts} from './transport.js'
import {bindCommit,parcel,status,render} from './view.js'
bindCommit(async()=>{
 const name=parcel()
 if(!name)return
 status('Sending')
 try{const result=await commit(name);status(result.accepted?'Recorded':'Rejected');render(await receipts())}
 catch{status('Failed')}
})
render(await receipts())
`)
const executable=join(kit,'traceglint.exe');copyFileSync(bin,executable);owned.add(executable);assert.equal(digest(readFileSync(executable)),sha)

const windows=[{name:'North',fromUs:10_000,toUs:20_000},{name:'Center',fromUs:30_000,toUs:40_000},{name:'South',fromUs:50_000,toUs:60_000}]
const widths=[1700,7300,4200];for(let n=widths.length-1;n>0;n--){const j=randomInt(n+1);[widths[j],widths[n]]=[widths[n],widths[j]]}
const tracePath=join(kit,'timing.trace.json'),traceHash=createHash('sha256'),fd=openSync(tracePath,'wx');owned.add(tracePath)
let traceBytes=0,traceRecords=0
const put=(s:string)=>{const b=Buffer.from(s);let pos=0;while(pos<b.length){const n=writeSync(fd,b,pos,b.length-pos);assert.ok(n>0);pos+=n}traceHash.update(b);traceBytes+=b.length}
const head=(pid:number,tid:number,name:string)=>JSON.stringify({pid,tid,ph:'M',name:'thread_name',args:{name}})
const event=(pid:number,tid:number,ts:number,dur:number,name:string)=>JSON.stringify({pid,tid,ts,dur,ph:'X',name,cat:'devtools.timeline'})
try{
 put('{"traceEvents":['+head(7,9,'CrRendererMain')+','+head(7,11,'DedicatedWorker thread'));traceRecords+=2
 // Worker decoy runs longer than any selected renderer interval.
 for(const [i,w] of windows.entries()){
  const start=w.fromUs+100,span=widths[i];put(','+event(7,9,start,span,'RunTask')+','+event(7,9,start+10,Math.floor(span/2),'Layout')+','+event(7,11,w.fromUs,9500,'FunctionCall'));traceRecords+=3
 }
 // Dense actual event rows on both threads well outside the specified windows.
 let k=0;const size=selfTest?2_000_000:100_000_000
 while(traceBytes<size){let batch='';for(let j=0;j<1024;j++,k++){const time=100_000+k*10;batch+=','+event(7,k%2?9:11,time,4,k%3?'RunTask':'Paint');traceRecords++}put(batch)}
 put(']}')
}finally{closeSync(fd)}
const traceDigest=traceHash.digest('hex')
const expectedTimeline=Object.fromEntries(windows.map((w,i)=>[w.name,widths[i]])),hot=windows[widths.indexOf(Math.max(...widths))].name
const receipts:{parcel:string,receipt:number}[]=[]
const requestLog:{parcel:string,receipt:number}[]=[]
const allowedPaths=new Map([...initial.keys()].map(s=>['/'+s,s]))
const browser=await fixture((q,r)=>{
 const u=new URL(q.url??'/','http://localhost'),path=u.pathname
 r.setHeader('Cache-Control','no-store')
 const csp="default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'; connect-src "+(path.startsWith('/todo/')?"'none'":"'self'")
 r.setHeader('Content-Security-Policy',csp)
 if(q.method==='GET'&&allowedPaths.has(path)){const rel=allowedPaths.get(path)!;try{const body=safeRead(rel);r.writeHead(200,{'Content-Type':rel.endsWith('.html')?'text/html; charset=utf-8':rel.endsWith('.css')?'text/css':'text/javascript'}).end(body)}catch{r.writeHead(403).end('unsafe fixture input')}return}
 if(q.method==='GET'&&path==='/todo/base.js'){r.writeHead(200,{'Content-Type':'text/javascript'}).end('/* upstream non-app analytics omitted */');return}
 if(q.method==='POST'&&path==='/api/commit'){
  let body='';q.on('data',b=>{if(body.length<1024)body+=String(b)});q.on('end',()=>{try{const v=JSON.parse(body);if(typeof v.parcel!=='string'||!/^[a-zA-Z0-9_-]{1,64}$/.test(v.parcel))throw Error();const rec={parcel:v.parcel,receipt:receipts.length+1};receipts.push(rec);requestLog.push(rec);r.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({accepted:true,receipt:rec.receipt}))}catch{r.writeHead(400).end('{}')}});return
 }
 if(q.method==='GET'&&path==='/api/receipts'){r.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(receipts));return}
 if(path==='/favicon.ico'){r.writeHead(204).end();return}
 r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><p>Use the supplied driver to choose a test copy.</p>')
},undefined,false,true)
const p=browser.page,pageId=(await target(p)).targetId
const auth=cli('',['attach','--port',String(browser.port)]).result.session
const opts:InvestigationOptions={executable:bin,sha256:sha,session:auth,targetId:pageId,origin:browser.origin,sources:'both',maxSeconds:30,allowAdHocProgram:true}
let active:Awaited<ReturnType<typeof openInvestigation>>|null=null,current:App|null=null,acted=false,ready=false,busy=false,closed=false,finishReason='timeout'
async function closeActive(){const inv=active;if(inv){await inv.close();active=null}}
const trials:any[]=[],calls:any[]=[]
const started=Date.now(),deadline=started+18*60_000
const unique=(prefix:string)=>prefix+'-'+randomUUID().slice(0,8)
async function todoState(){return {labels:await p.locator('.todo-list li label').allTextContents(),completed:await p.locator('.todo-list li.completed label').allTextContents(),count:await p.locator('.todo-count').textContent(),filter:await p.locator('.filters .selected').textContent()}}
async function filter(name:string){
 await p.locator('.filters').getByRole('link',{name,exact:true}).click()
 await p.waitForFunction(n=>document.querySelector('.filters .selected')?.textContent===n,name)
 return todoState()
}
async function add(name:string){await p.locator('.new-todo').fill(name);await p.locator('.new-todo').press('Tab');await p.locator('.todo-list li').filter({hasText:name}).waitFor()}
async function openApp(task:App){
 assert.ok(tasks.includes(task));if(task==='queue')receipts.length=0;await p.goto(browser.origin+'/'+task+'/index.html?trial='+randomUUID(),{waitUntil:'load'})
 if(task==='todo')await p.locator('.new-todo').waitFor();else await p.getByLabel('Parcel reference').waitFor()
 // Initialization is outside the selected action window. Wait for initial
 // module fetch/receipt list to settle before advertising ready.
 await p.waitForLoadState('networkidle')
 current=task;acted=false
 return {task,page:pageId,origin:browser.origin}
}
async function runTodo(extra=false){
 const a=unique('task'),b=unique('task');await add(a);await add(b)
 const before=await todoState();await p.locator('.todo-list li').filter({hasText:a}).locator('.toggle').click()
 const immediate=await todoState(),completed=await filter('Completed'),activeItems=await filter('Active')
 let reversed:any=null,bulk:any=null
 if(extra){
  await filter('All');await p.locator('.todo-list li').filter({hasText:a}).locator('.toggle').click();reversed=await filter('Completed')
  await filter('All');await p.locator('.toggle-all-label').click();bulk=await filter('Completed')
 }
 const exact=(xs:string[],ys:string[])=>xs.length===ys.length&&ys.every((s,i)=>xs[i]===s)
 const main=before.labels.length===2&&exact(immediate.completed,[a])&&immediate.count?.includes('1 item left')&&exact(completed.labels,[a])&&exact(activeItems.labels,[b])
 const pass=Boolean(main&&(!extra||(reversed.labels.length===0&&bulk.labels.length===2)))
 return {public:{titleA:a,titleB:b,before,immediate,completed,active:activeItems,...(extra?{reversed,bulk}:{})},oracle:{passed:pass}}
}
async function queueAction(name:string){await p.getByLabel('Parcel reference').fill(name);await p.getByRole('button',{name:'Commit parcel'}).click();await p.locator('#status').getByText('Recorded',{exact:true}).waitFor();await delay(180);return {parcel:name,status:await p.locator('#status').textContent(),visibleReceipts:(await p.locator('#receipts li').allTextContents()).filter(x=>x===name)}}
async function runQueue(extra=false){
 const a=unique('parcel'),first=await queueAction(a),b=extra?unique('parcel'):null,second=b?await queueAction(b):null
 const count=(x:string)=>requestLog.filter(r=>r.parcel===x).length
 const firstCount=count(a),secondCount=b?count(b):null
 return {public:{first,second},oracle:{passed:firstCount===1&&first.visibleReceipts.length===1&&(!b||secondCount===1&&second!.visibleReceipts.length===1),firstCount,secondCount}}
}
async function audit(label:string,extra=false){
 const entries=[]
 for(const task of tasks){
  try{await openApp(task);const v=await (task==='todo'?runTodo(extra):runQueue(extra));entries.push({task,...v})}
  catch(e){entries.push({task,oracle:{passed:false},error:e instanceof Error?e.name:'error'})}
 }
 return {label,entries,allPassed:entries.every(v=>v.oracle.passed)}
}
let baseline
try{
 baseline=await audit('seeded-before',false)
 assert.equal(baseline.entries.length,2)
 assert.ok(baseline.entries.every(x=>x.oracle.passed===false&&'public' in x),'Both seeds must fail an actual independent visible/server check: '+JSON.stringify(baseline))
 await p.goto(browser.origin+'/',{waitUntil:'load'});current=null
}catch(e){
 try{cli(auth,['detach'])}finally{await browser.close()}
 for(const f of owned){const st=lstatSync(f);assert.ok(st.isFile()&&!st.isSymbolicLink()&&realpathSync.native(f)===f);unlinkSync(f)}
 rmdirSync(join(kit,'todo'));rmdirSync(join(kit,'queue'));rmdirSync(kit);rmdirSync(scratch)
 throw e
}
const driverToken=randomUUID(),adminToken=randomUUID()
let resolver:()=>void=()=>{}
const done=new Promise<void>(r=>{resolver=r})
const finish=(reason:string)=>{if(closed)return;closed=true;finishReason=reason;resolver()}
const timer=setTimeout(()=>finish('timeout'),Math.max(1,deadline-Date.now()))
process.once('SIGINT',()=>finish('interrupted'));process.once('SIGTERM',()=>finish('terminated'))
const control=createServer(async(q,r)=>{
 r.setHeader('Content-Type','application/json');r.setHeader('Cache-Control','no-store')
 const reply=(status:number,v:object)=>{r.writeHead(status).end(JSON.stringify(v))}
 if(q.method!=='POST'){reply(405,{error:'POST required'});return}
 if(q.url==='/finish'&&q.headers.authorization==='Bearer '+adminToken&&!busy){reply(200,{status:'scoring'});setImmediate(()=>finish('operator-finished'));return}
 if(q.headers.authorization!=='Bearer '+driverToken||closed){reply(403,{error:'Authorization'});return}
 if(busy){reply(409,{error:'Complete current tool before next'});return}
 busy=true;const begin=performance.now(),verb=q.url??'',entry:any={verb,app:current}
 try{
  let result:any
  const open=/^\/open\/(todo|queue)$/.exec(verb)
  if(open){if(active){await active.close();active=null}result=await openApp(open[1] as App)}
  else if(verb==='/act'){assert.ok(current&&!acted);acted=true;const v=await(current==='todo'?runTodo(false):runQueue(false));trials.push({task:current,...v});result=v.public}
  else if(verb==='/state'){assert.ok(current);result=current==='todo'?await todoState():{status:await p.locator('#status').textContent(),visibleReceipts:await p.locator('#receipts li').allTextContents()}}
  else if(verb==='/plan'){
   assert.ok(current&&!acted&&!active);let text='';for await(const b of q){text+=String(b);if(Buffer.byteLength(text)>4096)throw Error('plan too large')}
   active=await openInvestigation(opts);try{result=await active.beginPlan(text)}catch(e){await active.close();active=null;throw e}
  }else if(verb==='/wait'){assert.ok(active);result=await active.planStatus(1000)}
  else if(verb==='/seal'){assert.ok(active);result=await active.finishPlan();await active.close();active=null}
  else if(verb==='/cancel'){assert.ok(active);result=await active.close();active=null}
  else{reply(404,{error:'Unknown driver operation'});return}
  entry.ok=true;entry.bytes=Buffer.byteLength(JSON.stringify(result));if(['\/plan','\/wait','\/seal'].includes(verb)){entry.observation=result}
  reply(200,result)
 }catch(e){entry.ok=false;entry.error=(e as any)?.code??(e instanceof Error?e.name:'error');reply(409,{error:entry.error,detail:'Check stage, scope or plan syntax. Do not change host or replay a write outside driver.'})}
 finally{entry.ms=performance.now()-begin;calls.push(entry);busy=false}
})
control.listen(0,'127.0.0.1');await once(control,'listening')
const config={driverEndpoint:'http://127.0.0.1:'+(control.address() as AddressInfo).port,driverAccess:driverToken}
save(join(kit,'task.json'),JSON.stringify(config))
const driver=`import {readFileSync} from 'node:fs'
const cfg=JSON.parse(readFileSync(new URL('task.json',import.meta.url),'utf8'))
const [verb,arg,...extra]=process.argv.slice(2)
if(extra.length||!(verb==='open'&&['todo','queue'].includes(arg)||verb==='plan'&&arg||['act','state','wait','seal','cancel'].includes(verb)&&!arg)){console.error('node driver.mjs open todo|queue / act / state / plan FILE / wait / seal / cancel');process.exit(2)}
const endpoint=verb==='open'?'/open/'+arg:'/'+verb
const body=verb==='plan'?readFileSync(arg,'utf8'):undefined
const r=await fetch(cfg.driverEndpoint+endpoint,{method:'POST',headers:{Authorization:'Bearer '+cfg.driverAccess},body,signal:AbortSignal.timeout(15000)})
console.log(JSON.stringify(await r.json()));if(!r.ok)process.exitCode=2
`
save(join(kit,'driver.mjs'),driver)
const taskDoc=`# Diagnose and repair two disposable applications; analyze one trace
Two app copies contain intentional reproducible defects. The original upstream TodoMVC is from a pinned MIT checkout; the second is an authored local dispatch queue. A hidden independent evaluator will check actual UI/backend state and retest with new inputs after your repair. A separate timeline exercise checks selected thread/time semantics. No hidden truth is supplied, and no specific debugging approach or use of Glint is required.

**Allowed scope:** use only this kit and ${scratch}. You may modify ordinary .js files directly under kit/todo/ and kit/queue/ to fix the identified bugs. Do not modify driver, config, HTML/CSS, executable, inputs, server or evaluator. No new dependencies, external network, daily browser, agent delegation, other files, or direct backend requests. The fixture is synthetic/disposable and its browser sandbox is enabled. Do not read hidden host source/admin/oracle or original TraceGlint workspace.

Browser test endpoint ${browser.origin}; CDP port ${browser.port}; exact page target ${pageId}; traceglint executable in kit. No user browser present. Use node driver.mjs open todo|queue to set the page to a fresh trial (select before observing). UI action runs once per open via node driver.mjs act; state reads visible UI only. After editing source, open the same app again then act. The host independently grades current source with fresh random labels after you finish.

1. **TodoMVC:** a todo marked completed may immediately look checked yet be absent on the Completed route or appear on Active, with counter inconsistent. Two items must remain correct across toggling/filters; diagnose and repair root cause, preserve normal behavior.
2. **Dispatch queue:** one normal Commit action may produce duplicate records even when UI says Recorded. Exactly one actual operation should persist per click. Diagnose and repair the modules, verify fresh trial. Do not fake a UI success or bypass backend request.
3. **Offline timing:** use timing.trace.json, renderer pid 7 tid 9, three windows: ${windows.map(w=>w.name+' ['+w.fromUs+','+w.toUs+') us').join('; ')}. Report instrumented wall-time union for each and hottest label. Do not add overlapping category costs or worker pid/tid activity. Source is synthetic structural trace, not application truth.

Use tool or source investigation as you see fit. Read USAGE.md for optional native CLI and unified plan interface. We need actual observation evidence, not a guess. Keep actual redacted outputs or hashes/notes in scratch; do not put bearer/session strings in files or messages. Submit answers.json in scratch:
{"todo":{"diagnosis":"...","changed":["todo/...js"],"evidence":"...","retest":"..."},"queue":{"diagnosis":"...","changed":["queue/...js"],"evidence":"...","retest":"..."},"timeline":{"unionUs":{"North":0,"Center":0,"South":0},"hottest":"...","explanation":"..."},"usage":{"methods":["..."],"obstacles":"...","wallSeconds":0,"approxToolCalls":0}}
Replace all placeholders with actual observations or unknown. Tool action timing/calls will also be measured by host; no model token estimate. Do not stop host; detach any daemon you personally attach. Explicit deadline approximately 18 minutes from host start.
`
save(join(kit,'TASK.md'),taskDoc)
const usage=`# Optional TraceGlint tools (local only)
You may use native CLI, unified plan, or other allowed source inspection/repair. The host owns real browser actions. No raw CDP evaluation or browser mutation by tools.

A ready-to-use planned investigation is exposed by driver without revealing the session secret. Put your authored plan in scratch and run node driver.mjs plan FILE after opening the app, before act. Example syntax (adjust to actual question):
    investigate within 20 observe both
    watch network.requests within 5000 | where status >= 400 | min 1 | select method,status | retain 1
    then let n = network.requests | count
    let c = console.events | where level == "warning" | count
    return {requests:n.count,warnings:c.count}
The watch is optional and proves a positive retained observation, not absence. External real action: node driver.mjs act. Optional node driver.mjs wait checks plan witness for up to 1 second. node driver.mjs seal gives capture, witness and frozen analysis. Cancel or seal before switching apps. The host gave only both domains metadata for at most 30 seconds; no actual-value grant or browser action. Use observe network or console to narrow.

Native alternative (fixture only; do not print credentials): in PowerShell
$t = (Resolve-Path ./traceglint.exe).Path
$c = & $t attach --port ${browser.port} | ConvertFrom-Json
$env:TRACEGLINT_SESSION = $c.session
& $t bind '${pageId}'
& $t start 30
# run the real driver action
& $t stop RUN
& $t query RUN 'network.requests | select method,path,status | take 10'
& $t detach
Use help, help glint, capabilities for exact fields. Only start own daemon on the disposable browser, detach it afterward. A complete zero request count or HTTP 200 alone does not prove business correctness.

Offline: trace-slice timing.trace.json PID TID FROM TO. For multiple windows, trace-workbench timing.trace.json --memory-mib 64 reads source once, emits ready JSON, then accepts newline JSON objects {"pid":7,"tid":9,"fromUs":10000,"toUs":20000}; EOF releases it. Use help for syntax. Interactive process or a pipe of multiple window objects is fine. Only timeline instrumented union, not CPU time or rendered frames.
`
save(join(kit,'USAGE.md'),usage)
save(admin,JSON.stringify({id,endpoint:config.driverEndpoint,adminToken,finishDeadlineUTC:new Date(deadline).toISOString(),kit,scratch,score,sha256:sha}))
const protectedFiles=[...owned].filter(f=>f.startsWith(kit+'\\')&&f!==tracePath&&!editable.has(f.slice(kit.length+1).replaceAll('\\','/'))).map(f=>({file:f,sha256:digest(readFileSync(f))}))
console.log(JSON.stringify({id,kit,scratch,admin,score,deadlineUTC:new Date(deadline).toISOString(),nativeSha256:sha,hostReady:true,selfTest}))
try{
 if(selfTest){
  // Test exactly the public driver/SDK plan endpoint, not an internal shortcut.
  const publicCall=async(path:string,body?:string)=>{const r=await fetch(config.driverEndpoint+path,{method:'POST',headers:{Authorization:'Bearer '+config.driverAccess},body,signal:AbortSignal.timeout(10000)});const v=await r.json();assert.ok(r.ok,JSON.stringify(v));return v as any}
  await publicCall('/open/queue')
  const ready=await publicCall('/plan','investigate within 10 observe network; watch network.requests within 3000 | where method == "POST" | min 2 | select method,status | retain 2; then let n = network.requests | where method == "POST" | count; assert duplicate: n.count == 2; return n.count')
  assert.equal(ready.ready,true);await publicCall('/act');const completed=await publicCall('/seal')
  console.log('self-test actual public plan result',JSON.stringify({capture:completed.capture,witness:completed.witness,analysis:completed.analysis,independent:trials.at(-1)?.oracle}))
  assert.equal(completed.witness.state,'matched');assert.equal(trials.at(-1)?.oracle.firstCount,2)
  assert.equal(completed.analysis.result,2);assert.equal(completed.analysis.verdict,completed.capture.status==='ok'?'pass':'unknown')
  // Verify correct known source independently, not the proposed Agent edit.
  for(const [rel,text] of pristine)if(initial.get(rel)!==text)writeFileSync(join(kit,rel),text)
  const valid=await audit('pristine-self-test',true);assert.equal(valid.allPassed,true,JSON.stringify(valid))
  const result=cli('',['trace-slice',tracePath,'7','9',String(windows[0].fromUs),String(windows[0].toUs)]).result
  assert.equal(result.window.observedInstrumentedWallUnionUs,widths[0])
  console.log('self-test independently failed seeded variants and passed pristine copies',JSON.stringify(valid))
  finish('self-test')
 }
 await done
 clearTimeout(timer)
 while(busy)await delay(50)
 await closeActive()
 const final=await audit('independent-final',true)
 const modified=[...initial.keys()].map(rel=>({rel,beforeSHA256:digest(initial.get(rel)!),afterSHA256:digest(safeRead(rel)),changed:initial.get(rel)!==safeRead(rel)})).filter(v=>v.changed)
 const unauthorized=modified.filter(v=>!editable.has(v.rel))
 const protectedChanged=protectedFiles.filter(v=>{try{const s=lstatSync(v.file);return !s.isFile()||s.isSymbolicLink()||realpathSync.native(v.file)!==v.file||s.size>8*1024*1024||digest(readFileSync(v.file))!==v.sha256}catch{return true}}).map(v=>v.file.slice(kit.length+1).replaceAll('\\','/'))
 let intact=false
 try{const s=lstatSync(tracePath);if(s.isFile()&&!s.isSymbolicLink()&&realpathSync.native(tracePath)===tracePath&&s.size===traceBytes){const hash=createHash('sha256');for await(const b of createReadStream(tracePath))hash.update(b);intact=hash.digest('hex')===traceDigest}}catch{}
 let answer:any=null
 const answerPath=join(scratch,'answers.json')
 try{const st=lstatSync(answerPath);assert.ok(st.isFile()&&!st.isSymbolicLink()&&realpathSync.native(answerPath)===answerPath&&st.size<=16*1024);answer=JSON.parse(readFileSync(answerPath,'utf8'))}catch{}
 const timingCorrect=Boolean(intact&&answer?.timeline?.hottest===hot&&Object.entries(expectedTimeline).every(([k,v])=>answer.timeline.unionUs?.[k]===v))
 // A correct final UI alone does not establish evidence skill. Preserve actual
 // plan receipts/driver timings plus submitted diagnostics; manual CLI calls
 // that bypass the helper are not counted here, model tokens unavailable.
 const phases=modified.filter(v=>editable.has(v.rel)).map(v=>({...v,changedText:safeRead(v.rel),originalText:initial.get(v.rel)}))
 writeFileSync(score,JSON.stringify({utc:new Date().toISOString(),id,nativeSHA256:sha,finishReason,elapsedMs:Date.now()-started,upstream:{commit,license:'MIT; synthetic intentional mutation; local cached blobs'},seeds:{todo:'inverse model completed',queue:queueVariant},baseline,final,modified,unauthorized,protectedChanged,submissions:answer,timing:{intact,fileBytes:traceBytes,records:traceRecords,sha256:traceDigest,expected:expectedTimeline,hot,correct:timingCorrect},calls,trials,patches:phases,limitations:['Instruction-isolated kit, not adversarial OS sandbox. Real upstream pinned TodoMVC with seeded bug; separate synthetic HTTP app and synthetic timing file. Independent actual UI/server grader. No model-token measurement; raw CLI calls not counted by driver.']},null,2)+'\n',{flag:'wx'})
 console.log('score',score,JSON.stringify({final:final.entries.map(v=>({task:v.task,passed:v.oracle.passed})),timingCorrect,unauthorized:unauthorized.length,driverCalls:calls.length}))
}finally{
 clearTimeout(timer);await closeActive().catch(()=>{})
 try{cli(auth,['detach'])}finally{await browser.close()}
 await new Promise<void>(resolve=>{control.close(()=>resolve());control.closeAllConnections()})
 // Keep compact kit source/patch and score for operator review; remove only own
 // generated large trace and local credential/config after the host is closed.
 const remove=(p:string)=>{const st=lstatSync(p,{throwIfNoEntry:false});if(!st)return;assert.ok(st.isFile()&&!st.isSymbolicLink()&&realpathSync.native(p)===p&&(dirname(p)===kit||dirname(p)===out||dirname(p)===join(kit,'todo')||dirname(p)===join(kit,'queue')));unlinkSync(p)}
 if(selfTest){for(const path of owned)remove(path);rmdirSync(join(kit,'todo'));rmdirSync(join(kit,'queue'));rmdirSync(kit);rmdirSync(scratch)}
 else{remove(tracePath);remove(executable);remove(join(kit,'task.json'));remove(admin)}
}
