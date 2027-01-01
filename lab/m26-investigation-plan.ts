// Single-plan real browser investigation across the actual native CLI, typed SDK
// and pinned independently installed MCP client. Test driver owns UI actions.
import assert from 'node:assert/strict'
import {randomUUID,createHash} from 'node:crypto'
import {readFileSync,writeFileSync,mkdtempSync,lstatSync,realpathSync,unlinkSync,rmdirSync} from 'node:fs'
import {resolve,join,dirname} from 'node:path'
import {pathToFileURL} from 'node:url'
import {createRequire} from 'node:module'
import {createServer,createConnection,type Socket,type AddressInfo} from 'node:net'
import {once} from 'node:events'
import {fixture,target} from './browser.ts'
import {attach,bin} from './client.ts'
const {openInvestigation,EvidenceError}=await import(pathToFileURL(resolve(process.env.TRACEGLINT_SDK_MODULE??'sdk/evidence.mjs')).href) as typeof import('../sdk/evidence.mjs')
const nativeSHA256=createHash('sha256').update(readFileSync(bin)).digest('hex'),dir=mkdtempSync(join(realpathSync.native('output'),'m26-plan-')),files:string[]=[]
const save=(name:string,contents:string)=>{const p=join(dir,name);writeFileSync(p,contents,{flag:'wx'});files.push(p);return p}
const hits:{path:string,wire:number}[]=[],durable=new Map<string,number>()
const lab=await fixture((q,r)=>{
 r.setHeader('Cache-Control','no-store')
 if(q.url?.startsWith('/dispatch/')){const name=q.url.split('/').at(-1)!,wire=name.startsWith('fixed')?200:503;hits.push({path:q.url,wire});if(wire===200)durable.set(name,(durable.get(name)??0)+1);r.writeHead(wire,{'Content-Type':'text/plain'}).end(wire===200?'saved':'blocked');return}
 r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><input aria-label="id"><button>Dispatch</button><output>idle</output><script>document.querySelector("button").onclick=async()=>{const id=document.querySelector("input").value;document.querySelector("output").textContent="pending";const r=await fetch("/dispatch/"+encodeURIComponent(id),{method:"PUT"});const t=await r.text();if(!r.ok)console.warn("dispatch rejected");document.querySelector("output").textContent=t}</script>')
})
const invoke=async(p:typeof lab.page,name:string)=>{await p.getByLabel('id').fill(name);await p.getByRole('button').click();await p.locator('output').getByText(name.startsWith('fixed')?'saved':'blocked',{exact:true}).waitFor();assert.equal(await p.locator('output').textContent(),name.startsWith('fixed')?'saved':'blocked')}
const explicitUnits=process.env.TRACEGLINT_EXPLICIT_UNITS==='1'
const legacyPlan='investigate within 20 observe both\nwatch network.requests within 5000 | where status >= 500 | min 1 | select method,status | retain 1\nthen let n = network.requests | where status >= 500 | count\nlet c = console.events | where level == "warning" | count\nassert transportFailure: n.count == 1\nassert warning: c.count == 1\nreturn {errors:n.count,warnings:c.count}'
const legacyFix='investigate within 20 observe network\nthen let n = network.requests | where status >= 500 | count\nlet total = network.requests | count\nassert noErrors: n.count == 0\nassert oneRequest: total.count == 1\nreturn {errors:n.count,total:total.count}'
const plan=explicitUnits?legacyPlan.replace('within 20','within 20s').replace('observe both','observe network,console').replace('within 5000','within 5000ms'):legacyPlan
const fix=explicitUnits?legacyFix.replace('within 20','within 20000ms'):legacyFix
const fail=(code:string)=>(e:any)=>e instanceof EvidenceError&&e.code===code
const report:any[]=[]
const api=attach(lab.port),pageId=(await target(lab.page)).targetId,peerId=(await target(lab.sibling)).targetId
const opts={executable:bin,sha256:nativeSHA256,session:'',targetId:pageId,origin:lab.origin,sources:'both' as const,maxSeconds:30,allowAdHocProgram:true}
let sdkSession=''
try{
 // CLI: use the actual file compiler and operator-selected ticket.
 const file=save('failure.glint',plan),compiled=await api.asyncCmd(['compile',file])
 assert.equal(compiled.kind,'investigation');assert.equal(compiled.sources,'both');assert.equal(compiled.ir.watch.ttlMs,5000)
 await api.asyncCmd(['bind',peerId]);await invoke(lab.page,'old-cli')
 const ticket=randomUUID(),armed=await api.asyncCmd(['investigate',ticket,pageId,lab.origin,'30','both',file])
 assert.equal(armed.state,'armed');assert.equal(armed.plan.hasWatch,true)
 assert.equal((await api.asyncCmd(['status'])).binding[0],peerId)
 const early=await api.asyncCmd(['capture-plan-watch',ticket]);assert.equal(early.state,'armed');assert.equal(early.matched,0);assert.ok(!Object.hasOwn(early,'watch'))
 await invoke(lab.sibling,'peer-cli');await invoke(lab.page,'actual-cli')
 const witness=await api.asyncCmd(['capture-plan-watch',ticket]);assert.equal(witness.state,'matched');assert.equal(witness.matched,1);assert.deepEqual(witness.witnesses[0].fields,{method:'PUT',status:503})
 await api.asyncCmd(['capture-plan-program',ticket],2) // sealed only
 const stopped=await api.asyncCmd(['capture-stop',ticket]);assert.equal(stopped.cleanup,true)
 const frozen=await api.asyncCmd(['capture-plan-program',ticket]);assert.equal(frozen.verdict,'pass');assert.deepEqual(frozen.result,{errors:1,warnings:1})
 assert.equal(durable.has('actual-cli'),false)
 const wrongTicket=await api.asyncCmd(['capture-plan-program',randomUUID()],5);assert.equal(wrongTicket.error.code,'NOT_CAPTURED')
 report.push({cli:{compile:compiled.kind,ready:armed.state,witness,analysis:frozen.result,actualServer503:1,oldAndPeerExcluded:true}})
 await api.asyncCmd(['detach'])
}catch(e){try{await api.asyncCmd(['detach'])}catch{};await lab.close();for(const p of files)unlinkSync(p);rmdirSync(dir);throw e}
try{
 // SDK uses an independently authenticated owner session, not CLI's hidden bearer.
 const {cli}=await import('./client.ts');sdkSession=cli('',['attach','--port',String(lab.port)]).result.session;opts.session=sdkSession
 const direct=(args:string[],code=0)=>cli(sdkSession,args,code).result
 direct(['bind',peerId]);const inv=await openInvestigation(opts)
 try{
  for(const rejected of [
   'investigate within 20 observe network then let v = view "@foreign" return v.count',
   'investigate within 20 observe network then allow projected values let n = diagnostics.projected | count return n.count',
   plan.replace(/observe (?:both|network,console)/,'observe console'),
   explicitUnits?plan.replace('within 20s','within 31s'):plan.replace('within 20','within 31'),
   plan.replace('where status >= 500','where code == 7'),
  ]){await assert.rejects(inv.beginPlan(rejected));assert.equal((await inv.status()).state,'not-started')}
  if(explicitUnits){
   for(const [text,code]of [[plan.replace('20s','1500ms'),'GLINT_DURATION'],[plan.replace('network,console','network,workers'),'GLINT_SOURCE']]){
    await assert.rejects(inv.beginPlan(text),e=>e instanceof EvidenceError&&e.code===code&&!!e.location)
    assert.equal((await inv.status()).state,'not-started')
   }
  }
  const old=await invoke(lab.page,'old-sdk')
  const ready=await inv.beginPlan(plan);assert.equal(ready.ready,true);assert.equal(ready.capture.state,'armed');assert.equal(ready.witness?.state,'armed')
  const empty=await inv.planStatus(120);assert.equal(empty.wait,'caller-timeout');assert.equal(empty.witness?.state,'armed')
  await assert.rejects(inv.beginPlan(plan),fail('INVESTIGATION_USED'));await assert.rejects(inv.glintCatalog(),fail('CONTROL_BUSY'))
  const awaiting=inv.planStatus(3000);await assert.rejects(inv.finishPlan(),fail('INVESTIGATION_BUSY'))
  await invoke(lab.sibling,'peer-sdk');await invoke(lab.page,'actual-sdk')
  const observed=await awaiting;assert.equal(observed.witness?.state,'matched')
  const done=await inv.finishPlan();assert.equal(done.capture.cleanup,true);assert.equal(done.analysis.verdict,'pass');assert.deepEqual(done.analysis.result,{errors:1,warnings:1});assert.equal(done.witness?.state,'matched');assert.equal(durable.has('actual-sdk'),false)
  report.push({sdk:{ready,observed,done,concurrentAndMalformedDenied:true,staleAndSiblingExcluded:true}})
 }finally{await inv.close()}
 const narrowed=await openInvestigation(opts)
 try{
  const start=await narrowed.beginPlan(fix);assert.equal(start.capture.counts.console,null);assert.equal(start.witness?.state,'not-requested')
  await invoke(lab.page,'fixed-sdk');const end=await narrowed.finishPlan();assert.equal(end.analysis.verdict,'pass');assert.deepEqual(end.analysis.result,{errors:0,total:1});assert.equal(durable.get('fixed-sdk'),1);assert.equal(end.capture.counts.console,null)
  report.push({independentRetest:end,persisted:durable.get('fixed-sdk')})
 }finally{await narrowed.close()}
 const forbidden=await openInvestigation({...opts,sources:'console',allowAdHocProgram:true})
 try{await assert.rejects(forbidden.beginPlan(plan),fail('PERMISSION_DENIED'));assert.equal((await forbidden.status()).state,'not-started')}finally{await forbidden.close()}
 const noGrant=await openInvestigation({...opts,allowAdHocProgram:false})
 try{await assert.rejects(noGrant.beginPlan(plan),fail('AD_HOC_NOT_GRANTED'))}finally{await noGrant.close()}
 const earlySeal=await openInvestigation(opts)
 try{await earlySeal.beginPlan(plan);const done=await earlySeal.finishPlan();assert.equal(done.witness?.state,'sealed-before-match');assert.equal(done.status,'partial');assert.equal(done.analysis.verdict,'fail');assert.equal(done.capture.status,'ok');report.push({noClaimFromWatchMiss:done})}finally{await earlySeal.close()}
 // A native plan and its watch really arm, but the first arm reply is lost.
 // Recover the SAME ticket/state; no rearm or duplicate side effect.
 const [daemonPort,bearer]=sdkSession.split('.'),sockets=new Set<Socket>();let lostRun:number|undefined
 const relay=createServer(client=>{
  sockets.add(client);client.on('close',()=>sockets.delete(client));client.on('error',()=>{})
  let raw=Buffer.alloc(0)
  client.on('data',b=>{
   raw=Buffer.concat([raw,b]);if(raw.length>16384){client.destroy();return}if(!raw.includes(10))return
   client.removeAllListeners('data');const request=JSON.parse(raw.toString('utf8')),lose=request[1]?.[0]==='capture-plan-arm'&&lostRun===undefined
   const up=createConnection({host:'127.0.0.1',port:Number(daemonPort)});sockets.add(up);up.on('close',()=>sockets.delete(up));up.on('error',()=>client.destroy());const parts:Buffer[]=[]
   up.on('connect',()=>up.write(raw));up.on('data',b=>parts.push(b));up.on('end',()=>{
    const response=Buffer.concat(parts)
    if(lose){const v=JSON.parse(response.toString('utf8'));assert.equal(v.state,'armed');assert.equal(v.plan.hasWatch,true);lostRun=v.run;client.end()}else client.end(response)
   })
  })
 })
 relay.listen(0,'127.0.0.1');await once(relay,'listening')
 try{
  const recovered=await openInvestigation({...opts,session:String((relay.address() as AddressInfo).port)+'.'+bearer})
  try{
   await assert.rejects(recovered.beginPlan(plan),fail('TIMEOUT'));assert.ok(lostRun)
   const status=await recovered.planStatus();assert.equal(status.capture.run,lostRun);assert.equal(status.witness?.state,'armed');assert.equal(status.ready,true)
   await assert.rejects(recovered.beginPlan(plan),fail('INVESTIGATION_USED'))
   await invoke(lab.page,'lost-reply');const end=await recovered.finishPlan();assert.equal(end.capture.run,lostRun);assert.equal(end.analysis.verdict,'pass');assert.equal(end.witness?.state,'matched');report.push({lostSuccessfulPlanReply:{recoveredSameRun:lostRun,watchWasAlreadyArmed:true,analysis:end.analysis.result}})
  }finally{await recovered.close()}
 }finally{await new Promise<void>(resolve=>{relay.close(()=>resolve());for(const s of sockets)s.destroy()})}
 if(process.env.TRACEGLINT_TEST_MCP==='1'){
  const prefix=resolve(process.env.TRACEGLINT_MCP_PREFIX??'output/m6-official-mcp-oracle'),req=createRequire(join(prefix,'package.json')),{Client}=req('@modelcontextprotocol/client'),{StdioClientTransport}=req('@modelcontextprotocol/client/stdio')
  const manifest=save('mcp.json',JSON.stringify({schema:'traceglint.mcp.investigation.v1',executable:bin,sha256:nativeSHA256,targetId:pageId,origin:lab.origin,sources:'both',maxSeconds:30,allowAdHocProgram:true}))
  const client=new Client({name:'traceglint-plan-workflow',version:'0.1.0'},{versionNegotiation:{mode:'legacy'}})
  const nativeMcp=process.env.TRACEGLINT_NATIVE_MCP==='1',trans=new StdioClientTransport({command:nativeMcp?bin:process.execPath,args:[...(nativeMcp?['mcp']:[join(prefix,'node_modules','traceglint-evidence-mcp','server.mjs')]),'--investigation-manifest',manifest],env:{TRACEGLINT_SESSION:sdkSession},stderr:'pipe'})
  const tool=async(name:string,args:object)=>{const r=await client.callTool({name,arguments:args});assert.ok(!r.isError,JSON.stringify(r));return r.structuredContent}
  try{
   await client.connect(trans)
   const listed=await client.listTools(),names=listed.tools.map((t:any)=>t.name)
   assert.equal(names.length,6)
   if(explicitUnits){
    for(const [text,code]of [[plan.replace('20s','1500ms'),'GLINT_DURATION'],[plan.replace('network,console','network,workers'),'GLINT_SOURCE']]){
     const r=await client.callTool({name:'traceglint_begin_investigation',arguments:{plan:text}});assert.equal(r.isError,true)
     const error=JSON.parse(r.content[0].text);assert.equal(error.code,code);assert.ok(error.location.line>0&&error.location.column>0)
     assert.equal((await tool('traceglint_investigation_status',{})).state,'not-started')
    }
   }
   const start=await tool('traceglint_begin_investigation',{plan});assert.equal(start.ready,true);assert.equal(start.witness.state,'armed')
   const waiting=tool('traceglint_investigation_status',{waitMs:3000});await invoke(lab.page,'actual-mcp');const w=await waiting;assert.equal(w.witness.state,'matched')
   const end=await tool('traceglint_finish_investigation',{mode:'stop'});assert.equal(end.analysis.verdict,'pass');assert.deepEqual(end.analysis.result,{errors:1,warnings:1});assert.equal(end.capture.cleanup,true);assert.equal(end.witness.state,'matched')
   report.push({mcp:{adapter:nativeMcp?'native':'node',tools:names,toolDefinitionBytes:Buffer.byteLength(JSON.stringify(listed)),start,witness:w.witness,end,independentServer503:1}})
  }finally{await client.close()}
 }
 assert.equal(direct(['status']).binding[0],peerId)
 const receipt='output/m26-investigation-plan-'+Date.now()+'.json';writeFileSync(receipt,JSON.stringify({utc:new Date().toISOString(),nativeSHA256,explicitUnits,hits,durable:[...durable],report},null,2)+'\n',{flag:'wx'});console.log(receipt)
}finally{try{if(sdkSession){const {cli}=await import('./client.ts');cli(sdkSession,['detach'])}}finally{await lab.close();for(const f of files){assert.ok(lstatSync(f).isFile()&&!lstatSync(f).isSymbolicLink()&&dirname(realpathSync.native(f))===realpathSync.native(dir));unlinkSync(f)}rmdirSync(dir)}}
