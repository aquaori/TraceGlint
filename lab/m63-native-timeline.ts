// Native offline timeline protocol, real official client in both versions.
// Standard synthetic Chrome-format data; no browser, personal trace or paid API.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {createRequire} from 'node:module'
import {readFileSync,writeFileSync,openSync,writeSync,closeSync,mkdtempSync,realpathSync,lstatSync,readdirSync,rmSync,renameSync,unlinkSync} from 'node:fs'
import {join,dirname,basename,resolve} from 'node:path'
import {spawnSync} from 'node:child_process'
import {setTimeout as delay} from 'node:timers/promises'
import {bin} from './client.ts'
const prefix=resolve(process.env.TRACEGLINT_MCP_PREFIX??'output/m6-official-mcp-oracle'),req=createRequire(join(prefix,'package.json')),{Client}=req('@modelcontextprotocol/client'),{StdioClientTransport}=req('@modelcontextprotocol/client/stdio')
const root=realpathSync.native('output'),dir=mkdtempSync(join(root,'m63-timeline-')),file=join(dir,'recording.trace.json'),backup=join(dir,'original.trace.json'),sha=(b:Buffer)=>createHash('sha256').update(b).digest('hex'),nativeSHA=sha(readFileSync(bin))
const canary='FAKE_SECRET_TRACE_DATA',sessionCanary='INVALID_SESSION_CANARY_MUST_NOT_BE_READ'
type Q={pid:number;tid:number;fromUs:number;toUs:number}
type Span={pid:number;tid:number;start:number;end:number;kind:string}
const pid=133,main=7,worker=8,decoy=633,groups=100000
function spans(group:number):Span[]{const t=group*1000;return [
 {pid,tid:main,start:t,end:t+400+(group%7)*17,kind:'RunTask'},
 {pid,tid:main,start:t+40,end:t+100+(group%5)*9,kind:'Layout'},
 {pid,tid:main,start:t+700,end:t+825+(group%11)*13,kind:'Paint'},
 {pid,tid:worker,start:t+90,end:t+401+(group%13)*15,kind:'FunctionCall'},
 {pid:decoy,tid:main,start:t,end:t+950,kind:'RunTask'}
]}
const fsStats=(()=>{const fd=openSync(file,'wx'),hash=createHash('sha256');let bytes=0,records=0
 const put=(s:string)=>{const b=Buffer.from(s);for(let p=0;p<b.length;){const n=writeSync(fd,b,p,b.length-p);assert.ok(n>0);p+=n}hash.update(b);bytes+=b.length}
 const event=(e:object)=>{put((records++?',':'')+JSON.stringify(e))}
 try{put('{"traceEvents":[')
  event({pid,tid:main,ph:'M',name:'thread_name',args:{name:'CrRendererMain'}})
  event({pid,tid:worker,ph:'M',name:'thread_name',args:{name:'DedicatedWorker thread'}})
  for(let i=0;i<27;i++)event({pid:pid+1,tid:i+1,ph:'M',name:'thread_name',args:{name:'Compositor'}})
  for(let i=0;i<groups;i++)for(const s of spans(i))event({pid:s.pid,tid:s.tid,ph:'X',cat:'devtools.timeline',name:s.kind,ts:s.start,dur:s.end-s.start,args:i===0?{irrelevant:canary}:undefined})
  for(let i=0;i<40;i++)event({pid,tid:main,ph:'R',cat:'blink.user_timing',name:'tg.action'+Math.floor(i/2)+(i%2?'.end':'.start'),ts:1000+i*500})
  event({pid,tid:main,ph:'R',cat:'blink.user_timing',name:canary,ts:800})
  put(']}')
 }finally{closeSync(fd)}
 return {bytes,records,sha256:hash.digest('hex')}
})()
function oracle(q:Q){const rows:Span[]=[];for(let i=Math.max(0,Math.floor(q.fromUs/1000)-1);i<Math.min(groups,Math.ceil(q.toUs/1000));i++)for(const s of spans(i)){if(s.pid===q.pid&&s.tid===q.tid&&s.start<q.toUs&&s.end>q.fromUs)rows.push({...s,start:Math.max(s.start,q.fromUs),end:Math.min(s.end,q.toUs)})}
 rows.sort((a,b)=>a.start-b.start);let to=-1,union=0,largest=0;const cost:Record<string,number>={};for(const s of rows){union+=Math.max(0,s.end-Math.max(to,s.start));to=Math.max(to,s.end);cost[s.kind]=(cost[s.kind]??0)+s.end-s.start;if(s.kind==='RunTask')largest=Math.max(largest,s.end-s.start)}
 return {matchedSpans:rows.length,observedInstrumentedWallUnionUs:rows.length?union:null,largestClippedRunTaskUs:largest||null,cost}}
