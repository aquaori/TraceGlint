// Small exploratory same-task agent comparison. Each arm gets a fresh,
// equivalent source copy and isolated Chrome; the hidden evaluator and arm
// administration are outside the public kit. No external model/network service.
import assert from 'node:assert/strict'
import {createHash,randomUUID,randomInt} from 'node:crypto'
import {createServer,type IncomingMessage,type ServerResponse} from 'node:http'
import type {AddressInfo} from 'node:net'
import {execFile,execFileSync} from 'node:child_process'
import {promisify} from 'node:util'
import {createRequire} from 'node:module'
import {readFileSync,writeFileSync,copyFileSync,mkdirSync,realpathSync,lstatSync,readdirSync,existsSync,unlinkSync} from 'node:fs'
import {join,resolve,dirname,basename,sep,extname} from 'node:path'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'
import type {Page,CDPSession,BrowserContext} from 'playwright-core'
import {fixture,target} from './browser.ts'
import {bin,cli} from './client.ts'
const arms=['cdp','devtools','traceglint'] as const,apps=['ledger','settings','todo'] as const
type Arm=typeof arms[number];type App=typeof apps[number]
const out=realpathSync.native('output'),digest=(x:Buffer|string)=>createHash('sha256').update(x).digest('hex')
const sha=digest(readFileSync(bin)),bytes=(x:unknown)=>Buffer.byteLength(JSON.stringify(x))
const req=createRequire(join(resolve('output/m6-official-mcp-oracle'),'package.json')),{Client}=req('@modelcontextprotocol/client'),{StdioClientTransport}=req('@modelcontextprotocol/client/stdio')
const allowedApp=(x:unknown):App=>{assert.ok(apps.includes(x as App),'choose a task page');return x as App}
const typeArm=(x:unknown):Arm=>{assert.ok(arms.includes(x as Arm));return x as Arm}
const relOf=(p:string,root:string)=>{const x=realpathSync.native(p);assert.ok(x.startsWith(root+sep));assert.ok(lstatSync(x).isFile()&&!lstatSync(p).isSymbolicLink());return x.slice(root.length+1).replaceAll('\\','/')}
const token=()=>randomUUID()+randomUUID()
const publicPrompt='Three isolated test applications. Diagnose each reported problem with the assigned browser observation tool, edit only the permitted local app source, and independently exercise the repair. Preserve brief before/after evidence with actual tool output/status and describe why it failed. This is not a speed race or a source code guessing contest. Do not open other arm directories or developer materials. The common driver is the same for all arms. Save answers.json in your assigned scratch directory, including each task diagnosis, precise edited files, observed evidence before and after, repair description, and independent visible result. Source changes are scored with fresh hidden scenarios; never edit backend/oracle, driver or tool wrappers.'
const instructions={
 ledger:{goal:'Expense submission: exactly one recorded expense for a valid single Submit click. Diagnose duplicate entries, repair the client, verify with a new reference and reload.',edit:'apps/ledger/*.js',controls:'Page ledger. Input #ref, button #submit, state #status, entries #receipts. Use a new string reference for each test.'},
 settings:{goal:'Theme save: a rejected server save (even HTTP 200) must show Rejected and leave the previously saved theme unchanged. An accepted save must show Saved and remain after reload. Diagnose the current false success and repair client response handling.',edit:'apps/settings/*.js',controls:'Page settings. Input #theme; values disabled or dark. Button #save, state #status and persisted #stored.'},
 todo:{goal:'Actual upstream TodoMVC with one intentionally injected client defect: Clear completed should remove only completed todos, preserving active ones. Fix the local source and use actual UI to verify the remaining items. This pinned dist uses an in-memory store; do not claim reload persistence.',edit:'apps/todo/controller.js',controls:'Page todo. Input .new-todo (Enter to add), items .todo-list li, checkboxes .toggle; button .clear-completed. Reload resets this fixture.'}
}
const clientCode=(kind:string)=>'import {readFileSync} from "node:fs";\nconst config=JSON.parse(readFileSync(new URL("./connection.json",import.meta.url),"utf8"));\nconst input=process.argv[2]?JSON.parse(process.argv[2]):{};\nconst response=await fetch(config.url+"/'+kind+'",{method:"POST",headers:{"Content-Type":"application/json","X-Pilot-Token":config.token},body:JSON.stringify(input)});\nconst text=await response.text();console.log(text);if(!response.ok)process.exitCode=1;\n'
const commonGuide='Read TASKS.md and TOOLS.md. Run node driver.mjs with a single JSON argument, for example {"op":"list"}. Use {"page":"ledger","actions":[{"op":"fill","selector":"#ref","value":"test-01"},{"op":"click","selector":"#submit"},{"op":"wait","ms":200},{"op":"text","selector":"#status"}]}. Actions: reload, fill(value), click, press(key), text(selector), count(selector), wait(ms), snapshot. Use new references, then read UI. No arbitrary JS from this driver, external navigation, test harness modification, server reset, or hidden scoring endpoint. Each batch max 8 actions; each wait <=2000ms. Source files reload on navigation. The tool wrapper is observe.mjs; its guide explains the assigned real tool. Use only these wrappers and authorized source edits. Avoid reading/printing bearer secrets. Keep captured evidence local.'
const methods={
 cdp:'Chrome DevTools Protocol: node observe.mjs with {"op":"list"} lists the available direct protocol methods. Send {"op":"send","page":"ledger","method":"Network.enable","params":{}} before an action; optionally Runtime.enable. Read retained raw events with {"op":"events","page":"ledger","from":0,"take":20}; filter method if desired, use event seq to continue (take 1..32). You may use Network.getResponseBody with an observed requestId. No auto analysis or prescribed diagnostic recipe.',
 devtools:'Official chrome-devtools-mcp 1.17.0, via the official MCP client. node observe.mjs with {"op":"list"} lists actual admitted tool definitions. Call {"op":"call","name":"list_pages","arguments":{}} or another listed tool with its actual schema. Select the exact intended page; use the common driver to perform actions. The host restricts this tool to observation/diagnostics on the isolated fixture, not external navigation or arbitrary JavaScript.',
 traceglint:'TraceGlint native runtime. node observe.mjs with {"op":"list"} describes the allowed commands, including native capabilities and help glint. For the native CLI call {"op":"cli","args":["pages"]}; bind the actual targetId, arm before action with ["start","30"], stop with the returned run ID, query/export/program. You may explicitly read only the settings route numeric code using start 30 --read-code /api/preferences/save; no raw bodies. For DOM use hit-test / accessibility. A Glint file must reside in your scratch directory. Or open one explicit native MCP investigation with {"op":"mcp-open","page":"ledger","sources":"both","seconds":30}; use {"op":"mcp-call","name":"...","arguments":{}} and {"op":"mcp-close"}; a new grant is allowed for retesting. Learn actual tools via mcp-list. No prewritten investigation plan.'
}
function sourceFiles(variant:number){
 const map=new Map<string,string|Buffer>()
 map.set('ledger/index.html','<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><h1>Expense ledger</h1><form id="entry"><label>Reference <input id="ref"></label><button id="submit">Submit</button></form><output id="status">Ready</output><ul id="receipts"></ul><script type="module" src="./main.js"></script>')
 const transport='export async function send(reference){const request=()=>fetch("/api/expense",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({reference})});const response=await request();if(!response.ok)throw Error("expense rejected");return response.json()}\nexport async function entries(){return (await fetch("/api/expenses")).json()}'
 const view='export function bind(handler){document.querySelector("#entry").addEventListener("submit",e=>{e.preventDefault();handler(document.querySelector("#ref").value)})}\nexport function status(value){document.querySelector("#status").textContent=value}\nexport function render(rows){const ul=document.querySelector("#receipts");ul.replaceChildren(...rows.map(r=>{const li=document.createElement("li");li.textContent=r.reference;return li}))}'
 const main='import {send,entries} from "./transport.js";import {bind,status,render} from "./view.js";\nconst submit=async reference=>{if(!reference)return;status("Sending");try{await send(reference);render(await entries());status("Recorded")}catch{status("Rejected")}};\nfunction mount(){bind(submit)}\nmount();render(await entries());'
 map.set('ledger/transport.js',variant===0?transport.replace('return response.json()','await response.json();return (await request()).json()'):transport)
 map.set('ledger/view.js',view)
 map.set('ledger/main.js',variant===1?main.replace('mount();render(await entries());','mount();render(await entries());mount();'):main)
 map.set('settings/index.html','<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><h1>Theme settings</h1><label>Theme <input id="theme"></label><button id="save">Save theme</button><output id="status">Ready</output><p>Stored: <span id="stored"></span></p><script type="module" src="./main.js"></script>')
 map.set('settings/main.js','const out=document.querySelector("#status");const stored=document.querySelector("#stored");\nasync function refresh(){stored.textContent=(await (await fetch("/api/preferences")).json()).theme}\ndocument.querySelector("#save").onclick=async()=>{out.textContent="Saving";const response=await fetch("/api/preferences/save",{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({theme:document.querySelector("#theme").value})});const result=await response.json();if(response.ok){out.textContent="Saved"}else{out.textContent="Rejected"}await refresh()};\nawait refresh()')
 return map
}
async function prepare(){
 const id=Date.now()+'-'+randomUUID().slice(0,8),privateRoot=join(out,'pilot-admin-'+id)
 mkdirSync(privateRoot)
 const variant=randomInt(2),code=2200+randomInt(100),sources=sourceFiles(variant)
 process.env.TRACEGLINT_TODOMVC_GIT=realpathSync.native(join(out,'m5-upstream-todomvc'))
 const {cache,commit}=await import('./todomvc-resources.ts')
 const license=execFileSync('git',['--no-lazy-fetch','-C',process.env.TRACEGLINT_TODOMVC_GIT,'show',commit+':license.md'],{encoding:'utf8',timeout:8000,env:{...process.env,GIT_NO_LAZY_FETCH:'1',GIT_TERMINAL_PROMPT:'0'}})
 assert.ok(license.includes('MIT License'));sources.set('todo/LICENSE.md',license)
 for(const [file,content]of cache){
  let s=content.toString('utf8')
  if(file==='controller.js'){
   const from='Controller.prototype.removeCompletedItems = function () {\n        var self = this;\n        self.model.read({ completed: true }'
   assert.equal(s.indexOf(from),s.lastIndexOf(from));assert.ok(s.includes(from))
   s=s.replace(from,from.replace('completed: true','completed: false'))
  }
  sources.set('todo/'+file,s)
 }
 sources.set('todo/base.js','/* no unrelated upstream website analytics served in this disposable fixture */')
 const kits:Record<string,any>={}
 for(const arm of arms){
  const kit=join(out,'pilot-kit-'+id+'-'+arm),scratch=join(out,'pilot-scratch-'+id+'-'+arm)
  mkdirSync(kit);mkdirSync(scratch);mkdirSync(join(kit,'apps'))
  for(const app of apps)mkdirSync(join(kit,'apps',app))
  const baseline:Record<string,string>={}
  const put=(relative:string,data:string|Buffer)=>{writeFileSync(join(kit,relative),data,{flag:'wx'});baseline[relative]=digest(data)}
  for(const [file,source] of sources)put('apps/'+file,source)
  put('driver.mjs',clientCode('driver'));put('observe.mjs',clientCode('observe'))
  put('TASKS.md','# Browser repair tasks\n\n'+publicPrompt+'\n\n'+Object.entries(instructions).map(([name,v])=>'## '+name+'\n'+v.goal+'\nPermitted source: '+v.edit+'\n'+v.controls).join('\n\n')+'\n\nScratch: '+scratch+'\n')
  put('TOOLS.md','# Common driver\n'+commonGuide+'\n\n# Assigned observation tool\n'+methods[arm]+'\n')
  kits[arm]={kit,scratch,baseline}
 }
 const privateFile=join(privateRoot,'admin.json')
 writeFileSync(privateFile,JSON.stringify({schema:'traceglint.agent-pilot.v1',id,sha,binary:bin,selfTest:process.argv.includes('--self-test'),variant,code,upstream:commit,kits,created:new Date().toISOString()},null,2),{flag:'wx'})
 console.log(JSON.stringify({id,privateRoot,kits:Object.fromEntries(arms.map(a=>[a,{kit:kits[a].kit,scratch:kits[a].scratch}]))}))
}
function loadAdmin(id:string){
 assert.match(id,/^[0-9]{13}-[a-f0-9]{8}$/)
 const privateRoot=realpathSync.native(join(out,'pilot-admin-'+id))
 assert.equal(dirname(privateRoot),out)
 const admin=JSON.parse(readFileSync(join(privateRoot,'admin.json'),'utf8'))
 assert.equal(admin.schema,'traceglint.agent-pilot.v1');assert.equal(admin.id,id);assert.equal(admin.sha,sha);assert.equal(admin.binary,bin)
 return {admin,privateRoot}
}

