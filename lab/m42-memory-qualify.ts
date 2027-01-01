import assert from 'node:assert/strict'
import {chromium,type Page} from 'playwright-core'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {createRequire} from 'node:module'
import {createHash} from 'node:crypto'
import {mkdtempSync,readFileSync,writeFileSync,realpathSync,statSync,unlinkSync,rmdirSync,readdirSync} from 'node:fs'
import {join,resolve,dirname} from 'node:path'
import {spawnSync} from 'node:child_process'
import {cache,commit,sha} from './todomvc-resources.ts'
import {captureOwnedHeap} from '../adapters/playwright/trace.mjs'
import {seedPage,readModel,readRows,exactView} from './m40-performance-cases.ts'
import {fixture,target} from './browser.ts'
import {bin} from './client.ts'

/* Qualification only, not an independent Agent result. A plausible responsive
 * label feature in an isolated copy of pinned upstream TodoMVC. Its per-row
 * listener lifecycle deliberately lacks disposal. No production/user data. */
const n=12
import {orig,faulty,reference,serving,parseHeap,windowListeners,hints,cycle} from './m42-memory-cases.ts'
const out=realpathSync.native('output'),dir=mkdtempSync(join(out,'m42-memory-qualification-')),hash=sha(readFileSync(bin))
let source=faulty
const serve=serving(()=>source)
const report:any={utc:new Date().toISOString(),nativeSHA256:hash,upstreamCommit:commit,sourceFiles:{upstream:sha(Buffer.from(orig)),faulty:sha(faulty),reference:sha(reference)},qualificationOnly:true,capture:[],official:{},notes:[]}
const files:string[]=[]
const file=(name:string)=>{const f=join(dir,name+'.heapsnapshot');files.push(f);return f}
const run=(args:string[])=>{const t=performance.now(),r=spawnSync(bin,args,{encoding:'utf8',timeout:20000,maxBuffer:16384,windowsHide:true});assert.ok(!r.error&&[0,5].includes(r.status??-1),r.stdout+r.stderr);return {ms:performance.now()-t,bytes:Buffer.byteLength(r.stdout),code:r.status,value:JSON.parse(r.stdout)}}
async function memory(pid:number){
 const r=spawnSync('pwsh',['-NoProfile','-Command',`Get-Process -Id ${pid} | Select-Object Id,WorkingSet64,PeakWorkingSet64,PrivateMemorySize64,PeakPagedMemorySize64,CPU | ConvertTo-Json -Compress`],{encoding:'utf8',timeout:5000,windowsHide:true});assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout)
}
const web=createServer(serve);web.listen(0,'127.0.0.1');await once(web,'listening');const a=web.address();assert.ok(a&&typeof a!=='string');const origin='http://127.0.0.1:'+a.port
let error:unknown
try{
 for(const fixed of [false,true]){
  source=fixed?reference:faulty
  const srv=await chromium.launchServer({channel:'chrome',headless:true,chromiumSandbox:true,host:'127.0.0.1'})
  try{
   const browser=await chromium.connect(srv.wsEndpoint()),ctx=await browser.newContext({serviceWorkers:'block'}),p=await ctx.newPage()
   const expected=await seedPage(p,origin,n,7,'all','mixed')
   const first=(await target(p)).targetId
   const cd=await p.context().newCDPSession(p);const loader=(await cd.send('Page.getFrameTree')).frameTree.frame.loaderId;await cd.detach()
   await hints(p,true);await hints(p,false)
   const base={server:srv,page:p,expectedOrigin:origin,executable:bin,sha256:hash,syntheticLocalRaw:true as const,gc:true,maxMiB:16,maxCaptureMs:15000}
   const stats:any[]=[]
   for(const step of [0,1,2,3]){
    if(step)await cycle(p,expected)
    await hints(p,true);await hints(p,false)
    await exactView(p,expected,'all');assert.equal((await target(p)).targetId,first)
    const check=await p.context().newCDPSession(p);assert.equal((await check.send('Page.getFrameTree')).frameTree.frame.loaderId,loader);await check.detach()
    const listenerCount=await windowListeners(p),path=file((fixed?'reference':'faulty')+'-'+step),t=performance.now(),receipt=await captureOwnedHeap({...base,output:path}),elapsedMs=performance.now()-t
    const raw=parseHeap(path),census=run(['heap-census',path,'--class','ResponsiveHint']),graph=run(['heap-inspect',path,'--class','ResponsiveHint'])
    assert.equal(raw.counts['object:ResponsiveHint'],listenerCount)
    assert.equal(census.value.selected.objectCount,listenerCount);assert.equal(graph.value.selected.objectCount,listenerCount)
    if(fixed)assert.equal(listenerCount,n)
    else if(step)assert.equal(listenerCount,stats[0].resizeListeners+step*n*2)
    stats.push({step,resizeListeners:listenerCount,raw,census,graph,receipt:{bytes:receipt.bytes,explicitGC:receipt.explicitGC},elapsedMs})
   }
   report.capture.push({fixed,pid:srv.process().pid,sameTargetAndLoader:true,stats})
   await hints(p,true)
   const row=p.locator('.todo-list li').first();await row.locator('label').dblclick();await row.locator('input.edit').fill('Changed title');await row.locator('input.edit').press('Enter')
   await p.waitForFunction(()=>document.querySelector('.todo-list li label')?.textContent==='Changed title'&&(document.querySelector('.todo-list li label') as HTMLLabelElement).title==='Changed title')
   assert.equal((await readModel(p))[0].title,'Changed title');await row.hover();await row.locator('button.destroy').click();assert.equal((await readModel(p)).length,n-1)
   if(fixed)assert.equal(await windowListeners(p),n-1)
   report.capture.at(-1).ordinaryEditDelete=true
   await ctx.close();await browser.close()
  }finally{await srv.close()}
 }
 // Official browserless tools receive exact same saved TG/CDP snapshot files.
 // No browser launched to read files; real own MCP, same snapshots and path scope.
 const req=createRequire(resolve('output/m6-official-mcp-oracle/package.json')),{Client}=req('@modelcontextprotocol/client'),{StdioClientTransport}=req('@modelcontextprotocol/client/stdio')
 const pkgdir=resolve('output/m9-official-devtools-mcp/node_modules/chrome-devtools-mcp'),pkg=JSON.parse(readFileSync(join(pkgdir,'package.json'),'utf8'))
 report.official.version=pkg.version
 const transport=new StdioClientTransport({command:process.execPath,args:[join(pkgdir,pkg.bin['chrome-devtools-mcp']),'--memoryDebugging','--no-usage-statistics','--no-performance-crux','--no-javascript-evaluation','--no-file-navigations','--filesystemRoot',dir],env:{CI:'1',SystemRoot:process.env.SystemRoot??'',WINDIR:process.env.WINDIR??''},stderr:'pipe'})
 const c=new Client({name:'traceglint-memory-qualification',version:'1.0'})
 try{
  const t=performance.now();await c.connect(transport);report.official.connectMs=performance.now()-t
  const {tools}=await c.listTools();report.official.tools=tools.map((x:any)=>x.name)
  for(const name of ['take_heapsnapshot','get_heapsnapshot_details','compare_heapsnapshots','get_heapsnapshot_retaining_paths','close_heapsnapshot'])assert.ok(tools.some((x:any)=>x.name===name))
  report.official.baseline=await memory(transport.pid)
  const base=files[0],current=files[3]
  const query=async(name:string,args:any)=>{
   const t=performance.now(),v=await c.callTool({name,arguments:args});const ms=performance.now()-t;assert.ok(!v.isError,JSON.stringify(v).slice(0,1200))
   const s=JSON.stringify(v);assert.ok(s.length<160000);return {name,ms,bytes:Buffer.byteLength(s),text:v.content.filter((x:any)=>x.type==='text').map((x:any)=>x.text)}
  }
  const rows=[]
  rows.push(await query('compare_heapsnapshots',{baseFilePath:base,currentFilePath:current,pageSize:40}))
  rows.push(await query('get_heapsnapshot_details',{filePath:current,filterName:'objectsRetainedByEventHandlers',pageSize:30}))
  rows.push(await query('compare_heapsnapshots',{baseFilePath:base,currentFilePath:current,pageSize:40}))
  report.official.queries=rows;report.official.loaded=await memory(transport.pid)
  rows.push(await query('close_heapsnapshot',{filePath:base}));rows.push(await query('close_heapsnapshot',{filePath:current}))
  report.official.closed=await memory(transport.pid)
 }finally{await c.close().catch(()=>{});await transport.close().catch(()=>{})}
 report.pass=true
}catch(e){error=e;report.pass=false;report.error=String(e).slice(0,2400);console.error(e)}
finally{
 web.closeAllConnections();await new Promise<void>(r=>web.close(()=>r()))
 let reclaimed=0
 for(const name of readdirSync(dir)){const p=join(dir,name);assert.equal(dirname(realpathSync.native(p)),dir);assert.ok(files.includes(p));reclaimed+=statSync(p).size;unlinkSync(p)}
 rmdirSync(dir)
 report.rawCleanedBytes=reclaimed
 const p=join(out,'m42-memory-qualify-'+Date.now()+'.json');writeFileSync(p,JSON.stringify(report,null,2)+'\n',{flag:'wx'})
 console.log(p,JSON.stringify({pass:report.pass,counts:report.capture.map((x:any)=>x.stats.map((v:any)=>v.resizeListeners)),tools:report.official.tools?.filter((n:string)=>n.includes('heap')||n.includes('performance')),official:report.official.queries?.map((q:any)=>[q.name,q.ms,q.bytes]),rawCleanedBytes:reclaimed}))
 if(error)throw error
}