const questions:Q[]=[
 {pid,tid:main,fromUs:1234,toUs:55231},
 {pid,tid:main,fromUs:20_001_005,toUs:20_031_707},
 {pid,tid:worker,fromUs:8111,toUs:55001},
 {pid,tid:main,fromUs:100_001_000,toUs:100_002_000}
]
const grant=(maxQueries=4)=>({schema:'traceglint.mcp.timeline.v1',executable:realpathSync.native(bin),sha256:nativeSHA,trace:{path:realpathSync.native(file),sha256:fsStats.sha256,bytes:fsStats.bytes},memoryMiB:32,maxQueries})
let fileNo=0
const save=(input:unknown)=>{const p=join(dir,'grant-'+(++fileNo)+'.json');writeFileSync(p,JSON.stringify(input),{flag:'wx'});return p}
const safe=(v:unknown)=>{const t=JSON.stringify(v);for(const marker of [dir,file,backup,canary,sessionCanary])assert.ok(!t.includes(marker),'Private artifact path or contents leaked')}
function good(v:any){safe(v);assert.notEqual(v.isError,true,JSON.stringify(v));assert.deepEqual(JSON.parse(v.content[0].text),v.structuredContent);assert.ok(Buffer.byteLength(JSON.stringify(v))<8192);return v.structuredContent}
function refused(v:any,code:string){safe(v);assert.equal(v.isError,true);assert.equal(JSON.parse(v.content[0].text).code,code)}
function deny(input:unknown,code:string){const p=save(input),r=spawnSync(bin,['mcp','--timeline-manifest',p],{env:{...process.env,TRACEGLINT_SESSION:sessionCanary},encoding:'utf8',input:'',windowsHide:true,timeout:15000});assert.ifError(r.error);assert.equal(r.status,2,r.stderr);assert.equal(r.stdout,'');assert.equal(r.stderr.trim(),'TraceGlint: '+code);safe(r.stderr);return code}
function memory(id:number){if(process.platform!=='win32')return null;const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command','Get-Process -Id '+id+' | Select-Object Id,WorkingSet64,PeakWorkingSet64,PrivateMemorySize64 | ConvertTo-Json -Compress'],{encoding:'utf8',timeout:5000,windowsHide:true});assert.equal(r.status,0,r.stderr);const m=JSON.parse(r.stdout);assert.equal(m.Id,id);return {ws:m.WorkingSet64,peakWS:m.PeakWorkingSet64,private:m.PrivateMemorySize64}}
function alive(id:number){try{process.kill(id,0);return true}catch(e:any){if(e.code==='ESRCH')return false;throw e}}
async function gone(id:number){for(let n=0;n<60&&alive(id);n++)await delay(50);assert.equal(alive(id),false)}
const reports:any[]=[]
try{
 assert.ok(fsStats.bytes>32*1048576&&fsStats.bytes<64*1048576)
 const orig=grant(),bad={...orig,trace:{...orig.trace,sha256:'0'.repeat(64)}}
 const negative=[deny(bad,'ARTIFACT_MISMATCH'),deny({...orig,trace:{...orig.trace,bytes:orig.trace.bytes-1}},'ARTIFACT_MISMATCH'),deny({...orig,trace:{...orig.trace,path:'recording.trace.json'}},'INVALID_CONFIGURATION'),deny({...orig,trace:{...orig.trace,path:dir+(process.platform==='win32'?'\\':'/')+'..'+(process.platform==='win32'?'\\':'/')+basename(dir)+(process.platform==='win32'?'\\':'/')+'recording.trace.json'}},'INVALID_CONFIGURATION'),deny({...orig,maxQueries:65},'INVALID_CONFIGURATION'),deny({...orig,memoryMiB:129},'INVALID_CONFIGURATION'),deny({...orig,extra:true},'INVALID_CONFIGURATION'),deny({...orig,sha256:'0'.repeat(64)},'BINARY_MISMATCH')]
 const malformed=join(dir,'malformed.json'),raw=Buffer.from('{"traceEvents":[}')
 writeFileSync(malformed,raw);negative.push(deny({...orig,trace:{path:malformed,sha256:sha(raw),bytes:raw.length}},'ARTIFACT_FORMAT'))
 for(const protocol of ['2025-11-25','2026-07-28']){
  const max=protocol==='2025-11-25'?4:5,target=save(grant(max)),client=new Client({name:'timeline-official-oracle',version:'0.1'},{versionNegotiation:{mode:protocol==='2025-11-25'?'legacy':{pin:protocol}}})
  const transport=new StdioClientTransport({command:bin,args:['mcp','--timeline-manifest',target],env:{TRACEGLINT_SESSION:sessionCanary},stderr:'pipe'})
  const before=performance.now();let id=0,renamed=false
  try{
   await client.connect(transport);const connectMs=performance.now()-before;id=transport.pid;assert.ok(Number.isSafeInteger(id)&&id>0)
   assert.equal(client.getNegotiatedProtocolVersion(),protocol)
   const tools=(await client.listTools()).tools;safe(tools)
   assert.deepEqual(tools.map((t:any)=>t.name),['traceglint_trace_catalog','traceglint_trace_window'])
   assert.ok(tools.every((t:any)=>t.annotations.readOnlyHint&&t.inputSchema.additionalProperties===false));assert.equal(tools[1].annotations.idempotentHint,false)
   const call=(name:string,args:object={})=>client.callTool({name:'traceglint_'+name,arguments:args})
   const first=good(await call('trace_catalog'))
   assert.equal(first.fileBytes,fsStats.bytes);assert.equal(first.recordCount,fsStats.records);assert.equal(first.verifiedRawSha256,fsStats.sha256);assert.equal(first.digestSource,'same-parse-stream')
   assert.equal(first.index.sourceReads,1);assert.equal(first.index.immutableSnapshot,true);assert.equal(first.index.maxQueries,max);assert.ok(first.index.payloadBytes<=32*1048576)
   assert.equal(first.threadCount,30);assert.equal(first.optInMarkCount,40);assert.equal(first.threadsTruncated,true);assert.equal(first.marksTruncated,true);assert.equal(first.remainingQueries,max)
   const threads=[...first.threads],marks=[...first.optInMarks]
   let nt=first.nextThreads,nm=first.nextMarks
   while(nt!==null||nm!==null){const c=good(await call('trace_catalog',{threadOffset:nt??24,markOffset:nm??32}));threads.push(...c.threads);marks.push(...c.optInMarks);nt=c.nextThreads;nm=c.nextMarks}
   assert.equal(threads.length,24);assert.equal(marks.length,32);assert.equal(new Set(threads.map(t=>t.pid+':'+t.tid)).size,24);assert.equal(new Set(marks.map(t=>t.name)).size,32)
   refused(await call('trace_catalog',{markOffset:33}),'INVALID_INPUT')
   refused(await call('trace_window',{...questions[0],path:malformed}),'INVALID_INPUT')
   refused(await call('trace_window',{...questions[0],toUs:questions[0].fromUs}),'INVALID_INPUT')
   const memReady=memory(id)
   // Replace the path with different same-size bytes AFTER the immutable
   // index is admitted. Subsequent queries must still describe original bytes.
   renameSync(file,backup);renamed=true
   const changed=readFileSync(backup);const pos=changed.indexOf(Buffer.from('"dur":400'));assert.ok(pos>0);changed[pos+'"dur":'.length]=0x35
   assert.notEqual(sha(changed),fsStats.sha256);writeFileSync(file,changed,{flag:'wx'});assert.equal(changed.length,fsStats.bytes)
   const rows=[]
   for(const [i,q]of questions.entries()){
    const expected=oracle(q),t=performance.now(),r=good(await call('trace_window',q)),ms=performance.now()-t,w=r.window
    assert.equal(r.verifiedRawSha256,fsStats.sha256);assert.equal(r.workbench.sequence,i+1);assert.equal(r.workbench.sourceReads,1);assert.equal(r.remainingQueries,max-i-1)
    assert.equal(w.matchedSpans,expected.matchedSpans);assert.equal(w.observedInstrumentedWallUnionUs,expected.observedInstrumentedWallUnionUs);assert.equal(w.largestClippedRunTaskUs,expected.largestClippedRunTaskUs)
    assert.deepEqual(Object.fromEntries(w.inclusiveUsMayOverlap.map((c:any)=>[c.kind,c.us])),expected.cost)
    assert.equal(r.status,i===3?'partial':'ok');assert.equal(r.state,i+1===max?'closed':'ready')
    rows.push({q,ms,status:r.status,window:w,workbench:r.workbench,remaining:r.remainingQueries})
   }
   const after=good(await call('trace_catalog'));assert.equal(after.remainingQueries,max-4)
   if(max===4){assert.equal(after.state,'closed');refused(await call('trace_window',questions[0]),'WORKBENCH_CLOSED')}
   else assert.equal(after.state,'ready')
   const memAfter=memory(id)
   const changedStartup=deny(orig,'ARTIFACT_MISMATCH')
   reports.push({protocol,connectMs,toolDefinitions:tools.map((t:any)=>t.name),toolDefinitionBytes:Buffer.byteLength(JSON.stringify(tools)),catalogThreads:threads.length,catalogMarks:marks.length,rows,memReady,memAfter,changedStartup,queryBudgetClosed:max===4,clientPidExited:false})
  }finally{
   await client.close()
   if(id)await gone(id)
   if(renamed){unlinkSync(file);renameSync(backup,file)}
  }
  reports.at(-1).clientPidExited=true
 }
 // The actual stdio server handles clean EOF while workbench still exists.
 const last=save(grant(4)),eof=spawnSync(bin,['mcp','--timeline-manifest',last],{env:{...process.env,TRACEGLINT_SESSION:sessionCanary},encoding:'utf8',input:'',timeout:15000,windowsHide:true})
 assert.ifError(eof.error);assert.equal(eof.status,0);assert.equal(eof.stdout,'');assert.equal(eof.stderr,'')
 assert.equal(sha(readFileSync(file)),fsStats.sha256)
 const receipt='output/m63-native-timeline-'+Date.now()+'.json'
 writeFileSync(receipt,JSON.stringify({schema:'traceglint.m63-native-timeline.v1',nativeSHA,trace:fsStats,negative,actualOfficialClient:reports,cleanRawEOF:true,scope:'Standard synthetic trace, real native stdio official MCP clients. Local transfer timing includes client. Not a competitive or model-token benchmark.'},null,2)+'\n',{flag:'wx'})
 console.log(JSON.stringify({receipt,trace:fsStats,protocols:reports.map(r=>({protocol:r.protocol,connectMs:r.connectMs,queries:r.rows.length,memReady:r.memReady,memAfter:r.memAfter,clientPidExited:r.clientPidExited})),negative,cleanRawEOF:true}))
}finally{
 const actual=realpathSync.native(dir);assert.equal(dirname(actual),root);assert.ok(basename(actual).startsWith('m63-timeline-'))
 const walk=(p:string)=>{for(const n of readdirSync(p)){const q=join(p,n),f=lstatSync(q);assert.ok(!f.isSymbolicLink());if(f.isDirectory())walk(q)}};walk(actual);rmSync(actual,{recursive:true,force:false})
}