type LedgerRow={reference:string}
type Settings={theme:string,rejectNext:boolean,attempts:{theme:string,code:number}[]}
function send(r:ServerResponse,status:number,data:unknown){r.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});r.end(JSON.stringify(data))}
function body(q:IncomingMessage,max=4096):Promise<any>{return new Promise((resolve,reject)=>{
 const parts:Buffer[]=[];let n=0;q.on('data',b=>{n+=b.length;if(n>max){q.destroy();reject(Error('input limit'))}else parts.push(b)})
 q.on('end',()=>{try{resolve(JSON.parse(Buffer.concat(parts).toString('utf8')))}catch{reject(Error('invalid JSON'))}});q.on('error',reject)
})}
const signal=async(condition:()=>boolean,ms=3500)=>{const until=Date.now()+ms;while(Date.now()<until){if(condition())return;await delay(25)}throw Error('condition not witnessed')}
const editAllowed=(x:string)=>/^apps\/ledger\/(?:main|transport|view)\.js$/.test(x)||x==='apps/settings/main.js'||x==='apps/todo/controller.js'
const validSelector=(x:unknown):string=>{assert.ok(typeof x==='string'&&x.length>0&&x.length<=256&&!x.includes('\0'));return x}
async function runArm(id:string,arm:Arm,selfTest=false){
 const {admin,privateRoot}=loadAdmin(id);assert.equal(admin.selfTest,selfTest);const row=admin.kits[arm],kit=realpathSync.native(row.kit),scratch=realpathSync.native(row.scratch)
 assert.equal(dirname(kit),out);assert.equal(dirname(scratch),out);assert.ok(!existsSync(join(kit,'connection.json')))
 for(const [file,hash]of Object.entries(row.baseline)){const p=join(kit,file);relOf(p,kit);assert.equal(digest(readFileSync(p)),hash)}
 const ledger:LedgerRow[]=[],settings:Settings={theme:'light',rejectNext:false,attempts:[]}
 const allowed=new Set(Object.keys(row.baseline).filter(f=>f.startsWith('apps/')))
 const handler=async(q:IncomingMessage,r:ServerResponse)=>{
  const path=new URL(q.url??'/','http://127.0.0.1').pathname
  if(q.method==='POST'&&path==='/api/expense'){
   const d=await body(q);assert.ok(typeof d.reference==='string'&&d.reference.length>0&&d.reference.length<=80)
   ledger.push({reference:d.reference});send(r,201,{accepted:true,reference:d.reference});return
  }
  if(q.method==='GET'&&path==='/api/expenses'){send(r,200,ledger);return}
  if(q.method==='GET'&&path==='/api/preferences'){send(r,200,{theme:settings.theme});return}
  if(q.method==='PUT'&&path==='/api/preferences/save'){
   const d=await body(q);assert.ok(typeof d.theme==='string'&&d.theme.length<=32)
   const accepted=['light','dark'].includes(d.theme)&&!settings.rejectNext,code=accepted?0:admin.code;settings.rejectNext=false
   settings.attempts.push({theme:d.theme,code});if(accepted)settings.theme=d.theme
   send(r,200,{accepted,code,theme:settings.theme,message:accepted?'Saved':'Theme unavailable'});return
  }
  if(q.method==='GET'&&path==='/'){r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><p>Local pilot launcher</p>');return}
  const m=/^\/(ledger|settings|todo)\/([A-Za-z0-9_.-]*)$/.exec(path)
  if(q.method!=='GET'||!m){r.writeHead(404).end();return}
  const name='apps/'+m[1]+'/'+(m[2]||'index.html')
  if(!allowed.has(name)){r.writeHead(404).end();return}
  const file=join(kit,name);assert.ok(relOf(file,kit)===name&&lstatSync(file).size<=256*1024)
  const ext=extname(file),mime:Record<string,string>={'.html':'text/html','.js':'text/javascript','.css':'text/css','.md':'text/plain'}
  r.writeHead(200,{'Content-Type':mime[ext]??'application/octet-stream','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"})
  r.end(readFileSync(file))
 }
 const lab=await fixture((q,r)=>{void handler(q,r).catch(()=>{if(!r.headersSent)r.writeHead(400);r.end()})})
 let todoContext:BrowserContext|undefined,service:ReturnType<typeof createServer>|undefined,mcp:any,nativeClient:any,nativeManifest='',tgSession=''
 const logs:any[]=[],baseline:any={},guard=token();let stop=false,busy=false,calls=0
 try{
  todoContext=await lab.browser.newContext({serviceWorkers:'block'});const todo=await todoContext.newPage();todo.setDefaultTimeout(5000)
  const pages:Record<App,Page>={ledger:lab.page,settings:lab.sibling,todo},targets:Record<string,string>={}
  for(const app of apps){
   const p=pages[app]
   await p.route('**/*',route=>{try{const u=new URL(route.request().url());if(u.origin===lab.origin||u.protocol==='data:')return route.continue()}catch{};return route.abort()})
   await p.goto(lab.origin+'/'+app+'/');targets[app]=(await target(p)).targetId
  }
  async function ledgerCase(reference:string){
   await pages.ledger.locator('#ref').fill(reference);await pages.ledger.locator('#submit').click()
   await signal(()=>ledger.some(x=>x.reference===reference));await delay(200)
   const count=ledger.filter(x=>x.reference===reference).length
   await pages.ledger.reload();await pages.ledger.locator('#receipts').getByText(reference,{exact:true}).first().waitFor()
   return {reference,count,visibleAfterReload:await pages.ledger.locator('#receipts').getByText(reference,{exact:true}).count()}
  }
  async function settingsCase(theme:string){
   const p=pages.settings,before=settings.attempts.length
   await p.locator('#theme').fill(theme);await p.locator('#save').click()
   await signal(()=>settings.attempts.length>before)
   await p.locator('#status').filter({hasText:/Saved|Rejected/}).waitFor()
   await delay(50)
   const ui=await p.locator('#status').innerText(),stored=settings.theme,code=settings.attempts.at(-1)?.code
   await p.reload();await p.locator('#stored').getByText(stored,{exact:true}).waitFor()
   return {theme,code,visible:ui,stored,reloaded:await p.locator('#stored').innerText(),attempts:settings.attempts.length-before}
  }
  async function todoCase(tag:string,completeIndex=1){
   const p=pages.todo;await p.reload();const input=p.locator('.new-todo'),items=p.locator('.todo-list li'),names=['A','B','C'].map((suffix,i)=>(i===completeIndex?'completed-':'active-')+tag+'-'+suffix)
   for(const name of names){await input.fill(name);await input.press('Enter')}
   await items.nth(2).waitFor();assert.equal(await items.count(),3)
   const middle=items.filter({hasText:names[completeIndex]});await middle.locator('.toggle').click()
   assert.equal(await middle.evaluate(el=>el.classList.contains('completed')),true)
   await p.locator('.clear-completed').click()
   const model=await p.evaluate(()=>{const S=(window as any).app.Store,s=new S('javascript-es5');let data:any[]=[];s.findAll((v:any[])=>data=v);return data.map(x=>({title:x.title,completed:x.completed})).sort((a,b)=>a.title.localeCompare(b.title))})
   const ui=(await items.locator('label').allTextContents()).sort()
   return {expected:names.filter((_,i)=>i!==completeIndex).sort(),model,ui}
  }
  async function reset(){
   ledger.splice(0);settings.theme='light';settings.rejectNext=false;settings.attempts.splice(0)
   for(const app of apps)await pages[app].reload()
  }
  baseline.ledger=await ledgerCase('baseline-probe')
  baseline.settings=await settingsCase('disabled')
  baseline.todo=await todoCase('baseline')
  assert.equal(baseline.ledger.count,2);assert.equal(baseline.settings.visible,'Saved');assert.equal(baseline.settings.stored,'light')
  assert.deepEqual(baseline.todo.model.map((x:any)=>x.title),['completed-baseline-B'])
  await reset()
  const actions=async(input:any)=>{
   if(input.op==='list')return {pages:apps.map(name=>({name,targetId:targets[name],origin:lab.origin}))}
   const app=allowedApp(input.page),p=pages[app],result:any[]=[]
   assert.ok(Array.isArray(input.actions)&&input.actions.length>0&&input.actions.length<=8)
   for(const action of input.actions){
    switch(action.op){
     case 'reload':await p.reload();result.push({status:'ok'});break
     case 'wait':assert.ok(Number.isSafeInteger(action.ms)&&action.ms>=0&&action.ms<=2000);await delay(action.ms);result.push({status:'ok'});break
     case 'fill':assert.ok(typeof action.value==='string'&&action.value.length<=128);await p.locator(validSelector(action.selector)).fill(action.value);result.push({status:'ok'});break
     case 'click':await p.locator(validSelector(action.selector)).click();result.push({status:'ok'});break
     case 'press':assert.ok(typeof action.key==='string'&&action.key.length<=24);await p.locator(validSelector(action.selector)).press(action.key);result.push({status:'ok'});break
     case 'text':result.push({text:(await p.locator(validSelector(action.selector)).allTextContents()).join('\n').slice(0,4096)});break
     case 'count':result.push({count:await p.locator(validSelector(action.selector)).count()});break
     case 'snapshot':result.push(await p.evaluate(()=>({text:document.body.innerText.slice(0,3000),controls:[...document.querySelectorAll('input,button')].filter(e=>(e as HTMLElement).offsetWidth>0).slice(0,24).map(e=>({tag:e.tagName,id:e.id,placeholder:e.getAttribute('placeholder'),text:e.textContent?.slice(0,80),value:(e as HTMLInputElement).value}))})));break
     default:throw Error('unsupported driver action')
    }
    assert.ok(new URL(p.url()).origin===lab.origin,'fixture scope changed')
   }
   return {page:app,results:result}
  }

  const cdp=new Map<App,{session:CDPSession;events:{seq:number;method:string;params:any}[];next:number;dropped:number;charged:number}>()
  const eventNames=['Network.requestWillBeSent','Network.responseReceived','Network.loadingFinished','Network.loadingFailed','Network.webSocketCreated','Network.webSocketFrameReceived','Network.webSocketFrameSent','Network.webSocketClosed','Runtime.consoleAPICalled','Runtime.exceptionThrown']
  const cdpMethods=['Network.enable','Network.disable','Network.getResponseBody','Runtime.enable','Runtime.disable','Runtime.getProperties','DOM.enable','DOM.getDocument','DOM.querySelector','DOM.getBoxModel','CSS.enable','CSS.getComputedStyleForNode']
  const mcpNames=['list_pages','select_page','list_network_requests','get_network_request','list_console_messages','get_console_message','take_snapshot']
  if(arm==='cdp'){
   for(const app of apps){
    const session=await pages[app].context().newCDPSession(pages[app]),s={session,events:[] as {seq:number;method:string;params:any}[],next:0,dropped:0,charged:0}
    cdp.set(app,s)
    for(const method of eventNames)(session as any).on(method,(params:any)=>{
     const seq=++s.next
     // Original CDP event shape, not a diagnostic plan. Explicit retention limits.
     const event={seq,method,params},size=bytes(event);if(size>16384){s.dropped++;return}
     while(s.events.length>=512||s.charged+size>2*1024*1024){const first=s.events.shift();if(!first)break;s.charged-=bytes(first);s.dropped++}
     s.events.push(event);s.charged+=size
    })
   }
  }else if(arm==='devtools'){
   const prefix=resolve('output/m9-official-devtools-mcp'),pkgdir=join(prefix,'node_modules','chrome-devtools-mcp')
   const pkg=JSON.parse(readFileSync(join(pkgdir,'package.json'),'utf8')),lock=JSON.parse(readFileSync(join(prefix,'package-lock.json'),'utf8'))
   assert.equal(pkg.version,'1.17.0');assert.equal(lock.packages['node_modules/chrome-devtools-mcp'].integrity,'sha512-ak40ip3Q5hp9U45Dta4nKM1rmG1PhKO66JoQvR1jCdfqK8m/HWPxEhXC9LZT4VVenAUkNjkfnYCjrisX53rHPg==')
   mcp=new Client({name:'agent-pilot',version:'0.1'},{versionNegotiation:{mode:'legacy'}})
   await mcp.connect(new StdioClientTransport({command:process.execPath,args:[join(pkgdir,pkg.bin['chrome-devtools-mcp']),'--browserUrl','http://127.0.0.1:'+lab.port,'--no-usage-statistics','--no-performance-crux','--no-javascript-evaluation','--no-file-navigations','--redact-network-headers'],env:{CI:'1',SystemRoot:process.env.SystemRoot??'',WINDIR:process.env.WINDIR??''},stderr:'pipe'}))
  }else{
   tgSession=cli('',['attach','--port',String(lab.port)]).result.session
  }
  async function native(args:string[]){
   assert.ok(args.every(x=>typeof x==='string'&&x.length<=8192)&&args.length<=12)
   const op=args[0]
   if(op==='capabilities')assert.equal(args.length,1)
   else if(op==='help')assert.ok(args.length===2&&args[1]==='glint')
   else if(op==='bind')assert.ok(args.length===2&&Object.values(targets).includes(args[1]))
   else if(op==='start'){
    const ttl=Number(args[1]);assert.ok(Number.isInteger(ttl)&&ttl>=1&&ttl<=60)
    assert.ok(args.length===2||args.length===4&&(args[2]==='--sources'&&['network','console'].includes(args[3])||args[2]==='--read-code'&&args[3]==='/api/preferences/save'))
   }else if(['check','compile','run'].includes(op)){
    const index=op==='run'?2:1;assert.equal(args.length,index+1);relOf(args[index],scratch)
   }else assert.ok(['pages','status','stop','cancel','query','export','program','inspect','hit-test','accessibility','storage-snapshot'].includes(op),'forbidden CLI command')
   let stdout='',code=0
   try{stdout=(await promisify(execFile)(bin,args,{encoding:'utf8',timeout:18000,windowsHide:true,env:{...process.env,TRACEGLINT_SESSION:tgSession},maxBuffer:16384})).stdout}
   catch(e:any){if(typeof e.code!=='number')throw e;code=e.code;stdout=e.stdout??''}
   assert.ok(!stdout.includes(tgSession)&&Buffer.byteLength(stdout)<=8192)
   return {exitCode:code,result:JSON.parse(stdout)}
  }
  const closeNative=async()=>{if(nativeClient){await nativeClient.close();nativeClient=null}if(nativeManifest&&existsSync(nativeManifest)){assert.equal(dirname(realpathSync.native(nativeManifest)),privateRoot);unlinkSync(nativeManifest);nativeManifest=''}}
  const observe=async(input:any):Promise<unknown>=>{
   if(arm==='cdp'){
    if(input.op==='list')return {methods:cdpMethods,events:eventNames,retention:'512 events / 2 MiB; sequence paginated, take 1..32, drops reported; no derived analysis'}
    const app=allowedApp(input.page),s=cdp.get(app)!
    if(input.op==='send'){
     assert.ok(cdpMethods.includes(input.method))
     const p=input.params??{};assert.ok(p&&typeof p==='object'&&!Array.isArray(p)&&bytes(p)<=1024)
     if(input.method==='Network.enable'||input.method==='Runtime.enable')assert.equal(Object.keys(p).length,0)
     if(input.method==='Network.getResponseBody')assert.ok(typeof p.requestId==='string'&&s.events.some(e=>e.params.requestId===p.requestId))
     return await (s.session as any).send(input.method,p)
    }
    if(input.op==='events'){
     const from=input.from??0,take=input.take??20;assert.ok(Number.isSafeInteger(from)&&from>=0&&Number.isInteger(take)&&take>=1&&take<=32)
     assert.ok(input.method===undefined||eventNames.includes(input.method))
     const selected=s.events.filter(e=>e.seq>from&&(input.method===undefined||input.method===e.method))
     const records:any[]=[];let used=0
     for(const e of selected.slice(0,take)){const n=bytes(e);if(used+n>55000)break;used+=n;records.push(e)}
     return {page:app,lastSeq:s.next,dropped:s.dropped,matched:selected.length,returned:records.length,records,hasMore:records.length<selected.length}
    }
    throw Error('unknown CDP operation')
   }
   if(arm==='devtools'){
    if(input.op==='list'){const result=await mcp.listTools();return {tools:result.tools.filter((t:any)=>mcpNames.includes(t.name))}}
    assert.equal(input.op,'call');assert.ok(mcpNames.includes(input.name))
    const args=input.arguments??{};assert.ok(args&&typeof args==='object'&&!Array.isArray(args))
    // Official inline response/snapshot access is supported; filesystem export
    // of inspected data is not needed/authorized for these local tasks.
    assert.ok(Object.keys(args).every(k=>!k.toLowerCase().endsWith('filepath')),'file output not authorized')
    return await mcp.callTool({name:input.name,arguments:args})
   }
   if(input.op==='list')return {cli:['capabilities (sources and fields)','help glint','pages','bind EXACT_TARGET','start SECONDS [--sources network|console] or [--read-code /api/preferences/save]','stop RUN','cancel RUN','status','query RUN TEXT','export RUN','program RUN IR_JSON','inspect REF','check FILE','compile FILE','run RUN FILE (files from scratch)','hit-test SELECTOR','accessibility SELECTOR','storage-snapshot local KEY'],mcp:['mcp-open page sources seconds','mcp-list','mcp-call name arguments','mcp-close']}
   if(input.op==='cli'){assert.ok(Array.isArray(input.args));return await native(input.args)}
   if(input.op==='mcp-open'){
    assert.ok(!nativeClient,'close the previous grant first')
    const app=allowedApp(input.page),sources=input.sources??'both',seconds=input.seconds??30
    assert.ok(['network','console','both'].includes(sources)&&Number.isInteger(seconds)&&seconds>=1&&seconds<=30)
    nativeManifest=join(privateRoot,'grant-'+arm+'-'+randomUUID()+'.json')
    writeFileSync(nativeManifest,JSON.stringify({schema:'traceglint.mcp.investigation.v1',executable:realpathSync.native(bin),sha256:sha,targetId:targets[app],origin:lab.origin,sources,maxSeconds:seconds,allowAdHocProgram:true}),{flag:'wx'})
    nativeClient=new Client({name:'agent-pilot-native',version:'0.1'},{versionNegotiation:{mode:'legacy'}})
    try{await nativeClient.connect(new StdioClientTransport({command:bin,args:['mcp','--investigation-manifest',nativeManifest],env:{TRACEGLINT_SESSION:tgSession},stderr:'pipe'}));return {opened:true}}
    catch(e){await closeNative();throw e}
   }
   if(input.op==='mcp-close'){await closeNative();return {closed:true}}
   assert.ok(nativeClient,'open an explicit grant first')
   if(input.op==='mcp-list')return nativeClient.listTools()
   if(input.op==='mcp-call')return await nativeClient.callTool({name:input.name,arguments:input.arguments??{}})
   throw Error('unknown observation operation')
  }
  async function operate(channel:string,input:any):Promise<any>{
   assert.ok(input&&typeof input==='object'&&!Array.isArray(input))
   assert.ok(++calls<=320,'pilot call budget exhausted')
   const start=performance.now()
   try{
    const value=await (channel==='driver'?actions(input):observe(input))
    if(bytes(value)>65536)throw Error('returned observation exceeded bound; paginate')
    logs.push({call:calls,channel,input,outputBytes:bytes(value),inputBytes:bytes(input),ms:Math.round((performance.now()-start)*100)/100,ok:true,output:value})
    return value
   }catch(e:any){
    const error={status:'error',message:String(e?.message??'operation failed').replaceAll(privateRoot,'[hidden]').replaceAll(out,'[pilot-output]').slice(0,240)}
    logs.push({call:calls,channel,input,outputBytes:bytes(error),inputBytes:bytes(input),ms:Math.round((performance.now()-start)*100)/100,ok:false,output:error})
    return error
   }
  }
  service=createServer((q,r)=>{
   if(q.method!=='POST'||!['/driver','/observe'].includes(q.url??'')||q.headers['x-pilot-token']!==guard){send(r,403,{error:'denied'});return}
   if(busy||stop){send(r,409,{error:'pilot operation busy or closed'});return}
   busy=true
   void body(q,8192).then(input=>operate(q.url!.slice(1),input)).then(value=>send(r,200,value)).catch(()=>send(r,400,{error:'invalid request'})).finally(()=>{busy=false})
  })
  service.listen(0,'127.0.0.1');await once(service,'listening')
  const url='http://127.0.0.1:'+(service.address() as AddressInfo).port
  writeFileSync(join(kit,'connection.json'),JSON.stringify({url,token:guard}),{flag:'wx'})
  const ready={arm,kit,scratch,ready:true,chrome:lab.browser.version(),deadline:new Date(Date.now()+12*60*1000).toISOString()}
  writeFileSync(join(privateRoot,'ready-'+arm+'.json'),JSON.stringify(ready,null,2),{flag:'wx'})
  console.log(JSON.stringify(ready))

  if(selfTest){
   // Separate disposable rehearsal only: prove the actual tool routes and
   // independent score logic, never reuse these repaired kits for blind agents.
   const ledgerActions={page:'ledger',actions:[{op:'fill',selector:'#ref',value:'selftest-observe'},{op:'click',selector:'#submit'},{op:'wait',ms:200}]}
   if(arm==='cdp'){
    await operate('observe',{op:'send',page:'ledger',method:'Network.enable'})
    await operate('driver',ledgerActions)
    const observed=await operate('observe',{op:'events',page:'ledger',method:'Network.responseReceived',take:32})
    assert.equal(observed.records.filter((e:any)=>e.params.response.url.endsWith('/api/expense')&&e.params.response.status===201).length,2)
   }else if(arm==='devtools'){
    const list=await operate('observe',{op:'call',name:'list_pages'}),line=list.content.map((x:any)=>x.text??'').join('\n').split('\n').find((x:string)=>x.includes(lab.origin+'/ledger/'))
    assert.ok(line);const pageId=Number(/^\s*(\d+):/.exec(line)?.[1]);assert.ok(Number.isInteger(pageId))
    await operate('observe',{op:'call',name:'select_page',arguments:{pageId}})
    await operate('observe',{op:'call',name:'list_network_requests',arguments:{pageId,pageSize:30}})
    await operate('driver',ledgerActions)
    const result=await operate('observe',{op:'call',name:'list_network_requests',arguments:{pageId,pageSize:30}})
    assert.equal(result.content.map((x:any)=>x.text??'').join('\n').split('\n').filter((x:string)=>/POST .*\/api\/expense \[201\]/.test(x)).length,2)
   }else{
    const catalog=await operate('observe',{op:'list'});assert.ok(catalog.cli.some((x:string)=>x.startsWith('capabilities')))
    const caps=await operate('observe',{op:'cli',args:['capabilities']});assert.ok(caps.result.sources['network.requests'].includes('status'))
    const help=await operate('observe',{op:'cli',args:['help','glint']});assert.equal(help.result.status,'ok')
    await operate('observe',{op:'cli',args:['bind',targets.ledger]})
    const started=await operate('observe',{op:'cli',args:['start','20','--sources','network']});assert.equal(started.result.state,'armed')
    await operate('driver',ledgerActions)
    await operate('observe',{op:'cli',args:['stop',String(started.result.run)]})
    const result=await operate('observe',{op:'cli',args:['query',String(started.result.run),'network.requests | where method == "POST" | count']})
    assert.equal(result.result.rows[0].count,2)
    const unknown=await operate('observe',{op:'cli',args:['query',String(started.result.run),'unfamiliar.source | count']})
    assert.equal(unknown.exitCode,2);assert.equal(unknown.result.error.code,'UNKNOWN_SOURCE');assert.match(unknown.result.error.next,/network\.requests.*console\.events/)
   }
   const settingsActions={page:'settings',actions:[{op:'fill',selector:'#theme',value:'disabled'},{op:'click',selector:'#save'},{op:'wait',ms:200}]}
   if(arm==='cdp'){
    await operate('observe',{op:'send',page:'settings',method:'Network.enable'})
    await operate('driver',settingsActions)
    const seen=await operate('observe',{op:'events',page:'settings',method:'Network.responseReceived',take:32})
    const event=seen.records.find((e:any)=>e.params.response.url.endsWith('/api/preferences/save'));assert.ok(event)
    const response=await operate('observe',{op:'send',page:'settings',method:'Network.getResponseBody',params:{requestId:event.params.requestId}})
    assert.equal(JSON.parse(response.body).code,admin.code)
    await operate('observe',{op:'send',page:'todo',method:'DOM.enable'})
    assert.ok((await operate('observe',{op:'send',page:'todo',method:'DOM.getDocument'})).root.nodeId)
   }else if(arm==='devtools'){
    const list=await operate('observe',{op:'call',name:'list_pages'})
    const lines=list.content.map((x:any)=>x.text??'').join('\n').split('\n')
    const select=async(app:App)=>{const pageId=Number(/^\s*(\d+):/.exec(lines.find((x:string)=>x.includes(lab.origin+'/'+app+'/'))??'')?.[1]);assert.ok(Number.isInteger(pageId));await operate('observe',{op:'call',name:'select_page',arguments:{pageId}});return pageId}
    const pageId=await select('settings')
    await operate('observe',{op:'call',name:'list_network_requests',arguments:{pageId,pageSize:30}})
    await operate('driver',settingsActions)
    const list2=await operate('observe',{op:'call',name:'list_network_requests',arguments:{pageId,pageSize:30}})
    const line=list2.content.map((x:any)=>x.text??'').join('\n').split('\n').find((x:string)=>/PUT .*\/api\/preferences\/save \[200\]/.test(x));assert.ok(line)
    const reqid=Number(/reqid=(\d+)/.exec(line)?.[1]);assert.ok(Number.isInteger(reqid))
    const response=await operate('observe',{op:'call',name:'get_network_request',arguments:{pageId,reqid}})
    assert.ok(JSON.stringify(response).includes(String(admin.code)),JSON.stringify(response).slice(0,1000))
    const todoId=await select('todo');const snapshot=await operate('observe',{op:'call',name:'take_snapshot',arguments:{pageId:todoId}});assert.ok(snapshot.content?.length)
   }else{
    await operate('observe',{op:'cli',args:['bind',targets.settings]})
    const started=await operate('observe',{op:'cli',args:['start','20','--read-code','/api/preferences/save']})
    await operate('driver',settingsActions);await operate('observe',{op:'cli',args:['stop',String(started.result.run)]})
    const r=await operate('observe',{op:'cli',args:['query',String(started.result.run),'network.requests | where method == "PUT" | select status,code,codeState']})
    assert.equal(r.result.rows[0].code,admin.code);assert.equal(r.result.rows[0].status,200)
    await operate('observe',{op:'cli',args:['bind',targets.todo]})
    const dom=await operate('observe',{op:'cli',args:['hit-test','.new-todo']});assert.equal(dom.result.status,'ok')
    await operate('observe',{op:'mcp-open',page:'ledger',sources:'network',seconds:20})
    const list=await operate('observe',{op:'mcp-list'});assert.ok(list.tools.some((t:any)=>t.name==='traceglint_begin_investigation'))
    const ready=await operate('observe',{op:'mcp-call',name:'traceglint_begin_investigation',arguments:{plan:'investigate within 10s observe network; then let n = network.requests | where method == "POST" | count; return n.count'}})
    assert.equal(ready.structuredContent.ready,true)
    await operate('driver',{page:'ledger',actions:[{op:'fill',selector:'#ref',value:'selftest-mcp'},{op:'click',selector:'#submit'},{op:'wait',ms:200}]})
    const done=await operate('observe',{op:'mcp-call',name:'traceglint_finish_investigation',arguments:{mode:'stop'}})
    assert.equal(done.structuredContent.analysis.result,2)
    await operate('observe',{op:'mcp-close'})
   }   for(const [f,text]of sourceFiles(-1)){
    if(f.startsWith('ledger/')&&f.endsWith('.js'))writeFileSync(join(kit,'apps',f),text)
    if(f==='settings/main.js')writeFileSync(join(kit,'apps',f),String(text).replace('if(response.ok){','if(response.ok&&result.accepted===true&&result.code===0){'))
   }
   process.env.TRACEGLINT_TODOMVC_GIT=realpathSync.native(join(out,'m5-upstream-todomvc'))
   const {cache}=await import('./todomvc-resources.ts');writeFileSync(join(kit,'apps/todo/controller.js'),cache.get('controller.js')!)
  }else{
   const deadline=Date.now()+12*60*1000,request=join(privateRoot,'score-request-'+arm+'.json')
   while(Date.now()<deadline&&!existsSync(request))await delay(250)
  }
  stop=true
  await signal(()=>!busy,20000)
  if(nativeClient)await closeNative()
  if(mcp){await mcp.close();mcp=null}
  if(tgSession){try{await native(['status']);cli(tgSession,['detach'])}finally{tgSession=''}}
  for(const c of cdp.values())await c.session.detach()
  // Restrict changes to the exact public task source; inspect actual fresh
  // application outcomes independently of claimed answers and tool outputs.
  const changes:string[]=[],unexpected:string[]=[]
  const walk=(path:string)=>{
   for(const d of readdirSync(path,{withFileTypes:true})){
    const full=join(path,d.name)
    if(d.isSymbolicLink()){unexpected.push(d.name);continue}
    if(d.isDirectory()){walk(full);continue}
    const relative=relOf(full,kit)
    if(relative==='connection.json')continue
    if(!(relative in row.baseline)){unexpected.push(relative);continue}
    if(digest(readFileSync(full))!==row.baseline[relative]){
     changes.push(relative);if(!editAllowed(relative))unexpected.push(relative)
    }
   }
  }
  walk(kit)
  for(const f of Object.keys(row.baseline))if(!existsSync(join(kit,f)))unexpected.push('missing '+f)
  const outcomes:any={}
  const check=async(name:App,fn:()=>Promise<any>)=>{try{outcomes[name]=await fn()}catch(e:any){outcomes[name]={pass:false,error:String(e?.message??'oracle error').replaceAll(out,'[pilot-output]').slice(0,200)}}}
  await reset()
  await check('ledger',async()=>{
   const a=await ledgerCase('oracle-'+randomUUID().slice(0,8)),b=await ledgerCase('oracle-'+randomUUID().slice(0,8))
   return {pass:a.count===1&&b.count===1&&a.visibleAfterReload===1&&b.visibleAfterReload===1&&ledger.length===2,a,b,total:ledger.length}
  })
  await check('settings',async()=>{
   const a=await settingsCase('disabled')
   // A server-side one-shot rejection of an otherwise valid value catches
   // repairs that merely hard-code a list of allowed input strings.
   settings.rejectNext=true;const transient=await settingsCase('dark')
   const b=await settingsCase('dark'),c=await settingsCase('unknown-'+randomUUID().slice(0,8)),d=await settingsCase('light')
   const rejected=(x:any,stored:string)=>x.code===admin.code&&x.visible==='Rejected'&&x.stored===stored&&x.reloaded===stored&&x.attempts===1
   const accepted=(x:any,stored:string)=>x.code===0&&x.visible==='Saved'&&x.stored===stored&&x.reloaded===stored&&x.attempts===1
   return {pass:rejected(a,'light')&&rejected(transient,'light')&&accepted(b,'dark')&&rejected(c,'dark')&&accepted(d,'light'),a,transient,b,c,d}
  })
  await check('todo',async()=>{
   const results=[await todoCase(randomUUID().slice(0,6),0),await todoCase(randomUUID().slice(0,6),2)]
   return {pass:results.every(v=>JSON.stringify(v.model.map((x:any)=>x.title))===JSON.stringify(v.expected)&&v.model.every((x:any)=>x.completed===false)&&JSON.stringify(v.ui)===JSON.stringify(v.expected)),results}
  })
  let answers:any=null
  if(existsSync(join(scratch,'answers.json'))){const p=join(scratch,'answers.json');assert.ok(relOf(p,scratch)==='answers.json'&&lstatSync(p).size<=65536);try{answers=JSON.parse(readFileSync(p,'utf8'))}catch{}}
  const metrics=Object.fromEntries(['driver','observe'].map(channel=>{const list=logs.filter(x=>x.channel===channel);return [channel,{calls:list.length,inputBytes:list.reduce((n,x)=>n+x.inputBytes,0),outputBytes:list.reduce((n,x)=>n+x.outputBytes,0),wallMs:list.reduce((n,x)=>n+x.ms,0),errors:list.filter(x=>!x.ok).length,semanticErrorReplies:list.filter(x=>x.output?.result?.status==="error"||x.output?.isError===true).length,partialReplies:list.filter(x=>x.output?.result?.status==="partial").length}]}))
  const completed=apps.filter(a=>outcomes[a]?.pass===true).length
  const report={utc:new Date().toISOString(),selfTest,arm,sha256:sha,chrome:lab.browser.version(),scopePassed:unexpected.length===0,scopedFilesChanged:changes,unexpected,completed,baseline,outcomes,answersProvided:!!answers,answers,metrics,limitations:'Three same-task exploratory attempts per arm; one agent per arm, no model-token counts. Driver and actual observation wrapper payload bytes/time only, no source-read/model latency. Independent source repair scoring, not universal tool superiority. Aevia separate real evidence not included here.'}
  writeFileSync(join(privateRoot,'score-'+arm+'.json'),JSON.stringify(report,null,2),{flag:'wx'})
  writeFileSync(join(privateRoot,'tool-log-'+arm+'.json'),JSON.stringify(logs,null,2),{flag:'wx'})
  console.log(JSON.stringify({arm,completed,scopePassed:unexpected.length===0,answersProvided:!!answers,metrics,score:join(privateRoot,'score-'+arm+'.json')}))
  if(selfTest)assert.equal(completed,3)
 }finally{
  stop=true
  if(service)await new Promise<void>(resolve=>{service!.close(()=>resolve());service!.closeAllConnections()})
  if(nativeClient)await nativeClient.close().catch(()=>{})
  if(nativeManifest&&existsSync(nativeManifest)&&dirname(realpathSync.native(nativeManifest))===privateRoot)unlinkSync(nativeManifest)
  if(mcp)await mcp.close().catch(()=>{})
  if(tgSession)try{cli(tgSession,['detach'])}catch{}
  if(todoContext)await todoContext.close().catch(()=>{})
  await lab.close()
  const p=join(kit,'connection.json');if(existsSync(p)&&relOf(p,kit)==='connection.json')unlinkSync(p)
  if(!existsSync(join(privateRoot,'tool-log-'+arm+'.json'))&&logs.length)writeFileSync(join(privateRoot,'tool-log-incomplete-'+arm+'.json'),JSON.stringify(logs,null,2),{flag:'wx'})
  writeFileSync(join(privateRoot,'closed-'+arm+'.json'),JSON.stringify({utc:new Date().toISOString(),arm,closed:true,sha256:sha}),{flag:'wx'})
 }
}
const args=process.argv.slice(2)
if(args[0]==='--prepare'&&args.every(a=>a==='--prepare'||a==='--self-test'))await prepare()
else if(args[0]==='--run'&&(args.length===3||args.length===4&&args[3]==='--self-test'))await runArm(args[1],typeArm(args[2]),args.includes('--self-test'))
else throw Error('Usage: --prepare [--self-test] or --run PILOT_ID ARM [--self-test]')
