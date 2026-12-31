// Real official MCP client -> installed optional adapter -> authenticated Rust daemon.
// No mock tool responses; only the local application/server is a disposable fixture.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {createRequire} from 'node:module'
import {readFileSync,writeFileSync,mkdtempSync,unlinkSync,rmdirSync,realpathSync,lstatSync} from 'node:fs'
import {join,resolve,dirname} from 'node:path'
import {execFile,spawnSync} from 'node:child_process'
import {promisify} from 'node:util'
import {setTimeout as delay} from 'node:timers/promises'
import {bin,cli} from './client.ts'
import {fixture,target} from './browser.ts'
import {oracle} from './m3-oracle.ts'
const prefix=resolve(process.env.TRACEGLINT_MCP_PREFIX??'output/m6-official-mcp-oracle'),req=createRequire(join(prefix,'package.json'))
const {Client}=req('@modelcontextprotocol/client'),{StdioClientTransport}=req('@modelcontextprotocol/client/stdio')
const server=join(prefix,'node_modules','traceglint-evidence-mcp','server.mjs'),sha=createHash('sha256').update(readFileSync(bin)).digest('hex')
const dir=mkdtempSync(join(realpathSync.native('output'),'m11-session-')),manifest=join(dir,'grant.json'),shape=join(dir,'shape.json')
writeFileSync(shape,JSON.stringify({fields:{code:'number',message:{text:48},longText:{text:128},data:{fields:{retry:'boolean'}}}}),{flag:'wx'})
let hits=0
const lab=await fixture((q,r)=>{if(q.url==='/dispatch'){hits++;r.writeHead(403,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify({code:57,message:'cargo blocked',longText:'bounded diagnostic note '.repeat(5).trim(),data:{retry:false},secret:'NEVER_RETURN_PRIVATE'}));return}
 r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><button>Dispatch</button><output>idle</output><script>document.querySelector("button").onclick=async()=>{const r=await fetch("/dispatch",{method:"POST"});document.querySelector("output").textContent=(await r.json()).message}</script>')})
const ref=(from:string,field:string)=>({from,row:0,field}),get=(name:string,path:string,fields:string[])=>({name,query:{source:'diagnostics.projected',steps:[{where:['valuePath','==',path]},{select:fields},{take:1}]}})
const recipe={allowProjectedValues:true,let:[get('code','$.code',['numberValue','eventSeq']),{name:'http',query:{source:'network.requests',steps:[{where:['seq','==',ref('code','eventSeq')]},{select:['status','method']},{take:1}]}},get('message','$.message',['textValue']),get('retry','$.data.retry',['booleanValue'])],return:{http:ref('http','status'),method:ref('http','method'),businessCode:ref('code','numberValue'),message:ref('message','textValue'),retry:ref('retry','booleanValue')},assert:[{name:'expectedDenial',left:ref('http','status'),op:'==',right:{literal:403}}]}
const large={allowProjectedValues:true,let:[get('long','$.longText',['textValue'])],return:Object.fromEntries(Array.from({length:7},(_,i)=>['group'+i,Array.from({length:8},()=>ref('long','textValue'))]))}
const check={let:[{name:'n',query:{source:'network.requests',steps:['count']}}],return:{count:ref('n','count')},assert:[{name:'observedAction',left:ref('n','count'),op:'==',right:{literal:1}}]}
let session='',daemonPid=0
const seen:any[]=[]
const measure=async(pids:number[])=>{
 if(process.platform!=='win32')return null
 assert.ok(pids.every(p=>Number.isSafeInteger(p)&&p>0))
 const sql='@(Get-Process -Id '+pids.join(',')+' -ErrorAction Stop | Select-Object Id,WorkingSet64,PrivateMemorySize64,PeakWorkingSet64,CPU)|ConvertTo-Json -Compress'
 return JSON.parse((await promisify(execFile)('powershell.exe',['-NoProfile','-NonInteractive','-Command',sql],{windowsHide:true,timeout:5000})).stdout)
}
try{
 const attached=cli('',['attach','--port',String(lab.port)]).result;session=attached.session;daemonPid=attached.pid
 const call=async(args:string[],codes:number[]=[0])=>{let code=0,raw='';try{raw=(await promisify(execFile)(bin,args,{encoding:'utf8',timeout:10000,windowsHide:true,env:{...process.env,TRACEGLINT_SESSION:session}})).stdout}catch(e:any){code=e.code;raw=e.stdout??''}assert.ok(codes.includes(code),args[0]+' exit '+code+' '+raw.slice(0,120));assert.doesNotMatch(raw,/NEVER_RETURN_PRIVATE/);return JSON.parse(raw)}
 await call(['bind',(await target(lab.page)).targetId])
 const browser=await lab.browser.newBrowserCDPSession(),lease=await call(['sandbox-open',lab.origin+'/','60']),owned=await oracle(browser,lease.target)
 let id1:number
 try{
  id1=(await call(['response-project',lease.lease,'15','/dispatch',shape])).run
  await owned.run('document.querySelector("button").click();0')
  for(let i=0;i<40;i++){const run=(await call(['status'])).runs.find((r:any)=>r.run===id1);if(await owned.run('document.querySelector("output").textContent')==='cargo blocked'&&run?.coverage?.pending===0&&run.coverage.requests===1)break;await delay(25)}
  assert.equal(await owned.run('document.querySelector("output").textContent'),'cargo blocked');assert.equal(hits,1);await call(['stop',String(id1)])
 }finally{try{await owned.close();await call(['sandbox',lease.lease,'close'])}finally{await browser.detach()}}
 const id2=(await call(['start','15'])).run;await call(['cancel',String(id2)],[5])
 const id3=(await call(['start','15'])).run;await call(['stop',String(id3)])
 const config={schema:'traceglint.mcp.sealed-session.v1',executable:bin,sha256:sha,runs:[{id:id1,programs:['InspectDenial','LargeProjection'],metadataQuery:true},{id:id2,programs:['CheckActivity']}],programs:{InspectDenial:recipe,CheckActivity:check,LargeProjection:large},allowProjectedValues:true}
 const env={TRACEGLINT_SESSION:session,CI:'1'}
 const callStartup=(cfg:any,token=session)=>{
  writeFileSync(manifest,JSON.stringify(cfg))
  return spawnSync(process.execPath,[server,'--session-manifest',manifest],{input:'',encoding:'utf8',timeout:10000,windowsHide:true,env:{TRACEGLINT_SESSION:token,CI:'1'}})
 }
 // Strict host configuration and a genuinely active run are refused before tools are exposed.
 const active=(await call(['start','15'])).run
 try{
  for(const cfg of [{...config,allowProjectedValues:false},{...config,sha256:'0'.repeat(64)},{...config,runs:[{id:active,programs:['CheckActivity']}],programs:{CheckActivity:check},allowProjectedValues:false},{...config,runs:[{id:id1,programs:['Another']}]}]){
   const x=callStartup(cfg);assert.equal(x.status,2);assert.equal(x.stdout,'');assert.ok(!x.stderr.includes(session)&&!x.stderr.includes(manifest))
  }
   const wrong=callStartup(config,session.split('.')[0]+'.00000000-0000-4000-8000-000000000000');assert.equal(wrong.status,2);assert.equal(wrong.stdout,'');assert.ok(!wrong.stderr.includes(session))
 }finally{await call(['cancel',String(active)],[5])}
 assert.notEqual(id1,id3)
 for(const [version,mode]of [['2025-11-25','legacy'],['2026-07-28',{pin:'2026-07-28'}]]as const){
  writeFileSync(manifest,JSON.stringify(config));const client=new Client({name:'traceglint-session-reader-oracle',version:'0.1.0'},{versionNegotiation:{mode}}),transport=new StdioClientTransport({command:process.execPath,args:[server,'--session-manifest',manifest],env,stderr:'pipe'})
  let diagnostics='';transport.stderr?.on('data',(b:Buffer)=>{diagnostics=(diagnostics+b.toString('utf8')).slice(-600)})
  try{
   const started=performance.now();try{await client.connect(transport)}catch(e){const code=/TraceGlint: ([A-Z_]+)\./.exec(diagnostics)?.[1];throw Error('MCP startup '+(code??'no controlled error code')+' '+(e as Error).name)}const setupMs=performance.now()-started;assert.equal(client.getNegotiatedProtocolVersion(),version)
   const listed=await client.listTools(),tools=listed.tools.map((t:any)=>t.name).sort();assert.deepEqual(tools,['traceglint_query_metadata','traceglint_read_summary','traceglint_run_program'])
   assert.ok(!JSON.stringify(listed).includes(session)&&!JSON.stringify(listed).includes(manifest))
   const samples:any[]=[]
   const ask=async(name:string,args:object,failed=false)=>{const start=performance.now(),r=await client.callTool({name,arguments:args});samples.push({name,ms:performance.now()-start,replyBytes:Buffer.byteLength(JSON.stringify(r))});assert.equal(r.isError===true,failed,JSON.stringify(r).slice(0,160));assert.doesNotMatch(JSON.stringify(r),/NEVER_RETURN_PRIVATE/);assert.ok(!JSON.stringify(r).includes(session)&&!JSON.stringify(r).includes(manifest));return r}
   // Immutable host grant even if its source file is overwritten while the client remains attached.
   writeFileSync(manifest,JSON.stringify({...config,runs:[{id:id3,metadataQuery:true}],programs:{},allowProjectedValues:false}))
   const before=transport.pid?await measure([transport.pid,daemonPid]):null
   const a=await ask('traceglint_read_summary',{ref:'r1'});assert.equal(a.structuredContent.counts.httpErrors,1);assert.doesNotMatch(JSON.stringify(a),/cargo blocked/)
   const one=await ask('traceglint_run_program',{ref:'r1',program:'InspectDenial'});assert.deepEqual(one.structuredContent.result,{http:403,method:'POST',businessCode:57,message:'cargo blocked',retry:false});assert.equal(one.structuredContent.verdict,'pass')
   const oversized=await ask('traceglint_run_program',{ref:'r1',program:'LargeProjection'},true);assert.match(JSON.stringify(oversized),/MCP_OUTPUT_LIMIT/);assert.doesNotMatch(JSON.stringify(oversized),/bounded diagnostic note/)
   const partial=await ask('traceglint_run_program',{ref:'r2',program:'CheckActivity'});assert.equal(partial.structuredContent.verdict,'unknown');assert.equal(partial.structuredContent.status,'partial')
   const grouped=await ask('traceglint_query_metadata',{ref:'r1',source:'network.requests',group:'statusClass'});assert.deepEqual(grouped.structuredContent.buckets,[{bucket:'4xx',count:1}])
   const count=await ask('traceglint_query_metadata',{ref:'r1',source:'network.requests',where:{field:'status',op:'==',value:403}});assert.equal(count.structuredContent.observed,1)
   const rejected=async(name:string,args:object)=>{try{return (await client.callTool({name,arguments:args})).isError===true}catch{return true}}
   assert.ok(await rejected('traceglint_read_summary',{ref:'r3'}))
   assert.ok(await rejected('traceglint_read_summary',{ref:'r1',path:manifest}))
   assert.ok(await rejected('traceglint_run_program',{ref:'r2',program:'InspectDenial'}))
   assert.ok(await rejected('traceglint_run_program',{ref:'r1',program:'InspectDenial',query:recipe}))
   assert.ok(await rejected('traceglint_query_metadata',{ref:'r2',source:'network.requests'}))
   assert.ok(await rejected('traceglint_query_metadata',{ref:'r1',source:'diagnostics.projected'}))
   assert.ok(await rejected('traceglint_query_metadata',{ref:'r1',source:'network.requests',where:{field:'path',op:'==',value:'/dispatch'}}))
   assert.ok(await rejected('traceglint_query_metadata',{ref:'r1',source:'network.requests',group:'statusClass',summarize:'bytes'}))
   assert.ok(await rejected('evaluate',{expression:'1+1'}))
   const after=transport.pid?await measure([transport.pid,daemonPid]):null
   assert.equal(hits,1);assert.equal(await lab.page.locator('output').textContent(),'idle')
   let evicted=false
   if(version==='2026-07-28'){
    for(let i=0;i<4;i++){const run=(await call(['start','12'])).run;await call(['stop',String(run)])}
    const v=await ask('traceglint_read_summary',{ref:'r1'},true);assert.match(JSON.stringify(v),/EVICTED|STALE_REF|NOT_CAPTURED/);evicted=true
   }
   seen.push({version,setupMs,tools,samples,before,after,adapterPid:transport.pid,daemonPid,oldGrantImmutable:true,negativeControls:9,boundedOutputRefused:true,evictionReported:evicted,backendHits:hits,verifiedStructuredResult:one.structuredContent.result,partial:partial.structuredContent.verdict})
  }finally{await client.close()}
 }
 const only=(await call(['start','12'])).run;await call(['stop',String(only)]);writeFileSync(manifest,JSON.stringify({...config,runs:[{id:only}],programs:{},allowProjectedValues:false}));const minimal=new Client({name:'traceglint-minimal-grant',version:'0.1.0'},{versionNegotiation:{mode:'legacy'}}),minimalTransport=new StdioClientTransport({command:process.execPath,args:[server,'--session-manifest',manifest],env,stderr:'pipe'});try{await minimal.connect(minimalTransport);assert.deepEqual((await minimal.listTools()).tools.map((t:any)=>t.name),['traceglint_read_summary']);assert.equal((await minimal.callTool({name:'traceglint_read_summary',arguments:{ref:'r1'}})).structuredContent.counts.requests,0)}finally{await minimal.close()}
 const receipt='output/m11-mcp-live-'+Date.now()+'.json';writeFileSync(receipt,JSON.stringify({utc:new Date().toISOString(),sha256:sha,scope:'official MCP 2.6.0 independent client, installed local adapter, current native executable, disposable real Chromium only',startupRefusals:5,minimalGrantOnlySummary:true,observations:seen},null,2)+'\n',{flag:'wx'});console.log(receipt,seen.map(s=>({version:s.version,tools:s.tools,partial:s.partial,evicted:s.evictionReported,backendHits:s.backendHits})))
}finally{try{if(session)cli(session,['detach'])}finally{await lab.close();for(const f of [shape,manifest]){if(lstatSync(f,{throwIfNoEntry:false})){assert.ok(lstatSync(f).isFile()&&!lstatSync(f).isSymbolicLink()&&dirname(realpathSync.native(f))===realpathSync.native(dir));unlinkSync(f)}}rmdirSync(dir)}}
