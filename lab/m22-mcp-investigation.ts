// Installed MCP package, actual official clients and raw stdio disconnects.
// Only the trusted host selects a page; the fixture drives it independently.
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
const prefix=resolve(process.env.TRACEGLINT_MCP_PREFIX??'output/m6-official-mcp-oracle'),req=createRequire(join(prefix,'package.json')),{Client}=req('@modelcontextprotocol/client'),{StdioClientTransport}=req('@modelcontextprotocol/client/stdio')
const exe=join(prefix,'node_modules','traceglint-evidence-mcp','server.mjs')
const nativeMcp=process.env.TRACEGLINT_NATIVE_MCP==='1',command=nativeMcp?bin:process.execPath,serverArgs=nativeMcp?['mcp']:[exe]
const dir=mkdtempSync(join(realpathSync.native('output'),'m22-mcp-investigation-')),files:string[]=[]
const save=(name:string,v:unknown)=>{const p=join(dir,name);writeFileSync(p,JSON.stringify(v),{flag:'wx'});files.push(p);return p}
const names=['traceglint_begin_investigation','traceglint_finish_investigation','traceglint_investigation_status','traceglint_investigation_summary']
const dynamic=['traceglint_investigation_glint','traceglint_investigation_glint_schema']
const nprog='let n = network.requests | where status == 503 | count\nlet c = console.events | count\nassert observed: n.count == 1\nassert unavailable: c.count == 0\nreturn {requests:n.count,console:c.count}'
const hits:string[]=[]
const app=await fixture((q,r)=>{
 r.setHeader('Cache-Control','no-store')
 if(q.url?.startsWith('/api/')){hits.push(q.url);r.writeHead(503,{'Content-Type':'text/plain'}).end('unavailable');return}
 r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><output>idle</output><script>window.act=async name=>{const r=await fetch("/api/"+name,{method:"PUT"});await r.text();console.info("result",name);document.querySelector("output").textContent=String(r.status);return r.status}</script>')
})
let session='',nativePid=0,owned=new Set<ChildProcess>(),rows:any[]=[]
async function processMemory(adapterPid:number){
 if(process.platform!=='win32')return null
 assert.ok([nativePid,adapterPid].every(v=>Number.isSafeInteger(v)&&v>0))
 const {stdout}=await promisify(execFile)('powershell.exe',['-NoProfile','-NonInteractive','-Command','@(Get-Process -Id '+[nativePid,adapterPid].join(',')+' | Select-Object Id,WorkingSet64,PrivateMemorySize64) | ConvertTo-Json -Compress'],{timeout:6000,windowsHide:true})
 const data=JSON.parse(stdout);assert.equal(data.length,2)
 const select=(id:number)=>{const p=data.find((v:any)=>v.Id===id);assert.ok(p);return {workingSetBytes:p.WorkingSet64,privateBytes:p.PrivateMemorySize64}}
 return {native:select(nativePid),adapter:select(adapterPid)}
}
async function rawClient(manifest:string,sessionOverride=session){
 const child=spawn(command,[...serverArgs,'--investigation-manifest',manifest],{env:{...process.env,TRACEGLINT_SESSION:sessionOverride},stdio:['pipe','pipe','pipe'],windowsHide:true})
 owned.add(child);const exited=once(child,'exit');let stderr='',next=0
 child.stderr!.on('data',b=>{stderr+=String(b);assert.ok(stderr.length<8192)})
 const rl=createInterface({input:child.stdout!}),pending=new Map<number,(value:any)=>void>()
 rl.on('line',text=>{assert.ok(Buffer.byteLength(text)<=65536);const v=JSON.parse(text);const f=pending.get(v.id);if(f){pending.delete(v.id);f(v)}})
 const rpc=async(method:string,params:object)=>{const id=++next;const reply=new Promise<any>((resolve,reject)=>{const timer=setTimeout(()=>{pending.delete(id);reject(Error('MCP response timeout: '+method))},5000);pending.set(id,v=>{clearTimeout(timer);resolve(v)})});child.stdin!.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n');return reply}
 const init=await rpc('initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'raw-investigation-oracle',version:'0.1'}})
 assert.ok(init.result?.protocolVersion,JSON.stringify(init))
 child.stdin!.write(JSON.stringify({jsonrpc:'2.0',method:'notifications/initialized'})+'\n')
 return {child,exited,rpc,stderr:()=>stderr,closeReader:()=>rl.close()}
}
function success(v:any){assert.ok(!v.isError,JSON.stringify(v));return v.structuredContent}
try{
 const host=cli('',['attach','--port',String(app.port)]).result;session=host.session;nativePid=host.pid
 const call=(args:string[],code=0)=>cli(session,args,code).result
 const pageId=(await target(app.page)).targetId,peerId=(await target(app.sibling)).targetId
 call(['bind',peerId])
 const base={schema:'traceglint.mcp.investigation.v1',executable:bin,sha256:sha,targetId:pageId,origin:app.origin,sources:'network',maxSeconds:10}
 const invalid=save('invalid.json',{...base,rawCdp:true})
 const bad=spawnSync(command,[...serverArgs,'--investigation-manifest',invalid],{env:{...process.env,TRACEGLINT_SESSION:session},encoding:'utf8',windowsHide:true,timeout:10000})
 assert.notEqual(bad.status,0);assert.match(bad.stderr,/INVALID_CONFIGURATION/);assert.ok(!bad.stderr.includes(session))
 for(const allow of [true,false]){
  const manifest=save('grant-'+allow+'.json',{...base,sources:allow?'network':'console',allowAdHocProgram:allow})
  const c=new Client({name:'mcp-investigation-oracle',version:'0.1.0'},{versionNegotiation:{mode:allow?'legacy':{pin:'2026-07-28'}}})
  const transport=new StdioClientTransport({command,args:[...serverArgs,'--investigation-manifest',manifest],env:{TRACEGLINT_SESSION:session},stderr:'pipe'})
  try{
   await c.connect(transport)
   const listed=(await c.listTools()).tools,tools=listed.map((t:any)=>t.name).sort()
   assert.deepEqual(tools,[...names,...(allow?dynamic:[])].sort())
   assert.ok(!JSON.stringify(listed).includes(session));assert.ok(!JSON.stringify(listed).includes(pageId))
   const invoke=(name:string,args:object={})=>c.callTool({name,arguments:args})
   const initial=success(await invoke('traceglint_investigation_status'));assert.equal(initial.state,'not-started')
   assert.equal((await invoke('traceglint_begin_investigation',{seconds:11})).isError,true)
   assert.equal((await invoke('traceglint_begin_investigation',{seconds:5,targetId:peerId})).isError,true)
   const armed=success(await invoke('traceglint_begin_investigation',{seconds:8}));assert.equal(armed.state,'armed')
   assert.equal(call(['status']).binding[0],peerId);assert.equal(call(['status']).runs.find((r:any)=>r.run===armed.run).target,pageId)
   const before=await invoke('traceglint_investigation_summary');assert.equal(before.isError,true);assert.match(JSON.stringify(before),/CONTROL_BUSY/)
   await app.sibling.evaluate(()=> (window as any).act('peer-ignored'))
   assert.equal(await app.page.evaluate(a=> (window as any).act(a),allow?'network':'console'),503)
   assert.equal(await app.page.locator('output').innerText(),'503')
   const end=success(await invoke('traceglint_finish_investigation',{mode:'stop'}));assert.equal(end.state,'done');assert.equal(end.cleanup,true)
   const s=success(await invoke('traceglint_investigation_summary'));assert.equal(s.counts.requests,allow?1:null);assert.equal(s.counts.console,allow?null:1)
   const duplicated=await invoke('traceglint_begin_investigation');assert.equal(duplicated.isError,true);assert.match(JSON.stringify(duplicated),/INVESTIGATION_USED/)
   let program=null
   if(allow){
    const catalog=success(await invoke('traceglint_investigation_glint_schema'));assert.equal(catalog.allowProjectedValues,false);assert.ok(catalog.sources['network.requests']);assert.ok(!catalog.sources['diagnostics.projected'])
    program=success(await invoke('traceglint_investigation_glint',{source:nprog}));assert.deepEqual(program.result,{requests:1,console:null});assert.equal(program.verdict,'unknown');assert.equal(program.assertions[0].verdict,'pass')
    const forbidden=await invoke('traceglint_investigation_glint',{source:'project within 10 http "/api/network" {code:number}'});assert.equal(forbidden.isError,true);assert.match(JSON.stringify(forbidden),/GLINT_FORM/)
   }
   rows.push({protocol:c.getNegotiatedProtocolVersion(),tools,toolDefinitionBytes:Buffer.byteLength(JSON.stringify(listed)),end,s,program,scopeOverrideDenied:true})
  }finally{await c.close()}
  assert.equal(call(['status']).binding[0],peerId);assert.equal(await app.page.evaluate(()=>6*7),42)
 }
 // A normal stdin EOF must cancel the active native ticket, not detach the host.
 const eof=await rawClient(save('eof.json',base))
 const idleMemory=await processMemory(eof.child.pid!)
 const ar=success((await eof.rpc('tools/call',{name:'traceglint_begin_investigation',arguments:{seconds:10}})).result);assert.equal(ar.state,'armed')
 const armedMemory=await processMemory(eof.child.pid!)
 eof.child.stdin!.end();const end=await Promise.race([eof.exited,delay(5000).then(()=>{throw Error('EOF cleanup did not finish')})]);assert.equal(end[0],0,eof.stderr())
 eof.closeReader();owned.delete(eof.child)
 const closed=call(['status']).runs.find((r:any)=>r.run===ar.run);assert.equal(closed.state,'cancelled');assert.equal(closed.cleanup,true)
 rows.push({normalEof:{run:ar.run,state:closed.state,cleanup:true},processMemory:{idle:idleMemory,armed:armedMemory,meaning:'one Windows sample; separate daemon and adapter processes, not matched benchmark or total browser memory'}})
 // Native arm has really executed, but its reply is still in flight when stdin
 // closes. The adapter must await that bounded operation then cancel its ticket.
 const [daemonPort,secret]=session.split('.'),relaySockets=new Set<Socket>()
 let signalArm:(id:number)=>void=()=>{}
 const confirmedArm=new Promise<number>(resolve=>{signalArm=resolve})
 const proxy=createServer(client=>{
  relaySockets.add(client);client.on('close',()=>relaySockets.delete(client));client.on('error',()=>{})
  let raw=Buffer.alloc(0)
  client.on('data',b=>{
   raw=Buffer.concat([raw,b]);if(raw.length>16384){client.destroy();return}if(!raw.includes(10))return
   client.removeAllListeners('data');const request=JSON.parse(raw.toString('utf8')),arm=request[1]?.[0]==='capture-arm'
   const up=createConnection({host:'127.0.0.1',port:Number(daemonPort)});relaySockets.add(up);up.on('close',()=>relaySockets.delete(up));up.on('error',()=>client.destroy());const parts:Buffer[]=[]
   up.on('connect',()=>up.write(raw));up.on('data',b=>parts.push(b))
   up.on('end',()=>{const data=Buffer.concat(parts);if(arm){const s=JSON.parse(data.toString('utf8'));assert.equal(s.state,'armed');signalArm(s.run);setTimeout(()=>client.end(data),350)}else client.end(data)})
  })
 })
 proxy.listen(0,'127.0.0.1');await once(proxy,'listening')
 try{
  const delayed=await rawClient(save('pending-eof.json',base),String((proxy.address() as AddressInfo).port)+'.'+secret)
  delayed.child.stdin!.write(JSON.stringify({jsonrpc:'2.0',id:77,method:'tools/call',params:{name:'traceglint_begin_investigation',arguments:{seconds:10}}})+'\n')
  const id=await Promise.race([confirmedArm,delay(5000).then(()=>{throw Error('Native arm not observed')})])
  delayed.child.stdin!.end()
  const done=await Promise.race([delayed.exited,delay(5000).then(()=>{throw Error('Pending EOF cleanup did not finish')})])
  assert.equal(done[0],0,delayed.stderr());delayed.closeReader();owned.delete(delayed.child)
  const result=call(['status']).runs.find((r:any)=>r.run===id);assert.equal(result.state,'cancelled');assert.equal(result.cleanup,true)
  rows.push({pendingEof:{nativeArmAlreadyExecuted:true,run:id,state:result.state,cleanup:true}})
 }finally{await new Promise<void>(resolve=>{proxy.close(()=>resolve());for(const s of relaySockets)s.destroy()})}
 // An abrupt child kill cannot run the wrapper cleanup; native TTL bounds it.
 const abrupt=await rawClient(save('hard-kill.json',{...base,maxSeconds:1}))
 const a=success((await abrupt.rpc('tools/call',{name:'traceglint_begin_investigation',arguments:{seconds:1}})).result);assert.equal(a.state,'armed')
 abrupt.child.kill();await abrupt.exited;abrupt.closeReader();owned.delete(abrupt.child)
 await delay(1250)
 const expired=call(['status']).runs.find((r:any)=>r.run===a.run);assert.equal(expired.state,'expired');assert.equal(expired.cleanup,true);assert.equal(expired.status,'partial')
 assert.equal(await app.page.evaluate(()=>40+2),42);rows.push({hardKill:{run:a.run,state:expired.state,cleanup:expired.cleanup,pageOperable:true}})
 // Closing an unarmed/busy investigation never interferes with the legacy owner's capture.
 const legacy=call(['start','20']).run
 const blocked=await rawClient(save('busy.json',base))
 const refusal=(await blocked.rpc('tools/call',{name:'traceglint_begin_investigation',arguments:{seconds:6}})).result
 assert.equal(refusal.isError,true);assert.match(JSON.stringify(refusal),/CONTROL_BUSY/)
 blocked.child.stdin!.end();const stopped=await blocked.exited;assert.equal(stopped[0],0,blocked.stderr());blocked.closeReader();owned.delete(blocked.child)
 assert.equal(call(['status']).runs.find((r:any)=>r.run===legacy).state,'armed')
 assert.equal(call(['stop',String(legacy)]).cleanup,true);rows.push({foreignActiveUnaffected:true})
 assert.deepEqual(hits,['/api/peer-ignored','/api/network','/api/peer-ignored','/api/console'])
 const path='output/m22-mcp-investigation-'+Date.now()+'.json';writeFileSync(path,JSON.stringify({utc:new Date().toISOString(),sha256:sha,adapter:nativeMcp?'native':'node',hits,rows,limitations:'Task driver was Playwright, not an autonomous model. Tool-schema bytes are not tokens. One local isolated Chromium fixture.'},null,2)+'\n',{flag:'wx'});console.log(path,'actual legacy/modern MCP grant, normal EOF cancellation, abrupt TTL, foreign owner untouched')
}finally{
 for(const p of owned){if(p.exitCode===null){p.kill();await Promise.race([once(p,'exit'),delay(2000)])}}
 try{if(session)cli(session,['detach'])}finally{await app.close();for(const p of files){assert.ok(lstatSync(p).isFile()&&!lstatSync(p).isSymbolicLink()&&dirname(realpathSync.native(p))===realpathSync.native(dir));unlinkSync(p)}rmdirSync(dir)}
}
