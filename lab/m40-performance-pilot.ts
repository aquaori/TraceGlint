// Independent same-task performance pilot. Only per-arm kit is public to an
// agent; host, hidden oracle, private qualification/reference and other arms
// are outside the assignment. No paid/model API or external request.
import assert from 'node:assert/strict'
import {createHash,randomUUID,randomInt} from 'node:crypto'
import {createServer,type IncomingMessage,type ServerResponse} from 'node:http'
import type {AddressInfo} from 'node:net'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {createRequire} from 'node:module'
import {readFileSync,writeFileSync,appendFileSync,mkdirSync,realpathSync,lstatSync,readdirSync,existsSync,openSync,writeSync,closeSync,unlinkSync} from 'node:fs'
import {join,resolve,dirname,basename,sep,isAbsolute} from 'node:path'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'
import {chromium,type Page,type Browser,type BrowserServer} from 'playwright-core'
import {fixture,target} from './browser.ts'
import {bin} from './client.ts'
import {cache,commit,license,sha} from './todomvc-resources.ts'
import {seedPage,clickAction,ui,readModel,exactView,checkOrdinary,type Route,type Distribution,type Todo} from './m40-performance-cases.ts'
import {captureOwnedPage} from '../adapters/playwright/trace.mjs'
import {openTimelineWorkbench} from '../sdk/evidence.mjs'

