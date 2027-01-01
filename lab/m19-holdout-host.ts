// Protocol-blinded holdout: randomized independent browser investigations.
// Hidden variants/oracle stay in this process until finish. Public kit has no evaluator.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {randomInt,randomUUID,createHash} from 'node:crypto'
import {readFileSync,writeFileSync,mkdirSync,copyFileSync,chmodSync,realpathSync} from 'node:fs'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import type {AddressInfo} from 'node:net'
import {fixture,target} from './browser.ts'
import {bin} from './client.ts'
const id=Date.now()+'-'+randomUUID().slice(0,8),root=realpathSync.native('output'),kit=join(root,'blind-kit-'+id),scratch=join(root,'blind-scratch-'+id)
const adminPath=join(root,'blind-admin-'+id+'.json'),receiptPath=join(root,'blind-oracle-'+id+'.json'),sha=createHash('sha256').update(readFileSync(bin)).digest('hex')
mkdirSync(kit);mkdirSync(scratch)
type Variant='persisted'|'http'|'business'|'interaction'
const variants:Variant[]=['persisted','http','business','interaction']
for(let n=variants.length-1;n>0;n--){const j=randomInt(n+1);[variants[n],variants[j]]=[variants[j],variants[n]]}
type Case={number:number,variant:Variant,initial:string,expected:string,persisted:string,opened:boolean,clicks:number,reloads:number,actualHit:string|null,writes:{status:number;code:number;requested:string;stored:string}[],reads:string[],visibleAfterClick:any,visibleAfterReload:any}
const cases:Case[]=variants.map((variant,i)=>{const initial='Draft '+(100+i*7),expected='Draft '+(101+i*7);return {number:i+1,variant,initial,expected,persisted:initial,opened:false,clicks:0,reloads:0,actualHit:null,writes:[],reads:[],visibleAfterClick:null,visibleAfterReload:null}})
function escape(s:string){return s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')}
const html=(c:Case)=>`<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><title>Notebook draft</title>
<style>body{font:16px system-ui;margin:48px;color:#243247}main{width:340px}#panel{position:relative;width:128px;height:42px}button{width:128px;height:42px;border:1px solid #506d90;border-radius:4px;background:#dce5ff}#overlay{position:absolute;inset:0;z-index:2;opacity:0;pointer-events:auto;background:white}output{display:block;margin:12px 0}</style>
<main><h1>Draft notebook</h1><label>Proposed title <input id="title" value="${escape(c.expected)}"></label>
<div id="panel"><button id="save">Save draft</button>${c.variant==='interaction'?'<div id="overlay" aria-hidden="true"></div>':''}</div>
<output id="status">Saved</output><p>Persisted title: <strong id="persisted">loading</strong></p></main><script>
window.ready=false;window.completed=false;
const status=document.querySelector('#status'),title=document.querySelector('#title');
fetch('/api/draft/${c.number}').then(r=>r.json()).then(v=>{document.querySelector('#persisted').textContent=v.title;window.ready=true});
document.querySelector('#save').onclick=async()=>{status.textContent='Saving';try{
 const r=await fetch('/api/save/${c.number}',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({title:title.value})});const result=await r.json();
 console.info('draft: server acknowledged',JSON.stringify({code:result.code,stored:result.stored}));
 status.textContent='Saved';
}catch{status.textContent='Request failed'}finally{window.completed=true}}
</script>`
const lab=await fixture((q,r)=>{
 const path=q.url??'';r.setHeader('Cache-Control','no-store')
 let m=/^\/case\/([1-4])$/.exec(path)
 if(m){const c=cases[Number(m[1])-1];r.writeHead(200,{'Content-Type':'text/html'}).end(html(c));return}
 m=/^\/api\/draft\/([1-4])$/.exec(path)
 if(m&&q.method==='GET'){const c=cases[Number(m[1])-1];c.reads.push(c.persisted);r.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({title:c.persisted}));return}
 m=/^\/api\/save\/([1-4])$/.exec(path)
 if(m&&q.method==='PUT'){
  const c=cases[Number(m[1])-1];let b='';q.on('data',x=>{if(b.length<=8192)b+=String(x)});q.on('end',()=>{
   let requested='';try{requested=JSON.parse(b).title}catch{}if(requested!==c.expected){r.writeHead(400).end('{}');return}
   const status=c.variant==='http'?409:200,code=c.variant==='http'?4091:c.variant==='business'?2107:0
   if(code===0)c.persisted=requested
   c.writes.push({status,code,requested,stored:c.persisted})
   r.writeHead(status,{'Content-Type':'application/json'}).end(JSON.stringify({code,stored:code===0,revisionStatus:code===0?'accepted':'rejected'}))
  });return
 }
 r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><p>Use the supplied task driver to open one case.</p>')
},undefined,false,true)
const targetId=(await target(lab.page)).targetId
const driverKey=randomUUID(),adminKey=randomUUID()
let current:Case|undefined,busy=false,finishReason='timeout',closed=false
let finishNow:(reason:string)=>void=()=>{}
const finished=new Promise<void>(resolve=>{
 const timer=setTimeout(()=>finishNow('timeout'),12*60*1000)
 finishNow=(reason:string)=>{if(closed)return;closed=true;finishReason=reason;clearTimeout(timer);resolve()}
 process.once('SIGINT',()=>finishNow('interrupted'));process.once('SIGTERM',()=>finishNow('terminated'))
})
const publicState=async()=>{
 assert.ok(current)
 return {case:current.number,status:await lab.page.locator('#status').innerText(),proposed:await lab.page.locator('#title').inputValue(),persistedVisible:await lab.page.locator('#persisted').innerText(),url:lab.origin+'/case/'+current.number}
}
const controls=createServer(async(q,r)=>{
 r.setHeader('Content-Type','application/json');r.setHeader('Cache-Control','no-store')
 const reply=(status:number,obj:object)=>{r.writeHead(status).end(JSON.stringify(obj))}
 if(q.method!=='POST'){reply(405,{error:'POST required'});return}
 if(q.url==='/finish'&&q.headers.authorization==='Bearer '+adminKey&&!busy){reply(200,{status:'finishing'});setImmediate(()=>finishNow('operator-finished'));return}
 if(q.headers.authorization!=='Bearer '+driverKey||closed){reply(403,{error:'driver authorization'});return}
 if(busy){reply(409,{error:'driver action in progress'});return}
 busy=true
 try{
  const m=/^\/open\/([1-4])$/.exec(q.url??'')
  if(m){
   const c=cases[Number(m[1])-1];if(c.opened)throw Error('Each case may be opened once')
   if(current&&(!current.clicks||current.reloads===0))throw Error('Complete current case before opening another')
   current=c;c.opened=true;await lab.page.goto(lab.origin+'/case/'+c.number);await lab.page.waitForFunction(()=> (window as any).ready===true);reply(200,await publicState())
  }else if(q.url==='/state'){
   if(!current)throw Error('Open a case first');reply(200,await publicState())
  }else if(q.url==='/click'){
   if(!current||current.clicks!==0)throw Error('One click per case')
   const box=await lab.page.locator('#save').boundingBox();assert.ok(box)
   const x=box.x+box.width/2,y=box.y+box.height/2
   current.actualHit=await lab.page.evaluate(({x,y})=>document.elementFromPoint(x,y)?.id??null,{x,y})
   current.clicks++;await lab.page.mouse.click(x,y)
   await lab.page.waitForFunction(()=> (window as any).completed===true,{},{timeout:1200}).catch(()=>{})
   await delay(100);current.visibleAfterClick=await publicState();reply(200,current.visibleAfterClick)
  }else if(q.url==='/reload'){
   if(!current||current.clicks!==1||current.reloads>=1)throw Error('Reload once after click')
   current.reloads++;await lab.page.reload();await lab.page.waitForFunction(()=> (window as any).ready===true)
   current.visibleAfterReload=await publicState();reply(200,current.visibleAfterReload)
  }else reply(404,{error:'Unknown driver operation'})
 }catch{reply(409,{error:'Driver operation refused; open a new numbered case, click once, then reload once.'})}
 finally{busy=false}
})
controls.listen(0,'127.0.0.1');await once(controls,'listening')
const endpoint='http://127.0.0.1:'+(controls.address() as AddressInfo).port
const driver=`import {readFileSync} from 'node:fs'
const config=JSON.parse(readFileSync(new URL('task.json',import.meta.url),'utf8'))
const [action,n,...rest]=process.argv.slice(2)
if(rest.length||!(action==='open'&&/^[1-4]$/.test(n??'')||['state','click','reload'].includes(action)&&n===undefined)){console.error('Use node driver.mjs open 1..4 | state | click | reload');process.exit(2)}
const suffix=action==='open'?'/open/'+n:'/'+action
const r=await fetch(config.driverEndpoint+suffix,{method:'POST',headers:{Authorization:'Bearer '+config.driverAccess},signal:AbortSignal.timeout(5000)})
const value=await r.json();console.log(JSON.stringify(value));if(!r.ok)process.exitCode=2
`
const task=`# Independent investigation: Draft Notebook

A small local draft-saving app occasionally reports "Saved" even when a newly proposed title is not persisted. Investigate four numbered cases. The behavior of each case is not disclosed. All data is synthetic.

Use only this kit (traceglint.exe, USAGE.md, driver.mjs and the visible app) and the separate scratch directory. The kit files are read-only. Do not read the original TraceGlint workspace, lab fixtures, evaluator, admin control or hidden oracle. Do not change this app/backend or bypass its real pointer action. Your assignment is diagnosis, not code changes. Browser and control endpoints are disposable fixture-owned only.

Test endpoint: ${lab.origin}
CDP port: ${lab.port}
Exact single page target: ${targetId}
CLI executable: ${join(kit,'traceglint.exe')}
Scratch directory (your own temporary scripts/evidence/report only): ${scratch}

For each number 1–4:
1. Run node driver.mjs open N. State shows the old persisted title and proposed new title. You may observe the exact page using TraceGlint before clicking.
2. Use independently authored TraceGlint command(s) to capture and diagnose the action. Run node driver.mjs click once; this is a real pointer click at the button's center, not a forced DOM click. Driver returns visible UI only.
3. Seal the capture and inspect relevant evidence. Run node driver.mjs reload once to verify persistent state separately. Do not send any other writes or click in a fresh context; they would contaminate this case. Complete one case before another.
4. Save actual redacted CLI evidence as caseN-network.json (a sealed query result showing relevant save request rows, preferably status/method/path/code if authorized; empty is meaningful only if coverage complete) in scratch. Save caseN-hit.json if you inspected hit-test, and caseN-ui.json from reload. Never put the session credential in any file or chat.

Submit answers.json in scratch:
{"cases":[{"case":1,"disposition":"persisted|not-persisted|unknown","reasonKind":"persisted|http|business|interaction|unknown","sends":null,"httpStatus":null,"businessCode":null,"afterReload":"visible persisted title or null","explanation":"your own concise diagnosis and evidence references"}]}

Provide four cases. Numbers are actual observations or null if unknown/not applicable; don't guess. Explain what HTTP evidence, UI, an optional selected code or interaction evidence says and cannot say. We will compare your answers against independent hidden backend and actual click truth. A passing transport assertion alone is not proof of persistence. Verification gaps should be explicitly unknown.

No web services, daily browser, unrelated files, writes beyond supplied driver, extra agents, or source modifications authorized. Detach your TraceGlint daemon at the end; it must leave the fixture browser open. Do not stop the host. Report wall time/commands and obstacles honestly. Actual model token usage may be unavailable; do not estimate it from bytes.
`
const usage=`# TraceGlint: minimal tool usage

Use PowerShell from kit directory and save files only in specified scratch directory.

$t = (Resolve-Path .\\traceglint.exe).Path
$c = & $t attach --port PORT
$connection = $c | ConvertFrom-Json
$env:TRACEGLINT_SESSION = $connection.session
& $t pages
& $t bind TARGET_ID

Store credential privately; never print $connection or the session. Use help, help glint, capabilities and status to discover supported operations. The driver exercises fixture separately; TraceGlint must not click/mutate it.

& $t start 30
# Capture returns run number; arm before driver action.
& $t stop RUN
& $t export RUN

Queries have source | where field op literal | sort field asc/desc | select comma-separated fields | take N. Count, group statusClass, summarize bytes or durationMs, window numeric-start numeric-end are available. Quote JSON strings.
Examples: query RUN 'console.events | where level == "error" | count'; query RUN 'network.requests | select status,method | take 5'.
Use inspect REF OFFSET for a returned frozen view. Empty observed rows are not proof of absence if coverage partial or source disabled. Capture begins AFTER start, no past traffic.

If investigating a named response field code (integer), the owner grants read-only use of start 30 --read-code /exact/local/path; capture metadata plus one selected response code when sealed. No headers/bodies/secrets exported. Do not perform other projections or mutating controls for this task. Read-only hit-test #selector is available before/after (not during) active capture. It reports current center hit relation, not a time-travel record of click. Verify via actual driver click.

For scratch .glint files:
let a = console.events | where level == "error" | count
return {errors: a.count}

Use check FILE offline; run RUN FILE for sealed program. let bindings are earlier scalar refs (name.field, name[1].field), where can use them, first fields selects single scalar row, assert label: a.count == 1 is tri-state. Read-only, no loops/JS. Help glint exposes rest; keep reports bounded. Exit code1 means known failed assertion, 5 partial/unknown, other typed errors in JSON. Legacy query supports metadata fields in capabilities.

Save actual output using Tee-Object or Set-Content in scratch. Dispose with & $t detach; don't close fixture Chrome. Remove-Item Env:TRACEGLINT_SESSION removes your terminal's credential.
`
function publicFile(name:string,body:string){const path=join(kit,name);writeFileSync(path,body,{flag:'wx'});chmodSync(path,0o444)}
try{
 const exe=join(kit,'traceglint.exe');copyFileSync(bin,exe);assert.equal(createHash('sha256').update(readFileSync(exe)).digest('hex'),sha);chmodSync(exe,0o444)
 publicFile('TASK.md',task);publicFile('USAGE.md',usage);publicFile('driver.mjs',driver)
 publicFile('task.json',JSON.stringify({driverEndpoint:endpoint,driverAccess:driverKey,origin:lab.origin,port:lab.port,targetId,scratch,caseCount:4,sha256:sha}))
 writeFileSync(adminPath,JSON.stringify({endpoint,adminKey,receiptPath,kit,scratch}),{flag:'wx'})
 console.log(JSON.stringify({kit,scratch,adminPath,receiptPath,sha256:sha,chrome:lab.browser.version(),expiresMinutes:12}))
 await finished
}finally{
 await new Promise<void>(resolve=>{controls.close(()=>resolve());controls.closeAllConnections()})
 await lab.close()
 writeFileSync(receiptPath,JSON.stringify({utc:new Date().toISOString(),id,sha256:sha,chrome:lab.browser.version(),finishReason,kit,scratch,cases},null,2)+'\n',{flag:'wx'});console.log('blind oracle written',receiptPath)
}
