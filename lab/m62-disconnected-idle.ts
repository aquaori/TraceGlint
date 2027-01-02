// Actual borrowed Chromium disconnect and abnormal caller exit, not a mock clock.
import assert from 'node:assert/strict'
import {spawnSync,execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {once} from 'node:events'
import {createHash,randomUUID} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {createConnection,createServer,type Socket,type AddressInfo} from 'node:net'
import {setTimeout as delay} from 'node:timers/promises'
import {fixture,target} from './browser.ts'
import {bin,cli} from './client.ts'

const retentionKey='TRACEGLINT_DISCONNECTED_IDLE_SECONDS'
const expectedReady=(v:any,n:number)=>{
  assert.equal(v.status,'ok');assert.ok(v.session&&Number.isInteger(v.pid))
  assert.deepEqual(v.retention,{state:'connected',idleLimitSeconds:900,connectedIdleSeconds:900,disconnectedIdleSeconds:n,authenticatedActivityRefreshes:true,automaticReconnect:false})
}
function alive(pid:number){try{process.kill(pid,0);return true}catch(e:any){if(e.code==='ESRCH')return false;throw e}}
function childAttach(port:number,idle?:string,abnormal=false){
  // Child owns only the attach launcher, exits nonzero without detach.
  // Session handoff is private stdout in this process, never in the receipt.
  const env={...process.env,TRACEGLINT_SESSION:undefined,[retentionKey]:idle}
  const child=spawnSync(process.execPath,['-e',
    'const {spawnSync}=require("node:child_process"),{writeSync}=require("node:fs"); const r=spawnSync(process.argv[1],["attach","--port",process.argv[2]],{encoding:"utf8",windowsHide:true,timeout:12000});if(r.error)throw r.error;writeSync(1,r.stdout);process.exit(r.status===0?Number(process.argv[3]):r.status)',
    bin,String(port),abnormal?'41':'0'],{env,encoding:'utf8',windowsHide:true,timeout:18000})
  assert.ifError(child.error);assert.equal(child.status,abnormal?41:0)
  return {ready:JSON.parse(child.stdout),callerExit:child.status}
}
async function invalidProbe(port:number){
  for(const invalid of ['4','601','NaN','']){
    const r=spawnSync(bin,['attach','--port',String(port)],{env:{...process.env,TRACEGLINT_SESSION:undefined,[retentionKey]:invalid},encoding:'utf8',windowsHide:true,timeout:3000})
    assert.ifError(r.error);assert.equal(r.status,2);const v=JSON.parse(r.stdout)
    assert.equal(v.error.code,'INVALID_INPUT');assert.equal(v.session,undefined)
  }
}
async function invalidPeer(session:string){
  await new Promise<void>((resolve,reject)=>{
    const socket=createConnection({host:'127.0.0.1',port:Number(session.split('.')[0])});let received=0
    socket.once('connect',()=>socket.write(JSON.stringify([randomUUID(),['status']])+'\n'))
    socket.on('data',b=>received+=b.length)
    socket.once('error',(err:any)=>{if(err.code!=='ECONNREFUSED'&&err.code!=='ECONNRESET')reject(err)})
    socket.setTimeout(1000,()=>socket.destroy())
    socket.once('close',()=>{try{assert.equal(received,0);resolve()}catch(e){reject(e)}})
  })
}
async function admittedReadAtBoundary(session:string,args:string[]){
  // The frame arrives before idle expiry, authenticates shortly after it,
  // still within the pre-existing one-second per-peer framing budget.
  const [port,key]=session.split('.')
  await delay(4500)
  const socket=createConnection({host:'127.0.0.1',port:Number(port)})
  let reply='',closed=false
  const done=new Promise<any>((resolve,reject)=>{socket.setTimeout(2000,()=>socket.destroy(new Error('Boundary read timeout')));socket.once('error',reject);socket.on('data',b=>reply+=b);socket.once('close',()=>{closed=true;try{resolve(JSON.parse(reply))}catch(e){reject(e)}})})
  done.catch(()=>{})
  await once(socket,'connect');socket.write('[')
  await delay(640);assert.equal(closed,false)
  socket.write(JSON.stringify([key,args]).slice(1)+'\n')
  return done
}
async function untilGone(pid:number,ms=9000){const until=performance.now()+ms;while(alive(pid)&&performance.now()<until)await delay(100);assert.equal(alive(pid),false,'Own daemon did not expire')}
async function terminal(session:string){const until=performance.now()+3500;while(performance.now()<until){
 const s=cli(session,['status']).result;if(s.connectionFailed){assert.equal(s.retention.state,'terminal-disconnected');assert.equal(s.retention.idleLimitSeconds,5);return s}await delay(80)
}throw Error('Terminal CDP loss was not observed')}

let hits=0
const handler=(q:any,r:any)=>{if(q.url==='/save'){hits++;r.writeHead(204).end();return}r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><button>save</button><output>idle</output><script>document.querySelector("button").onclick=async()=>{const r=await fetch("/save",{method:"POST"});await r.text();document.querySelector("output").textContent=r.status}</script>')}
const dead=await fixture(handler), keep=await fixture(handler,undefined,false,true)
let deadClosed=false,keepClosed=false
const relaySockets=new Set<Socket>()
let relay:ReturnType<typeof createServer>|undefined
const exec=promisify(execFile)
async function relayed(session:string,args:string[],idle='5'){const p=await exec(bin,args,{env:{...process.env,TRACEGLINT_SESSION:session,[retentionKey]:idle},encoding:'utf8',windowsHide:true,timeout:15000,maxBuffer:16384});return JSON.parse(p.stdout)}
const owned:any[]=[]
const checks:Record<string,unknown>={}
try{
  await invalidProbe(1)
  const abandoned=childAttach(dead.port,'5',true);const a=abandoned.ready;owned.push(a)
  const active=childAttach(dead.port,'5').ready;owned.push(active)
  const healthy=childAttach(keep.port,'5').ready;owned.push(healthy)
  const defaults=childAttach(keep.port).ready;owned.push(defaults);expectedReady(defaults,120)
  assert.equal(cli(defaults.session,['detach']).result.browserClosed,false);await untilGone(defaults.pid,3500)
  for(const r of [a,active,healthy])expectedReady(r,5)
  checks.config={invalidRefused:4,defaultSeconds:120,healthyIdleSeconds:900,overrideSeconds:5,abnormalCallerExit:abandoned.callerExit}
  const saved=cli(a.session,['bind',(await target(dead.page)).targetId]).result
  assert.equal(saved.status,'ok')
  const run=String(cli(a.session,['start','30','--sources','network']).result.run)
  await dead.page.getByRole('button').click()
  await dead.page.waitForFunction(()=>document.querySelector('output')?.textContent==='204')
  const sealed=cli(a.session,['stop',run]).result;assert.equal(sealed.status,'ok')
  const q=['query',run,'requests | where status == 204 | count']
  const count=cli(a.session,q).result;assert.equal(count.rows[0].count,1)
  cli(active.session,['bind',(await target(dead.sibling)).targetId])
  const liveRun=String(cli(active.session,['start','60','--sources','network']).result.run)
  await dead.sibling.getByRole('button').click()
  await dead.sibling.waitForFunction(()=>document.querySelector('output')?.textContent==='204')
  assert.equal(hits,2)
  cli(healthy.session,['bind',(await target(keep.page)).targetId])
  // No status/keepalive on healthy for more than the short disconnected limit.
  const healthyBefore=performance.now()
  await dead.close();deadClosed=true
  const s=await terminal(a.session);assert.equal(s.runs.find((r:any)=>String(r.run)===run).state,'done')
  const activeStatus=await terminal(active.session)
  const ended=activeStatus.runs.find((r:any)=>String(r.run)===liveRun)
  assert.ok(ended);assert.equal(ended.status,'partial');assert.ok(['target_closed','disconnected'].includes(ended.state));assert.equal(typeof ended.cleanup,'boolean')
  assert.equal(cli(active.session,['pages'],6).result.error.code,'DISCONNECTED')
  const lost=cli(a.session,['pages'],6).result;assert.equal(lost.error.code,'DISCONNECTED')
  assert.equal(cli(a.session,q).result.rows[0].count,1)
  await delay(3000);assert.ok(alive(a.pid));assert.equal(cli(a.session,q).result.rows[0].count,1)
  // Read after the first authenticated refresh, beyond the initial limit.
  await delay(3000);assert.ok(alive(a.pid));assert.equal(cli(a.session,q).result.rows[0].count,1)
  await untilGone(active.pid,4000)
  assert.ok(performance.now()-healthyBefore>5000)
  const h=cli(healthy.session,['status']).result
  assert.equal(h.connectionFailed,false);assert.equal(h.retention.state,'connected');assert.equal(h.retention.idleLimitSeconds,900)
  const healthyRun=String(cli(healthy.session,['start','30','--sources','network']).result.run)
  await keep.page.getByRole('button').click();await keep.page.waitForFunction(()=>document.querySelector('output')?.textContent==='204')
  cli(healthy.session,['stop',healthyRun])
  assert.equal(cli(healthy.session,['query',healthyRun,'requests | where status == 204 | count']).result.rows[0].count,1)
  assert.equal(hits,3)
  // Drop only the test-owned TCP relay, not Chromium. This distinguishes a
  // genuinely fenced transport from a closed page or an ordinary short poll.
  relay=createServer(client=>{
    const up=createConnection({host:'127.0.0.1',port:keep.port})
    for(const [sock,other] of [[client,up],[up,client]] as const){relaySockets.add(sock);sock.on('close',()=>{relaySockets.delete(sock);other.destroy()});sock.on('error',()=>other.destroy())}
    client.pipe(up);up.pipe(client)
  })
  relay.listen(0,'127.0.0.1');await once(relay,'listening')
  const relayPort=(relay.address() as AddressInfo).port
  const relayedReady=await relayed('', ['attach','--port',String(relayPort)]);owned.push(relayedReady);expectedReady(relayedReady,5)
  await relayed(relayedReady.session,['bind',(await target(keep.page)).targetId])
  const relayRun=String((await relayed(relayedReady.session,['start','30','--sources','network'])).run)
  await Promise.all([keep.page.waitForResponse(r=>r.url().endsWith('/save')&&r.status()===204),keep.page.getByRole('button').click()])
  await keep.page.waitForFunction(()=>document.querySelector('output')?.textContent==='204')
  for(const sock of relaySockets)sock.destroy()
  const rs=await terminal(relayedReady.session),rr=rs.runs.find((r:any)=>String(r.run)===relayRun)
  assert.equal(rr.state,'disconnected');assert.equal(rr.status,'partial');assert.equal(rr.cleanup,false)
  assert.equal(cli(relayedReady.session,['pages'],6).result.error.code,'DISCONNECTED')
  // The same actual browser accepts a new explicit attach; the old runtime
  // must neither reconnect automatically nor touch it as its evidence expires.
  const fresh=await relayed('', ['attach','--port',String(relayPort)]);owned.push(fresh)
  await relayed(fresh.session,['bind',(await target(keep.page)).targetId])
  const freshStatus=await relayed(fresh.session,['status']);assert.equal(freshStatus.connectionFailed,false)
  assert.equal((await relayed(fresh.session,['detach'])).browserClosed,false);await untilGone(fresh.pid,3500)
  assert.equal(cli(relayedReady.session,['status']).result.connectionFailed,true)
  assert.equal(await keep.page.locator('output').textContent(),'204')
  assert.equal(hits,4)
  // Refresh the original frozen run just before testing unauthenticated peers.
  assert.equal(cli(a.session,q).result.rows[0].count,1)
  const boundary=await admittedReadAtBoundary(a.session,q);assert.equal(boundary.rows[0].count,1)
  const idleAt=performance.now()
  // Deliberately wrong (UUID-but-not-secret) authentication cannot refresh.
  for(let i=0;i<7;i++){await invalidPeer(a.session);await delay(800)}
  await untilGone(a.pid,3000);await untilGone(relayedReady.pid,3000);const goneElapsed=performance.now()-idleAt
  assert.equal(cli(a.session,['status'],6).result.error.code,'IPC_ERROR')
  assert.equal(cli(healthy.session,['detach']).result.browserClosed,false);await untilGone(healthy.pid,3500)
  assert.equal(await keep.page.locator('output').textContent(),'204')
  checks.actual={sealedBeforeLoss:count.rows[0].count,afterLossReads:5,readRefreshBeyondOriginal:true,admittedAuthenticatedFrameAtIdleBoundary:true,
    activeRunTerminal:{status:ended.status,state:ended.state,cleanup:ended.cleanup},newObservationRefused:lost.error.code,
    abandonedDaemonSelfExited:true,activeDaemonSelfExited:true,oldSessionRefused:true,unauthenticatedRefreshRejected:true,
    elapsedAfterLastReadWithBadPeersMs:goneElapsed,independentHealthyDaemonSurvived:true,healthySave204:true,independentServerHits:hits,normalDetachLeftBrowserOpen:true,relayLoss:{state:rr.state,status:rr.status,cleanup:rr.cleanup,freshExplicitAttach:true,oldStayedDisconnected:true,daemonSelfExited:true,actualBrowserStillOpen:true}}
  await keep.close();keepClosed=true
  const receipt={schema:'traceglint.m62-disconnected-idle.v1',nativeSHA:createHash('sha256').update(readFileSync(bin)).digest('hex'),checks,scope:'Real sandboxed loopback Chromium; forced abnormal caller exit after attach, terminal browser shutdown, one active and one sealed run, independent connected daemon. No process termination or personal browser.'}
  const path='output/m62-disconnected-idle-'+Date.now()+'.json';writeFileSync(path,JSON.stringify(receipt,null,2)+'\n');console.log(JSON.stringify({path,checks}))
}finally{
  if(relay){relay.close();for(const sock of relaySockets)sock.destroy()}
  for(const r of owned)if(alive(r.pid)){try{const p=spawnSync(bin,['detach'],{env:{...process.env,TRACEGLINT_SESSION:r.session},encoding:'utf8',windowsHide:true,timeout:5000});assert.ok([0,5,6].includes(p.status??-1));await untilGone(r.pid,5000)}catch{ /* expiry remains bounded; don't kill arbitrary processes */ }}
  if(!deadClosed)await dead.close()
  if(!keepClosed)await keep.close()
}
