// Actual upstream TodoMVC, unchanged code. Exercise naturally expensive
// all-items UI paths, independent store/DOM truth, actual recorded Chromium
// trace, one-read adaptive timeline, independent interval and CPU oracles.
import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {mkdtempSync,readFileSync,realpathSync,unlinkSync,rmdirSync,writeFileSync,existsSync} from 'node:fs'
import {join,resolve,dirname} from 'node:path'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {todoHandler,cache,sha,commit} from './todomvc-resources.ts'
import {openTimelineWorkbench} from '../sdk/evidence.mjs'
import {captureOwnedPage} from '../adapters/playwright/trace.mjs'
import {bin} from './client.ts'
const hash=sha(readFileSync(bin)),out=realpathSync.native('output'),dir=mkdtempSync(join(out,'m31-real-perf-'))
const engine=resolve('output/m4-comparators/node_modules/trace-engine-cli/dist/bin/trace-engine-cli.js');assert.ok(existsSync(engine),'prewarmed official comparator not found')
type Q={pid:number,tid:number,fromUs:number,toUs:number}
const run=(args:string[])=>{const c=spawnSync(bin,args,{encoding:'utf8',windowsHide:true,timeout:20000,maxBuffer:16384});assert.ok(!c.error);assert.ok(c.status===0||c.status===5,JSON.stringify({command:args[0],code:c.status,output:c.stdout}));return JSON.parse(c.stdout)}
const official=(args:string[])=>{const c=spawnSync(process.execPath,[engine,...args,'--format','json'],{encoding:'utf8',windowsHide:true,timeout:25000,maxBuffer:1<<20});assert.equal(c.status,0,c.stderr);return JSON.parse(c.stdout)}
const allowedCategory=(e:any)=>String(e.cat??'').split(',').some(x=>['devtools.timeline','disabled-by-default-devtools.timeline','v8.execute'].includes(x))
function wallOracle(es:any[],q:Q){
 const stack:{at:number,name:string,eligible:boolean}[]=[],spans:{a:number,b:number,name:string}[]=[]
 for(const e of es.filter(e=>e.pid===q.pid&&e.tid===q.tid&&Number.isFinite(e.ts))){
  if(e.ph==='B')stack.push({at:Math.round(e.ts),name:e.name,eligible:allowedCategory(e)})
  else if(e.ph==='E'){const v=stack.pop();if(v?.eligible)spans.push({a:v.at,b:Math.round(e.ts),name:v.name})}
  else if(e.ph==='X'&&allowedCategory(e)&&e.dur>=0)spans.push({a:Math.round(e.ts),b:Math.round(e.ts+e.dur),name:e.name})
 }
 const pieces=spans.map(s=>({a:Math.max(s.a,q.fromUs),b:Math.min(s.b,q.toUs),name:s.name})).filter(s=>s.b>s.a)
 const largest=Math.max(0,...pieces.filter(s=>s.name==='RunTask').map(s=>s.b-s.a))
 const sorted=pieces.map(x=>[x.a,x.b]).sort((a,b)=>a[0]-b[0]||a[1]-b[1])
 let union=0,end=-1
 for(const [a,b] of sorted){if(b>end){union+=b-Math.max(a,end);end=b}}
 return {matched:pieces.length,union,largest,unclosed:stack.length}
}
function cpuOracle(es:any[],q:Q,profile:string){
 const same=es.filter(e=>e.pid===q.pid&&e.id===profile&&e.ph==='P')
 const start=same.find(e=>e.name==='Profile');assert.ok(start&&start.tid===q.tid&&Number.isFinite(start.args?.data?.startTime))
 const chunks=same.filter(e=>e.name==='ProfileChunk').map((e,i)=>({e,i})).sort((a,b)=>a.e.ts-b.e.ts||a.i-b.i),nodes=new Map<number,any>(),points:{t:number,n:number,i:number}[]=[]
 let time=Math.round(start.args.data.startTime),ord=0
 for(const {e} of chunks){const d=e.args.data,cp=d.cpuProfile??{}
  for(const n of cp.nodes??[]){assert.ok(!nodes.has(n.id));nodes.set(n.id,n)}
  const samples=cp.samples??[],deltas=d.timeDeltas??[];assert.equal(samples.length,deltas.length)
  for(let i=0;i<samples.length;i++){time+=deltas[i];points.push({t:time,n:samples[i],i:ord++})}
 }
 points.sort((a,b)=>a.t-b.t||a.i-b.i)
 let boundary=Math.max(q.fromUs,Math.round(start.args.data.startTime)),weighted=0,count=0
 const costs=new Map<string,{self:number,inclusive:number}>(),nodeCosts=new Map<number,{self:number,inclusive:number}>(),leaves=new Map<number,number>(),app=new Set<string>()
 for(const p of points){
  if(p.t<=boundary)continue
  const d=Math.max(0,Math.min(q.toUs,p.t)-boundary);boundary=p.t;if(d===0)break
  weighted+=d;count++;leaves.set(p.n,(leaves.get(p.n)??0)+d)
  const stack=new Set<string>();let n=p.n,depth=0
  while(n){assert.ok(++depth<256,'cycle');const v=nodes.get(n);assert.ok(v,'missing sampled node');const name=v.callFrame?.functionName??''
   const cnode=nodeCosts.get(n)??{self:0,inclusive:0};if(n===p.n)cnode.self+=d;cnode.inclusive+=d;nodeCosts.set(n,cnode)
   if(name){const c=costs.get(name)??{self:0,inclusive:0};if(n===p.n)c.self+=d;costs.set(name,c);stack.add(name)
    try{const u=new URL(v.callFrame.url);if(['/controller.js','/store.js','/model.js','/view.js','/template.js'].includes(u.pathname))app.add(name)}catch{/* native/built-in symbol */}
   }n=v.parent??0
  }
  for(const name of stack)costs.get(name)!.inclusive+=d
  if(boundary>=q.toUs)break
 }
 const hottest=[...leaves].sort((a,b)=>b[1]-a[1]||a[0]-b[0]).slice(0,8).map(([id,us])=>({id,us,name:nodes.get(id)?.callFrame?.functionName??''}))
 const appCosts=[...app].map(symbol=>({symbol,...costs.get(symbol)!})).filter(x=>x.inclusive>0).sort((a,b)=>b.inclusive-a.inclusive).slice(0,6)
 return {weighted,count,hottest,appCosts,costs,nodeCosts,nodes}
}
function longestRendererOracle(es:any[]){
 const role=new Map<string,Set<string>>(),stacks=new Map<string,{ts:number,name:string,eligible:boolean}[]>(),tasks:{pid:number,tid:number,fromUs:number,toUs:number}[]=[]
 for(const e of es){
  const key=e.pid+':'+e.tid
  if(e.ph==='M'&&e.name==='thread_name'&&typeof e.args?.name==='string'){
   const set=role.get(key)??new Set<string>();set.add(e.args.name);role.set(key,set)
  }
  if(!Number.isFinite(e.ts))continue
  const st=stacks.get(key)??[];stacks.set(key,st)
  const add=(a:number,b:number)=>{if(b>a)tasks.push({pid:e.pid,tid:e.tid,fromUs:a,toUs:b})}
  if(e.ph==='B')st.push({ts:Math.round(e.ts),name:e.name,eligible:allowedCategory(e)})
  else if(e.ph==='E'){const v=st.pop();if(v?.name==='RunTask'&&v.eligible)add(v.ts,Math.round(e.ts))}
  else if(e.ph==='X'&&e.name==='RunTask'&&allowedCategory(e)&&Number.isFinite(e.dur)&&e.dur>=0)add(Math.round(e.ts),Math.round(e.ts+e.dur))
 }
 const renderer=tasks.filter(t=>{const r=role.get(t.pid+':'+t.tid);return r?.size===1&&r.has('CrRendererMain')})
 let max=0;for(const t of renderer)max=Math.max(max,t.toUs-t.fromUs)
 return renderer.filter(t=>t.toUs-t.fromUs===max)
}
function checkAutoFocus(es:any[],result:any,q:Q){
 const actual=result.window;assert.ok(actual)
 assert.deepEqual({pid:actual.pid,tid:actual.tid,fromUs:actual.fromUs,toUs:actual.toUs},q)
 assert.equal(actual.role,'renderer-main');const wall=wallOracle(es,q)
 assert.equal(actual.observedInstrumentedWallUnionUs,wall.union);assert.equal(actual.largestClippedRunTaskUs,wall.largest)
 const starts=es.filter(e=>e.pid===q.pid&&e.tid===q.tid&&e.name==='Profile'&&e.ph==='P')
 assert.equal(starts.length,1,'independent profile selection')
 const prof=starts[0].id;assert.equal(result.profileSelection.profile,prof)
 assert.equal(result.hotspots.status,'ok');const h=cpuOracle(es,q,prof)
 assert.equal(result.hotspots.weightedIntervalUs,h.weighted)
 for(const row of [...result.hotspots.topSelf,...result.hotspots.topInclusive]){
  const cost=h.nodeCosts.get(row.node);assert.ok(cost);assert.equal(row.functionName,h.nodes.get(row.node)?.callFrame.functionName);assert.equal(row.selfEstimatedUs,cost.self);assert.equal(row.inclusiveEstimatedUs,cost.inclusive)
 }
 assert.equal(result.sourceReads,4)
 return {selection:result.selection,window:actual,profile:result.profileSelection,hotspots:result.hotspots,independentWall:wall,independentWeighted:h.weighted}
}

