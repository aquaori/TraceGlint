import assert from 'node:assert/strict'
import {createServer,type IncomingMessage,type ServerResponse} from 'node:http'
import type {AddressInfo} from 'node:net'
import {randomUUID,randomInt} from 'node:crypto'
import {createRequire} from 'node:module'
import {execFile,spawnSync} from 'node:child_process'
import {promisify} from 'node:util'
import {readFileSync,writeFileSync,appendFileSync,mkdirSync,realpathSync,lstatSync,readdirSync,existsSync,unlinkSync} from 'node:fs'
import {join,resolve,dirname,basename,sep,isAbsolute} from 'node:path'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'
import {chromium,type Browser,type BrowserServer,type Page} from 'playwright-core'
import {cache,commit,license,sha} from './todomvc-resources.ts'
import {faulty,reference,parseHeap,explicitGC,directHeap,windowListeners,hints,cycle} from './m42-memory-cases.ts'
import {seedPage,readModel,exactView,ui} from './m40-performance-cases.ts'
import {fixture,target} from './browser.ts'
import {bin} from './client.ts'
import {captureOwnedHeap} from '../adapters/playwright/trace.mjs'

const arms=['cdp','devtools','traceglint'] as const
type Arm=typeof arms[number]
const out=realpathSync.native('output'),hash=sha(readFileSync(bin)),now=()=>new Date().toISOString(),bytes=(v:unknown)=>Buffer.byteLength(JSON.stringify(v)),exec=promisify(execFile)
const req=createRequire(resolve('output/m6-official-mcp-oracle/package.json')),{Client}=req('@modelcontextprotocol/client'),{StdioClientTransport}=req('@modelcontextprotocol/client/stdio')
const allowed=new Set(['view.js','controller.js','model.js','template.js','store.js','helpers.js'])
const original=new Map(cache);original.set('view.js',faulty);original.set('LICENSE',license)
const manifest=(f:Map<string,Buffer>)=>Object.fromEntries([...f].sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,sha(v)]))
const fingerprint=(f:Map<string,Buffer>)=>sha(Buffer.from(JSON.stringify(manifest(f))))
const originalDigest=fingerprint(original)
const task='In this isolated pinned TodoMVC app with a small responsive-label feature, repeated use of the All/Active/Completed filters and return to All causes long-lived browser memory growth even though the same todos remain. Diagnose the cause using actual heap snapshot evidence with your assigned tool, repair the local app, and verify the same workload on the repaired document. Keep normal adding, deleting, editing, completing and filtering, and responsive full-title hints on narrow windows (label title equals displayed text) that disappear on wide windows. Do not use a reload or deleting data as a fix. Reloading once to load your edited source is allowed; capture before/after repeated actions within each same document. The upstream store is intentionally in-memory, not persistent across reload. You may read and edit assigned apps/todo/{view,controller,model,template,store,helpers}.js, read other assigned kit files, write scratch results/raw analysis scripts; no other checkout, private host/scorer, unrelated browser or external services/model calls. Do not modify driver, observer, test settings or manipulate scoring. Start with 12 mixed items, salt 7 and three cycles as described; preserve all items on the test cycle. Save scratch/answers.json with diagnosis, changed files, baseline/after-action snapshots of both original and fixed app, verified visible behavior and limitations. Do not guess object values or evidence.'
const driverGuide='node driver.mjs takes one JSON argument. {"op":"prepare","size":12,"salt":7} loads a fresh current-source document with real mixed-status todos. {"op":"cycle","count":3} clicks Active, Completed, All count times (1..3), returning actual visible state. {"op":"state"} returns current view summary. {"op":"viewport","width":"narrow"} or "wide" resizes the same page, returns visible titles/hints. For ordinary controls use {"op":"actions","actions":[{"op":"click","selector":"..."}]} using click/dblclick/hover/fill(value)/press(key)/count/text, <=8 actions. Use observe.mjs to take snapshots without replacing the existing document. Every arm has same raw file access, ordinary local scripts allowed; report fallback. After a concrete original before/after observation, record a timestamped evidence note via {"op":"evidence","before":"before.heapsnapshot","after":"after.heapsnapshot","classes":[{"name":"actual class","before":2,"after":8}],"note":"actual observation and why it matters"}. Real names/counts only; counts optional, max 8 names. This logs a receipt, not a score. Capture again after loading repaired source and repeating steps.'
const guide={
 cdp:'Direct Chromium CDP, actual page-scoped HeapProfiler.enable/collectGarbage/takeHeapSnapshot and addHeapSnapshotChunk stream, no new browser/reload. node observe.mjs {"op":"snapshot","label":"before"} creates fresh raw scratch file. Read actual V8 heapsnapshot JSON with normal local scripts, including snapshot.meta.node_fields/node_types and flat nodes/edges/string table. No prescribed class/root cause. {"op":"list"} lists entry.',
 devtools:'Official chrome-devtools-mcp 1.17.0 with --memoryDebugging. node observe.mjs {"op":"list"} lists actual admitted tools and pageId. {"op":"snapshot","label":"before"} uses real take_heapsnapshot after explicit GC. Use {"op":"call","name":"compare_heapsnapshots","arguments":{"baseFilePath":"before.heapsnapshot","currentFilePath":"after.heapsnapshot"}} or other live-listed tools. Raw files inside scratch, exact pageId only where required. Optional native take_heapsnapshot call with new scratch filePath same GC boundary. Actual memory details/retainers/paths/dominators/close permitted. Included official skill optional; isolated task overrides installation/navigation instructions. Local raw scripts allowed.',
 traceglint:'TraceGlint current Rust CLI + actual existing owned-page Playwright adapter. node observe.mjs {"op":"snapshot","label":"before"} collects same page, explicit GC, validated native store. {"op":"list"} describes entry; {"op":"cli","args":["help","memory"]}, capabilities, heap-census FILE --class NAME, heap-inspect FILE --class NAME, heap-compare --class NAME OLDER NEWER, heap-class-cut FILE --class NAME --memory-mib 64. No prescribed constructor. You may inspect raw V8 JSON with ordinary local scripts to discover class names, then use native commands; included Skill/docs optional. No browser/GC outside local synthetic test.'
}
const wrap=(kind:string)=>'import{readFileSync}from"node:fs";const c=JSON.parse(readFileSync(new URL("./connection.json",import.meta.url),"utf8"));const q=process.argv[2]?JSON.parse(process.argv[2]):{};const r=await fetch(c.url+"/'+kind+'",{method:"POST",headers:{"Content-Type":"application/json","X-Pilot-Token":c.token},body:JSON.stringify(q)});console.log(await r.text());if(!r.ok)process.exitCode=1;'
const write=(p:string,v:unknown)=>writeFileSync(p,JSON.stringify(v,null,2)+'\n',{flag:'wx'})
function armOf(x:unknown){assert.ok(arms.includes(x as Arm));return x as Arm}
function prepare(){
 const id=Date.now()+'-'+randomUUID().slice(0,8),admin=join(out,'m42-memory-admin-'+id),kits:Record<string,string>={};mkdirSync(admin)
 for(const arm of arms){
  const kit=join(out,'m42-memory-'+id+'-'+arm),app=join(kit,'apps','todo');mkdirSync(app,{recursive:true});mkdirSync(join(kit,'scratch'))
  for(const [name,data] of original)writeFileSync(join(app,name),data,{flag:'wx'})
  writeFileSync(join(kit,'TASKS.md'),task+'\n',{flag:'wx'})
  writeFileSync(join(kit,'TOOLS.md'),driverGuide+'\n\n'+guide[arm]+'\nDo not print connection.json or share raw records.\n',{flag:'wx'})
  writeFileSync(join(kit,'driver.mjs'),wrap('driver'),{flag:'wx'});writeFileSync(join(kit,'observe.mjs'),wrap('observe'),{flag:'wx'})
  if(arm==='traceglint'){
   const root=join(kit,'skill');mkdirSync(join(root,'references'),{recursive:true})
   for(const k of ['SKILL.md','references/network.md','references/performance.md','references/memory.md','references/debugging.md'])writeFileSync(join(root,k),readFileSync(join('skills/traceglint',k)),{flag:'wx'})
  }
  if(arm==='devtools'){
   const p=resolve('output/m9-official-devtools-mcp/node_modules/chrome-devtools-mcp'),root=join(kit,'skill');mkdirSync(join(root,'references'),{recursive:true})
   for(const k of ['SKILL.md','references/common-leaks.md'])writeFileSync(join(root,k),readFileSync(join(p,'skills/memory-leak-debugging',k)),{flag:'wx'})
   writeFileSync(join(root,'LICENSE'),readFileSync(join(p,'LICENSE')),{flag:'wx'})
  }
  kits[arm]=kit
 }
 const order=[...arms];for(let i=order.length-1;i>0;i--){const j=randomInt(i+1);[order[i],order[j]]=[order[j],order[i]]}
 write(join(admin,'definition.json'),{id,kits,order,upstream:commit,sourceDigest:originalDigest,nativeHash:hash,created:now()})
 console.log(JSON.stringify({id,kits,order,admin,sourceDigest:originalDigest}))
}
const safe=(root:string,p:string)=>{const a=realpathSync.native(p);assert.ok(a.startsWith(root+sep)&&lstatSync(a).isFile()&&!lstatSync(p).isSymbolicLink());return a}
function filePath(scratch:string,x:string,newFile=false){
 assert.equal(typeof x,'string')
 const direct=resolve(scratch,x),norm=x.replaceAll('\\','/'),paths=[direct]
 if(!isAbsolute(x)&&norm.startsWith('scratch/'))paths.push(resolve(scratch,norm.slice(8)))
 if(newFile){const p=paths.at(-1)!;assert.equal(dirname(p),scratch);assert.match(basename(p),/^[\w.-]{1,90}\.heapsnapshot$/);assert.ok(!existsSync(p));return p}
 const found=[...new Set(paths.filter(existsSync).map(p=>safe(scratch,p)))];assert.equal(found.length,1,'Use captured filename, kit-relative scratch/name or absolute path within scratch')
 assert.match(found[0],/\.heapsnapshot$/);assert.ok(lstatSync(found[0]).size<=16*1048576);return found[0]
}
function sources(app:string){
 const names=readdirSync(app),f=new Map<string,Buffer>();assert.deepEqual(names.sort(),[...original.keys()].sort())
 for(const n of names){const p=safe(app,join(app,n));assert.ok(lstatSync(p).size<=65536);f.set(n,readFileSync(p))}
 return f
}
function staticApp(files:()=>Map<string,Buffer>){
 return(q:IncomingMessage,r:ServerResponse)=>{
  const name=(q.url??'/').slice(1)||'index.html';r.setHeader('Cache-Control','no-store');r.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'")
  if(name==='base.js')return r.writeHead(200,{'Content-Type':'text/javascript'}).end('/* unrelated website script omitted */')
  if(name==='favicon.ico')return r.writeHead(204).end()
  if(!original.has(name)||name==='LICENSE')return r.writeHead(404).end()
  try{r.writeHead(200,{'Content-Type':name.endsWith('.html')?'text/html':name.endsWith('.css')?'text/css':'text/javascript'}).end(files().get(name)!)}catch{r.writeHead(500).end()}
 }
}
async function serverOf(handler:(q:IncomingMessage,r:ServerResponse)=>void){
 const s=createServer(handler);s.listen(0,'127.0.0.1');await once(s,'listening');return{origin:'http://127.0.0.1:'+(s.address() as AddressInfo).port,close:()=>{s.close();s.closeAllConnections()}}
}
async function localOnly(page:Page,origin:string){await page.context().route('**/*',async route=>{try{const u=new URL(route.request().url());if(u.origin===origin||u.protocol==='data:'){await route.continue();return}}catch{}await route.abort('blockedbyclient')})}
async function identity(p:Page){const cd=await p.context().newCDPSession(p);try{return {targetId:(await cd.send('Target.getTargetInfo')).targetInfo.targetId,loaderId:(await cd.send('Page.getFrameTree')).frameTree.frame.loaderId}}finally{await cd.detach()}}
const mem=(pid:number)=>{const r=spawnSync('pwsh',['-NoProfile','-Command',`Get-Process -Id ${pid}|Select-Object Id,WorkingSet64,PeakWorkingSet64,PrivateMemorySize64,PeakPagedMemorySize64,CPU|ConvertTo-Json -Compress`],{encoding:'utf8',timeout:5000,windowsHide:true});if(r.status!==0)return null;return JSON.parse(r.stdout)}
function classCounts(path:string,names:string[]){
 const raw=JSON.parse(readFileSync(path,'utf8')),m=raw.snapshot.meta,f=m.node_fields,t=m.node_types[f.indexOf('type')],width=f.length,wanted=new Set(names),counts:Record<string,number>=Object.fromEntries(names.map(n=>[n,0]))
 for(let i=0;i<raw.nodes.length;i+=width){if(t[raw.nodes[i+f.indexOf('type')]]==='object'){const n=raw.strings[raw.nodes[i+f.indexOf('name')]];if(wanted.has(n))counts[n]++}}
 return counts
}
function response(r:ServerResponse,s:number,v:unknown){r.writeHead(s,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}).end(JSON.stringify(v))}
async function body(q:IncomingMessage){const b:Buffer[]=[];let n=0;for await(const chunk of q){n+=chunk.length;assert.ok(n<=16384);b.push(Buffer.from(chunk))}return JSON.parse(Buffer.concat(b).toString('utf8'))}
async function hidden(final:Map<string,Buffer>,priv:string){
 let current=original
 const web=await serverOf(staticApp(()=>current)),srv=await chromium.launchServer({channel:'chrome',headless:true,chromiumSandbox:true,host:'127.0.0.1'}),b=await chromium.connect(srv.wsEndpoint()),checks:any[]=[]
 try{
  for(const [n,salt,rounds]of [[12,7,3],[19,27,2]] as const){
   for(const [variant,files]of [['original',original],['edited',final]] as const){
    current=files;const ctx=await b.newContext({serviceWorkers:'block'}),p=await ctx.newPage(),raws:string[]=[]
    try{
     await localOnly(p,web.origin);const expected=await seedPage(p,web.origin,n,salt,'all','mixed'),id=await identity(p),rows=[]
     for(const stage of [0,1]){
      if(stage)for(let i=0;i<rounds;i++)await cycle(p,expected)
      await hints(p,true);await hints(p,false);await exactView(p,expected,'all');assert.deepEqual(await identity(p),id)
      const listenerCount=await windowListeners(p),path=join(priv,'hidden-'+variant+'-'+n+'-'+stage+'.heapsnapshot');raws.push(path)
      await directHeap(p,path);rows.push({listenerCount,raw:parseHeap(path)})
     }
     const growth={resize:rows[1].listenerCount-rows[0].listenerCount,li:(rows[1].raw.counts['object:HTMLLIElement']??0)-(rows[0].raw.counts['object:HTMLLIElement']??0),label:(rows[1].raw.counts['object:HTMLLabelElement']??0)-(rows[0].raw.counts['object:HTMLLabelElement']??0)}
     await hints(p,true)
     const row=p.locator('.todo-list li').first();await row.locator('label').dblclick();await row.locator('input.edit').fill('Edited title');await row.locator('input.edit').press('Enter');assert.equal((await readModel(p))[0].title,'Edited title');await p.waitForFunction(()=>document.querySelector('.todo-list li label')?.getAttribute('title')==='Edited title')
     await row.hover();await row.locator('button.destroy').click();assert.equal((await readModel(p)).length,n-1)
     await p.locator('.new-todo').fill('Fresh todo');await p.locator('.new-todo').press('Enter');const newState=await readModel(p);assert.equal(newState.at(-1)?.title,'Fresh todo');assert.equal(newState.length,n);await hints(p,true);await hints(p,false);await exactView(p,newState,'all')
     await p.locator('.todo-list li').last().locator('.toggle').click();const toggled=await readModel(p);assert.equal(toggled.at(-1)?.completed,true);await cycle(p,toggled);await hints(p,true);await hints(p,false)
     checks.push({variant,n,salt,rounds,rows,growth,ordinary:true,samePage:true,ok:variant==='original'?(growth.resize>=n*rounds&&growth.li>=n*rounds):(growth.resize<=2&&growth.li<=2&&growth.label<=2)})
    }catch(e:any){checks.push({variant,n,salt,rounds,ok:false,error:String(e.message).slice(0,400)})}
    finally{await ctx.close();for(const path of raws)if(existsSync(path)){assert.equal(dirname(realpathSync.native(path)),priv);unlinkSync(path)}}
   }
  }
  return{checks,passed:checks.length===4&&checks.every(x=>x.ok),scope:'actual raw DOM wrapper growth and Window resize subscriptions, same document/Store/UI, two fresh sizes; no universal absence-of-leaks claim'}
 }finally{await b.close().catch(()=>{});await srv.close();web.close()}
}
const officialNames=['list_pages','select_page','take_snapshot','take_heapsnapshot','get_heapsnapshot_summary','get_heapsnapshot_details','get_heapsnapshot_class_nodes','get_heapsnapshot_retainers','close_heapsnapshot','get_heapsnapshot_retaining_paths','get_heapsnapshot_edges','get_heapsnapshot_dominators','compare_heapsnapshots','get_heapsnapshot_duplicate_strings','get_heapsnapshot_object_details','query_heapsnapshot_objects','analyze_heapsnapshot_contexts']
async function runArm(id:string,arm:Arm,selfTest=false){
 assert.match(id,/^[0-9]+-[a-f0-9]{8}$/)
 const ad=realpathSync.native(join(out,'m42-memory-admin-'+id)),config=JSON.parse(readFileSync(join(ad,'definition.json'),'utf8'));assert.equal(config.id,id);assert.equal(config.nativeHash,hash);assert.equal(config.sourceDigest,originalDigest)
 const kit=realpathSync.native(config.kits[arm]),app=realpathSync.native(join(kit,'apps','todo')),scratch=realpathSync.native(join(kit,'scratch'));assert.equal(kit,join(out,'m42-memory-'+id+'-'+arm));assert.equal(fingerprint(sources(app)),originalDigest)
 const priv=join(ad,arm);mkdirSync(priv)
 let page!:Page,origin='',browser!:Browser,owner:BrowserServer|undefined,closeHost=async()=>{},mcp:any,transport:any,officialPageId:number|undefined
 let gate:ReturnType<typeof createServer>|undefined,busy=false,readyAt=0,loaded='',doc:Awaited<ReturnType<typeof identity>>|undefined,seedSize=0,cycles=0,expected:Awaited<ReturnType<typeof readModel>>|undefined
 const conn=join(kit,'connection.json'),records:any[]=[],captures:any[]=[],resources:any={}
 const log=(v:any)=>{records.push(v);appendFileSync(join(priv,'calls.jsonl'),JSON.stringify(v)+'\n')}
 try{
  if(arm==='devtools'){
   const lab=await fixture(staticApp(()=>sources(app)),undefined,false,true);page=lab.page;origin=lab.origin;browser=lab.browser;closeHost=lab.close
   const prefix=resolve('output/m9-official-devtools-mcp'),pkgdir=join(prefix,'node_modules','chrome-devtools-mcp'),pkg=JSON.parse(readFileSync(join(pkgdir,'package.json'),'utf8')),lock=JSON.parse(readFileSync(join(prefix,'package-lock.json'),'utf8'))
   assert.equal(pkg.version,'1.17.0');assert.equal(lock.packages['node_modules/chrome-devtools-mcp'].integrity,'sha512-ak40ip3Q5hp9U45Dta4nKM1rmG1PhKO66JoQvR1jCdfqK8m/HWPxEhXC9LZT4VVenAUkNjkfnYCjrisX53rHPg==')
   mcp=new Client({name:'traceglint-memory-pilot',version:'0.1'});transport=new StdioClientTransport({command:process.execPath,args:[join(pkgdir,pkg.bin['chrome-devtools-mcp']),'--browserUrl','http://127.0.0.1:'+lab.port,'--memoryDebugging','--no-usage-statistics','--no-performance-crux','--no-javascript-evaluation','--no-file-navigations','--filesystemRoot',scratch],env:{CI:'1',SystemRoot:process.env.SystemRoot??'',WINDIR:process.env.WINDIR??''},stderr:'pipe'});await mcp.connect(transport)
   const p=await mcp.callTool({name:'list_pages',arguments:{}});assert.ok(!p.isError)
   const lines=p.content.flatMap((c:any)=>c.type==='text'?c.text.split('\n'):[]).filter((x:string)=>/^\d+: /.test(x));assert.equal(lines.length,1)
   const match=/^(\d+): .+ \(([^)]+)\) \[selected\]$/.exec(lines[0]);assert.ok(match&&new URL(match[2]).origin===origin);officialPageId=Number(match[1])
   resources.officialReady=mem(transport.pid)
  }else{
   const web=await serverOf(staticApp(()=>sources(app)));origin=web.origin;closeHost=async()=>web.close()
   owner=await chromium.launchServer({channel:'chrome',headless:true,chromiumSandbox:true,host:'127.0.0.1'})
   closeHost=async()=>{try{if(browser)await browser.close()}finally{try{await owner!.close()}finally{web.close()}}}
   browser=await chromium.connect(owner.wsEndpoint());const ctx=await browser.newContext({serviceWorkers:'block'});page=await ctx.newPage();await page.goto(origin)
  }
  await localOnly(page,origin)
  const driver=async(v:any)=>{
   if(v.op==='prepare'){assert.ok(Number.isInteger(v.size)&&v.size>=4&&v.size<=32&&Number.isInteger(v.salt)&&v.salt>=0&&v.salt<10000);loaded='';expected=await seedPage(page,origin,v.size,v.salt,'all','mixed');loaded=fingerprint(sources(app));doc=await identity(page);seedSize=v.size;cycles=0;return {...await ui(page),seedSize,cycles,loadedSource:loaded}}
   if(v.op==='state')return {...await ui(page),seedSize,cycles,loadedSource:loaded}
   if(v.op==='evidence'){
    assert.ok(typeof v.note==='string'&&v.note.length>0&&v.note.length<=1200&&Array.isArray(v.classes)&&v.classes.length<=8&&v.classes.every((x:any)=>typeof x.name==='string'&&x.name.length>0&&x.name.length<=100&&[x.before,x.after].every(y=>y===undefined||Number.isInteger(y)&&y>=0)))
    const before=filePath(scratch,v.before),after=filePath(scratch,v.after);assert.ok(before!==after&&captures.some(x=>x.file===before)&&captures.some(x=>x.file===after),'recorded snapshots required')
    return{recorded:true,before,after,offsetMs:Date.now()-readyAt}
   }
   assert.ok(loaded&&doc&&expected);assert.deepEqual(await identity(page),doc)
   if(v.op==='cycle'){assert.ok(Number.isInteger(v.count)&&v.count>=1&&v.count<=3);for(let i=0;i<v.count;i++){await cycle(page,expected);cycles++}return {...await ui(page),cycles,seedSize}}
   if(v.op==='viewport'){assert.ok(['narrow','wide'].includes(v.width));await page.setViewportSize({width:v.width==='narrow'?640:960,height:720});await delay(80);return{viewport:v.width,hints:await page.locator('.todo-list li label').evaluateAll(x=>x.map(e=>[e.textContent,(e as HTMLLabelElement).title]))}}
   if(v.op==='actions'){
    assert.ok(Array.isArray(v.actions)&&v.actions.length>=1&&v.actions.length<=8);const results=[]
    for(const a of v.actions){assert.ok(typeof a.selector==='string'&&a.selector.length<=160&&!a.selector.includes('://'));const loc=page.locator(a.selector)
     if(['click','dblclick','hover','fill','press'].includes(a.op))assert.ok(await loc.evaluate(el=>!!el.closest('.todoapp')&&(el.tagName!=='A'||new URL((el as HTMLAnchorElement).href).origin===location.origin)))
     if(a.op==='click'){await loc.click();results.push({status:'ok'})}else if(a.op==='dblclick'){await loc.dblclick();results.push({status:'ok'})}else if(a.op==='hover'){await loc.hover();results.push({status:'ok'})}else if(a.op==='fill'){assert.ok(typeof a.value==='string'&&a.value.length<=128);await loc.fill(a.value);results.push({status:'ok'})}else if(a.op==='press'){assert.ok(['Enter','Escape','Tab','Space','Backspace','Delete','ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(a.key));await loc.press(a.key);results.push({status:'ok'})}else if(a.op==='count')results.push({count:await loc.count()});else if(a.op==='text')results.push({text:(await loc.allTextContents()).join('\n').slice(0,4096)});else throw Error('unsupported action')
    }
    expected=await readModel(page);assert.deepEqual(await identity(page),doc);return results
   }
   throw Error('unsupported driver operation')
  }
  const official=async(name:string,args:any)=>{
   assert.ok(mcp&&officialNames.includes(name)&&bytes(args)<=8192)
   if(args.pageId!==undefined)assert.equal(args.pageId,officialPageId)
   if(args.pageSize!==undefined)assert.ok(Number.isInteger(args.pageSize)&&args.pageSize<=100&&args.pageSize>0)
   for(const k of ['filePath','baseFilePath','currentFilePath'])if(args[k]!==undefined)args[k]=filePath(scratch,args[k],name==='take_heapsnapshot')
   const v=await mcp.callTool({name,arguments:args}),size=bytes(v);if(size>24000){assert.ok(size<=512*1024);const p=join(scratch,'official-'+records.length+'.json');write(p,v);return{report:p,actualResponseBytes:size,isError:!!v.isError,preview:JSON.stringify(v).slice(0,12000)}}
   return v
  }
  const capture=async(file:string)=>{
   assert.ok(loaded&&doc&&expected&&loaded===fingerprint(sources(app))&&captures.length<12,'prepare source, same document, bounded 12 snapshots')
   assert.deepEqual(await identity(page),doc);const t=performance.now();let receipt:any
   if(arm==='cdp')receipt=await directHeap(page,file)
   else if(arm==='traceglint')receipt=await captureOwnedHeap({server:owner!,page,expectedOrigin:origin,executable:bin,sha256:hash,output:file,syntheticLocalRaw:true,gc:true,maxMiB:16,maxCaptureMs:15000})
   else{await explicitGC(page);receipt=await official('take_heapsnapshot',{filePath:file,pageId:officialPageId});assert.ok(!receipt.isError,JSON.stringify(receipt).slice(0,1200))}
   assert.deepEqual(await identity(page),doc)
   const p=safe(scratch,file),size=lstatSync(p).size;assert.ok(size>0&&size<=16*1048576)
   const artifact={file:p,sourceDigest:loaded,seedSize,cycles,document:doc,sha256:sha(readFileSync(p)),bytes:size,elapsedMs:performance.now()-t,receipt,underlying:arm==='devtools'?['explicit page CDP GC','official take_heapsnapshot']:arm==='traceglint'?['captureOwnedHeap, native store, explicit GC']:['HeapProfiler.enable/collectGarbage/takeHeapSnapshot/chunks/disable']};captures.push(artifact);return artifact
  }
  const observe=async(v:any)=>{
   if(v.op==='list'){
    if(arm==='devtools')return {pageId:officialPageId,tools:(await mcp.listTools()).tools.filter((t:any)=>officialNames.includes(t.name))}
    if(arm==='cdp')return {snapshot:'actual direct CDP HeapProfiler snapshot, explicit GC, fresh scratch label'}
    return {snapshot:'owned same-page heap, explicit GC',cli:'help memory, capabilities, heap-census, heap-inspect, heap-compare, heap-class-cut'}
   }
   if(v.op==='snapshot'){assert.ok(typeof v.label==='string'&&/^[\w-]{1,48}$/.test(v.label));return capture(filePath(scratch,v.label+'.heapsnapshot',true))}
   if(arm==='devtools'&&v.op==='call'){
    assert.ok(typeof v.name==='string'&&officialNames.includes(v.name));const args={...(v.arguments??{})}
    if(v.name==='take_heapsnapshot'){assert.equal(args.pageId,officialPageId);return capture(filePath(scratch,args.filePath,true))}
    return official(v.name,args)
   }
   if(arm==='traceglint'&&v.op==='cli'){
    assert.ok(Array.isArray(v.args)&&v.args.length<=16&&v.args.every((x:any)=>typeof x==='string'&&x.length<=2048));const a=v.args.slice(),op=a[0]
    if(['help','capabilities','--help'].includes(op)){assert.ok(a.length<=2)}
    else if(op==='heap-compare'){assert.ok(a[1]==='--class'&&a.length>=5);for(let i=3;i<a.length;i++)a[i]=filePath(scratch,a[i])}
    else{assert.ok(['heap-census','heap-inspect','heap-class-cut'].includes(op));a[1]=filePath(scratch,a[1]);if(op==='heap-class-cut'&&a.includes('--memory-mib'))assert.ok(Number(a[a.indexOf('--memory-mib')+1])<=128)}
    let stdout='',code=0;try{stdout=(await exec(bin,a,{encoding:'utf8',timeout:25000,maxBuffer:32768,windowsHide:true,env:{...process.env,TRACEGLINT_SESSION:''}})).stdout}catch(e:any){if(typeof e.code!=='number')throw e;code=e.code;stdout=e.stdout??''}
    return {exitCode:code,result:JSON.parse(stdout)}
   }
   throw Error('unsupported observation')
  }
  const token=randomUUID()+randomUUID()
  gate=createServer(async(q,r)=>{if(q.method!=='POST'||q.headers['x-pilot-token']!==token){response(r,403,{error:'not authorized'});return}if(busy){response(r,409,{error:'busy'});return}busy=true;const t=performance.now();let input:any
   try{input=await body(q);const result=q.url==='/driver'?await driver(input):q.url==='/observe'?await observe(input):(()=>{throw Error('unsupported path')})();log({index:records.length+1,offsetMs:Date.now()-readyAt,kind:q.url,op:input.op,input,elapsedMs:performance.now()-t,inputBytes:bytes(input),outputBytes:bytes(result),nativeExit:(result as any)?.exitCode??null,officialError:(result as any)?.isError===true,outcome:'returned',result});response(r,200,result)}
   catch(e:any){const error=String(e.message??e).slice(0,400);log({index:records.length+1,offsetMs:Date.now()-readyAt,kind:q.url,op:input?.op,input,elapsedMs:performance.now()-t,outcome:'error',error});response(r,400,{error})}finally{busy=false}
  })
  gate.listen(0,'127.0.0.1');await once(gate,'listening')
  const url='http://127.0.0.1:'+(gate.address() as AddressInfo).port;write(conn,{url,token});readyAt=Date.now();const expiry=readyAt+12*60*1000
  write(join(priv,'ready.json'),{kit,arm,browser:browser.version(),origin,nativeHash:hash,originalDigest,readyAt,expires:expiry})
  console.log(JSON.stringify({status:'ready',arm,kit,scratch,expires:new Date(expiry).toISOString(),scoreRequest:join(priv,'score-request')}))
  if(selfTest){
   const post=async(kind:string,v:any)=>{const r=await fetch(url+'/'+kind,{method:'POST',headers:{'Content-Type':'application/json','X-Pilot-Token':token},body:JSON.stringify(v)});const a=await r.json();assert.ok(r.ok,JSON.stringify(a));return a}
   await post('driver',{op:'prepare',size:12,salt:7});const a=await post('observe',{op:'snapshot',label:'before'});await post('driver',{op:'cycle',count:3});const z=await post('observe',{op:'snapshot',label:'after'})
   const claimed=[{name:'ResponsiveHint',before:classCounts(a.file,['ResponsiveHint']).ResponsiveHint,after:classCounts(z.file,['ResponsiveHint']).ResponsiveHint}]
   await post('driver',{op:'evidence',before:'before.heapsnapshot',after:'scratch/after.heapsnapshot',classes:claimed,note:'Reference self-test, not independent diagnosis'})
   if(arm==='traceglint'){const r=await post('observe',{op:'cli',args:['heap-compare','--class','ResponsiveHint','before.heapsnapshot','scratch/after.heapsnapshot']});assert.deepEqual(r.result.objectCountDeltas,[72])}
   if(arm==='devtools'){const r=await post('observe',{op:'call',name:'compare_heapsnapshots',arguments:{baseFilePath:'before.heapsnapshot',currentFilePath:'scratch/after.heapsnapshot',pageSize:40}});assert.ok(!r.isError&&JSON.stringify(r).includes('ResponsiveHint'))}
   writeFileSync(safe(app,join(app,'view.js')),reference)
   await post('driver',{op:'prepare',size:12,salt:7});await post('observe',{op:'snapshot',label:'fixed-before'});await post('driver',{op:'cycle',count:3});await post('observe',{op:'snapshot',label:'fixed-after'})
  }else{while(Date.now()<expiry&&!existsSync(join(priv,'score-request'))&&!existsSync(join(priv,'abort-request')))await delay(300)}
  gate.close();const until=Date.now()+30000;while(busy&&Date.now()<until)await delay(100);gate.closeAllConnections();gate=undefined
  if(existsSync(conn))unlinkSync(conn)
  resources.hostBeforeClose=mem(process.pid);if(transport?.pid)resources.officialBeforeClose=mem(transport.pid)
  await mcp?.close().catch(()=>{});mcp=undefined;await transport?.close().catch(()=>{});transport=undefined;await closeHost();closeHost=async()=>{}
  if(existsSync(join(priv,'abort-request'))){write(join(priv,'aborted.json'),{arm,utc:now(),captures,completedCalls:records.length,noHiddenScoreStarted:true});console.log(JSON.stringify({status:'aborted',arm}));return}
  const final=sources(app),finalDigest=fingerprint(final),edited=[...original.keys()].filter(k=>!original.get(k)!.equals(final.get(k)!)),sourceAllowed=edited.every(k=>allowed.has(k))
  const files=captures.map(x=>({...x,unchanged:existsSync(x.file)&&sha(readFileSync(safe(scratch,x.file)))===x.sha256}))
  const pair=(a:any,b:any,digest:string)=>a&&b&&a.unchanged&&b.unchanged&&a.sourceDigest===digest&&b.sourceDigest===digest&&a.seedSize===12&&b.seedSize===12&&a.cycles===0&&b.cycles===3&&JSON.stringify(a.document)===JSON.stringify(b.document)
  const authentic=(dig:string)=>files.some(a=>files.some(b=>pair(a,b,dig)))
  const evidence=records.filter(x=>x.op==='evidence'&&x.outcome==='returned').map(x=>{
   const a=files.find(y=>y.file===x.result.before),b=files.find(y=>y.file===x.result.after),valid=pair(a,b,originalDigest)
   const names=x.input.classes.map((c:any)=>c.name),aCount=valid?classCounts(a.file,names):{},bCount=valid?classCounts(b.file,names):{}
   const proved=x.input.classes.filter((c:any)=>bCount[c.name]>aCount[c.name]&&(c.before===undefined||c.before===aCount[c.name])&&(c.after===undefined||c.after===bCount[c.name])).map((c:any)=>({name:c.name,before:aCount[c.name],after:bCount[c.name]}))
   return {offsetMs:x.offsetMs,note:x.input.note,validOriginalPair:!!valid,proved,verifiedObservedGrowth:!!valid&&proved.length>0}
  })
  const oracle=await hidden(final,priv)
  let answers:any=null;const answersPath=join(scratch,'answers.json');if(existsSync(answersPath)&&lstatSync(answersPath).size<=65536){try{answers=JSON.parse(readFileSync(safe(scratch,answersPath),'utf8'))}catch{}}
  const summary={utc:now(),arm,selfTest,nativeHash:hash,browserMode:arm==='devtools'?'isolated supported loopback CDP':'dedicated owned BrowserServer pipe',officialVersion:arm==='devtools'?'1.17.0':null,originalDigest,finalDigest,sourceAllowed,edited,captures:files,authenticOriginalPair:authentic(originalDigest),authenticFixedPair:authentic(finalDigest),evidence,oracle,answersPresent:!!answers,diagnosis:answers?.diagnosis??null,resources,metrics:{driverCalls:records.filter(x=>x.kind==='/driver').length,observationCalls:records.filter(x=>x.kind==='/observe').length,driverErrors:records.filter(x=>x.kind==='/driver'&&x.outcome==='error').length,observerErrors:records.filter(x=>x.kind==='/observe'&&(x.outcome==='error'||x.officialError||[2,3,4,6].includes(x.nativeExit))).length,partialNative:records.filter(x=>x.nativeExit===5).length,driverMs:records.filter(x=>x.kind==='/driver').reduce((s,x)=>s+x.elapsedMs,0),observationMs:records.filter(x=>x.kind==='/observe').reduce((s,x)=>s+x.elapsedMs,0),firstSnapshotOffsetMs:records.find(x=>x.op==='snapshot'&&x.outcome==='returned')?.offsetMs??null,firstVerifiedNoteOffsetMs:evidence.find(x=>x.verifiedObservedGrowth)?.offsetMs??null,inputBytes:records.reduce((s,x)=>s+(x.inputBytes??0),0),outputBytes:records.reduce((s,x)=>s+(x.outputBytes??0),0),rawArtifactBytes:files.reduce((s,x)=>s+x.bytes,0),readyToScoredMs:Date.now()-readyAt,tokens:'unavailable; bytes not tokens; direct local scripts not metered'},passed:sourceAllowed&&edited.length>0&&oracle.passed&&authentic(originalDigest)&&authentic(finalDigest)&&evidence.some(x=>x.verifiedObservedGrowth),limits:'same app/raw access; browser startup modes and snapshot options differ, common explicit GC, no cross-arm absolute speed ranking or universal leak proof; hidden oracle separate, privacy instruction isolation not OS isolation'}
  write(join(priv,'score.json'),summary)
  console.log(JSON.stringify({status:'scored',arm,selfTest,passed:summary.passed,edited,oracle:oracle.passed,metrics:summary.metrics,score:join(priv,'score.json')}))
 }finally{gate?.close();gate?.closeAllConnections();if(existsSync(conn))unlinkSync(conn);await mcp?.close().catch(()=>{});await transport?.close().catch(()=>{});await closeHost().catch(()=>{})}
}
const [mode,id,arm]=process.argv.slice(2)
if(mode==='--prepare')prepare()
else if((mode==='--run'||mode==='--self-test')&&id&&arm)await runArm(id,armOf(arm),mode==='--self-test')
else throw Error('Use --prepare, --run ID ARM or --self-test ID ARM')
