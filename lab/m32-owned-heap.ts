// Existing page memory investigation on a genuine pinned application.
// A deliberately faulty undo-like view hook in the disposable test page
// retains removed DOM nodes; this is not a claimed upstream TodoMVC bug.
import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {mkdtempSync,existsSync,readFileSync,writeFileSync,readdirSync,statSync,realpathSync,unlinkSync,rmdirSync} from 'node:fs'
import {join,dirname,resolve} from 'node:path'
import {spawnSync} from 'node:child_process'
import {setTimeout as delay} from 'node:timers/promises'
import {createHash} from 'node:crypto'
import {todoHandler,cache,sha,commit} from './todomvc-resources.ts'
import {captureOwnedHeap} from '../adapters/playwright/trace.mjs'
import {bin} from './client.ts'
const hash=sha(readFileSync(bin)),out=realpathSync.native('output'),dir=mkdtempSync(join(out,'m32-owned-heap-')),made:string[]=[]
const file=(name:string)=>{const p=join(dir,name+'.heapsnapshot');made.push(p);return p}
const run=(a:string[],code=0)=>{const r=spawnSync(bin,a,{encoding:'utf8',windowsHide:true,timeout:25000,maxBuffer:16384});assert.ok(!r.error);assert.equal(r.status,code,r.stdout);return JSON.parse(r.stdout)}
const framed=(magic:string,data:Buffer,end=true,extra=false)=>{const parts:Buffer[]=[Buffer.from(magic)];for(let i=0;i<data.length;i+=65536){const b=data.subarray(i,i+65536),h=Buffer.alloc(4);h.writeUInt32LE(b.length);parts.push(h,b)}if(end)parts.push(Buffer.alloc(4));if(extra)parts.push(Buffer.from([1]));return Buffer.concat(parts)}
const failStore=(name:string,data:Buffer,code?:string)=>{const p=file(name),r=spawnSync(bin,['heap-store-stdin',p,'--local-raw','--max-mib','1'],{input:data,encoding:'utf8',windowsHide:true,timeout:10000});assert.ok(!r.error&&r.status!==0);if(code)assert.equal(JSON.parse(r.stdout).error.code,code);assert.equal(existsSync(p),false);assert.ok(!readdirSync(dir).some(n=>n.endsWith('.partial')))}
let reclaimed=0,loads=0,requests=0
const web=createServer(todoHandler(path=>{requests++;if(path==='index.html')loads++}));web.listen(0,'127.0.0.1');await once(web,'listening');const addr=web.address();assert.ok(addr&&typeof addr!=='string');const origin='http://127.0.0.1:'+addr.port
const srv=await chromium.launchServer({channel:'chrome',headless:true,chromiumSandbox:true,host:'127.0.0.1'})
try{
 failStore('malformed',framed('TGHEAP01',Buffer.from('{"invalid":true}')))
 failStore('eof',framed('TGHEAP01',Buffer.from('{}'),false))
 failStore('trailing',framed('TGHEAP01',Buffer.from('{}'),true,true))
 failStore('budget',framed('TGHEAP01',Buffer.alloc(1048577,65)),'ARTIFACT_LIMIT')
 const browser=await chromium.connect(srv.wsEndpoint()),ctx=await browser.newContext({serviceWorkers:'block'}),p=await ctx.newPage(),pid=srv.process().pid
 await p.goto(origin+'/');await p.waitForLoadState('networkidle')
 const add=async(title:string)=>{const input=p.locator('.new-todo');await input.fill(title);await input.press('Tab')}
 const anchor='Existing anchor';await add(anchor);assert.equal(await p.locator('.todo-list li').count(),1)
 const originalTarget=await ctx.newCDPSession(p),originalId=(await originalTarget.send('Target.getTargetInfo')).targetInfo.targetId,originalLoader=(await originalTarget.send('Page.getFrameTree')).frameTree.frame.loaderId;await originalTarget.detach()
 // Controlled seed, only in the disposable test page. Retain actual nodes
 // removed by the original application, rather than allocating disconnected
 // dummy objects or claiming a fault in the original upstream source.
 await p.evaluate(()=>{const w=window as any,proto=w.app.View.prototype,remove=proto._removeItem,history:any[]=[]
  class TraceUndoEntry{element:Element;id:number;constructor(e:Element,id:number){this.element=e;this.id=id}}
  proto._removeItem=function(id:number){const e=document.querySelector('[data-id="'+id+'"]');if(e)history.push(new TraceUndoEntry(e,id));return remove.call(this,id)}
  w.__traceglintUndoFixture={truth:()=>({retained:history.length,detached:history.filter(e=>!e.element.isConnected).length}),release:()=>{history.length=0;proto._removeItem=remove}}
 })
 const truth=()=>p.evaluate(()=>{const w=window as any,s=new w.app.Store('javascript-es5');let items:any[]=[];s.findAll((x:any[])=>{items=x});return {...w.__traceglintUndoFixture.truth(),model:items.map(x=>({title:x.title,completed:x.completed})),visible:[...document.querySelectorAll('.todo-list li label')].map(x=>x.textContent)}})
 const samePage=async()=>{assert.equal(srv.process().pid,pid);assert.equal(loads,1);assert.equal(p.isClosed(),false);const cd=await ctx.newCDPSession(p);try{assert.equal((await cd.send('Target.getTargetInfo')).targetInfo.targetId,originalId);assert.equal((await cd.send('Page.getFrameTree')).frameTree.frame.loaderId,originalLoader)}finally{await cd.detach()}}
 const anchorTruth=async(n:number)=>{const state=await truth();assert.deepEqual(state.model,[{title:anchor,completed:false}]);assert.deepEqual(state.visible,[anchor]);assert.equal(state.retained,n);assert.equal(state.detached,n);return state}
 const base={server:srv,page:p,expectedOrigin:origin,executable:bin,sha256:hash,syntheticLocalRaw:true as const,gc:true,maxMiB:16,maxCaptureMs:15000}
 const denied=async(n:string,create:(path:string)=>Promise<any>,allowed:string[])=>{const path=file(n);await assert.rejects(create(path),(e:any)=>allowed.includes(e.code));assert.equal(existsSync(path),false);assert.ok(!readdirSync(dir).some(n=>n.endsWith('.partial')));await samePage()}
 await denied('wrong-owner',path=>captureOwnedHeap({...base,server:null as any,output:path}),['DEDICATED_OWNER_REQUIRED'])
 await denied('missing-gc',path=>captureOwnedHeap({...base,gc:undefined as any,output:path}),['INVALID_CONFIG'])
 const sibling=await ctx.newPage();try{await denied('extra-page',path=>captureOwnedHeap({...base,output:path}),['SCOPE_CHANGED'])}finally{await sibling.close()}
 await denied('tiny-budget',path=>captureOwnedHeap({...base,maxMiB:1,output:path}),['HEAP_LIMIT'])
 const prior=await anchorTruth(0),beforeNet=requests
 const snapshots:any[]=[]
 const take=async(label:string,n:number)=>{
  const path=file(label),before=await anchorTruth(n),record=await captureOwnedHeap({...base,output:path});assert.equal(record.explicitGC,true);assert.equal(record.startedNewBrowser,false);assert.equal(record.reloadedPage,false);await samePage();assert.deepEqual(await anchorTruth(n),before)
  const raw=readFileSync(path),v=JSON.parse(raw.toString('utf8'));assert.equal(raw.length,record.bytes);const fields=v.snapshot.meta.node_fields,width=fields.length,nameOff=fields.indexOf('name'),typeOff=fields.indexOf('type'),obj=v.snapshot.meta.node_types[typeOff].indexOf('object'),nameId=v.strings.indexOf('TraceUndoEntry')
  let rawCount=0;for(let i=0;i<v.nodes.length;i+=width)if(v.nodes[i+typeOff]===obj&&v.nodes[i+nameOff]===nameId)rawCount++
  const census=run(['heap-census',path,'--class','TraceUndoEntry']),graph=run(['heap-inspect',path,'--class','TraceUndoEntry']),control=run(['heap-census',path,'--class','Controller'])
  assert.equal(rawCount,n);assert.equal(census.selected.objectCount,n);assert.equal(graph.selected.objectCount,n);assert.equal(graph.selected.strongReachable,n);assert.equal(census.nodes,v.snapshot.node_count);assert.equal(census.edges,v.snapshot.edge_count)
  assert.equal(graph.selected.shallowBytes,census.selected.shallowBytes);assert.ok(graph.selected.unionRetainedBytesOnProjectedGraph>=census.selected.shallowBytes)
  if(n)assert.ok(graph.selected.examplePaths.length>0)
  let nativeImportResource=null
  if(label==='round2'){
   const measured=spawnSync('pwsh',['-NoProfile','-File',resolve('lab/measure-import.ps1'),'-Binary',bin,'-InputFile',path,'-Kind','heap-census','-ClassName','TraceUndoEntry','-EndUs','1'],{encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:32768})
   assert.equal(measured.status,0,measured.stdout+measured.stderr);nativeImportResource=JSON.parse(measured.stdout);assert.equal(nativeImportResource.data.selected.objectCount,n)
  }
  snapshots.push({label,path,rawBytes:raw.length,sha256:createHash('sha256').update(raw).digest('hex'),before,nativeRecord:record,nodeCount:v.snapshot.node_count,edgeCount:v.snapshot.edge_count,maxStringCodeUnits:v.strings.reduce((m:number,s:string)=>Math.max(m,s.length),0),rawCount,census:census.selected,graph:graph.selected,originalControllerCount:control.selected.objectCount,nativeImportResource})
 }
 await take('before',0)
 const beforePath=snapshots[0].path,beforeHash=snapshots[0].sha256
 await assert.rejects(captureOwnedHeap({...base,output:beforePath}),(e:any)=>e.code==='OUTPUT_EXISTS')
 assert.equal(sha(readFileSync(beforePath)),beforeHash)
 for(let round=1;round<=2;round++){
  for(let i=0;i<16;i++)await add('cycle '+round+' item '+i)
  assert.equal(await p.locator('.todo-list li').count(),17)
  // Explicit per-row UI actions avoid the upstream toggle-all input's
  // stale checked state across a clear/repopulate cycle.
  for(const row of await p.locator('.todo-list li').all()) {
   if(await row.locator('label').textContent()!==anchor)await row.locator('.toggle').click()
  }
  assert.equal(await p.locator('.todo-list li.completed').count(),16)
  await p.locator('.clear-completed').click();await p.waitForFunction(()=>document.querySelectorAll('.todo-list li').length===1)
  await take('round'+round,round*16)
 }
 // Cancel while the real native spool contains chunks; independently observe
 // its growth instead of assuming a timer reached the CDP capture phase.
 await p.evaluate(()=>{(window as any).__tgCancelFixture=Array.from({length:2500},(_,i)=>({i,rows:Array(8).fill(i)}))})
 const ctrl=new AbortController(),cancelPath=file('cancelled')
 let done=false,cancelled:any=null,mid=false
 const first=captureOwnedHeap({...base,output:cancelPath,signal:ctrl.signal}).then(x=>{done=true;return {ok:true,x}},e=>{done=true;return {ok:false,e}})
 await assert.rejects(captureOwnedHeap({...base,output:file('concurrent')}),(e:any)=>e.code==='HEAP_BUSY')
 for(let i=0;i<2000&&!done;i++){const partial=readdirSync(dir).find(x=>x.endsWith('.partial'));if(partial){try{if(statSync(join(dir,partial)).size>0){mid=true;ctrl.abort();break}}catch{/* commit raced stat */}}await delay(3)}
 if(!mid&&!done)ctrl.abort()
 cancelled=await first
 assert.ok(mid,'expected to observe streamed native spool before cancellation')
 assert.ok(!cancelled.ok&&cancelled.e.code==='CAPTURE_CANCELLED',JSON.stringify({ok:cancelled.ok,code:cancelled.e?.code}))
 assert.equal(existsSync(cancelPath),false);assert.ok(!readdirSync(dir).some(n=>n.endsWith('.partial')))
 await p.evaluate(()=>{delete (window as any).__tgCancelFixture;(window as any).__traceglintUndoFixture.release()})
 await samePage()
 // Same already-running page remains usable after cancellation; this is a
 // genuine fresh authorized snapshot, not a replacement browser/document.
 await take('released',0)
 const compared=run(['heap-compare','--class','TraceUndoEntry',...snapshots.map(x=>x.path)],5)
 assert.deepEqual(compared.objectCountDeltas,[16,16,-32]);assert.equal(compared.verdict,'unknown')
 assert.ok(snapshots.every(s=>s.originalControllerCount===snapshots[0].originalControllerCount)&&snapshots[0].originalControllerCount>0)
 assert.equal(requests,beforeNet);await anchorTruth(0)
 const noGcPath=file('no-explicit-gc'),noGc=await captureOwnedHeap({...base,gc:false,output:noGcPath});assert.equal(noGc.explicitGC,false);assert.ok(noGc.bytes>0);await samePage();await anchorTruth(0)
  const report={utc:new Date().toISOString(),nativeSHA256:hash,upstreamCommit:commit,artifactHashes:Object.fromEntries([...cache].map(([f,b])=>[f,sha(b)])),seededDefect:'test-only view remove hook retaining real removed elements; not an upstream bug',initial:prior,negative:['unowned rejected','no GC choice rejected','extra page rejected','actual tiny budget rejected','malformed/truncated/trailing/budget framed native rejected','concurrent capture rejected','existing artifact never replaced','cancel after observing real spool growth, no final file, same page continues'],sameBrowserPid:true,sameTargetAndLoader:true,topLevelLoads:loads,networkDuringActions:requests-beforeNet,noExplicitGCReceipt:noGc,cancelledInStream:mid,compared:{deltas:compared.objectCountDeltas,verdict:compared.verdict},snapshots:snapshots.map(({path,...s})=>s)}
 const name=join(out,'m32-owned-heap-'+Date.now()+'.json');writeFileSync(name,JSON.stringify(report,null,2)+'\n',{flag:'wx'});console.log(name,JSON.stringify({counts:snapshots.map(s=>s.rawCount),retained:snapshots.map(s=>s.graph.unionRetainedBytesOnProjectedGraph),bytes:snapshots.map(s=>s.rawBytes),controller:snapshots[0].originalControllerCount,cancelledInStream:mid}))
 await ctx.close();await browser.close()
}finally{
 await srv.close();web.closeAllConnections();await new Promise<void>(r=>web.close(()=>r()))
 for(const p of made)if(existsSync(p)){assert.equal(dirname(realpathSync.native(p)),dir);reclaimed+=statSync(p).size;unlinkSync(p)}
 assert.equal(readdirSync(dir).length,0,'unpublished spool leak');rmdirSync(dir);console.log('removed raw fixture bytes',reclaimed)
}
