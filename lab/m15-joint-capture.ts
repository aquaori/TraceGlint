// One actual application interaction, three independently granted evidence sources.
// The same business key is intentionally shared across source-local event sequences.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {createRequire} from 'node:module'
import {readFileSync,writeFileSync,mkdtempSync,realpathSync,lstatSync,unlinkSync,rmdirSync} from 'node:fs'
import {resolve,join,dirname} from 'node:path'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {setTimeout as delay} from 'node:timers/promises'
import {attach,bin,cli} from './client.ts'
import {fixture,target} from './browser.ts'
import {oracle} from './m3-oracle.ts'
import {openEvidenceReader,parseSealedSummary,type FrozenProgram} from '../sdk/evidence.mjs'
const sha=createHash('sha256').update(readFileSync(bin)).digest('hex'),report:any[]=[]
let mode='match',serial=0
const persisted=new Map<string,number>(),transportTruth:{id:string,revision:number,mode:string}[]=[],serverTruth:{requested:string,stored:string,revision:number}[]=[]
const js=`
window.action=()=>new Promise((resolve,reject)=>{
 const s=new EventSource('/events');
 s.onmessage=async e=>{s.close();try{
  const v=JSON.parse(e.data),r=await fetch('/commit',{method:'POST',body:JSON.stringify(v.op),headers:{'Content-Type':'application/json'}});
  const ack=await r.json();
  const result={op:{id:ack.op.id,revision:ack.op.revision},stored:ack.stored};
  if(window.verbose!==false)console.info('apply: outcome',JSON.stringify(result));else console.info('noise: not selected',JSON.stringify(result));
  document.querySelector('output').textContent=ack.op.id+':'+ack.op.revision;
  resolve(result)
 }catch(e){reject(e)}};
 s.onerror=()=>{s.close();reject(Error('SSE fixture failed'))};
})
document.querySelector('button').onclick=()=>window.action()
`
const lab=await fixture((q,r)=>{
 r.setHeader('Cache-Control','no-store')
 if(q.url==='/events'){
   const op={id:'tile-'+(++serial),revision:serial*2};transportTruth.push({...op,mode});r.writeHead(200,{'Content-Type':'text/event-stream'}).end('data: '+JSON.stringify({op,extraneous:'FAKE_SECRET'})+'\n\n');return
 }
 if(q.url==='/commit'&&q.method==='POST'){
  let body='';q.on('data',b=>body+=b);q.on('end',()=>{
   const request=JSON.parse(body),actual={id:mode==='mismatch'?'wrong-'+request.id:request.id,revision:request.revision}
   persisted.set(actual.id,actual.revision);serverTruth.push({requested:request.id,stored:actual.id,revision:actual.revision})
   r.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({op:actual,stored:true,token:'FAKE_SECRET'}))
  });return
 }
 r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><button>Apply</button><output>idle</output><script>'+js+'</script>')
})
const dir=mkdtempSync(join(realpathSync.native('output'),'m15-config-')),paths:string[]=[]
const file=(n:string,v:any)=>{const p=join(dir,n);writeFileSync(p,JSON.stringify(v),{flag:'wx'});paths.push(p);return p}
const shape={fields:{op:{fields:{id:{text:24},revision:'number'}},stored:'boolean'}}
const grants={http:{route:'/commit',shape},console:{level:'info',prefix:'apply:',maxEvents:1,fields:{arg1:shape},jsonArgs:[1]},stream:{route:'/events',direction:'received',shape:{fields:{op:{fields:{id:{text:24},revision:'number'}}}}}}
const full=file('joint.json',grants),two=file('http-console.json',{http:grants.http,console:grants.console}),one=file('one.json',{http:grants.http}),invalid=file('invalid.json',{...grants,stream:{...grants.stream,direction:'both'}}),criteria=file('criteria.json',[{metric:'httpErrors',op:'eq',value:0}])
const field=(from:string,field:string)=>({from,row:0,field})
const leaf=(name:string,source:string,path:string,valueField='textValue')=>({name,query:{source:'diagnostics.projected',steps:[{where:['sourceName','==',source]},{where:['valuePath','==',path]},{select:[valueField,'eventSeq','sourceName']},{take:1}]}})
const recipe={allowProjectedValues:true,let:[
 leaf('arrival','transport.messages','$.op.id'),
 leaf('http','network.requests','$.op.id'),
 leaf('log','console.events','$.arg1.op.id'),
 leaf('stored','network.requests','$.stored','booleanValue')
],return:{arrival:field('arrival','textValue'),http:field('http','textValue'),log:field('log','textValue'),stored:field('stored','booleanValue'),arrivalSeq:field('arrival','eventSeq'),httpSeq:field('http','eventSeq'),logSeq:field('log','eventSeq')},assert:[
 {name:'httpSameOperation',left:field('http','textValue'),op:'==',right:field('arrival','textValue')},
 {name:'logSameOperation',left:field('log','textValue'),op:'==',right:field('arrival','textValue')},
 {name:'storedClaim',left:field('stored','booleanValue'),op:'==',right:{literal:true}}
]}
let session=''
try{
 session=cli('',['attach','--port',String(lab.port)]).result.session
 const call=async(args:string[],codes:number[]=[0])=>{let code=0,raw='';try{raw=(await promisify(execFile)(bin,args,{encoding:'utf8',timeout:10000,windowsHide:true,env:{...process.env,TRACEGLINT_SESSION:session}})).stdout}catch(e:any){code=e.code;raw=e.stdout??''}assert.ok(codes.includes(code),args[0]+' exit '+code+' '+raw.slice(0,240));assert.doesNotMatch(raw,/FAKE_SECRET/);return JSON.parse(raw)}
 const anchor=(await target(lab.page)).targetId;await call(['bind',anchor])
 const bs=await lab.browser.newBrowserCDPSession(),lease=await call(['sandbox-open',lab.origin+'/','120']),owned=await oracle(bs,lease.target)
 const runJS=async(expression:string)=>{const v=await owned.send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});assert.ok(!v.exceptionDetails);return v.result.value}
 const start=(manifest=full,id=lease.lease,codes=[0])=>call(['project-capture',id,'20',manifest],codes)
 const ids:number[]=[],resultCards:any[]=[]
 try{
  assert.equal((await start(one,lease.lease,[2])).error.code,'INVALID_INPUT')
  assert.equal((await start(invalid,lease.lease,[2])).error.code,'INVALID_INPUT')
  assert.equal((await start(full,anchor,[3])).error.code,'CONTROL_BUSY')
  // A true previous operation before arming the three sources; never retrospectively captured.
  const old=await runJS('window.action()');assert.equal(persisted.get(old.op.id),old.op.revision)
  for(mode of ['match','mismatch','missing']){
   await runJS('window.verbose='+String(mode!=='missing')+';true')
   const n=serverTruth.length,pre=transportTruth.length,armed=await start(),id=String(armed.run);ids.push(armed.run)
   assert.equal(armed.coverage.valueGrantCount,3)
   assert.equal((await call(['query',id,'diagnostics.projected | count'],[2])).error.code,'SEAL_FIRST')
   // The unrelated normal page performs the same endpoint sequence within the capture window.
   const peer=await lab.page.evaluate(()=> (window as any).action())
   const actual=await runJS('window.action()')
   const truth=serverTruth.slice(n),wire=transportTruth.slice(pre)
   assert.equal(truth.length,2);assert.equal(wire.length,2)
   const peerWire=wire[0],selected=wire[1],actualStore=truth[1];assert.equal(actualStore.requested,selected.id);assert.notEqual(peerWire.id,selected.id)
   assert.equal(persisted.get(actualStore.stored),selected.revision);assert.equal(await runJS('document.querySelector("output").textContent'),actualStore.stored+':'+selected.revision)
   assert.equal(actual.op.id,actualStore.stored);assert.equal(peer.op.id,truth[0].stored)
   const stop=await call(['stop',id],[0,5]);assert.equal(stop.coverage.valueGrantCount,3)
   const result=await call(['program',id,JSON.stringify(recipe)],mode==='match'?[0]:mode==='mismatch'?[1]:[5]);resultCards.push(result)
   const wanted=mode==='match'?'pass':mode==='mismatch'?'fail':'unknown'
   assert.equal(result.verdict,wanted)
   assert.equal(result.result.arrival,selected.id);assert.equal(result.result.http,actualStore.stored);assert.equal(result.result.log,mode==='missing'?null:actualStore.stored);assert.equal(result.result.stored,true)
   // Each leaf belongs to one exact event in the source indicated, not a global seq collision.
   for(const [name,source]of [['arrival','transport.messages'],['http','network.requests'],['log','console.events']]){
    const seq=result.result[name+'Seq'];if(name==='log'&&mode==='missing'){assert.equal(seq,null);continue}
    const rows=(await call(['query',id,source+' | where seq == '+seq+' | take 1'],[0,5])).rows
    assert.equal(rows.length,1)
    if(source==='network.requests')assert.equal(rows[0].path,'/commit')
    if(source==='transport.messages')assert.equal(rows[0].transport,'sse')
    if(source==='console.events')assert.equal(rows[0].level,'info')
   }
   assert.notEqual(result.result.arrival,old.op.id)
   const projected=(await call(['query',id,'diagnostics.projected | select sourceName,eventSeq,valuePath,textValue | take 32'],[0,5])).rows
   assert.ok(!projected.some((x:any)=>x.textValue===peer.op.id||x.textValue===old.op.id))
   assert.equal(new Set(projected.map((x:any)=>x.sourceName)).size,mode==='missing'?2:3)
   assert.equal((await call(['program',id,JSON.stringify({...recipe,allowProjectedValues:false})],[3])).error.code,'VALUES_NOT_GRANTED')
   const exp=await call(['export',id],[0,5]);assert.equal(exp.scope.contract,6);assert.equal(exp.scope.responseValueRequested,true);assert.equal(exp.scope.consoleValueRequested,true);assert.equal(exp.scope.streamValueRequested,true);assert.equal(parseSealedSummary(JSON.stringify(exp)).scope.extended?.streamValueRequested,true);assert.doesNotMatch(JSON.stringify(exp),/\/commit|tile-|wrong-/)
   const bundle=await call(['case-bundle',id,criteria],[0,5]);assert.equal(bundle.summary.scope.contract,6)
   if(mode==='match'){
    const malformed=structuredClone(bundle);malformed.summary.scope.streamValueRequested=false
    assert.throws(()=>parseSealedSummary(JSON.stringify(malformed.summary)),(e:any)=>e.code==='INCONSISTENT_EVIDENCE')
    assert.equal(cli('', ['case-replay',file('bad-scope.json',malformed)],2).result.error.code,'INVALID_EVIDENCE')
   }
   const saved=file(mode+'-case.json',bundle);assert.equal(cli('', ['case-replay',saved],mode==='missing'?5:0).result.businessVerdict,'unknown')
   report.push({mode,wireId:selected.id,independentServer:actualStore,independentVisible:actual.op.id,verdict:wanted,result:result.result,sourceCount:new Set(projected.map((x:any)=>x.sourceName)).size})
  }
  // Read one authorized atomic trace from the current SDK and actual packaged MCP, not three captures.
  const granted=await openEvidenceReader({executable:bin,sha256:sha,session,runs:ids,allowProjectedValues:true,programs:{Operation:recipe as FrozenProgram}})
  try{for(const [i,id]of ids.entries()){const v=await granted.runProgram(id,'Operation');assert.deepEqual(v.result,resultCards[i].result);assert.equal(v.verdict,resultCards[i].verdict)}assert.equal((await granted.compare(ids[0],ids[1])).status,'ok');assert.equal((await granted.compare(ids[1],ids[2])).status,'partial');assert.equal((await granted.projectedResponse(ids[0])).observed,true);assert.equal((await granted.projectedConsole(ids[0])).entries.length,1)}finally{granted.close()}
  await assert.rejects(openEvidenceReader({executable:bin,sha256:sha,session,runs:ids,programs:{Operation:recipe as FrozenProgram}}),(e:any)=>e.code==='VALUES_NOT_GRANTED')
  if(process.env.TRACEGLINT_TEST_MCP==='1'){
   const prefix=resolve(process.env.TRACEGLINT_MCP_PREFIX??'output/m6-official-mcp-oracle'),req=createRequire(join(prefix,'package.json')),{Client}=req('@modelcontextprotocol/client'),{StdioClientTransport}=req('@modelcontextprotocol/client/stdio')
   const grant=file('mcp-grant.json',{schema:'traceglint.mcp.sealed-session.v1',executable:bin,sha256:sha,runs:ids.map(id=>({id,programs:['Operation']})),programs:{Operation:recipe},allowProjectedValues:true})
   const client=new Client({name:'traceglint-joint-oracle',version:'0.1.0'},{versionNegotiation:{mode:'legacy'}}),t=new StdioClientTransport({command:process.execPath,args:[join(prefix,'node_modules','traceglint-evidence-mcp','server.mjs'),'--session-manifest',grant],env:{TRACEGLINT_SESSION:session},stderr:'pipe'})
   try{await client.connect(t);for(const [i,expected] of resultCards.entries()){const v=await client.callTool({name:'traceglint_run_program',arguments:{ref:'r'+(i+1),program:'Operation'}});assert.ok(!v.isError,JSON.stringify(v));assert.equal(v.structuredContent.verdict,expected.verdict);assert.deepEqual(v.structuredContent.result,expected.result)}report.push({mcpParity:true})}finally{await client.close()}
  }
  await runJS('new Promise(r=>{const i=document.createElement("iframe");i.src="/";i.onload=()=>r(true);document.body.append(i)})')
  assert.equal((await start(full,lease.lease,[3])).error.code,'UNSUPPORTED')
  await runJS('document.querySelector("iframe").remove();true')
  mode='match';await runJS('window.verbose=true;true');const pair=String((await start(two)).run);await runJS('window.action()');await call(['stop',pair])
  const pairSummary=await call(['export',pair]);assert.equal(pairSummary.scope.contract,6);assert.equal(pairSummary.scope.streamValueRequested,false);assert.equal(parseSealedSummary(JSON.stringify(pairSummary)).scope.extended?.streamValueRequested,false)
  assert.equal((await call(['query',pair,'transport.messages | count'],[5])).error.code,'NOT_CAPTURED');assert.equal((await call(['compare',String(ids[2]),pair],[2])).error.code,'INCOMPARABLE_SCOPE')
  report.push({twoSources:true,transportNotCaptured:true,scopeComparisonDenied:true,framedCombinedCaptureRefused:true})
 }finally{try{await owned.close();await call(['sandbox',lease.lease,'close'])}finally{await bs.detach()}}
 // A deliberately insufficient native run budget must reject the whole grant, not silently arm a subset.
 const oldBudget=process.env.TRACEGLINT_RUN_BYTES;let small:ReturnType<typeof attach>
 try{process.env.TRACEGLINT_RUN_BYTES='4096';small=attach(lab.port)}finally{if(oldBudget===undefined)delete process.env.TRACEGLINT_RUN_BYTES;else process.env.TRACEGLINT_RUN_BYTES=oldBudget}
 try{
  await small.asyncCmd(['bind',anchor]);const lease=await small.asyncCmd(['sandbox-open',lab.origin+'/','40'])
  try{assert.equal((await small.asyncCmd(['project-capture',lease.lease,'10',full],2)).error.code,'PROJECTION_LIMIT');assert.equal((await small.asyncCmd(['status'])).runs.length,0)}finally{await small.asyncCmd(['sandbox',lease.lease,'close'])}
 }finally{await small.asyncCmd(['detach'])}
 report.push({insufficientRunBudgetRejectedAtomically:true})
 const name='output/m15-joint-capture-'+Date.now()+'.json';writeFileSync(name,JSON.stringify({utc:new Date().toISOString(),sha256:sha,chrome:lab.browser.version(),report},null,2)+'\n',{flag:'wx'});console.log(name,report)
}finally{try{if(session)cli(session,['detach'])}finally{await lab.close();for(const f of paths){assert.ok(lstatSync(f).isFile()&&!lstatSync(f).isSymbolicLink()&&dirname(realpathSync.native(f))===realpathSync.native(dir));unlinkSync(f)}rmdirSync(dir)}}
