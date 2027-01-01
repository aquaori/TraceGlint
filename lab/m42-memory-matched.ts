import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,mkdtempSync,realpathSync,readdirSync,statSync,unlinkSync,rmdirSync,openSync,writeSync,closeSync} from 'node:fs'
import {join,resolve,dirname} from 'node:path'
import {spawnSync} from 'node:child_process'
import {createRequire} from 'node:module'
import {fixture,target} from './browser.ts'
import {bin} from './client.ts'
import {faulty,serving,parseHeap,hints,cycle,windowListeners,explicitGC,directHeap} from './m42-memory-cases.ts'
import {seedPage,exactView} from './m40-performance-cases.ts'
import {sha,commit} from './todomvc-resources.ts'
import type {Page} from 'playwright-core'

const out=realpathSync.native('output'),dir=mkdtempSync(join(out,'m42-memory-matched-')),hash=sha(readFileSync(bin))
const paths=['direct-before','direct-after','official-before','official-after'].map(n=>join(dir,n+'.heapsnapshot'))
const [before,after,ob,oa]=paths
const report:any={utc:new Date().toISOString(),nativeSHA256:hash,upstream:commit,sourceHash:sha(faulty),qualificationOnly:true,raw:{},queries:[],notes:['same raw input for matched repeated class-count task; native known exact object constructor vs official class summary returns extra information','each timing includes its actual entry wrapper as specified; no model tokens or production workload','raw direct and official captures differ in bytes, only same-file matched analysis compared']}
let app:Awaited<ReturnType<typeof fixture>>|undefined,client:any,transport:any,error:unknown
const memory=(pid:number)=>{const r=spawnSync('pwsh',['-NoProfile','-Command',`Get-Process -Id ${pid}|Select-Object Id,WorkingSet64,PeakWorkingSet64,PrivateMemorySize64,PeakPagedMemorySize64,CPU|ConvertTo-Json -Compress`],{encoding:'utf8',timeout:5000,windowsHide:true});assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout)}
try{
 app=await fixture(serving(()=>faulty),undefined,false,true)
 const p=app.page,expected=await seedPage(p,app.origin,12,7,'all','mixed')
 await hints(p,true);await hints(p,false)
 const tid=(await target(p)).targetId,cd=await p.context().newCDPSession(p),loader=(await cd.send('Page.getFrameTree')).frameTree.frame.loaderId;await cd.detach()
 const check=async()=>{assert.equal((await target(p)).targetId,tid);const s=await p.context().newCDPSession(p);try{assert.equal((await s.send('Page.getFrameTree')).frameTree.frame.loaderId,loader)}finally{await s.detach()}await exactView(p,expected,'all')}
 const req=createRequire(resolve('output/m6-official-mcp-oracle/package.json')),{Client}=req('@modelcontextprotocol/client'),{StdioClientTransport}=req('@modelcontextprotocol/client/stdio')
 const pkgdir=resolve('output/m9-official-devtools-mcp/node_modules/chrome-devtools-mcp'),pkg=JSON.parse(readFileSync(join(pkgdir,'package.json'),'utf8'))
 report.officialVersion=pkg.version
 transport=new StdioClientTransport({command:process.execPath,args:[join(pkgdir,pkg.bin['chrome-devtools-mcp']),'--browserUrl','http://127.0.0.1:'+app.port,'--memoryDebugging','--no-usage-statistics','--no-performance-crux','--no-javascript-evaluation','--no-file-navigations','--filesystemRoot',dir],env:{CI:'1',SystemRoot:process.env.SystemRoot??'',WINDIR:process.env.WINDIR??''},stderr:'pipe'})
 client=new Client({name:'traceglint-memory-matched',version:'1.0'})
 const open=performance.now();await client.connect(transport);report.officialOpenMs=performance.now()-open
 const tools=(await client.listTools()).tools;report.toolNames=tools.map((x:any)=>x.name)
 async function call(name:string,args:any){const t=performance.now(),v=await client.callTool({name,arguments:args});const ms=performance.now()-t;assert.ok(!v.isError,JSON.stringify(v).slice(0,1600));const text=v.content.filter((x:any)=>x.type==='text').map((x:any)=>x.text).join('\n');return {name,ms,bytes:Buffer.byteLength(JSON.stringify(v)),text}}
 const pages=await call('list_pages',{}),line=pages.text.split('\n').find((x:string)=>/^\d+: .*\[selected\]$/.test(x));assert.ok(line&&new URL(/\(([^)]+)\) \[selected\]$/.exec(line)![1]).origin===app.origin);const pageId=Number(line.split(':')[0]);assert.ok(Number.isSafeInteger(pageId))
 report.officialIdle=memory(transport.pid)
 for(const [stage,d,o]of [[0,before,ob],[1,after,oa]] as const){
  if(stage)for(let i=0;i<3;i++)await cycle(p,expected)
  await check();const listeners=await windowListeners(p)
  const t=performance.now(),direct=await directHeap(p,d);const directMs=performance.now()-t
  await check();await explicitGC(p)
  const official=await call('take_heapsnapshot',{filePath:o,pageId})
  await check();const same=[parseHeap(d),parseHeap(o)]
  assert.ok(same.every(x=>x.counts['object:ResponsiveHint']===listeners))
  report.raw[stage?'after':'before']={listeners,direct,directMs,official,snapshots:same}
 }
 // Close the fixture browser before offline analysis. Native app observer
 // is not needed to parse saved files; no browser process in the resource comparison.
 await app.close();app=undefined
 report.samePage=true
 const count=(v:any)=>v.selected.objectCount
 // Measure actual known-class baseline & after on same two direct snapshots.
 const truth=[parseHeap(before).counts['object:ResponsiveHint'],parseHeap(after).counts['object:ResponsiveHint']],diff=truth[1]-truth[0]
 const native=(p:string)=>{const t=performance.now(),r=spawnSync(bin,['heap-census',p,'--class','ResponsiveHint'],{encoding:'utf8',timeout:15000,maxBuffer:8192,windowsHide:true});assert.equal(r.status,0,r.stdout+r.stderr);return {ms:performance.now()-t,bytes:Buffer.byteLength(r.stdout),value:JSON.parse(r.stdout)}}
 const script=`const fs=require('node:fs');const rows=process.argv.slice(1).map(p=>{let j=JSON.parse(fs.readFileSync(p,'utf8')),m=j.snapshot.meta,f=m.node_fields,t=m.node_types[f.indexOf('type')],k=0;for(let i=0;i<j.nodes.length;i+=f.length)if(t[j.nodes[i+f.indexOf('type')]]==='object'&&j.strings[j.nodes[i+f.indexOf('name')]]==='ResponsiveHint')k++;return k}); console.log(JSON.stringify({rows,delta:rows[1]-rows[0],memory:process.memoryUsage(),maxRssKiB:process.resourceUsage().maxRSS}));`
 // Official comparison is broader: class-level diff of all constructor
 // names, and loads graph/caches; native/direct are exact class only.
 for(let i=0;i<4;i++){
  for(const arm of i%2?['official','script','native']:['native','script','official']){
   if(arm==='native'){
    const a=native(before),b=native(after);assert.deepEqual([count(a.value),count(b.value)],truth);report.queries.push({i,arm,ms:a.ms+b.ms,counts:truth,bytes:a.bytes+b.bytes})
   }else if(arm==='script'){
    const t=performance.now(),r=spawnSync(process.execPath,['-e',script,before,after],{encoding:'utf8',timeout:15000,maxBuffer:8192,windowsHide:true});const ms=performance.now()-t;assert.equal(r.status,0,r.stderr);const v=JSON.parse(r.stdout);assert.deepEqual(v.rows,truth);report.queries.push({i,arm,ms,bytes:Buffer.byteLength(r.stdout),...v})
   }else{
    const v=await call('compare_heapsnapshots',{baseFilePath:before,currentFilePath:after,pageSize:40});const line=v.text.split('\n').find((x:string)=>x.includes(',ResponsiveHint,'));assert.ok(line,v.text.slice(0,1200));const columns=line.split(',');assert.deepEqual(columns.slice(2,5).map(Number),[truth[1],truth[0],diff]);report.queries.push({i,arm,ms:v.ms,bytes:v.bytes,counts:truth,matchedRow:line})
   }
  }
 }
 report.officialLoaded=memory(transport.pid)
 for(const filePath of [before,after])await call('close_heapsnapshot',{filePath})
 report.officialClosed=memory(transport.pid)
 const measured=spawnSync('pwsh',['-NoProfile','-File',resolve('lab/measure-import.ps1'),'-Binary',bin,'-InputFile',after,'-Kind','heap-census','-ClassName','ResponsiveHint','-EndUs','1'],{encoding:'utf8',windowsHide:true,timeout:25000,maxBuffer:32768});assert.equal(measured.status,0,measured.stdout+measured.stderr);report.nativePeak=JSON.parse(measured.stdout);assert.equal(count(report.nativePeak.data),truth[1])
 report.truth={counts:truth,delta:diff};report.pass=true
}catch(e){error=e;report.pass=false;report.failure=String(e).slice(0,1600);console.error(e)}
finally{
 await client?.close().catch(()=>{});await transport?.close().catch(()=>{});await app?.close()
 let reclaimed=0;for(const name of readdirSync(dir)){const p=join(dir,name);assert.ok(paths.includes(p)&&dirname(realpathSync.native(p))===dir);reclaimed+=statSync(p).size;unlinkSync(p)}rmdirSync(dir)
 report.rawCleanedBytes=reclaimed;const p=join(out,'m42-memory-matched-'+Date.now()+'.json');writeFileSync(p,JSON.stringify(report,null,2)+'\n',{flag:'wx'});console.log(p,JSON.stringify({pass:report.pass,truth:report.truth,queries:report.queries.map((q:any)=>[q.arm,Math.round(q.ms)]),peak:report.nativePeak?.observedOSPeakWorkingSetBytes,officialPeak:report.officialLoaded?.PeakWorkingSet64,rawCleanedBytes:reclaimed}))
 if(error)throw error
}
