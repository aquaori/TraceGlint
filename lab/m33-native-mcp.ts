// Matched actual stdio implementations through the pinned official client,
// one live loopback daemon/browser, balanced order and independent app/server truth.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync,mkdtempSync,realpathSync,lstatSync,unlinkSync,rmdirSync} from 'node:fs'
import {resolve,join,dirname} from 'node:path'
import {createRequire} from 'node:module'
import {spawn,spawnSync,execFile,type ChildProcess} from 'node:child_process'
import {promisify} from 'node:util'
import {createInterface} from 'node:readline'
import {once} from 'node:events'
import {createServer,createConnection,type Socket,type AddressInfo} from 'node:net'
import {setTimeout as delay} from 'node:timers/promises'
import {fixture,target} from './browser.ts'
import {bin,cli} from './client.ts'
const sha=createHash('sha256').update(readFileSync(bin)).digest('hex')
const prefix=resolve(process.env.TRACEGLINT_MCP_PREFIX??'output/m6-official-mcp-oracle')
const req=createRequire(join(prefix,'package.json')),{Client}=req('@modelcontextprotocol/client'),{StdioClientTransport}=req('@modelcontextprotocol/client/stdio')
const server=join(prefix,'node_modules','traceglint-evidence-mcp','server.mjs')
const dir=mkdtempSync(join(realpathSync.native('output'),'m33-native-mcp-')),files:string[]=[]
const save=(name:string,v:unknown)=>{const p=join(dir,name);writeFileSync(p,JSON.stringify(v),{flag:'wx'});files.push(p);return p}
const hits:{key:string,status:number}[]=[]
const app=await fixture((q,r)=>{
 r.setHeader('Cache-Control','no-store')
 if(q.url?.startsWith('/api/')){
  const m=/^\/api\/([a-z0-9-]+)\/(\d+)$/.exec(q.url)
  if(!m){r.writeHead(404).end();return}
  const status=Number(m[2])%2?503:204;hits.push({key:m[1],status})
  r.writeHead(status,{'Content-Type':'text/plain'}).end(status===503?'PRIVATE_MCP_CANARY':'');return
 }
 r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><input aria-label="case"><button>Exercise</button><output>idle</output><script>document.querySelector("button").onclick=async()=>{const key=document.querySelector("input").value;let failures=0;for(let i=0;i<20;i++){const r=await fetch("/api/"+key+"/"+i,{method:"PUT"});await r.text();if(!r.ok)failures++}for(let i=0;i<240;i++)console.warn("PRIVATE_MCP_CANARY",i);document.querySelector("output").textContent=key+":"+failures};</script>')
})
const perform=async(page:typeof app.page,key:string)=>{
 await page.getByLabel('case').fill(key);await page.getByRole('button').click()
 await page.locator('output').getByText(key+':10',{exact:true}).waitFor()
}
const plan='investigate within 30 observe both\nwatch network.requests within 5000 | where status >= 500 | min 1 | select method,status | retain 2\nthen let bad = network.requests | where status >= 500 | count\nlet log = console.events | where level == "warning" | count\nassert failures: bad.count == 10\nassert warnings: log.count == 240\nreturn {failures:bad.count,warnings:log.count}'
const after='let r = network.requests | count\nlet c = console.events | count\nreturn {requests:r.count,console:c.count}'
const safe=(v:unknown,session:string,targetId:string)=>{const s=JSON.stringify(v);for(const marker of [session,session.split('.')[1],targetId,'PRIVATE_MCP_CANARY',dir])assert.ok(!s.includes(marker),'private marker escaped')}
const ok=(v:any)=>{assert.ok(!v.isError,JSON.stringify(v));assert.deepEqual(JSON.parse(v.content[0].text),v.structuredContent);return v.structuredContent}
const failure=async(p:Promise<any>,expected?:string)=>{const v=await p;assert.equal(v.isError,true,JSON.stringify(v));if(expected)assert.equal(JSON.parse(v.content[0].text).code,expected);return v}
function schemaShape(tools:any[]){
 return Object.fromEntries(tools.map(t=>[t.name,{title:t.title,description:t.description,annotations:t.annotations,additionalProperties:t.inputSchema.additionalProperties,required:t.inputSchema.required??[],
  properties:Object.fromEntries(Object.entries(t.inputSchema.properties).map(([k,v]:[string,any])=>[k,Object.fromEntries(['type','minimum','maximum','minLength','maxLength','enum','description'].filter(f=>v[f]!==undefined).map(f=>[f,v[f]]))]))}]))
}
async function memory(ids:number[]){
 if(process.platform!=='win32')return null
 assert.ok(ids.every(x=>Number.isSafeInteger(x)&&x>0))
 const {stdout}=await promisify(execFile)('powershell.exe',['-NoProfile','-NonInteractive','-Command','@(Get-Process -Id '+ids.join(',')+' | Select-Object Id,WorkingSet64,PrivateMemorySize64) | ConvertTo-Json -Compress'],{windowsHide:true,timeout:6000})
 const parsed=JSON.parse(stdout),rows=Array.isArray(parsed)?parsed:[parsed]
 return ids.map(id=>{const r=rows.find((x:any)=>x.Id===id);assert.ok(r);return {workingSetBytes:r.WorkingSet64,privateBytes:r.PrivateMemorySize64}})
}
let session='',pid=0
const own=new Set<ChildProcess>(),rows:any[]=[]
try{
 const host=cli('',['attach','--port',String(app.port)]).result;session=host.session;pid=host.pid
 const pageId=(await target(app.page)).targetId,peerId=(await target(app.sibling)).targetId
 const call=(args:string[],code=0)=>cli(session,args,code).result
 call(['bind',peerId]);await perform(app.page,'before')
 const grant={schema:'traceglint.mcp.investigation.v1',executable:realpathSync.native(bin),sha256:sha,targetId:pageId,origin:app.origin,sources:'both',maxSeconds:30,allowAdHocProgram:true}
 const canonical=save('grant.json',grant),memoryBaseline=await memory([pid])
 const mode=(native:boolean,manifest=canonical)=>native?{command:bin,args:['mcp','--investigation-manifest',manifest]}:{command:process.execPath,args:[server,'--investigation-manifest',manifest]}
 let first:any=null
 for(const [i,native] of [false,true,true,false].entries()){
  const protocol=i<2?'2025-11-25':'2026-07-28',c=new Client({name:'matched-mcp-oracle',version:'0.1'},{versionNegotiation:{mode:i<2?'legacy':{pin:protocol}}})
  const transport=new StdioClientTransport({...mode(native),env:{TRACEGLINT_SESSION:session},stderr:'pipe'})
  try{
   const daemonBaseline=await memory([pid])
   await c.connect(transport);assert.equal(c.getNegotiatedProtocolVersion(),protocol)
   const listed=(await c.listTools()).tools,shapes=schemaShape(listed);safe(listed,session,pageId)
   assert.equal(listed.length,6)
   const issue=(name:string,args:object={})=>c.callTool({name:'traceglint_'+name,arguments:args})
   const invoke=async(name:string,args:object={})=>{const x=ok(await issue(name,args));safe(x,session,pageId);return x}
   const idle=await invoke('investigation_status');assert.equal(idle.state,'not-started')
   await failure(issue('begin_investigation',{seconds:31}))
   await failure(issue('begin_investigation',{seconds:1,targetId:peerId}))
   await failure(issue('begin_investigation',{plan:plan.replace('within 30','within 31')}),'PERMISSION_DENIED')
   await failure(issue('begin_investigation',{plan:plan.replace('status >= 500','code == 1')}))
   assert.equal((await invoke('investigation_status')).state,'not-started')
   const warm=await memory([pid,transport.pid!])
   const started=await invoke('begin_investigation',{plan});assert.equal(started.ready,true)
   const waiting=invoke('investigation_status',{waitMs:3000});await delay(100)
   await failure(issue('finish_investigation',{mode:'stop'}),'INVESTIGATION_BUSY')
   // Post-start file mutation must not retarget/rewrite the grant.
   writeFileSync(canonical,JSON.stringify({...grant,targetId:peerId,sources:'console'}))
   await perform(app.sibling,'peer-'+i);await perform(app.page,'actual-'+i)
   writeFileSync(canonical,JSON.stringify(grant))
   const seen=await waiting;assert.equal(seen.witness.state,'matched');assert.equal(seen.witness.witnesses[0].fields.status,503)
   assert.equal(call(['status']).binding[0],peerId)
   assert.equal(hits.filter(h=>h.key==='actual-'+i).length,20);assert.equal(hits.filter(h=>h.key==='actual-'+i&&h.status===503).length,10)
   const armed=await memory([pid,transport.pid!])
   const done=await invoke('finish_investigation',{mode:'stop'});assert.equal(done.analysis.verdict,'pass');assert.deepEqual(done.analysis.result,{failures:10,warnings:240});assert.equal(done.capture.cleanup,true)
   const summary=await invoke('investigation_summary'),catalog=await invoke('investigation_glint_schema'),result=await invoke('investigation_glint',{source:after})
   assert.equal(summary.counts.requests,20);assert.equal(summary.counts.console,240);assert.equal(summary.businessVerdict,'unknown')
   assert.deepEqual(result.result,{requests:20,console:240});assert.equal(catalog.allowProjectedValues,false)
   await failure(issue('begin_investigation',{}),'INVESTIGATION_USED')
   await failure(issue('investigation_glint',{source:'project within 5 http "/api/x" {id:number}'}),'GLINT_FORM')
   const comparable={shapes,idle,summary:{...summary,run:0},catalog:{...catalog,run:0},result:{...result,run:0},analysis:{...done.analysis,run:0}}
   if(first===null)first=comparable;else assert.deepEqual(comparable,first)
   const sealed=await memory([pid,transport.pid!])
   rows.push({adapter:native?'native':'node',protocol,daemonBaseline,warm,armed,sealed,summary,result,analysis:done.analysis,witness:seen.witness.state,toolDefinitionBytes:Buffer.byteLength(JSON.stringify(listed)),sameContractsAndEvidence:true})
  }finally{writeFileSync(canonical,JSON.stringify(grant));await c.close()}
  assert.equal(await app.page.evaluate(()=>40+2),42)
 }

 // Native startup rejects malformed manifests and altered pin before tools.
 for(const [name,change]of [['digest',{sha256:'0'.repeat(64)}],['forbidden',{rawCDP:true}],['origin',{origin:'https://example.com'}],['wrongPath',{executable:canonical}],['tooLong',{maxSeconds:61}]]as const){
  const p=save('bad-'+name+'.json',{...grant,...change})
  const out=spawnSync(bin,['mcp','--investigation-manifest',p],{encoding:'utf8',input:'',env:{...process.env,TRACEGLINT_SESSION:session},windowsHide:true,timeout:5000})
  assert.equal(out.status,2);assert.equal(out.stdout,'');assert.ok(!out.stderr.includes(session));rows.push({startupDenied:name})
 }
 const raw=async(manifest:string,token=session)=>{
  const child=spawn(bin,['mcp','--investigation-manifest',manifest],{env:{...process.env,TRACEGLINT_SESSION:token},stdio:['pipe','pipe','pipe'],windowsHide:true})
  own.add(child);const exited=once(child,'exit'),rl=createInterface({input:child.stdout!}),pending=new Map<number,(x:any)=>void>()
  let stderr='',next=0
  child.stderr!.on('data',b=>{stderr+=String(b);assert.ok(stderr.length<8192)})
  rl.on('line',s=>{assert.ok(Buffer.byteLength(s)<65536);const v=JSON.parse(s),f=pending.get(v.id);if(f){pending.delete(v.id);f(v)}})
  const rpc=(method:string,params:object)=>new Promise<any>((resolve,reject)=>{
   const id=++next,timer=setTimeout(()=>{pending.delete(id);reject(Error('native raw timeout: '+method))},8500)
   pending.set(id,v=>{clearTimeout(timer);resolve(v)});child.stdin!.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n')
  })
  assert.equal((await rpc('tools/list',{})).error.code,-32600)
  assert.equal((await rpc('initialize',{protocolVersion:'2025-11-25',clientInfo:{name:'raw',version:'1'},capabilities:{}})).result.protocolVersion,'2025-11-25')
  child.stdin!.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n')
  const tool=async(name:string,args:object={})=>(await rpc('tools/call',{name:'traceglint_'+name,arguments:args})).result
  const close=async(code=0)=>{child.stdin!.end();assert.equal((await exited)[0],code,stderr);rl.close();own.delete(child)}
  return {child,exited,tool,close}
 }
 const overflow=await raw(canonical)
 const active=ok(await overflow.tool('begin_investigation',{seconds:20}))
 overflow.child.stdin!.write('x'.repeat(8194)+'\n');await overflow.close(4)
 assert.equal(call(['status']).runs.find((r:any)=>r.run===active.run).state,'cancelled')
 assert.equal(call(['status']).runs.find((r:any)=>r.run===active.run).cleanup,true)
 rows.push({oversizedInputFenced:true})
 // Actual plan arm occurs but the first successful daemon reply is discarded.
 const [daemonPort,secret]=session.split('.'),sockets=new Set<Socket>();let droppedId:number|undefined
 const relay=createServer(client=>{
  sockets.add(client);client.on('close',()=>sockets.delete(client));client.on('error',()=>{})
  let raw=Buffer.alloc(0)
  client.on('data',b=>{raw=Buffer.concat([raw,b]);if(raw.length>16384){client.destroy();return}if(!raw.includes(10))return
   client.removeAllListeners('data');const request=JSON.parse(raw.toString('utf8')),drop=request[1]?.[0]==='capture-plan-arm'&&droppedId===undefined
   const up=createConnection({host:'127.0.0.1',port:Number(daemonPort)});sockets.add(up);up.on('close',()=>sockets.delete(up));up.on('error',()=>client.destroy());const parts:Buffer[]=[]
   up.on('connect',()=>up.write(raw));up.on('data',b=>parts.push(b));up.on('end',()=>{const bytes=Buffer.concat(parts);if(drop){const v=JSON.parse(bytes.toString('utf8'));assert.equal(v.state,'armed');droppedId=v.run;client.end()}else client.end(bytes)})
  })
 })
 relay.listen(0,'127.0.0.1');await once(relay,'listening')
 try{
  const lost=await raw(canonical,String((relay.address() as AddressInfo).port)+'.'+secret)
  await failure(lost.tool('begin_investigation',{plan}),'TIMEOUT');assert.ok(droppedId)
  const state=ok(await lost.tool('investigation_status'));assert.equal(state.capture.run,droppedId);assert.equal(state.witness.state,'armed')
  await failure(lost.tool('begin_investigation',{plan}),'INVESTIGATION_USED')
  await perform(app.page,'lost-reply')
  const done=ok(await lost.tool('finish_investigation',{mode:'stop'}));assert.equal(done.capture.run,droppedId);assert.equal(done.analysis.verdict,'pass');assert.equal(done.witness.state,'matched')
  await lost.close();rows.push({lostReplyRecoveredSameRun:droppedId,noRetry:true})
 }finally{await new Promise<void>(resolve=>{relay.close(()=>resolve());for(const s of sockets)s.destroy()})}
 assert.equal(call(['status']).binding[0],peerId);assert.equal(await app.page.evaluate(()=>42),42)
 const receipt='output/m33-native-mcp-'+Date.now()+'.json'
 writeFileSync(receipt,JSON.stringify({utc:new Date().toISOString(),sha256:sha,official:'@modelcontextprotocol/client@2.6.0',memoryBaseline,rows,meaning:'Same isolated daemon and workload; sum native daemon and adapter private bytes/working sets, latter may double-count shared pages. Excludes Chrome and test-client Node. Four sequential matched samples; not an Agent-token or system-wide benchmark.'},null,2)+'\n',{flag:'wx'})
 console.log(receipt,'matched official-client discovery/result contracts, memory, startup denial, oversized input and dropped plan reply')
}finally{
 for(const p of own){if(p.exitCode===null){p.kill();await Promise.race([once(p,'exit'),delay(2000)])}}
 try{if(session)cli(session,['detach'])}finally{await app.close();for(const p of files){assert.ok(lstatSync(p).isFile()&&!lstatSync(p).isSymbolicLink()&&dirname(realpathSync.native(p))===realpathSync.native(dir));unlinkSync(p)}rmdirSync(dir)}
}