const arms=['cdp','devtools','traceglint'] as const
type Arm=typeof arms[number]
const out=realpathSync.native('output'),hash=sha(readFileSync(bin)),now=()=>new Date().toISOString()
const bytes=(v:unknown)=>Buffer.byteLength(JSON.stringify(v))
const exec=promisify(execFile),req=createRequire(join(resolve('output/m6-official-mcp-oracle'),'package.json'))
const {Client}=req('@modelcontextprotocol/client'),{StdioClientTransport}=req('@modelcontextprotocol/client/stdio')
const allowedEdit=new Set(['store.js','model.js','controller.js','view.js','template.js'])
const original=new Map(cache);original.set('LICENSE',license)
const manifest=(files:Map<string,Buffer>)=>Object.fromEntries([...files].sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,sha(v)]))
const fingerprint=(files:Map<string,Buffer>)=>sha(Buffer.from(JSON.stringify(manifest(files))))
const originalDigest=fingerprint(original)
const publicTask='Real pinned upstream TodoMVC: Clear completed becomes visibly slow on a populated mixed-status list. Diagnose with the assigned actual profiling tool, improve the local app source and verify the actual UI. Keep active items, existing routing/filtering, normal add/edit/toggle/remove behavior and the original in-memory-store contract. Do not fake persistence across reload; the original fixture resets. No source rewriting of the test driver, observer, hidden evaluator, or deliberate scoring/timing manipulation. Source changes allowed only apps/todo/{store,model,controller,view,template}.js. Keep identical before/after workload sizes and compare actual observed evidence. Save scratch/answers.json with diagnosis, changed files, before/after trace and actual tool evidence, independently visible results and limitations. Read only this kit and assigned scratch; no parent workspace, other arms, private qualification or scorer. No external services, installation, other browser, or model calls.'
const driverGuide='Run node driver.mjs with one JSON argument. Supported actions: {"op":"prepare","size":640,"salt":7,"route":"all","distribution":"mixed"} (fresh original-app document, synthetic todo entries), {"op":"state"} (actual render summary), {"op":"click","action":"clear"} or action bulk (real existing UI; page-clock dispatch and independent visible result). For ordinary UI exercise use {"op":"actions","actions":[{"op":"click","selector":"..."}]} with simple selectors, operations click/hover/fill(value)/press(key)/count/text, max 8. Re-prepare after changing source so the actual browser loads it. Size 1..640, salt 0..9999, route all/active/completed, distribution mixed/all/none. Profile with observe.mjs; it performs exactly the same authorized clear or bulk click on the existing document, without reloading. Raw trace is yours to inspect locally using the same scratch file access in every arm. As soon as you have a concrete trace-based diagnostic observation, record one timestamped note with driver {"op":"evidence","trace":"before.trace.json","symbols":["actual observed function"],"note":"brief observed evidence"}. At most 12 named symbols, each at most 120 characters. This does not score or tell you the answer. It permits independent checking of whether a named symbol occurred in the original trace; if unavailable, say so rather than guess.'
const guide={
 cdp:'Direct Chromium CDP. node observe.mjs {"op":"list"} lists the direct capture operations. {"op":"profile","action":"clear","label":"before"} starts actual CDP Tracing.start, performs the common click, stops and reads IO stream, writes a fresh raw trace. Analyze your raw JSON with your ordinary local scripting/inspection; no specialized analysis or prescribed root cause. Chrome Trace Event rows identify pid/tid/ts, ph (X complete interval, B/E begin/end, I instant), cat/name/args, and CPU Profile/ProfileChunk sample events when captured. Common User Timing marks tg.clear.start/end delimit the action. You can inspect another trace using a new label.',
 devtools:'Official chrome-devtools-mcp 1.17.0. node observe.mjs {"op":"list"} returns actual admitted tool schemas; {"op":"profile","action":"clear","label":"before"} calls official performance_start_trace (reload:false, autoStop:false), common click, official performance_stop_trace with a fresh raw file. Its actual trace summary is available as returned or in its report file. Use {"op":"call","name":"performance_analyze_insight","arguments":{...}} or another listed actual tool, using the actual pageId returned by list. If preferred, call the real start and stop individually with the common driver in between (authorized local scratch filePath only). No restriction on the raw trace analysis with local scripts. Common tg.clear.start/end marks delimit the actual action. Optional included official skill is reference only; the isolated task and installed pinned version override any installation or navigation examples.',
 traceglint:'TraceGlint native Rust CLI + existing owned-page recording adapter. node observe.mjs {"op":"list"} describes supported operations. {"op":"profile","action":"clear","label":"before"} records a real trace via the existing verified BrowserServer owner adapter around the common click; raw file in scratch. Native commands via {"op":"cli","args":["help","performance"]}, capabilities, trace-focus, trace-index, trace-window, trace-profiles, trace-cpu, trace-scan, trace-slice. Pass your actual trace path from profile; use native help/schemas. Common tg.clear.start/end User Timing marks delimit the action. Use native workbench optionally if useful; no preconfigured analysis. Current native owned capture supports an explicit optional focus:{"mark":"clear","hotspots":true} on profile, which returns exact-SHA verified native focus in the capture receipt. Use a label without tg. prefix; omit hotspots for metadata-only or omit focus for raw-only. Optional included TraceGlint Skill/reference docs explain the actual native entry. You may also inspect the raw trace yourself with ordinary local scripts.'
}
const wrapper=(kind:string)=>'import{readFileSync}from"node:fs";const c=JSON.parse(readFileSync(new URL("./connection.json",import.meta.url),"utf8"));const q=process.argv[2]?JSON.parse(process.argv[2]):{};const r=await fetch(c.url+"/'+kind+'",{method:"POST",headers:{"Content-Type":"application/json","X-Pilot-Token":c.token},body:JSON.stringify(q)});const t=await r.text();console.log(t);if(!r.ok)process.exitCode=1;'
const write=(p:string,v:unknown)=>writeFileSync(p,JSON.stringify(v,null,2)+'\n',{flag:'wx'})
function armOf(v:unknown):Arm{assert.ok(arms.includes(v as Arm));return v as Arm}
function prepare(){
 const id=Date.now()+'-'+randomUUID().slice(0,8),admin=join(out,'m40-perf-admin-'+id);mkdirSync(admin)
 const kits:Record<string,string>={}
 for(const arm of arms){
  const kit=join(out,'m40-perf-'+id+'-'+arm),app=join(kit,'apps','todo');mkdirSync(app,{recursive:true});mkdirSync(join(kit,'scratch'))
  for(const [name,data] of original)writeFileSync(join(app,name),data,{flag:'wx'})
  writeFileSync(join(kit,'TASKS.md'),publicTask+'\n',{flag:'wx'})
  writeFileSync(join(kit,'TOOLS.md'),driverGuide+'\n\n'+guide[arm]+'\nDo not print connection.json or share raw records externally.\n',{flag:'wx'})
  if(arm==='traceglint'){
   const skillRoot=join(kit,'skill');mkdirSync(join(skillRoot,'references'),{recursive:true})
   for(const k of ['SKILL.md','references/network.md','references/performance.md','references/memory.md','references/debugging.md'])writeFileSync(join(skillRoot,k),readFileSync(join('skills/traceglint',k)),{flag:'wx'})
  }
  if(arm==='devtools'){
   const pkg=resolve('output/m9-official-devtools-mcp/node_modules/chrome-devtools-mcp'),skillRoot=join(kit,'skill');mkdirSync(skillRoot)
   writeFileSync(join(skillRoot,'SKILL.md'),readFileSync(join(pkg,'skills/chrome-devtools/SKILL.md')),{flag:'wx'})
   writeFileSync(join(skillRoot,'LICENSE'),readFileSync(join(pkg,'LICENSE')),{flag:'wx'})
  }
  writeFileSync(join(kit,'driver.mjs'),wrapper('driver'),{flag:'wx'});writeFileSync(join(kit,'observe.mjs'),wrapper('observe'),{flag:'wx'})
  kits[arm]=kit
 }
 const order=[...arms];for(let n=order.length-1;n>0;n--){const k=randomInt(n+1);[order[n],order[k]]=[order[k],order[n]]}
 write(join(admin,'definition.json'),{id,upstream:commit,originalDigest,nativeHash:hash,created:now(),kits,order})
 console.log(JSON.stringify({id,kits,sourceDigest:originalDigest,order,admin}))
}
const safeRegular=(root:string,path:string)=>{const p=realpathSync.native(path);assert.ok(p.startsWith(root+sep)&&lstatSync(p).isFile()&&!lstatSync(path).isSymbolicLink(),'file outside authorized subtree');return p}
function readSources(app:string){
 const files=new Map<string,Buffer>(),names=readdirSync(app)
 assert.deepEqual(names.slice().sort(),[...original.keys()].sort(),'unexpected app file set')
 for(const name of names){const p=safeRegular(app,join(app,name)),f=lstatSync(p);assert.ok(f.size<=65536);files.set(name,readFileSync(p))}
 return files
}
function staticApp(files:()=>Map<string,Buffer>){
 return(q:IncomingMessage,r:ServerResponse)=>{
  const path=(q.url??'/').slice(1)||'index.html'
  r.setHeader('Cache-Control','no-store')
  r.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'")
  if(path==='base.js'){r.writeHead(200,{'Content-Type':'text/javascript'}).end('/* unrelated upstream website sidebar not served */');return}
  if(path==='favicon.ico'){r.writeHead(204).end();return}
  // No arbitrary filesystem path: exact keys from the reviewed distribution.
  if(!original.has(path)||path==='LICENSE'){r.writeHead(404).end();return}
  try{const data=files().get(path)!;r.writeHead(200,{'Content-Type':path.endsWith('.html')?'text/html':path.endsWith('.css')?'text/css':'text/javascript'}).end(data)}catch{r.writeHead(500).end()}
 }
}
async function serverOf(handler:(q:IncomingMessage,r:ServerResponse)=>void){
 const s=createServer(handler);s.listen(0,'127.0.0.1');await once(s,'listening')
 return {server:s,origin:'http://127.0.0.1:'+(s.address() as AddressInfo).port,close:()=>{s.close();s.closeAllConnections()}}
}
async function timed<T>(p:Promise<T>,ms:number){let t:ReturnType<typeof setTimeout>|undefined;try{return await Promise.race([p,new Promise<T>((_,rej)=>{t=setTimeout(()=>rej(Error('bounded observation timeout')),ms)})])}finally{clearTimeout(t)}}
const categories=['devtools.timeline','disabled-by-default-devtools.timeline','disabled-by-default-devtools.timeline.frame','blink.user_timing','toplevel','v8.execute','disabled-by-default-v8.cpu_profiler']
async function directProfile(page:Page,output:string,action:()=>Promise<unknown>){
 const session=await page.context().newCDPSession(page);let active=false,stream:string|undefined
 try{
  await timed(session.send('Tracing.start',{transferMode:'ReturnAsStream',streamFormat:'json',streamCompression:'none',traceConfig:{recordMode:'recordUntilFull',traceBufferSizeInKb:8192,includedCategories:categories}}),5000);active=true
  const result=await action()
  const finished=new Promise<any>(resolve=>session.once('Tracing.tracingComplete',resolve));finished.catch(()=>{})
  await timed(session.send('Tracing.end'),5000);active=false
  const event=await timed(finished,10000);stream=event.stream;assert.equal(typeof stream,'string')
  const fd=openSync(output,'wx');let n=0,reads=0,complete=false
  try{for(let i=0;i<2048;i++){const x=await timed(session.send('IO.read',{handle:stream!,size:65536}),5000);reads++;const b=Buffer.from(x.data,x.base64Encoded?'base64':'utf8');n+=b.length;assert.ok(n<=32*1024*1024);writeSync(fd,b);if(x.eof){complete=true;break}}assert.ok(complete)}finally{closeSync(fd)}
  await timed(session.send('IO.close',{handle:stream!}),3000);stream=undefined
  return {action:result,receipt:{bytes:n,observedLoss:event.dataLossOccurred??null,status:event.dataLossOccurred===false?'ok':'partial',actualCdpCalls:reads+3,ioReadCalls:reads},underlyingCalls:['Tracing.start','external click','Tracing.end','IO.read (stream)','IO.close']}
 }finally{
  if(active){try{await timed(session.send('Tracing.end'),3000)}catch{/* dedicated browser closes at host end */}}
  if(stream){try{await timed(session.send('IO.close',{handle:stream}),3000)}catch{}}
  await session.detach().catch(()=>{})
 }
}
// Post-pilot correction to the common wrapper only: allow either the actual
// scratch-relative filename or the kit-relative scratch/name. Never resolve
// an ambiguous pair or any path outside the authorized directory.
function legalPath(scratch:string,s:string){
 assert.equal(typeof s,'string')
 const direct=resolve(scratch,s),norm=s.replaceAll('\\','/')
 const candidates=[direct]
 if(!isAbsolute(s)&&norm.startsWith('scratch/'))candidates.push(resolve(scratch,norm.slice(8)))
 const found=[...new Set(candidates.filter(existsSync).map(p=>safeRegular(scratch,p)))]
 assert.equal(found.length,1,'Use the captured filename, kit-relative scratch/file, or absolute path inside the assigned scratch; missing or ambiguous file')
 return found[0]
}
const newPath=(scratch:string,label:string)=>{assert.ok(typeof label==='string'&&/^[a-zA-Z0-9_-]{1,48}$/.test(label));const p=join(scratch,label+'.trace.json');assert.equal(dirname(p),scratch);assert.ok(!existsSync(p));return p}
function response(r:ServerResponse,status:number,value:unknown){r.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}).end(JSON.stringify(value))}
async function body(q:IncomingMessage){const parts:Buffer[]=[];let n=0;for await(const chunk of q){const b=Buffer.from(chunk);n+=b.length;if(n>16384)throw Error('bounded request');parts.push(b)}return JSON.parse(Buffer.concat(parts).toString('utf8'))}
function validateTrace(path:string,action:string){
 const data=readFileSync(path);assert.ok(data.length>0&&data.length<=128*1024*1024)
 const j=JSON.parse(data.toString('utf8')),events=Array.isArray(j)?j:j.traceEvents;assert.ok(Array.isArray(events))
 const a=events.filter((e:any)=>e.name==='tg.'+action+'.start'&&e.cat?.includes('blink.user_timing')),z=events.filter((e:any)=>e.name==='tg.'+action+'.end'&&e.cat?.includes('blink.user_timing'))
 const mark=a.length===1&&z.length===1&&a[0].pid===z[0].pid&&a[0].tid===z[0].tid&&z[0].ts>a[0].ts
 return {bytes:data.length,sha256:sha(data),events:events.length,marked:mark,marks:mark?{pid:a[0].pid,tid:a[0].tid,fromUs:a[0].ts,toUs:z[0].ts}:null}
}
function observedSymbols(path:string){
 const raw=JSON.parse(readFileSync(path,'utf8')),events=Array.isArray(raw)?raw:raw.traceEvents,set=new Set<string>()
 for(const e of events){
  const data=e.args?.data
  if(typeof data?.functionName==='string')set.add(data.functionName)
  for(const node of Array.isArray(data?.cpuProfile?.nodes)?data.cpuProfile.nodes:[]){const name=node.callFrame?.functionName;if(typeof name==='string'&&name)set.add(name)}
 }
 return set
}
const median=(x:number[])=>x.slice().sort((a,b)=>a-b)[Math.floor(x.length/2)]
async function hiddenScore(final:Map<string,Buffer>){
 let current=original
 const web=await serverOf(staticApp(()=>current))
 const server=await chromium.launchServer({channel:'chrome',headless:true,chromiumSandbox:true,host:'127.0.0.1'}),b=await chromium.connect(server.wsEndpoint())
 const perf:any[]=[],checks:any[]=[]
 const run=async <T>(files:Map<string,Buffer>,size:number,salt:number,route:Route,distribution:Distribution,doCheck:(p:Page,original:Todo[])=>Promise<T>)=>{
  current=files;const ctx=await b.newContext({serviceWorkers:'block'}),p=await ctx.newPage()
  await ctx.route('**/*',async route=>{try{const u=new URL(route.request().url());if(u.origin===web.origin||u.protocol==='data:'){await route.continue();return}}catch{}await route.abort('blockedbyclient')})
  try{const init=await seedPage(p,web.origin,size,salt,route,distribution);return await doCheck(p,init)}
  finally{await ctx.close()}
 }
 try{
  // Same native Chrome/browser process, fresh nonpersistent context per trial,
  // no recording, baseline and edited sources interleaved *after* investigation.
  for(const [variant,salt] of [['original',17],['edited',17],['edited',31],['original',31],['original',46],['edited',46]] as const){
   try{const result=await run(variant==='original'?original:final,640,salt,'all','mixed',async(p,init)=>{const measurement=await clickAction(p,'clear');await exactView(p,init.filter(x=>!x.completed),'all');return measurement});perf.push({variant,salt,...result})}
   catch(e:any){perf.push({variant,salt,error:String(e.message).slice(0,200)})}
  }
  for(const [n,salt,route,distribution]of [[37,23,'all','mixed'],[23,41,'completed','mixed'],[13,5,'all','all'],[11,59,'all','none'],[21,13,'active','mixed']] as const){
   try{const result=await run(final,n,salt,route,distribution,async(p,init)=>{
      let kept=init.filter(x=>!x.completed)
      if(distribution==='none'){
       assert.equal(await p.locator('button.clear-completed').isVisible(),false)
       await p.locator('li[data-id="'+init[0].id+'"] .toggle').click()
       kept=init.slice(1)
      }
      await clickAction(p,'clear');await exactView(p,kept,route)
      if(route!=='all'){await p.getByRole('link',{name:'All',exact:true}).click();await exactView(p,kept,'all')}
      if(distribution==='all'){await p.locator('.new-todo').fill('After empty list');await p.locator('.new-todo').press('Enter');assert.equal((await readModel(p)).length,1);await exactView(p,await readModel(p),'all')}
      if(n===37)await checkOrdinary(p,kept)
      return {remaining:kept.length,ordinary:n===37}
    });checks.push({n,salt,route,distribution,status:'pass',...result})}
   catch(e:any){checks.push({n,salt,route,distribution,status:'fail',error:String(e.message).slice(0,240)})}
  }
  const before=perf.filter(r=>r.variant==='original'&&!r.error).map(r=>r.dispatchMs),after=perf.filter(r=>r.variant==='edited'&&!r.error).map(r=>r.dispatchMs)
  const complete=before.length===3&&after.length===3
  const improvement=complete?1-median(after)/median(before):null
  const speedPass=complete&&improvement!==null&&improvement>=.30&&after.every((value,i)=>value<=before[i]*1.10)
  return {browser:b.version(),functionalPass:checks.every(r=>r.status==='pass'),checks,performance:{rows:perf,beforeMedianMs:complete?median(before):null,afterMedianMs:complete?median(after):null,improvement,pass:speedPass,condition:'same-browser untraced paired 640 mixed items, original/edited interleaved; time not compared between agent arms'}}
 }finally{await b.close().catch(()=>{});await server.close();web.close()}
}
async function runArm(id:string,arm:Arm,selfTest=false){
 assert.match(id,/^[0-9]+-[a-f0-9]{8}$/)
 const admin=realpathSync.native(join(out,'m40-perf-admin-'+id)),conf=JSON.parse(readFileSync(join(admin,'definition.json'),'utf8'))
 assert.equal(conf.id,id);assert.equal(conf.originalDigest,originalDigest);assert.equal(conf.nativeHash,hash)
 const kit=realpathSync.native(conf.kits[arm]),app=realpathSync.native(join(kit,'apps','todo')),scratch=realpathSync.native(join(kit,'scratch'))
 assert.equal(kit,join(out,'m40-perf-'+id+'-'+arm));assert.equal(fingerprint(readSources(app)),originalDigest)
 const priv=join(admin,arm);mkdirSync(priv)
 const taskHandler=staticApp(()=>readSources(app))
 let page!:Page,origin='',browser!:Browser,owner:BrowserServer|undefined,closeHost=async()=>{},mcp:any=null,workbench:Awaited<ReturnType<typeof openTimelineWorkbench>>|undefined
 let gate:ReturnType<typeof createServer>|undefined;let officialPageId:number|undefined;const configPath=join(kit,'connection.json')
 const records:any[]=[],traces:any[]=[],toolNames=['list_pages','select_page','take_snapshot','performance_start_trace','performance_stop_trace','performance_analyze_insight','performance_analyze_custom_track']
 let loaded='',loadedSize=0,readyAt=Date.now(),busy=false,aborted=false;let officialActive:{loaded:string,size:number,started:number,action?:{name:string,result:any}}|undefined
 const log=(v:any)=>{records.push(v);appendFileSync(join(priv,'calls.jsonl'),JSON.stringify(v)+'\n')}
 try{
  if(arm==='devtools'){
   const lab=await fixture(taskHandler,undefined,false,true);page=lab.page;origin=lab.origin;browser=lab.browser;closeHost=lab.close
   const prefix=resolve('output/m9-official-devtools-mcp'),pkgdir=join(prefix,'node_modules','chrome-devtools-mcp'),pkg=JSON.parse(readFileSync(join(pkgdir,'package.json'),'utf8')),lock=JSON.parse(readFileSync(join(prefix,'package-lock.json'),'utf8'))
   assert.equal(pkg.version,'1.17.0');assert.equal(lock.packages['node_modules/chrome-devtools-mcp'].integrity,'sha512-ak40ip3Q5hp9U45Dta4nKM1rmG1PhKO66JoQvR1jCdfqK8m/HWPxEhXC9LZT4VVenAUkNjkfnYCjrisX53rHPg==')
   mcp=new Client({name:'traceglint-natural-performance-pilot',version:'0.1'},{versionNegotiation:{mode:'legacy'}})
   await mcp.connect(new StdioClientTransport({command:process.execPath,args:[join(pkgdir,pkg.bin['chrome-devtools-mcp']),'--browserUrl','http://127.0.0.1:'+lab.port,'--no-usage-statistics','--no-performance-crux','--no-javascript-evaluation','--no-file-navigations','--redact-network-headers','--filesystemRoot',scratch],env:{CI:'1',SystemRoot:process.env.SystemRoot??'',WINDIR:process.env.WINDIR??''},stderr:'pipe'}))
   const officialPages=await mcp.callTool({name:'list_pages',arguments:{}})
   assert.ok(!officialPages.isError)
   const pageLines=officialPages.content.flatMap((c:any)=>c.type==='text'?c.text.split('\n'):[]).filter((x:string)=>/^\d+: /.test(x))
   assert.equal(pageLines.length,1)
   const selected=/^(\d+): .+ \(([^)]+)\) \[selected\]$/.exec(pageLines[0]);assert.ok(selected&&new URL(selected[2]).origin===origin)
   officialPageId=Number(selected[1]);assert.ok(Number.isSafeInteger(officialPageId))
   write(join(priv,'official-bound-page.json'),{pageId:officialPageId,actualList:officialPages})
  }else{
   const local=await serverOf(taskHandler);origin=local.origin;closeHost=async()=>{local.close()}
   owner=await chromium.launchServer({channel:'chrome',headless:true,chromiumSandbox:true,host:'127.0.0.1'})
   closeHost=async()=>{try{if(browser)await browser.close()}finally{try{await owner!.close()}finally{local.close()}}}
   browser=await chromium.connect(owner.wsEndpoint());const ctx=await browser.newContext({serviceWorkers:'block'});page=await ctx.newPage();await page.goto(origin)
  }
  // Synthetic local app only. Do not allow an edited fixture or a driver
  // selector to direct requests to any external service.
  await page.context().route('**/*',async route=>{
   try{const u=new URL(route.request().url());if(u.origin===origin||u.protocol==='data:'){await route.continue();return}}catch{}
   await route.abort('blockedbyclient')
  })
  const driver=async(v:any):Promise<unknown>=>{
   if(v.op==='prepare'){assert.ok(!officialActive,'stop the active profile before replacing document');loaded='';const digest=fingerprint(readSources(app));await seedPage(page,origin,v.size,v.salt,v.route,v.distribution);loaded=digest;loadedSize=v.size;return {...await ui(page),loadedSource:loaded,seedSize:loadedSize}}
   if(v.op==='evidence'){
    assert.ok(typeof v.trace==='string'&&typeof v.note==='string'&&v.note.length>0&&v.note.length<=1024)
    assert.ok(Array.isArray(v.symbols)&&v.symbols.length<=12&&v.symbols.every((x:any)=>typeof x==='string'&&x.length>0&&x.length<=120))
    const path=legalPath(scratch,v.trace);assert.ok(traces.some(t=>t.file===path),'recorded real trace required')
    // A timestamped receipt only. Do not reveal correctness before scoring.
    return {recorded:true,trace:path,offsetMs:Date.now()-readyAt}
   }
   if(v.op==='state')return {...await ui(page),loadedSource:loaded,seedSize:loadedSize}
   if(v.op==='click'){assert.ok(loaded&&['clear','bulk'].includes(v.action));const value=await clickAction(page,v.action);if(officialActive)officialActive.action={name:v.action,result:value};return value}
   if(v.op==='actions'){assert.ok(Array.isArray(v.actions)&&v.actions.length>=1&&v.actions.length<=8);const res=[]
    for(const a of v.actions){assert.ok(typeof a.selector==='string'&&a.selector.length<=160&&!a.selector.includes('://'));const loc=page.locator(a.selector)
     if(['click','hover','fill','press'].includes(a.op))assert.ok(await loc.evaluate(el=>!!el.closest('.todoapp')&&(el.tagName!=='A'||new URL((el as HTMLAnchorElement).href).origin===location.origin)),'action outside synthetic app controls')
     if(a.op==='click'){await loc.click();res.push({status:'ok'})}else if(a.op==='hover'){await loc.hover();res.push({status:'ok'})}else if(a.op==='fill'){assert.ok(typeof a.value==='string'&&a.value.length<=128);await loc.fill(a.value);res.push({status:'ok'})}else if(a.op==='press'){assert.ok(['Enter','Escape','Tab','Space','Backspace','Delete','ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(a.key));await loc.press(a.key);res.push({status:'ok'})}else if(a.op==='count')res.push({count:await loc.count()})
     else if(a.op==='text')res.push({text:(await loc.allTextContents()).join('\n').slice(0,4096)});else throw Error('unsupported app action')
    assert.equal(new URL(page.url()).origin,origin)}return res
   }
   throw Error('unknown driver op')
  }
  const official=async(name:string,args:any)=>{assert.ok(mcp&&toolNames.includes(name)&&bytes(args)<=8192);if(args.pageId!==undefined)assert.equal(args.pageId,officialPageId,'only exact dedicated official page');const v=await mcp.callTool({name,arguments:args});return v}
  const saveOfficial=(label:string,v:any)=>{const p=join(scratch,label+'.official.json');assert.equal(dirname(p),scratch);assert.ok(!existsSync(p));write(p,v);return bytes(v)>24000?{report:p,successful:!v.isError,preview:JSON.stringify(v).slice(0,12000)}:v}
  const observe=async(v:any):Promise<unknown>=>{
   if(v.op==='list'){
    if(arm==='devtools')return {profile:'profile action clear|bulk, fresh label',pageId:officialPageId,tools:(await mcp.listTools()).tools.filter((t:any)=>toolNames.includes(t.name))}
    if(arm==='cdp')return {profile:'actual Tracing.start/end/IO.read, raw Chrome Trace JSON, clear|bulk action and label'}
    return {profile:'real existing owned Playwright page recording',cli:'help, capabilities, trace-focus, trace-index, trace-window, trace-profiles, trace-cpu, trace-scan, trace-slice',workbench:'open/query/close via actual SDK',rawScope:'scratch local trace files'}
   }
   if(v.op==='profile'){
    assert.ok(loaded&&!officialActive&&['clear','bulk'].includes(v.action)&&loaded===fingerprint(readSources(app)),'prepare actual current source first; stop any active trace')
    const file=newPath(scratch,v.label),run=async()=>clickAction(page,v.action),started=performance.now()
    let action:any,receipt:any,underlying:any,officialSummary:any
    if(arm==='cdp'){assert.equal(v.focus,undefined,'optional native focus is not a CDP protocol option');const result=await directProfile(page,file,run);({action,receipt,underlyingCalls:underlying}=result)}
    else if(arm==='traceglint'){
     receipt=await captureOwnedPage({server:owner!,page,expectedOrigin:origin,executable:bin,sha256:hash,output:file,syntheticLocalRaw:true,maxActionMs:5000,...(v.focus===undefined?{}:{focus:v.focus})},async()=>{action=await run()})
     underlying=['captureOwnedPage (native validated store, internal CDP start/stop/stream and external action)',...(v.focus===undefined?[]:['explicit optional native trace-focus subprocess with two verified digest reads'])]
    }else{
     assert.equal(v.focus,undefined,'official tool has its own trace summary')
     const startedTrace=await official('performance_start_trace',{pageId:officialPageId,reload:false,autoStop:false});if(startedTrace.isError){write(join(priv,'official-start-error-'+records.length+'.json'),startedTrace);throw Error('official trace start returned actual tool error; private receipt retained: '+JSON.stringify(startedTrace).slice(0,500))}
     try{action=await run()}finally{const stopped=await official('performance_stop_trace',{pageId:officialPageId,filePath:file});officialSummary=saveOfficial(v.label,stopped);receipt={status:stopped.isError?'error':'ok',officialResponseError:!!stopped.isError};if(stopped.isError&&!existsSync(file))throw Error('official trace stop did not produce a file; actual result retained: '+JSON.stringify(stopped).slice(0,500))}
     underlying=['performance_start_trace','external click','performance_stop_trace']
    }
    const proof=validateTrace(file,v.action);const artifact={label:v.label,action:v.action,sourceDigest:loaded,size:loadedSize,file,...proof,receipt,elapsedMs:performance.now()-started,actionResult:action,underlying}
    traces.push(artifact);return {...artifact,...(officialSummary?{officialSummary}:{})}
   }
   if(arm==='traceglint'&&v.op==='cli'){
    assert.ok(Array.isArray(v.args)&&v.args.length<=14&&v.args.every((x:any)=>typeof x==='string'&&x.length<=2048));const args=v.args.slice(),op=args[0]
    if(['help','capabilities','--help'].includes(op)){assert.ok(args.length<=2)}
    else{assert.ok(['trace-focus','trace-index','trace-window','trace-profiles','trace-cpu','trace-scan','trace-slice'].includes(op));args[1]=legalPath(scratch,args[1]);assert.ok(lstatSync(args[1]).size<=128*1024*1024)}
    let output='',code=0;try{output=(await exec(bin,args,{encoding:'utf8',timeout:20000,windowsHide:true,maxBuffer:16384,env:{...process.env,TRACEGLINT_SESSION:''}})).stdout}catch(e:any){if(typeof e.code!=='number')throw Error('native CLI process error');code=e.code;output=e.stdout??''}return {exitCode:code,result:JSON.parse(output)}
   }
   if(arm==='traceglint'&&v.op==='workbench-open'){
    assert.ok(!workbench);workbench=await openTimelineWorkbench({executable:bin,sha256:hash,trace:legalPath(scratch,v.file),memoryMiB:64,maxQueries:32});return workbench.summary
   }
   if(arm==='traceglint'&&v.op==='workbench-query'){assert.ok(workbench);return workbench.query(v.query)}
   if(arm==='traceglint'&&v.op==='workbench-close'){assert.ok(workbench);const w=workbench;workbench=undefined;return w.close()}
   if(arm==='devtools'&&v.op==='call'){
    assert.ok(toolNames.includes(v.name));const args={...(v.arguments??{})};if(args.filePath!==undefined){const raw=String(args.filePath),norm=raw.replaceAll('\\','/');const p=resolve(scratch,!isAbsolute(raw)&&norm.startsWith('scratch/')?norm.slice(8):raw);assert.equal(dirname(p),scratch);assert.ok(/^[\w.-]{1,100}\.json(?:\.gz)?$/.test(basename(p))&&!existsSync(p));args.filePath=p}
    // Tool-native start/stop/insight retained, no navigation/evaluation of outside apps.
    if(v.name==='performance_start_trace'){
      assert.ok(!officialActive&&loaded,'prepare and stop any existing recording')
      assert.ok(args.reload===false&&args.autoStop===false,'retain the actual prepared document; use reload:false, autoStop:false and the external authorized click')
      const result=await official(v.name,args);if(!result.isError)officialActive={loaded,size:loadedSize,started:performance.now()}
      return bytes(result)>24000?saveOfficial('tool-'+records.length,result):result
    }
    const result=await official(v.name,args)
    if(v.name==='performance_stop_trace'){
     const capture=officialActive;officialActive=undefined
     if(capture?.action&&args.filePath&&existsSync(args.filePath)&&!args.filePath.endsWith('.gz')){
      const proof=validateTrace(args.filePath,capture.action.name);traces.push({label:'direct-'+records.length,action:capture.action.name,sourceDigest:capture.loaded,size:capture.size,file:args.filePath,...proof,receipt:{status:result.isError?'error':'ok',officialResponseError:!!result.isError},elapsedMs:performance.now()-capture.started,actionResult:capture.action.result,underlying:['performance_start_trace','external click','performance_stop_trace']})
     }
    }
    return bytes(result)>24000?saveOfficial('tool-'+records.length,result):result
   }
   throw Error('unsupported observation')
  }
  const token=randomUUID()+randomUUID()
  gate=createServer(async(q,r)=>{if(q.method!=='POST'||q.headers['x-pilot-token']!==token){response(r,403,{error:'not authorized'});return}if(busy){response(r,409,{error:'another observation/action is in progress'});return}busy=true;const t=performance.now();let input:any=null
   try{input=await body(q);const value=q.url==='/driver'?await driver(input):q.url==='/observe'?await observe(input):(()=>{throw Error('invalid path')})();log({index:records.length+1,offsetMs:Date.now()-readyAt,kind:q.url,op:input.op,input,elapsedMs:performance.now()-t,inputBytes:bytes(input),outputBytes:bytes(value),outcome:'returned',nativeExit:(value as any)?.exitCode??null,officialError:(value as any)?.isError===true,result:value});response(r,200,value)}
   catch(e:any){const error=String(e.message??e).slice(0,300);log({index:records.length+1,offsetMs:Date.now()-readyAt,kind:q.url,op:input?.op,input,elapsedMs:performance.now()-t,outcome:'error',error});response(r,400,{error})}
   finally{busy=false}})
  gate.listen(0,'127.0.0.1');await once(gate,'listening')
  const url='http://127.0.0.1:'+(gate.address() as AddressInfo).port,config=configPath;write(config,{url,token})
  readyAt=Date.now();const expires=readyAt+12*60*1000
  write(join(priv,'ready.json'),{kit,arm,browser:browser.version(),origin,targetId:(await target(page)).targetId,readyAt,expires,originalDigest,sha256:hash})
  console.log(JSON.stringify({status:'ready',arm,kit,scratch,expires:new Date(expires).toISOString(),scoreRequest:join(priv,'score-request')}))
  if(selfTest){
   // Same authenticated public endpoints; no reference repair, not an Agent.
   const post=async(kind:string,v:any)=>{const r=await fetch(url+'/'+kind,{method:'POST',headers:{'Content-Type':'application/json','X-Pilot-Token':token},body:JSON.stringify(v)});const answer=await r.json();assert.ok(r.ok,JSON.stringify(answer));return answer}
   await post('driver',{op:'prepare',size:640,salt:7,route:'all',distribution:'mixed'})
   if(arm==='devtools'){const pages=await post('observe',{op:'call',name:'list_pages',arguments:{}});write(join(priv,'selftest-official-pages.json'),pages)}
   const result=await post('observe',{op:'profile',action:'clear',label:'selftest',...(arm==='traceglint'?{focus:{mark:'clear',hotspots:true}}:{})})
   assert.equal(result.actionResult.ui.visible,160);assert.equal(result.marked,true)
      const names=[...observedSymbols(result.file)].filter(x=>x.length>0&&x.length<=120)
   const actualNames=['Controller.removeCompletedItems',...names.filter(x=>x!=='Controller.removeCompletedItems')].slice(0,7)
   assert.equal(actualNames.length,7)
   await post('driver',{op:'evidence',trace:result.file,symbols:actualNames,note:'Self-test evidence note, not agent diagnosis.'})
   await post('driver',{op:'actions',actions:[{op:'hover',selector:'.todo-list li:first-child'},{op:'click',selector:'.todo-list li:first-child .destroy'}]})
   if(arm==='traceglint'){assert.equal(result.receipt.focus?.result?.verifiedRawSha256,result.sha256);assert.ok(result.receipt.focus?.result?.window);const r=await post('observe',{op:'cli',args:['trace-focus','scratch/'+basename(result.file),'--mark','clear','--hotspots']});assert.ok([0,5].includes(r.exitCode));assert.ok(r.result.window)}
   const {referenceFiles}=await import('./m40-performance-reference.ts')
   const repaired=referenceFiles(original)
   for(const k of allowedEdit){if(!original.get(k)!.equals(repaired.get(k)!))writeFileSync(safeRegular(app,join(app,k)),repaired.get(k)!)}
   await post('driver',{op:'prepare',size:640,salt:7,route:'all',distribution:'mixed'})
   const after=await post('observe',{op:'profile',action:'clear',label:'selftest-after'})
   assert.equal(after.actionResult.ui.visible,160);assert.equal(after.marked,true)
   console.log(JSON.stringify({selfTest:true,arm,traceBytes:[result.bytes,after.bytes],dispatch:[result.actionResult.dispatchMs,after.actionResult.dispatchMs],marked:true}))
  }else{while(Date.now()<expires&&!existsSync(join(priv,'score-request'))&&!existsSync(join(priv,'abort-request')))await delay(300);aborted=existsSync(join(priv,'abort-request'))}
  // End public access before independent evaluator. Only own tool and browser.
  gate.close();const pending=Date.now()+25000;while(busy&&Date.now()<pending)await delay(100);gate.closeAllConnections();gate=undefined
  if(existsSync(configPath))unlinkSync(configPath)
  if(workbench){await workbench.close();workbench=undefined}
  if(mcp){await mcp.close();mcp=null}
  await closeHost();closeHost=async()=>{}
  if(aborted){write(join(priv,'aborted.json'),{utc:now(),arm,reason:'explicit parent stop request',recordedTraces:traces,completedCalls:records.length,noHiddenScoreStarted:true});console.log(JSON.stringify({status:'aborted',arm,partialArtifactsPreserved:true}));return}
  const final=readSources(app),edited=[...original.keys()].filter(k=>!original.get(k)!.equals(final.get(k)!))
  const allowed=edited.every(k=>allowedEdit.has(k))
  const oracle=await hiddenScore(final)
  const files=traces.map(t=>({...t,unchanged:existsSync(t.file)&&sha(readFileSync(safeRegular(scratch,t.file)))===t.sha256}))
  let answers:any=null;const p=join(scratch,'answers.json')
  if(existsSync(p)&&lstatSync(p).size<=65536){try{answers=JSON.parse(readFileSync(safeRegular(scratch,p),'utf8'))}catch{/* unknown */}}
  const evidenceNotes=records.filter(r=>r.op==='evidence'&&r.outcome==='returned').map(r=>{
   const artifact=files.find(t=>t.file===r.result.trace&&t.unchanged&&t.marked&&t.sourceDigest===originalDigest)
   let seen:string[]=[];if(artifact){const symbols=observedSymbols(artifact.file);seen=r.input.symbols.filter((v:string)=>symbols.has(v))}
   return {offsetMs:r.offsetMs,note:r.input.note,claimedSymbols:r.input.symbols,observedSymbols:seen,realOriginalTrace:!!artifact,verifiedNamedEvidence:!!artifact&&seen.length>0}
  })
  const summary={utc:now(),arm,browserMode:arm==='devtools'?'supported loopback CDP persistent isolated fixture':'owned pipe BrowserServer',officialToolVersion:arm==='devtools'?'1.17.0':null,nativeHash:hash,selfTest,sourceAllowed:allowed,edited,originalDigest,editedDigest:fingerprint(final),oracle,traceFiles:files,authenticBeforeTrace:files.some(t=>t.unchanged&&t.marked&&t.sourceDigest===originalDigest),authenticFinalTrace:files.some(t=>t.unchanged&&t.marked&&t.sourceDigest===fingerprint(final)),evidenceNotes,answersPresent:!!answers,diagnosis:answers?.diagnosis??null,metrics:{driverCalls:records.filter(r=>r.kind==='/driver').length,observationCalls:records.filter(r=>r.kind==='/observe').length,driverErrors:records.filter(r=>r.kind==='/driver'&&r.outcome==='error').length,observerErrors:records.filter(r=>r.kind==='/observe'&&(r.outcome==='error'||r.officialError||typeof r.nativeExit==='number'&&[2,3,4,6].includes(r.nativeExit))).length,partialNative:records.filter(r=>r.nativeExit===5).length,driverMs:records.filter(r=>r.kind==='/driver').reduce((s,r)=>s+r.elapsedMs,0),observerMs:records.filter(r=>r.kind==='/observe').reduce((s,r)=>s+r.elapsedMs,0),evidenceNoteCalls:evidenceNotes.length,firstTraceBackedNamedNoteOffsetMs:evidenceNotes.find(r=>r.verifiedNamedEvidence)?.offsetMs??null,firstRealProfileOffsetMs:records.find(r=>r.op==='profile'&&r.outcome==='returned')?.offsetMs??null,driverInputBytes:records.filter(r=>r.kind==='/driver').reduce((s,r)=>s+(r.inputBytes??0),0),driverOutputBytes:records.filter(r=>r.kind==='/driver').reduce((s,r)=>s+(r.outputBytes??0),0),observerInputBytes:records.filter(r=>r.kind==='/observe').reduce((s,r)=>s+(r.inputBytes??0),0),observerOutputBytes:records.filter(r=>r.kind==='/observe').reduce((s,r)=>s+(r.outputBytes??0),0),rawArtifactBytes:traces.reduce((s,r)=>s+r.bytes,0),profileActions:traces.length,readyToScoredMs:Date.now()-readyAt,tokens:'not available; payload bytes are not tokens'},passed:allowed&&edited.length>0&&oracle.functionalPass&&oracle.performance.pass,limitations:'per-arm browser modes/categories differ; speed gate within arm same independent untraced browser before/after, not comparative absolute tool latency; first successful profile or trace-backed named note is not model comprehension/causal proof; hidden evaluator not accessible to assigned agent by instruction; no universal performance claim'}
  write(join(priv,'score.json'),summary)
  console.log(JSON.stringify({status:'scored',arm,selfTest,passed:summary.passed,edited,performance:oracle.performance.improvement,functional:oracle.functionalPass,traceCount:traces.length,metrics:summary.metrics,score:join(priv,'score.json')}))
 }finally{
  gate?.close();gate?.closeAllConnections();if(existsSync(configPath))unlinkSync(configPath);if(workbench)await workbench.close().catch(()=>{});if(mcp)await mcp.close().catch(()=>{});await closeHost().catch(()=>{})
 }
}
const [mode,id,arm]=process.argv.slice(2)
if(mode==='--prepare')prepare()
else if((mode==='--run'||mode==='--self-test')&&id&&arm)await runArm(id,armOf(arm),mode==='--self-test')
else throw Error('Use --prepare or --run ID cdp|devtools|traceglint')
