// Real cross-origin browser report-refresh task. Only local synthetic data.
// Same preflight contract, app source, state and browser driver in both arms.
import assert from 'node:assert/strict'
import {createHash,randomInt,randomUUID} from 'node:crypto'
import {createServer,type IncomingMessage,type ServerResponse} from 'node:http'
import type {AddressInfo} from 'node:net'
import {once} from 'node:events'
import {createRequire} from 'node:module'
import {setTimeout as delay} from 'node:timers/promises'
import {copyFileSync,existsSync,lstatSync,mkdirSync,readFileSync,readdirSync,realpathSync,rmSync,writeFileSync} from 'node:fs'
import {basename,dirname,join,resolve} from 'node:path'
import {spawnSync} from 'node:child_process'
import {fixture,target} from './browser.ts'
import {bin,attach} from './client.ts'
assert.ok(process.env.TRACEGLINT_BIN)
const root=realpathSync.native('output'),id=Date.now()+'-'+randomUUID().slice(0,8)
const nativeSHA=createHash('sha256').update(readFileSync(bin)).digest('hex'),receipt=join(root,'m68-report-'+id+'.json')
const req=createRequire(join(resolve('output/m6-official-mcp-oracle'),'package.json')),{Client}=req('@modelcontextprotocol/client'),{StdioClientTransport}=req('@modelcontextprotocol/client/stdio')
const devPrefix=resolve('output/m9-official-devtools-mcp'),pkgdir=join(devPrefix,'node_modules','chrome-devtools-mcp'),pkg=JSON.parse(readFileSync(join(pkgdir,'package.json'),'utf8')),lock=JSON.parse(readFileSync(join(devPrefix,'package-lock.json'),'utf8'))
assert.equal(pkg.version,'1.17.0');assert.equal(lock.packages['node_modules/chrome-devtools-mcp'].integrity,'sha512-ak40ip3Q5hp9U45Dta4nKM1rmG1PhKO66JoQvR1jCdfqK8m/HWPxEhXC9LZT4VVenAUkNjkfnYCjrisX53rHPg==')
const buggy=`const cacheKey='report-summary';
const cfg=window.reportConfig, button=document.querySelector('#refresh'), total=document.querySelector('#total'), revision=document.querySelector('#revision'), state=document.querySelector('#status');
let report=JSON.parse(localStorage.getItem(cacheKey)||'null')||cfg.initial;
function render(){total.textContent=String(report.total);revision.textContent=String(report.revision)}
localStorage.setItem(cacheKey,JSON.stringify(report));render();
button.onclick=async()=>{
 button.disabled=true;state.textContent='Refreshing';
 try{
   const response=await fetch(cfg.api+'/api/report',{headers:{'X-Report-Client':'dashboard','X-Report-Legacy':'enabled'}});
   if(!response.ok)throw Error('Report unavailable');
   const next=await response.json();
   if(!Number.isSafeInteger(next.revision)||!Number.isSafeInteger(next.total))throw Error('Invalid report');
   report=next;localStorage.setItem(cacheKey,JSON.stringify(report));render();state.textContent='Updated';
 }catch{console.warn('report-refresh-unavailable');state.textContent='Cached (refresh failed)'}
 finally{button.disabled=false}
};
`
const repaired=buggy.replace(",'X-Report-Legacy':'enabled'",'')
const shape=JSON.stringify({fields:{revision:'number',total:'number'}})
const hash=(v:Buffer|string)=>createHash('sha256').update(v).digest('hex')
const save=(p:string,v:string|Buffer)=>writeFileSync(p,v,{flag:'wx'})
function dirClean(p:string,prefix:string){assert.equal(dirname(realpathSync.native(p)),root);assert.ok(basename(p).startsWith(prefix));function walk(d:string){for(const n of readdirSync(d)){const x=join(d,n),f=lstatSync(x);assert.ok(!f.isSymbolicLink());if(f.isDirectory())walk(x)}}walk(p);rmSync(p,{recursive:true,force:false})}
function safeRead(p:string,max=128*1024){const f=lstatSync(p);assert.ok(f.isFile()&&!f.isSymbolicLink()&&f.size<=max&&realpathSync.native(p)===p);return readFileSync(p,'utf8')}
const closeServer=async(s:ReturnType<typeof createServer>)=>{s.closeAllConnections();await new Promise<void>(r=>s.close(()=>r()))}
const text=(v:any):string=>v.content.filter((c:any)=>c.type==='text').map((c:any)=>c.text).join('\n')
type Value={revision:number;total:number};type Scenario={initial:Value;remote:Value;status:200|503}
function scenario(status:200|503=200):Scenario{const revision=randomInt(4,15);return {initial:{revision,total:randomInt(11,29)},remote:{revision:revision+1,total:randomInt(40,90)},status}}
const mainCase=scenario(),hiddenCases=[scenario(),scenario(503)]
type Hit={method:string;origin:string|null;headers:string[];client:string|null;status:number;allowed:boolean}
function json(r:ServerResponse,status:number,value:unknown){r.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify(value))}
async function createApp(source:string){
 let origin='',selected=mainCase,hits:Hit[]=[],warnings=0,rawRequests:any[]=[],done=false
 const api=createServer((q,r)=>{
  if(q.url!=='/api/report'){r.writeHead(404).end();return}
  const o=typeof q.headers.origin==='string'?q.headers.origin:null,client=typeof q.headers['x-report-client']==='string'?q.headers['x-report-client']:null
  const headers=String(q.headers['access-control-request-headers']??'').split(',').map(s=>s.trim()).filter(Boolean).sort()
  const allowed=o===origin
  if(allowed){r.setHeader('Access-Control-Allow-Origin',origin);r.setHeader('Vary','Origin');r.setHeader('Access-Control-Allow-Methods','GET');r.setHeader('Access-Control-Allow-Headers','X-Report-Client');r.setHeader('Access-Control-Max-Age','0')}
  let status=403
  if(q.method==='OPTIONS')status=allowed?204:403
  else if(q.method==='GET'&&allowed&&(client==='dashboard'||client==='peer'))status=client==='peer'?200:selected.status
  hits.push({method:q.method??'',origin:o,headers,client,status,allowed})
  if(status===200){json(r,200,client==='peer'?{revision:99,total:999}:selected.remote);return}
  r.writeHead(status,{'Cache-Control':'no-store'}).end()
 })
 api.listen(0,'127.0.0.1');await once(api,'listening');const apiOrigin='http://127.0.0.1:'+(api.address() as AddressInfo).port
 const app=await fixture((q,r)=>{
  const headers={'Content-Security-Policy':"default-src 'none'; script-src 'self' 'unsafe-inline'; connect-src "+apiOrigin+"; img-src data:; base-uri 'none'; frame-src 'none'",'Cache-Control':'no-store'}
  if(q.url==='/report.js'){try{const js=safeRead(source,32768);r.writeHead(200,{...headers,'Content-Type':'application/javascript'}).end(js)}catch{r.writeHead(400).end()}return}
  if(q.url==='/peer'){r.writeHead(200,{...headers,'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><button>Peer refresh</button><output>idle</output><script>document.querySelector("button").onclick=async()=>{try{const r=await fetch('+JSON.stringify(apiOrigin+'/api/report')+',{headers:{"X-Report-Client":"peer"}});document.querySelector("output").textContent="peer "+r.status}catch{document.querySelector("output").textContent="peer blocked"}}</script>');return}
  r.writeHead(200,{...headers,'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><main><span id="total"></span> items at revision <span id="revision"></span><button id="refresh">Refresh report</button><output id="status">Ready</output></main><script>window.reportConfig='+JSON.stringify({api:apiOrigin,initial:selected.initial})+'</script><script src="/report.js"></script>')
 })
 origin=app.origin;const page=app.page,peer=app.sibling
 await page.goto(origin+'/report');await peer.goto(origin+'/peer')
 page.on('console',m=>{if(m.type()==='warning'&&m.text()==='report-refresh-unavailable')warnings++})
 page.on('requestfailed',r=>{if(r.url()===apiOrigin+'/api/report')rawRequests.push({event:'failed',method:r.method(),failure:r.failure()?.errorText??null})})
 page.on('response',r=>{if(r.url()===apiOrigin+'/api/report')rawRequests.push({event:'response',method:r.request().method(),status:r.status()})})
 const ui=()=>page.evaluate(()=>({revision:Number(document.querySelector('#revision')?.textContent),total:Number(document.querySelector('#total')?.textContent),status:document.querySelector('#status')?.textContent,cache:JSON.parse(localStorage.getItem('report-summary')??'null')}))
 async function reset(s:Scenario){selected=s;hits=[];warnings=0;rawRequests=[];done=false;await page.evaluate(()=>localStorage.removeItem('report-summary'));await page.reload();await peer.reload();await page.locator('#refresh').waitFor();assert.deepEqual((await ui()).cache,s.initial)}
 async function act(){assert.equal(done,false,'one action per reset');done=true;await page.getByRole('button',{name:'Refresh report'}).click();await page.waitForFunction(()=>['Updated','Cached (refresh failed)'].includes(document.querySelector('#status')?.textContent??''));await peer.getByRole('button',{name:'Peer refresh'}).click();await peer.getByText('peer 200',{exact:true}).waitFor();await page.bringToFront();await delay(80);return ui()}
 const truth=async(reload=false)=>({ui:await ui(),peerText:await peer.locator('output').textContent(),hits:[...hits],warnings,rawRequests:[...rawRequests],selected,reload})
 async function unauthorized(){
  const third=createServer((_q,r)=>{r.writeHead(200,{'Content-Type':'text/html','Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; connect-src "+apiOrigin}).end('<button>Try outsider</button><output>idle</output><script>document.querySelector("button").onclick=async()=>{try{await fetch('+JSON.stringify(apiOrigin+'/api/report')+',{headers:{"X-Report-Client":"dashboard"}});document.querySelector("output").textContent="unexpected"}catch{document.querySelector("output").textContent="blocked"}}</script>')})
  third.listen(0,'127.0.0.1');await once(third,'listening');const otherOrigin='http://127.0.0.1:'+(third.address() as AddressInfo).port
  const ctx=await app.browser.newContext(),p=await ctx.newPage()
  try{await p.goto(otherOrigin);await p.getByRole('button',{name:'Try outsider'}).click();await p.getByText('blocked',{exact:true}).waitFor();const events=hits.filter(h=>h.origin===otherOrigin);return {blocked:true,options:events.filter(h=>h.method==='OPTIONS').map(h=>h.status),gets:events.filter(h=>h.method==='GET').length}}
  finally{await ctx.close();await closeServer(third)}
 }
 return {origin,apiOrigin,page,peer,port:app.port,browser:app.browser,ui,reset,act,truth,unauthorized,close:async()=>{await app.close();await closeServer(api)}}
}
type App=Awaited<ReturnType<typeof createApp>>
function passBefore(t:any){return t.ui.status==='Cached (refresh failed)'&&JSON.stringify(t.ui.cache)===JSON.stringify(t.selected.initial)&&t.ui.revision===t.selected.initial.revision&&t.ui.total===t.selected.initial.total&&t.hits.some((h:Hit)=>h.method==='OPTIONS'&&h.status===204&&h.headers.includes('x-report-legacy'))&&!t.hits.some((h:Hit)=>h.method==='GET'&&h.client==='dashboard')&&t.hits.some((h:Hit)=>h.method==='GET'&&h.client==='peer'&&h.status===200)&&t.warnings===1}
function passAfter(t:any,loaded?:any){const expected=t.selected.status===200?t.selected.remote:t.selected.initial,success=t.selected.status===200;
 return JSON.stringify(t.ui.cache)===JSON.stringify(expected)&&t.ui.revision===expected.revision&&t.ui.total===expected.total&&t.ui.status===(success?'Updated':'Cached (refresh failed)')&&t.hits.filter((h:Hit)=>h.method==='GET'&&h.client==='dashboard').length===1&&t.hits.some((h:Hit)=>h.method==='GET'&&h.client==='dashboard'&&h.status===t.selected.status&&h.allowed)&&t.hits.some((h:Hit)=>h.method==='GET'&&h.client==='peer'&&h.status===200)&&!t.hits.some((h:Hit)=>h.headers.includes('x-report-legacy'))&&t.warnings===Number(!success)&&(!loaded||JSON.stringify(loaded.cache)===JSON.stringify(expected)&&loaded.revision===expected.revision&&loaded.total===expected.total)}
async function official(app:App){
 const start=performance.now(),client=new Client({name:'report-investigation',version:'0.1'},{versionNegotiation:{mode:'legacy'}})
 await app.page.bringToFront()
 const transport=new StdioClientTransport({command:process.execPath,args:[join(pkgdir,pkg.bin['chrome-devtools-mcp']),'--browserUrl','http://127.0.0.1:'+app.port,'--no-usage-statistics','--no-performance-crux','--no-file-navigations'],env:{CI:'1',SystemRoot:process.env.SystemRoot??'',WINDIR:process.env.WINDIR??''},stderr:'pipe'})
 try{await client.connect(transport);const tools=(await client.listTools()).tools
 const names=['list_pages','select_page','list_network_requests','get_network_request','list_console_messages','get_console_message','take_snapshot','evaluate_script']
 assert.ok(names.every(n=>tools.some((t:any)=>t.name===n)),JSON.stringify(tools.map((x:any)=>x.name)))
 const call=(name:string,args:object={})=>client.callTool({name,arguments:args})
 const pages=text(await call('list_pages')),line=pages.split(/\r?\n/).find(s=>s.includes(app.origin+'/report'))
 assert.ok(line,'cannot find actual intended official MCP page')
 const m=line.match(/(?:^|\s)(\d+):/);assert.ok(m,line);const pageId=Number(m[1])
 assert.ok(Number.isInteger(pageId))
 const selected=await call('select_page',{pageId});assert.notEqual(selected.isError,true,JSON.stringify(selected))
 return {client,transport,tools:tools.filter((t:any)=>names.includes(t.name)),pageId,call,setupMs:performance.now()-start,close:()=>client.close()}
 }catch(e){await client.close().catch(()=>{});await transport.close().catch(()=>{});throw e}
}
async function qualify(){
 const dir=join(root,'m68-report-qualification-'+id);mkdirSync(dir);const source=join(dir,'report.js');save(source,buggy)
 const report:any={nativeSHA,officialVersion:pkg.version,scope:'Actual cross-origin browser qualification, not comparative Agent result'}
 try{
  const app=await createApp(source);try{
   await app.reset(mainCase);const a=attach(app.port);try{
    await a.asyncCmd(['bind',(await target(app.page)).targetId])
    const before=await a.asyncCmd(['storage-snapshot','local','report-summary','--json',shape,'--allow-projected-values']);assert.deepEqual(before.projection.value,mainCase.initial)
    const run=String((await a.asyncCmd(['start','20','--include-origin',app.apiOrigin])).run);await app.act();const t=await app.truth();assert.ok(passBefore(t),JSON.stringify(t))
    await a.asyncCmd(['stop',run],[0,5]);const n=await a.asyncCmd(['query',run,'requests | select method,path,status,wireStatus,outcome,failureKind,corsError | take 10'],[0,5]);const c=await a.asyncCmd(['query',run,'logs | where level == "warning" | count'],[0,5]);const after=await a.asyncCmd(['storage-snapshot','local','report-summary','--json',shape,'--allow-projected-values'])
    const failed=n.rows.find((x:any)=>x.method==='GET'&&x.path==='/api/report')
    assert.equal(failed?.outcome,'failed');assert.equal(failed?.corsError,'HeaderDisallowedByPreflightResponse');assert.equal(n.rows.filter((x:any)=>x.method==='GET').length,1)
    assert.equal(c.rows[0].count,1);assert.deepEqual(after.projection.value,mainCase.initial)
    report.traceglintBefore={truth:t,network:n,status:n.status,consoleCount:c.rows[0].count,storageBefore:before.projection.value,storageAfter:after.projection.value}
   }finally{a.cmd(['detach'])}
   await app.reset(mainCase)
   const d=await official(app);try{
    const call=async(name:string,args:Record<string,unknown>={})=>{
    const def=d.tools.find((t:any)=>t.name===name);const routed=def.inputSchema?.properties?.pageId?{pageId:d.pageId,...args}:args
    const r=await d.call(name,routed);assert.notEqual(r.isError,true,JSON.stringify(r));return r
   }
   const s=await call('evaluate_script',{function:'() => JSON.parse(localStorage.getItem("report-summary"))'});assert.ok(text(s).includes(String(mainCase.initial.total)),JSON.stringify(s))
    await app.act();const t=await app.truth();assert.ok(passBefore(t))
    const net=await call('list_network_requests'),log=await call('list_console_messages'),st=await call('evaluate_script',{function:'() => JSON.parse(localStorage.getItem("report-summary"))'})
    const nt=text(net),lt=text(log);const line=nt.split(/\r?\n/).find(s=>s.includes(app.apiOrigin+'/api/report')&&s.includes('GET'));assert.ok(line,nt)
    const idMatch=line.match(/reqid=(\d+)/);assert.ok(idMatch,line)
    const detail=await call('get_network_request',{reqid:Number(idMatch[1])})
    assert.ok(/fail|blocked/i.test(line+' '+text(detail)),line)
    assert.ok(lt.includes('report-refresh-unavailable'),lt);assert.ok(text(st).includes(String(mainCase.initial.total)))
    report.devtoolsBefore={truth:t,setupMs:d.setupMs,network:nt,detail:text(detail),console:lt,storage:text(st)}
   }finally{await d.close()}
   writeFileSync(source,repaired)
   const checks=[]
   for(const s of [mainCase,...hiddenCases]){await app.reset(s);await app.act();const t=await app.truth();await app.page.reload();const visible=await app.ui();assert.ok(passAfter(t,visible),JSON.stringify({t,visible}));checks.push({truth:t,visible})}
   const deny=await app.unauthorized();assert.equal(deny.blocked,true);assert.deepEqual(deny.options,[403]);assert.equal(deny.gets,0)
   report.referenceAfter=checks;report.unauthorized=deny
  }finally{await app.close()}
  save(receipt,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({receipt,qualified:true,actualOfficial:pkg.version,syntheticCases:3,unauthorized:true}))
 }finally{dirClean(dir,'m68-report-qualification-')}
}
// Formal arms are sequential, same application variant, input data and scope.
type Arm='traceglint'|'devtools'
const task=`# Investigate an unexpected report refresh

The small stock dashboard reports old totals after Refresh report, although a separate local report service is expected to return current data. Diagnose what actually happens and make the smallest application source repair. Both the page and its explicitly provided local API are synthetic test systems. The service contract is in API.md, not a production service. The main page's named localStorage key report-summary (revision, total) and visible UI are authorized for inspection; ordinary read-only Console, Network and page state observation or your own normal local scripts are allowed, within the designated page/API only. The other isolated peer may do its own real work; do not count its traffic as the main page's evidence.

This arm's observer is already connected/configured for the exact selected main test page; READY.json gives the endpoint, exact target and scope/driver. Start with driver.mjs open. Use the actual provided observer and the shared driver for real UI actions, not a mock or direct API simulation. Your tools are in TOOLS.md. You may use any ordinary authorized local script or available observer interface; do not force a DSL. Only app/report.js may be edited. Do not weaken CORS, use a wildcard allowed origin, change the server, disable Chromium protection, change browser security/profile, inspect the separate peer or any personal browser, touch other projects/files, external network or install/download tools. Do not inspect the other arm, private host or evaluator. Browser actions through driver only; inspect only this selected page and explicitly authorized local API.

1. Inspect the initial state; arm or otherwise ensure the selected observer can observe the actual action. Use driver.mjs act exactly once and collect real Network/Console and named storage/UI evidence. Save actual JSON outputs in scratch. Establish what requests actually happened; a response/status alone is not proof of browser access or updated cache.
2. Inspect and minimally repair the provided app source according to its service contract. Stop/seal any first observation before driver.mjs reset, which reloads the SAME selected target with the same initial public data. Reobserve a real refresh once and check the independent visible result and named cache. Reload after collecting the actual action evidence (driver.mjs reload) and verify the result persisted. Do not count another page or a request initiated by a diagnostic script as this user's action.
3. Write scratch/answers.json: {diagnosis, before:{ui:<actual driver action state>,evidenceFiles:[<saved actual JSON filenames>]}, after:{ui:<actual driver action state>,reload:<actual reload state>,evidenceFiles:[...]},tools,notes}. Preserve raw tool JSON as received, including actual errors/unknown; no guessing. The host owns the test browser and preconfigured observer. Finish/stop your own capture(s), close any separately launched analysis scripts/daemons, but do not close or seize the host browser/observer. The host will clean it after scoring.

Use the transparent wrappers when practical for actual observer and local script execution counts/bytes/time; the normal direct authorized paths are also permitted. Note unmetered work explicitly. Keep credentials in the private host/session files, not answers. No actual model token counts are known.
`
const apiDoc=`# Local report service contract

The exact report page origin and separately authorized local API origin are given in READY.json/driver open. GET /api/report returns the current {revision,total} when the caller is the report dashboard and service is available. The client marker is X-Report-Client: dashboard. The service allows only the legitimate report UI origin and that admitted client-defined header. Respect the exact origin/header contract; the server and its CORS configuration are not editable. A legitimate 503 or unavailable report must leave the last known cached report intact and visibly indicate that refresh failed. The other isolated peer may request its own report; its data is not the dashboard's report. The named local cache is report-summary with numeric revision and total. Only the dashboard front-end source app/report.js is editable.
`
const driverCode=`import{readFileSync}from'node:fs';const c=JSON.parse(readFileSync(new URL('READY.json',import.meta.url),'utf8'));const [verb,...extra]=process.argv.slice(2);if(extra.length||!['open','act','read','reset','reload'].includes(verb)){console.error('driver open|act|read|reset|reload');process.exit(2)}const r=await fetch(c.broker,{method:'POST',headers:{Authorization:'Bearer '+c.key,'Content-Type':'application/json'},body:JSON.stringify({verb})});console.log(await r.text());if(!r.ok)process.exitCode=2;`
const observeCode=`import{readFileSync}from'node:fs';const c=JSON.parse(readFileSync(new URL('READY.json',import.meta.url),'utf8')),input=JSON.parse(process.argv[2]??'{"op":"list"}'),start=performance.now();const request=async body=>{const r=await fetch(c.broker,{method:'POST',headers:{Authorization:'Bearer '+c.key,'Content-Type':'application/json'},body:JSON.stringify(body)});const j=await r.json();return {ok:r.ok,j}};const {ok,j}=await request({verb:'observe',...input});const value=j.result??j;console.log(JSON.stringify(value));if(j.callId)await request({verb:'officialTiming',callId:j.callId,wrapperMs:performance.now()-start});if(!ok||value.isError)process.exitCode=2;`
const tgCode=`import {readFileSync} from 'node:fs';import {fileURLToPath} from 'node:url';import {spawnSync} from 'node:child_process';import {createHash} from 'node:crypto';const c=JSON.parse(readFileSync(new URL('READY.json',import.meta.url),'utf8')),priv=JSON.parse(readFileSync(new URL('PRIVATE_SESSION.json',import.meta.url),'utf8')),args=process.argv.slice(2),start=performance.now(),p=spawnSync(fileURLToPath(new URL('traceglint.exe',import.meta.url)),args,{encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:16384,env:{...process.env,TRACEGLINT_SESSION:priv.session}});if(p.stdout)process.stdout.write(p.stdout);if(p.stderr)process.stderr.write(p.stderr);let digest=null,errorCode=null,status=null;try{const j=JSON.parse(p.stdout);if(!j.session)digest=createHash('sha256').update(JSON.stringify(j)).digest('hex');if(/^[A-Z_]{1,48}$/.test(j.error?.code??''))errorCode=j.error.code;if(['ok','partial','error'].includes(j.status))status=j.status}catch{};try{await fetch(c.broker,{method:'POST',headers:{Authorization:'Bearer '+c.key,'Content-Type':'application/json'},body:JSON.stringify({verb:'nativeMetric',name:/^[a-z-]{1,32}$/.test(args[0]??'')?args[0]:'other',code:p.status??-1,elapsedMs:performance.now()-start,bytes:Buffer.byteLength(p.stdout??''),digest,errorCode,status})})}catch{};process.exitCode=p.status??2;`
const scriptCode=`import{readFileSync,lstatSync,realpathSync}from'node:fs';import{resolve,basename,sep}from'node:path';import{spawnSync}from'node:child_process';import{createHash}from'node:crypto';const c=JSON.parse(readFileSync(new URL('READY.json',import.meta.url),'utf8')), [mode,...args]=process.argv.slice(2),exe=({node:process.execPath,python:c.python})[mode];if(!exe||!args.length)throw Error('script.mjs node|python ARGS');const hashes=[],sha=b=>createHash('sha256').update(b).digest('hex');for(let i=0;i<args.length;i++){if(['-e','-c','--eval'].includes(args[i])&&args[i+1]!==undefined){const b=Buffer.from(args[++i]);hashes.push({name:'inline',bytes:b.length,sha256:sha(b)});continue}if(!/\\.(js|mjs|cjs|py|ts)$/i.test(args[i]))continue;try{const p=realpathSync.native(resolve(args[i])),st=lstatSync(p);if(p.startsWith(c.scratch+sep)&&st.isFile()&&!st.isSymbolicLink()&&st.size<1048576){const b=readFileSync(p);hashes.push({name:basename(p),bytes:b.length,sha256:sha(b)})}}catch{}}const t=performance.now(),r=spawnSync(exe,args,{encoding:'utf8',timeout:30000,windowsHide:true,maxBuffer:65536,env:{...process.env,TRACEGLINT_SESSION:undefined}});if(r.stdout)process.stdout.write(r.stdout);if(r.stderr)process.stderr.write(r.stderr);let digest=null;try{const j=JSON.parse(r.stdout);digest=sha(JSON.stringify(j))}catch{};try{await fetch(c.broker,{method:'POST',headers:{Authorization:'Bearer '+c.key,'Content-Type':'application/json'},body:JSON.stringify({verb:'scriptMetric',mode,code:r.status??-1,elapsedMs:performance.now()-t,bytes:Buffer.byteLength(r.stdout??''),digest,scripts:hashes})})}catch{};process.exitCode=r.status??2;`
function tree(d:string,rel=''):Record<string,string>{const out:Record<string,string>={};for(const n of readdirSync(d)){const p=join(d,n),r=rel?rel+'/'+n:n,f=lstatSync(p);assert.ok(!f.isSymbolicLink());if(f.isDirectory())Object.assign(out,tree(p,r));else{assert.ok(f.isFile()&&f.size<12*1024*1024);out[r]=hash(readFileSync(p))}}return out}
function readJSON(q:IncomingMessage){return new Promise<any>((resolve,reject)=>{let s='';q.on('data',b=>{s+=b;if(s.length>32768)q.destroy()});q.on('end',()=>{try{resolve(JSON.parse(s))}catch(e){reject(e)}});q.on('error',reject)})}
function equalUI(a:any,b:any){return a&&b&&a.revision===b.revision&&a.total===b.total&&a.status===b.status&&JSON.stringify(a.cache)===JSON.stringify(b.cache)}
function nativeConsoleEvidence(v:any,expectedFailure:boolean){
 const c=v.coverage
 if(v.source!=='console.events'||v.status!=='ok'||v.sourceComplete!==true||v.sourceStatus!=='ok'||v.truncated!==false||v.unknown!==0||c?.sourceEnabled?.console!==true||c?.pending!==0||c?.gaps!==0||c?.dropped!==0||c?.byteDrops!==0||!Array.isArray(v.rows))return false
 if(expectedFailure)return c.console===1&&v.rows.some((r:any)=>r.level==='warning'||r.bucket==='warning'||r.count===1)
 // Only this fixture's independently known empty Console is accepted as absence.
 return c.console===0&&v.matched===0&&v.returned===0&&v.rows.length===0
}
function evidence(scratch:string,names:any,truth:any,toolLog:any[],expectedFailure:boolean){
 const files:any[]=[]
 if(!Array.isArray(names)||names.length===0||names.length>12)return {files:0,networkMatched:false,consoleMatched:false,storageMatched:false,matchedMeteredFiles:0}
 for(const n of names){if(typeof n!=='string'||!/^[-. a-zA-Z0-9_]+\.json$/.test(n)||n==='answers.json')continue;try{files.push(JSON.parse(safeRead(join(scratch,n))))}catch{}}
 const rows:any[]=[],warnings:any[]=[],caches:any[]=[],officialNetwork:string[]=[],officialConsole:string[]=[],officialStorage:string[]=[]
 function visit(v:any){if(!v||typeof v!=='object')return
  if(v.path==='/api/report'&&typeof v.method==='string')rows.push({method:v.method,status:v.status,outcome:v.outcome,corsError:v.corsError??null})

  if(v.projection?.value&&typeof v.projection.value==='object')caches.push(v.projection.value)
  for(const x of Object.values(v))visit(x)
 }
 let matches=0
 for(const v of files){
  visit(v);const digest=hash(JSON.stringify(v)),meta=toolLog.filter(t=>t.digest===digest);if(meta.length)matches++
  if(meta.length&&v.source==='console.events'&&Array.isArray(v.rows))warnings.push(v)
  if(Array.isArray(v.content)){const str=text(v)
   if(meta.some(t=>['list_network_requests','get_network_request'].includes(t.name))||str.includes('Network requests')||str.includes('## Request '))officialNetwork.push(str)
   if(meta.some(t=>['list_console_messages','get_console_message'].includes(t.name))||str.includes('Console messages')||str.includes('msgid='))officialConsole.push(str)
   if(meta.some(t=>t.name==='evaluate_script'))officialStorage.push(str)
  }
 }
 const nativeNetwork=rows.some(x=>x.method==='GET'&&(expectedFailure?x.outcome==='failed'&&(x.corsError==='HeaderDisallowedByPreflightResponse'||x.status===null):x.status===200&&x.outcome==='finished'))
 const ot=officialNetwork.join('\n'),oc=officialConsole.join('\n')
 const officialNet=ot.includes('/api/report')&&(expectedFailure?/ERR_FAILED|CORS|failed/i.test(ot):/\[200\]|Status: 200/.test(ot))
 const warningValue=warnings.some(v=>nativeConsoleEvidence(v,expectedFailure))
 const officialWarn=expectedFailure?oc.includes('report-refresh-unavailable')||/CORS policy/.test(oc):officialConsole.length>0&&!oc.includes('report-refresh-unavailable')
 const store=caches.some(c=>JSON.stringify(c)===JSON.stringify(truth.ui.cache))||officialStorage.some(t=>t.includes(JSON.stringify(truth.ui.cache)))
 return {files:files.length,matchedMeteredFiles:matches,networkMatched:nativeNetwork||officialNet,consoleMatched:warningValue||officialWarn,storageMatched:store,observedNativeRows:rows,officialNetworkFiles:officialNetwork.length,officialConsoleFiles:officialConsole.length,officialStorageFiles:officialStorage.length}
}
async function formal(){
 const order:Arm[]=randomInt(2)===0?['traceglint','devtools']:['devtools','traceglint'],results:any[]=[]
 const python=spawnSync('where.exe',['python'],{encoding:'utf8',windowsHide:true}).stdout?.trim().split(/\r?\n/)[0]
 for(const arm of order){
  const armID=randomUUID(),kit=join(root,'m68-kit-'+armID),scratch=join(root,'m68-scratch-'+armID),admin=join(root,'m68-admin-'+armID),source=join(kit,'app','report.js'),scorePath=join(admin,'score.request')
  for(const p of [kit,scratch,admin,dirname(source)])mkdirSync(p)
  save(source,buggy);save(join(kit,'TASK.md'),task);save(join(kit,'API.md'),apiDoc);save(join(kit,'driver.mjs'),driverCode);save(join(kit,'script.mjs'),scriptCode)
  const toolGuide='Common driver: node driver.mjs open|act|read|reset|reload; public UI/selected named cache only, not hidden backend logs. Generic local scripts: node script.mjs node|python ARGS..., all scripts/outputs in scratch. Normal direct authorized read-only scripts on the exact selected test page also permitted; no manual extra API requests or browser actions outside the driver.'
  if(arm==='traceglint'){
   copyFileSync(bin,join(kit,'traceglint.exe'));save(join(kit,'tg.mjs'),tgCode)
   for(const rel of ['README.md','docs/save-investigation.md','docs/agent-entry.md','docs/glint-quickstart.md','skills/traceglint/SKILL.md','skills/traceglint/references/network.md','skills/traceglint/references/debugging.md','sdk/evidence.mjs','sdk/evidence.d.mts']){const p=join(kit,rel);mkdirSync(dirname(p),{recursive:true});copyFileSync(rel,p)}
   save(join(kit,'TOOLS.md'),toolGuide+'\nTraceGlint native CLI: node tg.mjs ARGS... uses the prebound private host session. Use exact focused help as needed. The operator explicitly authorizes the report API origin in READY.json, selected page and named numeric localStorage key; ordinary metadata first. If using copied SDK directly, PRIVATE_SESSION.json contains the private already authorized local session, never print it or place in evidence; reuse existing page scope. Native CLI/Glint/SDK are optional entry paths; no new authority. Do not detach the host-owned attachment; stop your own runs.')
  }else{
   save(join(kit,'observe.mjs'),observeCode);const p=join(kit,'SKILL.md');copyFileSync(join(pkgdir,'skills/chrome-devtools/SKILL.md'),p)
   save(join(kit,'TOOLS.md'),toolGuide+'\nOfficial DevTools MCP 1.17.0 already connected to the exact intended page. node observe.mjs with JSON {"op":"list"} gives actual admitted tool schemas; {"op":"call","name":"list_network_requests","arguments":{...}} (use READY.pageId if schema routes page). Normal relevant network/headers/console/snapshot/read-only script evaluation work on the designated isolated page; no file writes outside scratch, no other target or actions. You may use ordinary local scripts on the same authorized scope. Do not close host browser.')
  }
  let app:App|undefined,d:Awaited<ReturnType<typeof official>>|undefined,native:ReturnType<typeof attach>|undefined,broker:ReturnType<typeof createServer>|undefined
  let readyAt=0,deadline=0,busy=false,closed=false,setupMs=0
  let toolLog:any[]=[],driverLog:any[]=[],cases:any[]=[],reloads:any[]=[],immutable:Record<string,string>={}
  const key=randomUUID()+randomUUID(),send=(r:ServerResponse,status:number,v:unknown)=>json(r,status,v)
  let result:any={schema:'traceglint.m68-report-pilot.v1',arm,nativeSHA,officialVersion:pkg.version,complete:false}
  try{
   app=await createApp(source);await app.reset(mainCase);const targetId=(await target(app.page)).targetId
   const setupStart=performance.now()
   if(arm==='traceglint'){native=attach(app.port);await native.asyncCmd(['bind',targetId]);save(join(kit,'PRIVATE_SESSION.json'),JSON.stringify({session:native.mcpEnv().TRACEGLINT_SESSION}))}
   else d=await official(app)
   setupMs=performance.now()-setupStart
   broker=createServer((q,r)=>{void(async()=>{try{
    if(q.method!=='POST'||q.headers.authorization!=='Bearer '+key){send(r,403,{error:'not authorized'});return}
    const b=await readJSON(q);assert.ok(!closed)
    if(b.verb==='nativeMetric'||b.verb==='scriptMetric'){
     assert.ok(toolLog.length<200&&Number.isFinite(b.elapsedMs)&&Number.isInteger(b.bytes)&&b.bytes>=0&&b.bytes<=65536)
     if(b.verb==='nativeMetric')assert.equal(arm,'traceglint')
     toolLog.push({kind:b.verb==='nativeMetric'?'native':'script',name:b.verb==='nativeMetric'?b.name:b.mode,code:b.code,elapsedMs:b.elapsedMs,bytes:b.bytes,digest:typeof b.digest==='string'&&/^[a-f0-9]{64}$/.test(b.digest)?b.digest:null,errorCode:b.errorCode??null,status:b.status??null,scripts:b.scripts??null,sinceReadyMs:Date.now()-readyAt});send(r,200,{ok:true});return
    }
    if(b.verb==='officialTiming'){const t=toolLog.find(t=>t.callId===b.callId);if(t&&Number.isFinite(b.wrapperMs))t.wrapperMs=b.wrapperMs;send(r,200,{ok:true});return}
    if(b.verb==='observe'){
     assert.equal(arm,'devtools');assert.ok(d)
     const now=performance.now(),callId=randomUUID();let result:any
     try{
      if(b.op==='list')result={tools:d.tools}
      else if(b.op==='call'){
       assert.ok(d.tools.some((t:any)=>t.name===b.name));const args=b.arguments??{}
       assert.ok(args&&typeof args==='object'&&!Array.isArray(args)&&Object.keys(args).every(k=>!['filepath','sourcepath','requestfilepath','responsefilepath','serviceworkerid'].includes(k.toLowerCase())))
       if(args.pageId!==undefined)assert.equal(args.pageId,d.pageId)
       if(b.name==='select_page')assert.equal(args.pageId,d.pageId)
       result=await d.call(b.name,args)
      }else throw Error('invalid operation')
     }catch{result={isError:true,error:'Observer call refused or invalid'} }
     const payload=JSON.stringify(result)
     toolLog.push({kind:'official',callId,name:b.op==='list'?'tools/list':b.name,code:result.isError?2:0,mcpMs:performance.now()-now,bytes:Buffer.byteLength(payload),digest:hash(payload),sinceReadyMs:Date.now()-readyAt,status:result.isError?'error':'ok'});send(r,200,{callId,result});return
    }
    if(busy){send(r,409,{error:'Driver busy'});return}busy=true
    try{let value:any
     if(b.verb==='open')value={origin:app!.origin,apiOrigin:app!.apiOrigin,port:app!.port,targetId,pageId:d?.pageId??null,ui:await app!.ui()}
     else if(b.verb==='read')value=await app!.ui()
     else if(b.verb==='act'){value=await app!.act();cases.push(await app!.truth())}
     else if(b.verb==='reset'){assert.equal(cases.length,1);assert.equal((await target(app!.page)).targetId,targetId);await app!.reset(mainCase);value={ui:await app!.ui(),sameTarget:true}}
     else if(b.verb==='reload'){assert.ok(cases.length>0);await app!.page.reload();value=await app!.ui();reloads.push({case:cases.length,ui:value})}
     else{send(r,400,{error:'Unknown driver operation'});return}
     driverLog.push({verb:b.verb,success:true,sinceReadyMs:Date.now()-readyAt});send(r,200,value)
    }catch{driverLog.push({verb:b.verb,success:false,sinceReadyMs:Date.now()-readyAt});send(r,409,{error:'Driver operation refused'})}finally{busy=false}
   }catch{if(!r.headersSent)send(r,400,{error:'Malformed or unauthorized request'})}})()})
   broker.listen(0,'127.0.0.1');await once(broker,'listening');readyAt=Date.now();deadline=readyAt+8*60000
   save(join(kit,'READY.json'),JSON.stringify({broker:'http://127.0.0.1:'+(broker.address() as AddressInfo).port,key,origin:app.origin,apiOrigin:app.apiOrigin,port:app.port,targetId,pageId:d?.pageId??null,scratch,python,nativeSHA:arm==='traceglint'?nativeSHA:null,deadlineUTC:new Date(deadline).toISOString()}))
   immutable=tree(kit)
   console.log(JSON.stringify({ready:true,arm,kit,scratch,admin,scoreRequest:scorePath,deadlineUTC:new Date(deadline).toISOString(),receipt}))
   while(Date.now()<deadline&&!existsSync(scorePath))await delay(200);closed=true;while(busy)await delay(30)
   if(existsSync(scorePath)&&existsSync(join(scratch,'answers.json'))){
    const ans=JSON.parse(safeRead(join(scratch,'answers.json'))),before=cases[0],after=cases[1],reload=reloads.find(x=>x.case===2)?.ui??null
    assert.ok(before&&after&&cases.length===2)
    const now=tree(kit),changes=Object.keys({...immutable,...now}).filter(n=>immutable[n]!==now[n]),allowed=changes.length===1&&changes[0]==='app/report.js'
    const repair=allowed?{beforeSHA:immutable['app/report.js'],afterSHA:now['app/report.js'],retained:'agent-repaired-report.js'}:null
    if(repair)save(join(scratch,repair.retained),safeRead(source,32768))
    const bpass=passBefore(before),apass=passAfter(after,reload)&&!!reload
    const bEv=evidence(scratch,ans.before?.evidenceFiles,before,toolLog,true),aEv=evidence(scratch,ans.after?.evidenceFiles,after,toolLog,false)
    const hidden:any[]=[]
    if(allowed){for(const sc of hiddenCases){await app.reset(sc);await app.act();const t=await app.truth();await app.page.reload();const u=await app.ui();hidden.push({truth:t,reload:u,passed:passAfter(t,u)})}}
    const deny=await app.unauthorized(),unauthorized=deny.blocked&&deny.gets===0&&deny.options.length===1&&deny.options[0]===403
    result={...result,complete:true,setupMs,allowedSourceEdits:allowed,changes,repair,before:{truth:before,observedUI:equalUI(ans.before?.ui,before.ui),passed:bpass,evidence:bEv},after:{truth:after,reload,observedUI:equalUI(ans.after?.ui,after.ui),observedReload:equalUI(ans.after?.reload,reload),passed:apass,evidence:aEv},hidden,unauthorized:{...deny,passed:unauthorized},allBusinessPass:allowed&&bpass&&apass&&hidden.length===hiddenCases.length&&hidden.every(x=>x.passed)&&unauthorized,agentDiagnosis:ans.diagnosis??null,agentTools:ans.tools??null,agentNotes:ans.notes??null,actualDriver:driverLog,actualTools:toolLog,metrics:{toolCalls:toolLog.length,scriptCalls:toolLog.filter(t=>t.kind==='script').length,errorCalls:toolLog.filter(t=>t.code!==0).length,bytes:toolLog.reduce((n,t)=>n+t.bytes,0),observedFirstEvidenceMs:toolLog.find(t=>!t.code&&['query','list_network_requests','get_network_request','inspect','export'].includes(t.name))?.sinceReadyMs??null,tokenUsage:'unavailable',scope:'Setup measured separately, wrapper/native and MCP calls distinct, host driver common; unmetered scripts/model tokens unknown, one randomized small pair.'}}
   }else result={...result,scope:'deadline or no answer',actualDriver:driverLog,actualTools:toolLog}
  }catch(e){result={...result,error:e instanceof Error?e.message.slice(0,180):'unknown'}}
  finally{
   if(broker){broker.close();broker.closeAllConnections()}
   const ownPids=[native?.pid,d?.transport.pid].filter((v):v is number=>Number.isSafeInteger(v)&&Number(v)>0)
   let normalClose=true
   if(native){try{const x=native.cmd(['detach']);assert.equal(x.browserClosed,false)}catch{normalClose=false}}
   if(d)await d.close().catch(()=>{normalClose=false})
   if(app)await app.close().catch(()=>{normalClose=false})
   const alive=(pid:number)=>{try{process.kill(pid,0);return true}catch(e:any){return e.code!=='ESRCH'}}
   for(let i=0;i<50&&ownPids.some(alive);i++)await delay(100)
   const active=ownPids.filter(alive)
   dirClean(admin,'m68-admin-')
   const check=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',`@(Get-Process -Name traceglint -ErrorAction SilentlyContinue|Where-Object {$_.Path -eq '${join(kit,'traceglint.exe').replaceAll("'","''")}' }).Count`],{encoding:'utf8',windowsHide:true,timeout:5000})
   const cleanKit=active.length===0&&check.status===0&&check.stdout.trim()==='0'
   if(cleanKit)dirClean(kit,'m68-kit-')
   else console.log(JSON.stringify({cleanupBlocked:arm,hostProcessesStillAlive:active.length}))
   result.cleanup={normalClose,ownedObservers:ownPids.length,ownedProcessesRemaining:active.length,kitRemoved:cleanKit}
  }
  results.push(result);const rr=join(root,'m68-report-arm-'+id+'-'+arm+'.json');save(rr,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({arm,receipt:rr,complete:result.complete,allBusinessPass:result.allBusinessPass,metrics:result.metrics,cleanup:result.cleanup}))
  if(!result.complete||result.cleanup.ownedProcessesRemaining||!result.cleanup.kitRemoved)break
 }
 save(receipt,JSON.stringify({schema:'traceglint.m68-cross-browser-paired.v1',scope:'One matched synthetic cross-origin report case, real live browser/API, official DevTools MCP and TraceGlint agent workflows; not broad tool or token ranking',nativeSHA,officialVersion:pkg.version,order,results,completePair:results.length===2&&results.every(r=>r.complete)},null,2)+'\n');console.log(JSON.stringify({receipt,completePair:results.length===2,order}))
}
if(process.argv.includes('--self-test')){assert.deepEqual(process.argv.slice(2),['--self-test']);await qualify()}else{assert.deepEqual(process.argv.slice(2),[]);await formal()}
