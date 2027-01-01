// Actual foreground CLI, independent interval oracle and timed repeated-window use.
// No browser/daemon access. All generated inputs are project-owned synthetic files.
import assert from 'node:assert/strict'
import {spawn,spawnSync,execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {once} from 'node:events'
import {createInterface} from 'node:readline'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync,openSync,writeSync,closeSync,mkdtempSync,realpathSync,unlinkSync,rmdirSync,lstatSync,readdirSync} from 'node:fs'
import {join,dirname,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const {openTimelineWorkbench,EvidenceError}=await import(pathToFileURL(resolve(process.env.TRACEGLINT_SDK_MODULE??'sdk/evidence.mjs')).href)
type Q={pid:number,tid:number,fromUs:number,toUs:number}
type Span={pid:number,tid:number,start:number,end:number,kind:string}
const bin=realpathSync.native(process.env.TRACEGLINT_BIN??resolve('target/release/traceglint.exe'))
const sha=createHash('sha256').update(readFileSync(bin)).digest('hex'),out=realpathSync.native('output'),dir=mkdtempSync(join(out,'m25-trace-'))
const files:string[]=[]
const report:any[]=[]
function local(name:string){const p=join(dir,name);files.push(p);return p}
const mk=(pid:number,tid:number,fromUs:number,toUs:number):Q=>({pid,tid,fromUs,toUs})
function cli(args:string[],input?:string){
 const start=performance.now(),r=spawnSync(bin,args,{encoding:'utf8',input,timeout:120000,maxBuffer:2_000_000,windowsHide:true})
 assert.ok(!r.error,r.error?.message);assert.ok(r.status!==null);assert.equal(r.stderr,'')
 const lines=r.stdout.trim().split(/\r?\n/).map(s=>{assert.ok(Buffer.byteLength(s)<8192);return JSON.parse(s)})
 return {ms:performance.now()-start,code:r.status,lines,data:lines.at(-1)}
}
function direct(file:string,q:Q){
 const d=cli(['trace-slice',file,...[q.pid,q.tid,q.fromUs,q.toUs].map(String)])
 assert.equal(d.code,d.data.status==='partial'?5:0);assert.equal(d.lines.length,1);return d
}
function same(a:any,b:any){const {workbench,...v}=a;assert.equal(workbench.sourceReads,1);assert.deepEqual(v,b)}
async function session<T>(file:string,budget:number,fn:(reader:{ready:any;openMs:number;query:(q:Q)=>Promise<{data:any,ms:number}>;memory:()=>Promise<any>})=>Promise<T>){
 const start=performance.now(),proc=spawn(bin,['trace-workbench',file,'--memory-mib',String(budget)],{stdio:'pipe',windowsHide:true})
 const finished=once(proc,'close');let stderr=''
 proc.stderr.setEncoding('utf8').on('data',s=>stderr+=s)
 proc.stdin.on('error',()=>{})
 const rl=createInterface({input:proc.stdout,crlfDelay:Infinity}),it=rl[Symbol.asyncIterator]()
 const next=async()=>{let timer:NodeJS.Timeout|undefined;try{
  const r=await Promise.race([it.next(),new Promise<never>((_,rej)=>timer=setTimeout(()=>rej(Error('workbench timeout')),120000))])
  assert.equal(r.done,false);assert.ok(Buffer.byteLength(r.value)<8192);return JSON.parse(r.value)
 }finally{if(timer)clearTimeout(timer)}}
 let n=0,partial=false
 try{
  const ready=await next(),openMs=performance.now()-start
  assert.equal(ready.schema,'traceglint.timeline-workbench.v1');assert.equal(ready.state,'ready');assert.equal(ready.index.sourceReads,1);assert.equal(ready.index.immutableSnapshot,true)
  assert.ok(ready.index.payloadBytes<=budget*1048576);assert.equal(ready.index.maxQueries,64)
  partial=ready.status==='partial'
  const query=async(q:Q)=>{const t=performance.now();proc.stdin.write(JSON.stringify(q)+'\n');const data=await next(),ms=performance.now()-t;assert.equal(data.workbench.sequence,++n);assert.equal(data.workbench.sourceReads,1);partial||=data.status==='partial';return {data,ms}}
  const memory=async()=>{assert.ok(proc.pid);const v=await promisify(execFile)('powershell.exe',['-NoProfile','-NonInteractive','-Command','Get-Process -Id '+proc.pid+' | Select-Object Id,WorkingSet64,PeakWorkingSet64,PrivateMemorySize64,CPU | ConvertTo-Json -Compress'],{windowsHide:true,timeout:12000});const m=JSON.parse(v.stdout);assert.equal(m.Id,proc.pid);return m}
  const value=await fn({ready,openMs,query,memory})
  proc.stdin.end();const close=await next()
  assert.equal(close.state,'closed');assert.equal(close.queries,n);assert.equal(close.reason,'eof');assert.equal(close.status,partial?'partial':'ok')
  const [code]=await finished;assert.equal(code,partial?5:0);assert.equal(stderr,'')
  return value
 }finally{rl.close();if(proc.exitCode===null&&proc.signalCode===null){proc.kill();await finished.catch(()=>{})}}
}
function oracle(spans:Span[],q:Q){
 const selected=spans.filter(s=>s.pid===q.pid&&s.tid===q.tid).map(s=>({...s,start:Math.max(s.start,q.fromUs),end:Math.min(s.end,q.toUs)})).filter(s=>s.end>s.start)
 const cost:Record<string,number>={};let largest=0
 for(const s of selected){cost[s.kind]=(cost[s.kind]??0)+s.end-s.start;if(s.kind==='RunTask')largest=Math.max(largest,s.end-s.start)}
 const ordered=selected.slice().sort((a,b)=>a.start-b.start);let union=0,last=-1
 for(const s of ordered){union+=Math.max(0,s.end-Math.max(last,s.start));last=Math.max(last,s.end)}
 return {matchedSpans:selected.length,observedInstrumentedWallUnionUs:selected.length?union:null,largestClippedRunTaskUs:largest||null,cost}
}
function check(v:any,o:ReturnType<typeof oracle>){const w=v.window;assert.equal(w.matchedSpans,o.matchedSpans);assert.equal(w.observedInstrumentedWallUnionUs,o.observedInstrumentedWallUnionUs);assert.equal(w.largestClippedRunTaskUs,o.largestClippedRunTaskUs);assert.deepEqual(Object.fromEntries(w.inclusiveUsMayOverlap.map((x:any)=>[x.kind,x.us])),o.cost)}
const emit=(path:string,target:number)=>{
 const h=createHash('sha256'),fd=openSync(path,'wx');let bytes=0,groups=0
 const put=(s:string)=>{const b=Buffer.from(s);for(let i=0;i<b.length;){const n=writeSync(fd,b,i,b.length-i);assert.ok(n>0);i+=n}h.update(b);bytes+=b.length}
 try{
  put('{"traceEvents":['+JSON.stringify({pid:7,tid:9,ph:'M',name:'thread_name',args:{name:'CrRendererMain'}})+','+JSON.stringify({pid:7,tid:10,ph:'M',name:'thread_name',args:{name:'DedicatedWorker thread'}}))
  while(bytes<target){let text='';for(let j=0;j<1024;j++,groups++){const t=10*groups
   const event=(tid:number,name:string,ph:string,ts:number,extra='')=>',{"pid":7,"tid":'+tid+',"name":"'+name+'","ph":"'+ph+'","cat":"devtools.timeline","ts":'+ts+extra+'}'
   text+=event(9,'RunTask','X',t,',"dur":6')+event(9,'Layout','B',t+1)+',{"pid":7,"tid":9,"ph":"E","ts":'+(t+4)+'}'+event(9,'Paint','X',t+4,',"dur":2')+event(10,'FunctionCall','X',t,',"dur":8')
  }put(text)}
  put(']}');assert.ok(bytes>=target&&bytes<=512*1048576);return {bytes,groups,sha256:h.digest('hex')}
 }finally{closeSync(fd)}
}
try{
 const adversary=local('edge.trace.json'),events:any[]=[],spans:Span[]=[]
 for(let i=1;i<=512;i++)events.push({pid:7,tid:i,name:'thread_name',ph:'M',args:{name:i===512?'DedicatedWorker thread':'CrRendererMain'}})
 const add=(tid:number,start:number,end:number,kind:string)=>{events.push({pid:7,tid,ts:start,dur:end-start,ph:'X',name:kind,cat:'devtools.timeline'});spans.push({pid:7,tid,start,end,kind})}
 add(9,0,12000,'RunTask')
 // Out of chronological order across block boundaries and tracks.
 for(let i=0;i<1040;i++){const t=20000+((i*197)%1040)*13;add(i%3===0?512:9,t,t+(i%7)+1,i%2?'Layout':'Paint')}
 events.push({pid:7,tid:9,ph:'B',name:'Layout',cat:'devtools.timeline',ts:11000},{pid:7,tid:9,ph:'B',name:'outside',cat:'other',ts:11001},{pid:7,tid:9,ph:'E',ts:11002},{pid:7,tid:9,ph:'E',ts:11003});spans.push({pid:7,tid:9,start:11000,end:11003,kind:'Layout'})
 add(512,2**53-1000,2**53-990,'RunTask');add(9,11004,11004,'Paint')
 writeFileSync(adversary,JSON.stringify({traceEvents:events}),{flag:'wx'})
 const qs=[mk(7,9,10995,11010),mk(7,9,19999,24500),mk(7,512,20000,33000),mk(7,512,2**53-1002,2**53-980),mk(99,1,1,2)]
 const expected=qs.map(q=>direct(adversary,q))
 const edge=await session(adversary,16,async s=>{
  assert.equal(s.ready.threadCount,512);assert.equal(s.ready.threadsTruncated,true)
  const rows=[]
  for(const [i,q] of qs.entries()){const r=await s.query(q);same(r.data,expected[i].data);check(r.data,oracle(spans,q));rows.push(r.data.window)}
  // Mutate only this synthetic fixture AFTER the successful snapshot opens:
  // a new read sees the replacement, the already-open session stays immutable.
  writeFileSync(adversary,JSON.stringify({traceEvents:[{pid:7,tid:9,ph:'X',name:'RunTask',cat:'devtools.timeline',ts:0,dur:2}]}))
  const fresh=direct(adversary,qs[0]);assert.equal(fresh.data.window.matchedSpans,0)
  const again=await s.query(qs[0]);same(again.data,expected[0].data)
  return {threads:s.ready.threadCount,blocks:s.ready.index.blocks,rows,openedSnapshotSurvivesPathChange:true}
 })
 const incomplete=local('partial.trace.json');writeFileSync(incomplete,JSON.stringify({traceEvents:[{pid:7,tid:9,ph:'X',name:'RunTask',cat:'devtools.timeline',ts:0,dur:3},{pid:7,tid:9,ph:'B',name:'Layout',cat:'devtools.timeline',ts:5}]}),{flag:'wx'})
 const q=mk(7,9,0,8),partial=await session(incomplete,16,async s=>{const r=await s.query(q);assert.equal(s.ready.status,'partial');same(r.data,direct(incomplete,q).data);assert.equal(r.data.status,'partial');assert.equal(r.data.unusableOrUnpaired,1);return r.data.window})
 const protocolArgs=['trace-workbench',adversary,'--memory-mib','16'],badInputs=['{"pid":7,"tid":9,"fromUs":0,"toUs":8,"path":"FAKE_SECRET"}\n',JSON.stringify({...q,toUs:0})+'\n',' '.repeat(1025)+'\n',JSON.stringify(q),'{"pid":7,"pid":8,"tid":9,"fromUs":0,"toUs":8}\n']
 for(const input of badInputs){const r=cli(protocolArgs,input);assert.equal(r.lines.length,2);assert.equal(r.lines[0].state,'ready');assert.equal(r.data.error.code,'INVALID_INPUT');assert.ok(!JSON.stringify(r).includes('FAKE_SECRET'))}
 const limit=cli(protocolArgs,Array.from({length:65},()=>JSON.stringify(q)).join('\n')+'\n');assert.equal(limit.lines.length,66);assert.equal(limit.data.queries,64);assert.equal(limit.data.reason,'query-limit');assert.equal(limit.code,0)
 const invalidBudget=cli(['trace-workbench',adversary,'--memory-mib','129'],'');assert.equal(invalidBudget.lines.length,1);assert.equal(invalidBudget.data.error.code,'INVALID_INPUT')
 const badFile=local('bad.trace.json');writeFileSync(badFile,'{"traceEvents":[{"pid":7,"tid":9,"ph":"X","name":"RunTask","cat":"devtools.timeline","ts":0,"dur":1}]}{}',{flag:'wx'})
 const bad=cli(['trace-workbench',badFile,'--memory-mib','16'],'');assert.equal(bad.lines.length,1);assert.equal(bad.data.status,'error')
 report.push({edge,partial,protocol:{rejects:badInputs.length+2,limit:64}})
 // Explicit own prior Chrome lab recording; never ask for arbitrary local paths.
 const chromeFiles=readdirSync(out).filter(s=>/^m4-slow-\d{13}\.trace\.json$/.test(s)).sort().reverse()
 assert.ok(chromeFiles.length)
 const chrome=join(out,chromeFiles[0])
 const actual=await session(chrome,16,async s=>{
  // Discover the markers on the first ready frame, then choose a narrower inquiry from it.
  const from=s.ready.optInMarks.find((m:any)=>m.name==='tg.busy.start'),to=s.ready.optInMarks.find((m:any)=>m.name==='tg.busy.end')
  assert.ok(from&&to&&from.pid===to.pid&&from.tid===to.tid&&to.us>from.us)
  const q=mk(from.pid,from.tid,from.us,to.us),whole=await s.query(q)
  const mid=Math.floor((whole.data.window.fromUs+whole.data.window.toUs)/2),real=[q,mk(q.pid,q.tid,q.fromUs,mid),mk(q.pid,q.tid,mid,q.toUs)]
  const results=[whole,await s.query(real[1]),await s.query(real[2])]
  for(const [i,x] of results.entries()){same(x.data,direct(chrome,real[i]).data);assert.ok(x.data.window.matchedSpans>0)}
  return {fileBytes:s.ready.fileBytes,index:s.ready.index,windows:results.map(x=>x.data.window),discoveryAndFollowupUsingOneOpen:true}
 })
 report.push({actualChrome:actual,rawSHA256:createHash('sha256').update(readFileSync(chrome)).digest('hex')})
 // Same thin public SDK, optionally loaded from an offline installed tarball.
 const config={executable:bin,sha256:sha,trace:chrome,memoryMiB:16,maxQueries:2}
 const error=(code:string)=>(e:any)=>e instanceof EvidenceError&&e.code===code
 await assert.rejects(openTimelineWorkbench({...config,sha256:'0'.repeat(64)}),error('BINARY_MISMATCH'))
 await assert.rejects(openTimelineWorkbench({...config,trace:'relative.trace.json'}),error('INVALID_CONFIG'))
 const reader=await openTimelineWorkbench(config)
 try{
  assert.ok(Object.isFrozen(reader.summary)&&Object.isFrozen(reader.summary.index));assert.equal(reader.summary.index.maxQueries,2)
  const start=reader.summary.optInMarks.find((m:any)=>m.name==='tg.busy.start'),end=reader.summary.optInMarks.find((m:any)=>m.name==='tg.busy.end')
  assert.ok(start&&end)
  const q=mk(start.pid,start.tid,start.us,end.us)
  await assert.rejects(reader.query({...q,path:'FAKE_SECRET'}),error('INVALID_INPUT'))
  const first=reader.query(q);await assert.rejects(reader.query(q),error('CONTROL_BUSY'));await assert.rejects(reader.close(),error('CONTROL_BUSY'))
  const x=await first;assert.deepEqual(x.window,direct(chrome,q).data.window)
  const narrow=mk(q.pid,q.tid,q.fromUs,Math.floor((q.fromUs+q.toUs)/2)),y=await reader.query(narrow);assert.deepEqual(y.window,direct(chrome,narrow).data.window)
  assert.ok(Object.isFrozen(y.window));await assert.rejects(reader.query(q),error('TIMELINE_QUERY_LIMIT'))
  const closed=await reader.close();assert.equal(await reader.close(),closed);assert.equal(closed.queries,2);await assert.rejects(reader.query(q),error('TIMELINE_CLOSED'))
  report.push({sdk:{realChrome:true,summary:reader.summary.index,results:[x.window,y.window],closed,foreignPathAndParallelDenied:true,binaryMismatchDenied:true}})
 }finally{await reader.close()}
 const all=await openTimelineWorkbench({...config,trace:adversary,maxQueries:64})
 try{const q=mk(7,9,0,8);for(let n=1;n<=64;n++)assert.equal((await all.query(q)).workbench.sequence,n);assert.equal((await all.close()).reason,'query-limit')}finally{await all.close()}
 const incompleteReader=await openTimelineWorkbench({...config,trace:incomplete})
 try{const x=await incompleteReader.query(mk(7,9,0,8));assert.equal(x.status,'partial');assert.equal((await incompleteReader.close()).status,'partial')}finally{await incompleteReader.close()}
 if(process.env.TRACEGLINT_M25_SCALE==='1')for(const size of [100_000_000,500_000_000]){
  const path=local('scale-'+size+'.trace.json'),truth=emit(path,size),last=truth.groups*10,middle=Math.floor(truth.groups/2)*10
  const questions=[mk(7,9,0,10000),mk(7,10,middle,middle+10000),mk(7,9,last-10000,last)]
  const validate=(v:any,i:number)=>{assert.equal(v.status,'ok');assert.equal(v.recordCount,2+truth.groups*5);const w=v.window;assert.equal(w.role,i===1?'dedicated-worker':'renderer-main');assert.equal(w.matchedSpans,i===1?1000:3000);assert.equal(w.observedInstrumentedWallUnionUs,i===1?8000:6000);assert.deepEqual(Object.fromEntries(w.inclusiveUsMayOverlap.map((r:any)=>[r.kind,r.us])),i===1?{FunctionCall:8000}:{RunTask:6000,Paint:2000,Layout:3000})}
  let repeated:any[]=[],indexed:any
  const baseline=()=>questions.map((q,i)=>{const r=direct(path,q);validate(r.data,i);return r})
  const reuse=()=>session(path,128,async s=>{
   const memOpen=await s.memory(),rows=[]
   assert.equal(s.ready.index.spans,4*truth.groups);assert.equal(s.ready.fileBytes,truth.bytes)
   for(const [i,q] of questions.entries()){const r=await s.query(q);validate(r.data,i);assert.ok(r.data.workbench.candidateSpans<s.ready.index.spans/10);rows.push(r)}
   return {openMs:s.openMs,memOpen,memAfter:await s.memory(),index:s.ready.index,rows}
  })
  if(size===100_000_000){repeated=baseline();indexed=await reuse()}else{indexed=await reuse();repeated=baseline()}
  for(const [i,r] of indexed.rows.entries())same(r.data,repeated[i].data)
  if(size===500_000_000){const denied=cli(['trace-workbench',path,'--memory-mib','16'],'');assert.equal(denied.lines.length,1);assert.equal(denied.data.error.code,'ARTIFACT_LIMIT')}
  const totals={directMs:repeated.reduce((n,r)=>n+r.ms,0),indexedMs:indexed.openMs+indexed.rows.reduce((n:number,r:any)=>n+r.ms,0)}
  report.push({scale:size,truth,order:size===100_000_000?'direct then indexed':'indexed then direct',totals,indexed:{...indexed,rows:indexed.rows.map((r:any)=>({ms:r.ms,statistics:r.data.workbench,window:r.data.window}))},directMs:repeated.map(r=>r.ms),budgetRefusal:size===500_000_000})
  console.log('scale',size,JSON.stringify({bytes:truth.bytes,totals,index:indexed.index,peakWS:indexed.memAfter.PeakWorkingSet64,privateBytes:indexed.memAfter.PrivateMemorySize64,queryMs:indexed.rows.map((r:any)=>r.ms)}))
  // Delete this explicitly generated input promptly after its measured trial.
  assert.equal(dirname(realpathSync.native(path)),realpathSync.native(dir));unlinkSync(path)
 }
 const receipt='output/m25-timeline-workbench-'+Date.now()+'.json';writeFileSync(receipt,JSON.stringify({utc:new Date().toISOString(),nativeSHA256:sha,report,syntheticScale:process.env.TRACEGLINT_M25_SCALE==='1',method:'Actual same-file CLI comparison; one trial per size, OS cache uncontrolled, includes process startup and ready, per-query timing excludes OS memory sample; no CPU/heap or DevTools performance claim.'},null,2)+'\n',{flag:'wx'});console.log(receipt)
}finally{for(const file of files){const s=lstatSync(file,{throwIfNoEntry:false});if(s){assert.ok(s.isFile()&&!s.isSymbolicLink()&&dirname(realpathSync.native(file))===realpathSync.native(dir));unlinkSync(file)}}rmdirSync(dir)}
