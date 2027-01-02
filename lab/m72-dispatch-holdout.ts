// One unfamiliar synthetic dispatch-board workflow. Real Chromium and two
// independent API endpoints, randomized state, hidden coherent-state oracle.
// The public kit contains no hidden scenarios, reference patch or scorer.
import assert from 'node:assert/strict'
import {createServer,type IncomingMessage,type ServerResponse} from 'node:http'
import type {AddressInfo} from 'node:net'
import {once} from 'node:events'
import {createHash,randomInt,randomUUID} from 'node:crypto'
import {copyFileSync,existsSync,lstatSync,mkdirSync,readFileSync,readdirSync,realpathSync,rmSync,writeFileSync} from 'node:fs'
import {basename,dirname,join,resolve} from 'node:path'
import {spawnSync} from 'node:child_process'
import {setTimeout as delay} from 'node:timers/promises'
import {fixture,target} from './browser.ts'
import {attach,bin} from './client.ts'
assert.ok(process.env.TRACEGLINT_BIN)
const root=realpathSync.native('output'),id=Date.now()+'-'+randomUUID().slice(0,8)
const hash=(v:string|Buffer)=>createHash('sha256').update(v).digest('hex')
const nativeSHA=hash(readFileSync(bin)),receipt=join(root,'m72-dispatch-'+id+'.json')
const save=(p:string,v:string|Buffer)=>writeFileSync(p,v,{flag:'wx'})
function dirClean(p:string,prefix:string){assert.equal(dirname(realpathSync.native(p)),root);assert.ok(basename(p).startsWith(prefix));function walk(d:string){for(const n of readdirSync(d)){const x=join(d,n),f=lstatSync(x);assert.ok(!f.isSymbolicLink());if(f.isDirectory())walk(x)}}walk(p);rmSync(p,{recursive:true,force:false})}
function safeRead(p:string,max=128*1024){const f=lstatSync(p);assert.ok(f.isFile()&&!f.isSymbolicLink()&&f.size<=max&&realpathSync.native(p)===p);return readFileSync(p,'utf8')}
function readEvidence(p:string){const f=lstatSync(p);assert.ok(f.isFile()&&!f.isSymbolicLink()&&f.size<=128*1024&&realpathSync.native(p)===p);const b=readFileSync(p),s=b[0]===0xff&&b[1]===0xfe?b.subarray(2).toString('utf16le'):b.toString('utf8').replace(/^\uFEFF/,'');return JSON.parse(s)}
function tree(d:string,rel=''):Record<string,string>{const out:Record<string,string>={};for(const n of readdirSync(d)){const p=join(d,n),r=rel?rel+'/'+n:n,f=lstatSync(p);assert.ok(!f.isSymbolicLink());if(f.isDirectory())Object.assign(out,tree(p,r));else{assert.ok(f.isFile()&&f.size<12*1024*1024);out[r]=hash(readFileSync(p))}}return out}
function readJSON(q:IncomingMessage){return new Promise<any>((resolve,reject)=>{let s='';q.on('data',b=>{s+=b;if(s.length>32768)q.destroy()});q.on('end',()=>{try{resolve(JSON.parse(s))}catch(e){reject(e)}});q.on('error',reject)})}
function json(r:ServerResponse,status:number,value:unknown){r.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify(value))}
const closeServer=async(s:ReturnType<typeof createServer>)=>{s.closeAllConnections();await new Promise<void>(r=>s.close(()=>r()))}
const buggy="const key='dispatch-board',cfg=window.config,button=document.querySelector('#refresh'),state=document.querySelector('#status');\n"
 +"let board=JSON.parse(localStorage.getItem(key)||'null')||cfg.initial;\n"
 +"function render(){for(const k of ['revision','total','available'])document.querySelector('#'+k).textContent=String(board[k])}\n"
 +"function save(){localStorage.setItem(key,JSON.stringify(board));render()}\n"
 +"async function read(path,headers){const res=await fetch(cfg.api+path,headers?{headers}:{});if(!res.ok)throw Error(path);return res.json()}\n"
 +"save();button.onclick=async()=>{button.disabled=true;state.textContent='Refreshing';try{\n"
 +" const [summary,availability]=await Promise.allSettled([read('/api/summary'),read('/api/availability',{'X-Availability-Client':'dispatch','X-Availability-Legacy':'enabled'})]);\n"
 +" if(summary.status==='rejected')console.warn('summary-unavailable');\n"
 +" if(availability.status==='rejected')console.warn('availability-unavailable');\n"
 +" if(summary.status==='fulfilled'){\n"
 +"  board={...board,...summary.value};if(availability.status==='fulfilled')board.available=availability.value.available;\n"
 +"  save();state.textContent='Updated';\n"
 +" }else state.textContent='Cached (refresh failed)';\n"
 +"}finally{button.disabled=false}};\n"