const result:any[]=[]
const requested=process.env.TRACEGLINT_PERF_SIZES?.split(',').map(Number)??[24,320,640]
assert.ok(requested.length>=1&&requested.length<=3&&new Set(requested).size===requested.length&&requested.every(n=>[24,320,640].includes(n)))
try{
 for(const size of requested){
  let loads=0,requests=0
  const web=createServer(todoHandler(path=>{requests++;if(path==='index.html')loads++}));web.listen(0,'127.0.0.1');await once(web,'listening');const addr=web.address();assert.ok(addr&&typeof addr!=='string');const origin='http://127.0.0.1:'+addr.port
  const srv=await chromium.launchServer({channel:'chrome',headless:true,chromiumSandbox:true,host:'127.0.0.1'})
  const file=join(dir,'todo-'+size+'.trace.json')
  try{
   const pId=srv.process().pid,b=await chromium.connect(srv.wsEndpoint()),ctx=await b.newContext({serviceWorkers:'block'}),p=await ctx.newPage()
   await p.goto(origin+'/');await p.waitForLoadState('networkidle')
   // Fixture setup uses the original Store API outside recording, not an
   // artificial performance loop inside the measured action.
   await p.evaluate(n=>{const C=(window as any).app.Store,s=new C('javascript-es5');for(let i=0;i<n;i++)s.save({title:'Task '+i,completed:false},()=>{});location.hash='#/active'},size)
   await p.waitForFunction(n=>document.querySelectorAll('.todo-list li').length===n,size)
   await p.evaluate(()=>{location.hash='#/'})
   await p.waitForFunction(()=>document.querySelector('.filters a[href="#/"]')?.classList.contains('selected'))
   const truth=()=>p.evaluate(()=>{const C=(window as any).app.Store,s=new C('javascript-es5');let items:any[]=[];s.findAll((x:any[])=>{items=x})
    return {modelCount:items.length,modelCompleted:items.filter(x=>x.completed).length,visibleCount:document.querySelectorAll('.todo-list li').length,visibleCompleted:document.querySelectorAll('.todo-list li.completed').length,remainingCount:document.querySelector('.todo-count')?.textContent}})
   const initial=await truth();assert.equal(initial.modelCount,size);assert.equal(initial.visibleCount,size);assert.equal(initial.modelCompleted,0)
   await p.evaluate(()=>{const name=(e:Event)=>e.target instanceof Element?(e.target.matches('.toggle-all-label')?'bulk':e.target.matches('.clear-completed')?'clear':null):null
    window.addEventListener('click',e=>{const n=name(e);if(n)performance.mark('tg.'+n+'.start')},true)
    window.addEventListener('click',e=>{const n=name(e);if(n)performance.mark('tg.'+n+'.end')})
    const w=window as any;w.tgLong=[];if(PerformanceObserver.supportedEntryTypes.includes('longtask')){const o=new PerformanceObserver(l=>w.tgLong.push(...l.getEntries().map(e=>({start:e.startTime,duration:e.duration}))));o.observe({type:'longtask'});w.tgLongObserver=o}
   })
   let afterBulk:any,afterClear:any;const beforeNet=requests
   const receipt=await captureOwnedPage({server:srv,page:p,expectedOrigin:origin,executable:bin,sha256:hash,output:file,syntheticLocalRaw:true,maxActionMs:10000},async()=>{
    await p.locator('.toggle-all-label').click();await p.waitForFunction(n=>document.querySelectorAll('.todo-list li.completed').length===n,size)
    afterBulk=await truth();assert.equal(afterBulk.modelCompleted,size);assert.equal(afterBulk.modelCount,size);assert.equal(afterBulk.visibleCompleted,size)
    await p.locator('.clear-completed').click();await p.waitForFunction(()=>document.querySelectorAll('.todo-list li').length===0)
    afterClear=await truth();assert.equal(afterClear.modelCount,0);assert.equal(afterClear.visibleCount,0)
    await p.waitForTimeout(100)
   })
   assert.equal(srv.process().pid,pId);assert.equal(loads,1);assert.equal(requests,beforeNet)
   const pageOracle=await p.evaluate(()=>{const w=window as any;return Object.fromEntries(['bulk','clear'].map(n=>{const a=performance.getEntriesByName('tg.'+n+'.start'),b=performance.getEntriesByName('tg.'+n+'.end');if(a.length!==1||b.length!==1)throw Error('expected one real action mark');return [n,{durationMs:b[0].startTime-a[0].startTime,longTasks:w.tgLong.filter((e:any)=>e.start<a[0].startTime+(b[0].startTime-a[0].startTime)&&e.start+e.duration>a[0].startTime).map((e:any)=>e.duration)}]}))})
   const raw=readFileSync(file),es=JSON.parse(raw.toString()).traceEvents;assert.equal(raw.length,receipt.bytes)
   const focusEnabled=process.env.TRACEGLINT_PERF_FOCUS==='1',focus:any[]=[]
   if(focusEnabled){
    const expected=longestRendererOracle(es);assert.ok(expected.length>=1)
    const auto=run(['trace-focus',file,'--hotspots'])
    if(expected.length===1){assert.equal(auto.candidateCount,1);focus.push(checkAutoFocus(es,auto,expected[0]))}
    else{assert.equal(auto.selectionState,'unknown');assert.equal(auto.candidateCount,expected.length);assert.equal(auto.window,null);focus.push({ambiguous:true,count:expected.length})}
   }
   const wb=await openTimelineWorkbench({executable:bin,sha256:hash,trace:file,memoryMiB:16,maxQueries:4})
   const reports:any[]=[]
   try{
    for(const name of ['bulk','clear']){
     const mark=(s:string)=>{const found=wb.summary.optInMarks.filter(m=>m.name==='tg.'+name+'.'+s);assert.equal(found.length,1);return found[0]}
     const begin=mark('start'),end=mark('end');assert.equal(begin.pid,end.pid);assert.equal(begin.tid,end.tid);assert.ok(end.us>begin.us)
     const q:Q={pid:begin.pid,tid:begin.tid,fromUs:begin.us,toUs:end.us},window=await wb.query(q)
     assert.equal(window.window.role,'renderer-main');assert.equal(window.workbench.sourceReads,1)
     const direct=run(['trace-slice',file,String(q.pid),String(q.tid),String(q.fromUs),String(q.toUs)])
     assert.deepEqual(window.window,direct.window)
     if(focusEnabled&&name==='bulk')focus.push(checkAutoFocus(es,run(['trace-focus',file,'--mark',name,'--hotspots']),q))
     const truth=wallOracle(es,q);assert.equal(window.window.observedInstrumentedWallUnionUs,truth.union);assert.equal(window.window.largestClippedRunTaskUs,truth.largest)
     assert.ok(Math.abs((q.toUs-q.fromUs)/1000-pageOracle[name].durationMs)<3,'raw mark/page clock mismatch')
     const prof=run(['trace-profiles',file]).listed.find((x:any)=>x.pid===q.pid&&x.recordedThread===q.tid)
     assert.ok(prof,'actual renderer CPU profile absent')
     const cpuArgs=['trace-cpu',file,String(q.pid),String(q.tid),prof.profile,String(q.fromUs),String(q.toUs)]
     // In the new product workflow select a name from the product itself
     // before inspecting any raw function names. The raw oracle only scores it.
     const discovery=process.env.TRACEGLINT_PERF_HOTSPOTS==='1'?run([...cpuArgs,'--hotspots']):null
     const productChoice=discovery?.topSelf?.find((r:any)=>r.functionName.startsWith('Store.')||r.functionName.startsWith('Controller.'))??discovery?.topInclusive?.find((r:any)=>r.functionName.startsWith('Store.')||r.functionName.startsWith('Controller.'))
     if(discovery&&size>=320){assert.equal(discovery.status,'ok');assert.ok(productChoice,'real hotspot discovery should yield an application function')}
     const cpu=cpuOracle(es,q,prof.profile)
     if(discovery?.status==='ok'){
      assert.equal(discovery.weightedIntervalUs,cpu.weighted)
      for(const row of [...discovery.topSelf,...discovery.topInclusive]){const cost=cpu.nodeCosts.get(row.node);assert.ok(cost);assert.equal(row.functionName,cpu.nodes.get(row.node)?.callFrame.functionName);assert.equal(row.selfEstimatedUs,cost.self);assert.equal(row.inclusiveEstimatedUs,cost.inclusive)}
     }
     const targetSymbol=productChoice?.functionName??(discovery?'Store.save':cpu.appCosts[0]?.symbol??'Store.save'),nativeCPU=run([...cpuArgs,'--symbol',targetSymbol])
     const independentCost=cpu.costs.get(targetSymbol)??{self:0,inclusive:0}
     if(nativeCPU.status==='ok'){assert.equal(nativeCPU.weightedIntervalUs,cpu.weighted);assert.equal(nativeCPU.symbolSelfEstimatedUs,independentCost.self);assert.equal(nativeCPU.symbolInclusiveEstimatedUs,independentCost.inclusive)}
     else{assert.equal(nativeCPU.symbolInclusiveEstimatedUs,null)}
     // Actual independent official task engine on the same file/thread and extended
     // time window; clip its declared task interval to the exact event markers.
     const t=official(['tasks',file,'--thread',q.pid+':'+q.tid,'--time-range',(q.fromUs-25000)/1000+','+(q.toUs+25000)/1000,'--absolute-timestamps','--min-duration','0','--limit','40']).tasks
     const officialLargest=Math.max(0,...t.map((x:any)=>Math.max(0,Math.min(q.toUs,(x.startTimeMs+x.durationMs)*1000)-Math.max(q.fromUs,x.startTimeMs*1000))))
     assert.ok(officialLargest>0&&Math.abs(officialLargest-truth.largest)<2000,JSON.stringify({officialLargest,rawLargest:truth.largest}))
     const detail=run(['trace-window',file,String(q.pid),String(q.tid),String(q.fromUs),String(q.toUs),'--symbol',targetSymbol])
     assert.equal(detail.thread.role,'renderer-main')
     reports.push({action:name,wall:window.window,page:pageOracle[name],independentWall:truth,officialLargestClippedTaskUs:officialLargest,cpu:{profile:prof.profile,status:nativeCPU.status,selected:targetSymbol,symbolCost:independentCost,nativeCost:nativeCPU.symbolInclusiveEstimatedUs,weighted:nativeCPU.weightedIntervalUs,appSymbolsFromIndependentRaw:cpu.appCosts,rawHottestLeafNames:cpu.hottest,rawOracleUsedForSymbolChoice:!discovery,productDiscovery:discovery,productSelectedSymbol:productChoice?.functionName??null},detail:{frameTiming:detail.frameTiming,knownCpuProfiles:detail.cpuProfiles?.length,topDownEdges:detail.topDownEdges?.length}})
    }
   }finally{await wb.close()}
   result.push({size,receipt,rawBytes:raw.length,rawSHA256:createHash('sha256').update(raw).digest('hex'),modelAndUI:{initial,afterBulk,afterClear},independentLoads:loads,networkDuringActions:requests-beforeNet,sameBrowserProcess:true,analysis:reports,focus})
   await ctx.close();await b.close()
  }finally{await srv.close();web.closeAllConnections();await new Promise<void>(r=>web.close(()=>r()));if(existsSync(file)&&realpathSync.native(file)===file)unlinkSync(file)}
 }
 const name=join(out,'m31-real-perf-'+Date.now()+'.json');writeFileSync(name,JSON.stringify({utc:new Date().toISOString(),nativeSHA256:hash,upstream:'tastejs/todomvc JS ES5 unchanged pinned distribution',commit,assetHashes:Object.fromEntries([...cache].map(([f,b])=>[f,sha(b)])),oneTrialPerSize:true,data:result,notes:'Real existing application and ordinary UI actions, synthetic input list sizes. Independent raw parser and official Trace Engine used only as validation. Instrumented wall union and weighted CPU estimates separate; no causal claim from raw overlap or general speed comparison.'},null,2)+'\n',{flag:'wx'});console.log(name,JSON.stringify(result.map(r=>({size:r.size,bytes:r.rawBytes,reports:r.analysis.map((a:any)=>({action:a.action,pageMs:a.page.durationMs,longTasks:a.page.longTasks,wall:a.wall.observedInstrumentedWallUnionUs,largest:a.wall.largestClippedRunTaskUs,symbol:a.cpu.selected,cost:a.cpu.nativeCost,app:a.cpu.appSymbolsFromIndependentRaw}))}))))
}finally{assert.equal(dirname(realpathSync.native(dir)),out);rmdirSync(dir)}