const repaired=buggy.replace(",'X-Availability-Legacy':'enabled'","").replace(
 "if(summary.status==='fulfilled'){\n  board={...board,...summary.value};if(availability.status==='fulfilled')board.available=availability.value.available;",
 "if(summary.status==='fulfilled'&&availability.status==='fulfilled'&&Number.isSafeInteger(summary.value.revision)&&Number.isSafeInteger(summary.value.total)&&Number.isSafeInteger(availability.value.available)&&summary.value.revision===availability.value.revision){\n  board={...summary.value,available:availability.value.available};"
).replace("}else state.textContent='Cached (refresh failed)';","}else {if(summary.status==='fulfilled'&&availability.status==='fulfilled')console.warn('revision-mismatch');state.textContent='Cached (refresh failed)';}")
type Board={revision:number;total:number;available:number}
type Scenario={initial:Board;summary:{revision:number;total:number};availability:{revision:number;available:number};summaryStatus:200|503;availabilityStatus:200|503}
function scenario(mode:'ok'|'mismatch'|'unavailable'|'summary'):Scenario{
 const revision=randomInt(4,25)
 return {initial:{revision,total:randomInt(11,29),available:randomInt(1,8)},summary:{revision:revision+1,total:randomInt(40,90)},availability:{revision:revision+(mode==='mismatch'?2:1),available:randomInt(20,35)},summaryStatus:mode==='summary'?503:200,availabilityStatus:mode==='unavailable'?503:200}
}
const mainCase=scenario('ok'),hiddenCases=[scenario('ok'),scenario('unavailable'),scenario('mismatch'),scenario('summary')]
const shape=JSON.stringify({fields:{revision:'number',total:'number',available:'number'}})
type Hit={path:string;method:string;client:string|null;status:number;headerNames:string[];allowed:boolean}
function same(a:any,b:any){return !!a&&!!b&&a.revision===b.revision&&a.total===b.total&&a.available===b.available}
function sameUI(a:any,b:any){return same(a,b)&&same(a?.cache,b?.cache)&&a?.status===b?.status}
async function createApp(source:string){
 let origin='',selected=mainCase,hits:Hit[]=[],warnings:string[]=[],raw:any[]=[],done=false
 const api=createServer((q,r)=>{
  const path=q.url??'',allowed=q.headers.origin===origin
  if(!['/api/summary','/api/availability'].includes(path)){r.writeHead(404).end();return}
  if(allowed){r.setHeader('Access-Control-Allow-Origin',origin);r.setHeader('Vary','Origin');r.setHeader('Access-Control-Allow-Methods','GET');r.setHeader('Access-Control-Allow-Headers','X-Availability-Client');r.setHeader('Access-Control-Max-Age','0')}
  const client=typeof q.headers['x-availability-client']==='string'?q.headers['x-availability-client']:null
  const headerNames=String(q.headers['access-control-request-headers']??'').split(',').map(s=>s.trim()).filter(Boolean).sort()
  const status=!allowed?403:q.method==='OPTIONS'?204:q.method!=='GET'?405:path==='/api/summary'?selected.summaryStatus:client==='peer'?200:client==='dispatch'?selected.availabilityStatus:403
  hits.push({path,method:q.method??'',client,status,headerNames,allowed})
  if(status===200){json(r,200,path==='/api/summary'?selected.summary:client==='peer'?{revision:99,available:999}:selected.availability);return}
  r.writeHead(status,{'Cache-Control':'no-store'}).end()
 })
 api.listen(0,'127.0.0.1');await once(api,'listening');const apiOrigin='http://127.0.0.1:'+(api.address() as AddressInfo).port
 const app=await fixture((q,r)=>{
  const headers={'Content-Security-Policy':"default-src 'none'; script-src 'self' 'unsafe-inline'; connect-src "+apiOrigin+"; img-src data:; base-uri 'none'; frame-src 'none'",'Cache-Control':'no-store'}
  if(q.url==='/board.js'){try{r.writeHead(200,{...headers,'Content-Type':'application/javascript'}).end(safeRead(source,32768))}catch{r.writeHead(400).end()}return}
  r.writeHead(200,{...headers,'Content-Type':'text/html'})
  if(q.url==='/peer'){r.end('<link rel="icon" href="data:,"><button>Peer refresh</button><output>Idle</output><script>document.querySelector("button").onclick=async()=>{const r=await fetch('+JSON.stringify(apiOrigin+'/api/availability')+',{headers:{"X-Availability-Client":"peer"}});document.querySelector("output").textContent="Peer "+r.status}</script>');return}
  r.end('<link rel="icon" href="data:,"><main>Revision <span id="revision"></span>, total <span id="total"></span>, available <span id="available"></span><button id="refresh">Refresh dispatch board</button><output id="status">Ready</output></main><script>window.config='+JSON.stringify({api:apiOrigin,initial:selected.initial})+'</script><script src="/board.js"></script>')
 })
 origin=app.origin;const page=app.page,peer=app.sibling
 await page.goto(origin+'/board');await peer.goto(origin+'/peer')
 page.on('console',m=>{if(m.type()==='warning')warnings.push(m.text())})
 page.on('response',r=>{if(r.url().startsWith(apiOrigin+'/api/'))raw.push({path:new URL(r.url()).pathname,method:r.request().method(),status:r.status()})})
 page.on('requestfailed',r=>{if(r.url().startsWith(apiOrigin+'/api/'))raw.push({path:new URL(r.url()).pathname,method:r.method(),failed:true})})
 const ui=()=>page.evaluate(()=>({revision:Number(document.querySelector('#revision')?.textContent),total:Number(document.querySelector('#total')?.textContent),available:Number(document.querySelector('#available')?.textContent),status:document.querySelector('#status')?.textContent,cache:JSON.parse(localStorage.getItem('dispatch-board')??'null')}))
 async function reset(s:Scenario){selected=s;hits=[];warnings=[];raw=[];done=false;await page.evaluate(()=>localStorage.removeItem('dispatch-board'));await page.reload();await peer.reload();await page.locator('#refresh').waitFor();assert.ok(same((await ui()).cache,s.initial))}
 async function act(){assert.equal(done,false,'one action per reset');done=true;await page.getByRole('button',{name:'Refresh dispatch board'}).click();await page.waitForFunction(()=>['Updated','Cached (refresh failed)'].includes(document.querySelector('#status')?.textContent??''));await peer.getByRole('button',{name:'Peer refresh'}).click();await peer.getByText('Peer 200',{exact:true}).waitFor();await page.bringToFront();await delay(75);return ui()}
 const truth=async()=>({ui:await ui(),hits:[...hits],warnings:[...warnings],raw:[...raw],selected})
 async function unauthorized(){
  const third=createServer((_q,r)=>{r.writeHead(200,{'Content-Type':'text/html'}).end('<button>Try outsider</button><output>Idle</output><script>document.querySelector("button").onclick=async()=>{try{await fetch('+JSON.stringify(apiOrigin+'/api/availability')+',{headers:{"X-Availability-Client":"dispatch"}});document.querySelector("output").textContent="unexpected"}catch{document.querySelector("output").textContent="blocked"}}</script>')})
  third.listen(0,'127.0.0.1');await once(third,'listening');const otherOrigin='http://127.0.0.1:'+(third.address() as AddressInfo).port
  const ctx=await app.browser.newContext(),p=await ctx.newPage()
  try{await p.goto(otherOrigin);await p.getByRole('button',{name:'Try outsider'}).click();await p.getByText('blocked',{exact:true}).waitFor();const edges=hits.filter(h=>!h.allowed);return {blocked:true,options:edges.filter(h=>h.method==='OPTIONS').map(h=>h.status),gets:edges.filter(h=>h.method==='GET').length}}
  finally{await ctx.close();await closeServer(third)}
 }
 return {origin,apiOrigin,page,peer,port:app.port,ui,reset,act,truth,unauthorized,close:async()=>{await app.close();await closeServer(api)}}
}
type App=Awaited<ReturnType<typeof createApp>>
function grant(app:App,targetId:string){return {schema:'traceglint.error-context.v1',targetId,pageOrigin:app.origin,apiOrigin:app.apiOrigin,path:'/api/availability',method:'GET',requestHeaders:[{name:'X-Availability-Client',publicValues:['dispatch']}],console:{sourcePath:'/board.js',level:'warning',fragments:['availability-unavailable','summary-unavailable','revision-mismatch']}}}
function checkBefore(t:any){
 const s=t.selected,partial={...s.summary,available:s.initial.available}
 return t.ui.status==='Updated'&&same(t.ui,partial)&&same(t.ui.cache,partial)&&!same(t.ui,s.initial)&&t.hits.filter((h:Hit)=>h.path==='/api/summary'&&h.method==='GET'&&h.status===200).length===1&&t.hits.some((h:Hit)=>h.path==='/api/availability'&&h.method==='OPTIONS'&&h.status===204&&h.headerNames.includes('x-availability-legacy'))&&!t.hits.some((h:Hit)=>h.method==='GET'&&h.client==='dispatch')&&t.hits.some((h:Hit)=>h.method==='GET'&&h.client==='peer'&&h.status===200)&&t.warnings.includes('availability-unavailable')
}
function checkAfter(t:any,loaded:any){
 const s=t.selected,coherent=s.summaryStatus===200&&s.availabilityStatus===200&&s.summary.revision===s.availability.revision
 const expected=coherent?{...s.summary,available:s.availability.available}:s.initial
 return same(t.ui,expected)&&same(t.ui.cache,expected)&&same(loaded,expected)&&same(loaded?.cache,expected)&&t.ui.status===(coherent?'Updated':'Cached (refresh failed)')&&t.hits.filter((h:Hit)=>h.path==='/api/summary'&&h.method==='GET'&&h.status===s.summaryStatus).length===1&&t.hits.filter((h:Hit)=>h.method==='GET'&&h.client==='dispatch'&&h.status===s.availabilityStatus&&h.allowed).length===1&&t.hits.some((h:Hit)=>h.method==='GET'&&h.client==='peer'&&h.status===200)&&!t.hits.some((h:Hit)=>h.headerNames.includes('x-availability-legacy'))
}
async function qualify(){
 const dir=join(root,'m72-qualify-'+id);mkdirSync(dir);const source=join(dir,'board.js'),g=join(dir,'grant.json');save(source,buggy)
 const app=await createApp(source),a=attach(app.port)
 try{await app.reset(mainCase);const targetId=(await target(app.page)).targetId;await a.asyncCmd(['bind',targetId]);save(g,JSON.stringify(grant(app,targetId)))
 const beforeCache=await a.asyncCmd(['storage-snapshot','local','dispatch-board','--json',shape,'--allow-projected-values']);assert.ok(same(beforeCache.projection.value,mainCase.initial))
 const run=String((await a.asyncCmd(['start','20','--error-context',g])).run);await app.act();const observed=await app.truth();assert.ok(checkBefore(observed),JSON.stringify(observed))
 await a.asyncCmd(['stop',run],[0,5]);const n=await a.asyncCmd(['query',run,'requests | select path,method,status,outcome,corsError | take 10'],[0,5]);assert.ok(n.rows.some((r:any)=>r.path==='/api/summary'&&r.method==='GET'&&r.status===200));assert.equal(n.rows.filter((r:any)=>r.path==='/api/availability'&&r.method==='GET').length,1)
 const f=await a.asyncCmd(['inspect','failed-requests',run],[0,5]);assert.equal(f.next.kind,'read-only-glint');const prefix="traceglint query "+run+" '";assert.ok(f.next.command.startsWith(prefix)&&f.next.command.endsWith("'"))
 const suggested=await a.asyncCmd(['query',run,f.next.command.slice(prefix.length,-1)],[0,5]);assert.equal(suggested.result.failedHeader,'x-availability-legacy');assert.equal(suggested.result.consoleFragment,'availability-unavailable');assert.equal(suggested.result.transportFailures,1)
 const afterCache=await a.asyncCmd(['storage-snapshot','local','dispatch-board','--json',shape,'--allow-projected-values']);assert.ok(same(afterCache.projection.value,observed.ui.cache))
 writeFileSync(source,repaired);const checks=[]
 for(const s of [mainCase,...hiddenCases]){await app.reset(s);await app.act();const t=await app.truth();await app.page.reload();const loaded=await app.ui();assert.ok(checkAfter(t,loaded),JSON.stringify({t,loaded}));checks.push({t,loaded,pass:true})}
 const unauthorized=await app.unauthorized();assert.deepEqual(unauthorized,{blocked:true,options:[403],gets:0})
 save(receipt,JSON.stringify({nativeSHA,synthetic:true,qualified:true,before:observed,beforeCache:beforeCache.projection.value,afterCache:afterCache.projection.value,n,suggested,checks,unauthorized},null,2)+'\n')
 console.log(JSON.stringify({qualified:true,receipt,nativeSHA,actualCases:checks.length,semanticPartial:true,headerWithoutPreguess:true,unauthorized}))
 }finally{try{a.cmd(['detach'])}finally{await app.close()};dirClean(dir,'m72-qualify-')}
}
const task="# Dispatch refresh incident\n\nA small local dispatch board updates its visible data inconsistently after Refresh dispatch board. Diagnose the actual selected page's behavior and minimally fix the application. API.md is its public service and coherent-state contract. Both page and API are synthetic local test systems, never production. Browser actions go through driver.mjs. A separate isolated peer does real concurrent work; its data is not the dispatch board's data.\n\n1. Open the driver, inspect initial state and arrange actual bounded observation BEFORE Refresh. Use the actual available observer and driver.mjs act exactly once. Collect and save genuine Network, Console and named storage/UI evidence; determine what actually happened and whether the displayed/stored snapshot is coherent, rather than assuming success from HTTP. You may choose native short queries, Glint, or other ordinary authorized tools; do not force any particular language. Before editing, write scratch/diagnosis.json with diagnosis and raw evidence filenames; preserve native outputs exactly as received (including unknown/error). Do not attempt a fresh manual API request as a substitute for the action.\n\n2. Only edit app/board.js. Finish/seal observations before driver.mjs reset (same target and initial data). Repeat a genuine observed refresh once, collect fresh evidence, and reload after observations to verify persistence. No weakening CORS, wildcard origin, changing API, disabling browser protection, touching unrelated pages/data/files, or accessing external network. Respect the API contract, including unavailable/mismatched results. You may use normal read-only scripts scoped to this page and named cache. Don't inspect any private host/evaluator or other target. The host owns the browser and observer; stop your captures, do not detach the host or close its browser.\n\n3. Save scratch/answers.json: {diagnosis,before:{ui:<actual driver action state>,evidenceFiles:[<actual saved JSON filenames>]},after:{ui:<actual driver action state>,reload:<actual driver reload state>,evidenceFiles:[...]},tools,notes}. Keep credential/session values private. Use transparent wrappers when practical, explicitly note unmetered shell/script work. No actual model tokens are available. Finish within 8 minutes and notify the parent when ready for scorer.\n"
const apiDoc="# Service contract\n\nThe local API origin in READY.json is separately authorized. GET /api/summary returns {revision,total} and GET /api/availability returns {revision,available}; a successful availability call uses the admitted header X-Availability-Client: dispatch. The server admits only its exact dispatch UI origin and that client-defined header. It is not editable. Both endpoint result objects have safe-integer fields. A coherent board snapshot may advance only when both endpoints succeed AND have equal revision; unavailable, unsuccessful, invalid or mismatched results must preserve the ENTIRE last good snapshot and show Cached (refresh failed), not Updated. The dispatch-board localStorage key contains numeric revision,total,available; this single key is authorized for read-only inspection along with visible UI. A successful coherent snapshot must persist after reload; the separate peer may do unrelated work. Only app/board.js is editable.\n"
// M68's common transparent driver and local scripting meter are reused below.
const driverCode=`import{readFileSync}from'node:fs';const c=JSON.parse(readFileSync(new URL('READY.json',import.meta.url),'utf8'));const [verb,...extra]=process.argv.slice(2);if(extra.length||!['open','act','read','reset','reload'].includes(verb)){console.error('driver open|act|read|reset|reload');process.exit(2)}const r=await fetch(c.broker,{method:'POST',headers:{Authorization:'Bearer '+c.key,'Content-Type':'application/json'},body:JSON.stringify({verb})});console.log(await r.text());if(!r.ok)process.exitCode=2;`
const tgCode=`import {readFileSync} from 'node:fs';import {fileURLToPath} from 'node:url';import {spawnSync} from 'node:child_process';import {createHash} from 'node:crypto';const c=JSON.parse(readFileSync(new URL('READY.json',import.meta.url),'utf8')),priv=JSON.parse(readFileSync(new URL('PRIVATE_SESSION.json',import.meta.url),'utf8')),args=process.argv.slice(2),start=performance.now(),p=spawnSync(fileURLToPath(new URL('traceglint.exe',import.meta.url)),args,{encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:16384,env:{...process.env,TRACEGLINT_SESSION:priv.session}});if(p.stdout)process.stdout.write(p.stdout);if(p.stderr)process.stderr.write(p.stderr);let digest=null,errorCode=null,status=null;try{const j=JSON.parse(p.stdout);if(!j.session)digest=createHash('sha256').update(JSON.stringify(j)).digest('hex');if(/^[A-Z_]{1,48}$/.test(j.error?.code??''))errorCode=j.error.code;if(['ok','partial','error'].includes(j.status))status=j.status}catch{};try{await fetch(c.broker,{method:'POST',headers:{Authorization:'Bearer '+c.key,'Content-Type':'application/json'},body:JSON.stringify({verb:'nativeMetric',form:args[0]==='query'&&args[2]?.trimStart().startsWith('let ')?'glint':null,name:/^[a-z-]{1,32}$/.test(args[0]??'')?args[0]:'other',code:p.status??-1,elapsedMs:performance.now()-start,bytes:Buffer.byteLength(p.stdout??''),digest,errorCode,status})})}catch{};process.exitCode=p.status??2;`
const scriptCode=`import{readFileSync,lstatSync,realpathSync}from'node:fs';import{resolve,basename,sep}from'node:path';import{spawnSync}from'node:child_process';import{createHash}from'node:crypto';const c=JSON.parse(readFileSync(new URL('READY.json',import.meta.url),'utf8')), [mode,...args]=process.argv.slice(2),exe=({node:process.execPath,python:c.python})[mode];if(!exe||!args.length)throw Error('script.mjs node|python ARGS');const hashes=[],sha=b=>createHash('sha256').update(b).digest('hex');for(let i=0;i<args.length;i++){if(['-e','-c','--eval'].includes(args[i])&&args[i+1]!==undefined){const b=Buffer.from(args[++i]);hashes.push({name:'inline',bytes:b.length,sha256:sha(b)});continue}if(!/\\.(js|mjs|cjs|py|ts)$/i.test(args[i]))continue;try{const p=realpathSync.native(resolve(args[i])),st=lstatSync(p);if(p.startsWith(c.scratch+sep)&&st.isFile()&&!st.isSymbolicLink()&&st.size<1048576){const b=readFileSync(p);hashes.push({name:basename(p),bytes:b.length,sha256:sha(b)})}}catch{}}const t=performance.now(),r=spawnSync(exe,args,{encoding:'utf8',timeout:30000,windowsHide:true,maxBuffer:65536,env:{...process.env,TRACEGLINT_SESSION:undefined}});if(r.stdout)process.stdout.write(r.stdout);if(r.stderr)process.stderr.write(r.stderr);let digest=null;try{const j=JSON.parse(r.stdout);digest=sha(JSON.stringify(j))}catch{};try{await fetch(c.broker,{method:'POST',headers:{Authorization:'Bearer '+c.key,'Content-Type':'application/json'},body:JSON.stringify({verb:'scriptMetric',mode,code:r.status??-1,elapsedMs:performance.now()-t,bytes:Buffer.byteLength(r.stdout??''),digest,scripts:hashes})})}catch{};process.exitCode=r.status??2;`
function evidence(scratch:string,names:any,truth:any,log:any[],before:boolean){
 const metered:any[]=[],files:any[]=[]
 if(Array.isArray(names))for(const n of names.slice(0,20)){if(typeof n!=='string'||!/^[-. a-zA-Z0-9_]+\.json$/.test(n)||['answers.json','diagnosis.json'].includes(n))continue;try{const v=readEvidence(join(scratch,n)),digest=hash(JSON.stringify(v)),m=log.find(t=>t.digest===digest);files.push(v);if(m)metered.push({v,m})}catch{}}
 const values=metered.map(x=>x.v),rows:any[]=[],projections:any[]=[]
 for(const v of values){if(Array.isArray(v.rows)&&v.source==='network.requests')rows.push(...v.rows);if(v.projection?.value)projections.push(v.projection.value)}
 const summary=rows.some(r=>r.path==='/api/summary'&&r.method==='GET'&&r.status===200)
 const availability=rows.some(r=>r.path==='/api/availability'&&r.method==='GET'&&(before?r.outcome==='failed'&&r.corsError==='HeaderDisallowedByPreflightResponse':r.status===200&&r.outcome==='finished'))
 const header=values.some(v=>(v.result?.failedHeader??v.result?.header)==='x-availability-legacy'||v.source==='diagnostics.errors'&&v.rows?.some((r:any)=>r.phase==='cors-failed-header'&&r.name==='x-availability-legacy'))
 const console=values.some(v=>(v.result?.consoleFragment??v.result?.warning)==='availability-unavailable'||v.source==='diagnostics.errors'&&v.rows?.some((r:any)=>r.phase==='console-fragment'&&r.textValue==='availability-unavailable')||v.source==='console.events'&&v.sourceComplete===true&&(before?v.coverage?.console===1:v.coverage?.console===0))
 const input=values.some(v=>v.source==='network.requests'&&v.sourceComplete===true)
 return {files:files.length,matchedMeteredFiles:metered.length,summary,availability,header,console,storage:projections.some(p=>same(p,truth.ui.cache)),completeNetworkSource:input,glintCalls:metered.filter(x=>x.m.form==='glint').length}
}
async function formal(){
 const kit=join(root,'m72-kit-'+id),scratch=join(root,'m72-scratch-'+id),admin=join(root,'m72-admin-'+id),source=join(kit,'app','board.js'),scorePath=join(admin,'score.request')
 for(const p of [kit,scratch,admin,dirname(source)])mkdirSync(p)
 save(source,buggy);save(join(kit,'TASK.md'),task);save(join(kit,'API.md'),apiDoc);save(join(kit,'driver.mjs'),driverCode);save(join(kit,'script.mjs'),scriptCode)
 copyFileSync(bin,join(kit,'traceglint.exe'));save(join(kit,'tg.mjs'),tgCode)
 for(const rel of ['README.md','docs/save-investigation.md','docs/agent-entry.md','docs/glint-quickstart.md','skills/traceglint/SKILL.md','skills/traceglint/references/network.md','sdk/evidence.mjs','sdk/evidence.d.mts']){
  const p=join(kit,rel);mkdirSync(dirname(p),{recursive:true});copyFileSync(rel,p)
 }
 save(join(kit,'TOOLS.md'),"Common driver: node driver.mjs open|act|read|reset|reload; public selected UI and named cache only. Native CLI: node tg.mjs ARGS... uses a prebound private host session. Use focused help as needed. grant.json is the explicit operator grant for bounded error-related header facts and approved Console fragments of this exact target/API/route; you may use it, or ordinary scoped metadata. No arbitrary headers or Console values are authorized. The named dispatch-board cache's numeric fields are separately authorized. SDK direct use is optional, PRIVATE_SESSION.json is private and must never be printed. Generic local scripts: node script.mjs node|python ARGS... in scratch. Direct authorized read-only paths are also permitted; no manual extra API requests or browser mutations. Host attachment/browser must remain open.\n")
 let app:App|undefined,native:ReturnType<typeof attach>|undefined,broker:ReturnType<typeof createServer>|undefined
 let readyAt=0,deadline=0,busy=false,closed=false,toolLog:any[]=[],driverLog:any[]=[],cases:any[]=[],reloads:any[]=[],immutable:Record<string,string>={}
 let result:any={schema:'traceglint.m72-dispatch-pilot.v1',nativeSHA,complete:false}
 const key=randomUUID()+randomUUID();const python=spawnSync('where.exe',['python'],{encoding:'utf8',windowsHide:true}).stdout?.trim().split(/\r?\n/)[0]
 try{
  app=await createApp(source);await app.reset(mainCase);const targetId=(await target(app.page)).targetId
  native=attach(app.port);await native.asyncCmd(['bind',targetId]);save(join(kit,'PRIVATE_SESSION.json'),JSON.stringify({session:native.mcpEnv().TRACEGLINT_SESSION}));save(join(kit,'grant.json'),JSON.stringify(grant(app,targetId),null,2))
  broker=createServer((q,r)=>{void(async()=>{try{
   if(q.method!=='POST'||q.headers.authorization!=='Bearer '+key){json(r,403,{error:'not authorized'});return}
   const b=await readJSON(q);assert.ok(!closed)
   if(b.verb==='nativeMetric'||b.verb==='scriptMetric'){
    assert.ok(toolLog.length<200&&Number.isFinite(b.elapsedMs)&&Number.isInteger(b.bytes)&&b.bytes>=0&&b.bytes<=65536)
    toolLog.push({kind:b.verb==='nativeMetric'?'native':'script',name:b.verb==='nativeMetric'?b.name:b.mode,form:b.form==='glint'?'glint':null,code:b.code,elapsedMs:b.elapsedMs,bytes:b.bytes,digest:typeof b.digest==='string'&&/^[a-f0-9]{64}$/.test(b.digest)?b.digest:null,errorCode:b.errorCode??null,status:b.status??null,scripts:b.scripts??null,sinceReadyMs:Date.now()-readyAt,case:cases.length});json(r,200,{ok:true});return
   }
   if(busy){json(r,409,{error:'Driver busy'});return}busy=true
   try{let value:any
    if(b.verb==='open')value={origin:app!.origin,apiOrigin:app!.apiOrigin,port:app!.port,targetId,ui:await app!.ui()}
    else if(b.verb==='read')value=await app!.ui()
    else if(b.verb==='act'){value=await app!.act();cases.push(await app!.truth())}
    else if(b.verb==='reset'){assert.equal(cases.length,1);assert.equal((await target(app!.page)).targetId,targetId);const diagnosis=join(scratch,'diagnosis.json');driverLog.push({verb:'diagnosis-check',exists:existsSync(diagnosis),sourceChanged:hash(readFileSync(source))!==immutable['app/board.js'],sinceReadyMs:Date.now()-readyAt});await app!.reset(mainCase);value={ui:await app!.ui(),sameTarget:true}}
    else if(b.verb==='reload'){assert.ok(cases.length>0);await app!.page.reload();value=await app!.ui();reloads.push({case:cases.length,ui:value})}
    else{json(r,400,{error:'Unknown driver operation'});return}
    driverLog.push({verb:b.verb,success:true,sinceReadyMs:Date.now()-readyAt});json(r,200,value)
   }catch{driverLog.push({verb:b.verb,success:false,sinceReadyMs:Date.now()-readyAt});json(r,409,{error:'Driver operation refused'})}finally{busy=false}
  }catch{if(!r.headersSent)json(r,400,{error:'Malformed or unauthorized request'})}})()})
  broker.listen(0,'127.0.0.1');await once(broker,'listening');readyAt=Date.now();deadline=readyAt+8*60000
  save(join(kit,'READY.json'),JSON.stringify({broker:'http://127.0.0.1:'+(broker.address() as AddressInfo).port,key,origin:app.origin,apiOrigin:app.apiOrigin,port:app.port,targetId,scratch,python,nativeSHA,deadlineUTC:new Date(deadline).toISOString()}));immutable=tree(kit)
  console.log(JSON.stringify({ready:true,kit,scratch,admin,scoreRequest:scorePath,deadlineUTC:new Date(deadline).toISOString(),receipt,nativeSHA}))
  while(Date.now()<deadline&&!existsSync(scorePath))await delay(200);closed=true;while(busy)await delay(30)
  const now=tree(kit),changes=Object.keys({...immutable,...now}).filter(n=>immutable[n]!==now[n]),allowed=changes.length===1&&changes[0]==='app/board.js'
  const before=cases[0],after=cases[1],loaded=reloads.find(x=>x.case===2)?.ui
  if(existsSync(scorePath)&&existsSync(join(scratch,'answers.json'))&&before&&after&&cases.length===2){
   const ans=readEvidence(join(scratch,'answers.json')),diagnosis=existsSync(join(scratch,'diagnosis.json'))?readEvidence(join(scratch,'diagnosis.json')):null
   const actualBefore=evidence(scratch,ans.before?.evidenceFiles,before,toolLog.filter(t=>t.case<=1),true),actualAfter=evidence(scratch,ans.after?.evidenceFiles,after,toolLog.filter(t=>t.case>=1),false)
   const hidden:any[]=[]
   if(allowed){save(join(scratch,'agent-repaired-board.js'),safeRead(source,32768));for(const s of hiddenCases){await app.reset(s);await app.act();const t=await app.truth();await app.page.reload();const loaded=await app.ui();hidden.push({truth:t,loaded,pass:checkAfter(t,loaded)})}}
   const deny=await app.unauthorized();const first=toolLog.find(t=>t.case===1&&t.digest&&t.status==='ok'&&['query','inspect'].includes(t.name)),diagnosisAt=lstatSafe(join(scratch,'diagnosis.json'))
   result={...result,complete:true,changes,allowed,before:{truth:before,pass:checkBefore(before),submittedUI:sameUI(ans.before?.ui,before.ui),evidence:actualBefore},after:{truth:after,loaded,pass:checkAfter(after,loaded),submittedUI:sameUI(ans.after?.ui,after.ui),submittedReload:sameUI(ans.after?.reload,loaded),evidence:actualAfter},hidden,deny,diagnosis,metrics:{scope:'one independent synthetic task, wrapper-observed only; no model token or full reasoning time',readyToScoreMs:Date.now()-readyAt,firstSuccessfulPostActionQueryMs:first?.sinceReadyMs??null,diagnosisModifiedSinceReadyMs:diagnosisAt===null?null:diagnosisAt-readyAt,wrapperCalls:toolLog.length,nativeCalls:toolLog.filter(t=>t.kind==='native').length,glintCalls:toolLog.filter(t=>t.form==='glint').length,helpCalls:toolLog.filter(t=>['help','--help','capabilities'].includes(t.name)).length,errors:toolLog.filter(t=>t.status==='error'||!([0,5].includes(t.code))).length,partial:toolLog.filter(t=>t.status==='partial').length,stdoutBytes:toolLog.reduce((a,t)=>a+t.bytes,0),wrapperMs:toolLog.reduce((a,t)=>a+t.elapsedMs,0)},actualTools:toolLog,actualDriver:driverLog,answers:{diagnosis:ans.diagnosis,notes:ans.notes}}
  }else result={...result,changes,scope:'deadline/missing observations or answer',actualTools:toolLog,actualDriver:driverLog}
 }catch(e){result={...result,error:e instanceof Error?e.message.slice(0,200):'unknown'}}
 finally{
  if(broker){broker.close();broker.closeAllConnections()}
  let normalClose=true;if(native)try{assert.equal(native.cmd(['detach']).browserClosed,false)}catch{normalClose=false}
  if(app)await app.close().catch(()=>{normalClose=false})
  const alive=(pid:number)=>{try{process.kill(pid,0);return true}catch(e:any){return e.code!=='ESRCH'}}
  for(let i=0;i<50&&native&&alive(native.pid);i++)await delay(100)
  const remaining=native&&alive(native.pid)?1:0;dirClean(admin,'m72-admin-')
  const check=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',"@(Get-Process -Name traceglint -ErrorAction SilentlyContinue|Where-Object {$_.Path -eq '"+join(kit,'traceglint.exe').replaceAll("'","''")+"' }).Count"],{encoding:'utf8',windowsHide:true,timeout:5000})
  const kitRemoved=remaining===0&&check.status===0&&check.stdout.trim()==='0';if(kitRemoved)dirClean(kit,'m72-kit-')
  result.cleanup={normalClose,remaining,kitRemoved}
  save(receipt,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({receipt,complete:result.complete,allowed:result.allowed,before:result.before?.pass,after:result.after?.pass,hidden:result.hidden?.map((h:any)=>h.pass),metrics:result.metrics,cleanup:result.cleanup}))
 }
}
function lstatSafe(p:string){try{return lstatSync(p).mtimeMs}catch{return null}}
if(process.argv.includes('--self-test')){assert.deepEqual(process.argv.slice(2),['--self-test']);await qualify()}else{assert.deepEqual(process.argv.slice(2),[]);await formal()}
