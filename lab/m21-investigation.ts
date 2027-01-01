// Actual one-use SDK and native ticket lifecycle, including loss-after-arm
// recovery over a test-owned loopback relay and same-URL peer interference.
import assert from 'node:assert/strict'
import {randomUUID,createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {createServer,createConnection,type Socket,type AddressInfo} from 'node:net'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'
import {fixture,target} from './browser.ts'
import {bin,cli} from './client.ts'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import type {InvestigationOptions} from '../sdk/evidence.mjs'
const {openInvestigation,EvidenceError}=await import(pathToFileURL(resolve(process.env.TRACEGLINT_SDK_MODULE??'sdk/evidence.mjs')).href) as typeof import('../sdk/evidence.mjs')
const sha=createHash('sha256').update(readFileSync(bin)).digest('hex')
const backend:string[]=[]
const app=await fixture((q,r)=>{
 r.setHeader('Cache-Control','no-store')
 if(q.url?.startsWith('/api/')){backend.push(q.url);r.writeHead(503,{'Content-Type':'text/plain'}).end('synthetic');return}
 r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><output>idle</output><script>window.act=async n=>{const r=await fetch("/api/"+n,{method:"PUT"});await r.text();console.info("diagnosis",n);document.querySelector("output").textContent=String(r.status);return r.status}</script>')
})
const expect=(code:string)=>(e:any)=>e instanceof EvidenceError&&e.code===code
const reports:any[]=[]
const plan='let n = network.requests | where status == 503 | count\nlet c = console.events | count\nassert once: n.count == 1\nassert noConsole: c.count == 0\nreturn {requests:n.count,console:c.count}'
const known='let n = network.requests | count\nassert none: n.count == 0\nreturn n.count'
let session=''
let relay:ReturnType<typeof createServer>|undefined,relaySockets=new Set<Socket>()
let lostTicket:string|undefined,droppedReply=false
try{
 session=cli('',['attach','--port',String(app.port)]).result.session
 const pageId=(await target(app.page)).targetId,peerId=(await target(app.sibling)).targetId
 const call=(args:string[],code=0)=>cli(session,args,code).result
 call(['bind',peerId]) // Explicitly wrong global binding. Investigation's grant wins.
 const opts:InvestigationOptions={executable:bin,sha256:sha,session,targetId:pageId,origin:app.origin,sources:'network',maxSeconds:20,allowAdHocProgram:true}
 await assert.rejects(openInvestigation({...opts,origin:'https://example.com'}),expect('INVALID_CONFIG'))
 await assert.rejects(openInvestigation({...opts,maxSeconds:61}),expect('INVALID_CONFIG'))
 await assert.rejects(openInvestigation({...opts,sha256:'0'.repeat(64)}),expect('BINARY_MISMATCH'))
 const inv=await openInvestigation(opts)
 const contender=await openInvestigation({...opts,targetId:peerId,sources:'console'})
 try{
  assert.equal((await inv.status()).state,'not-started')
  await assert.rejects(inv.arm(21),expect('INVALID_INPUT'))
  const armed=await inv.arm();assert.equal(armed.state,'armed');assert.equal(armed.counts.requests,0);assert.equal(armed.counts.console,null)
  assert.equal(call(['status']).binding[0],peerId)
  assert.equal(call(['status']).runs.find((r:any)=>r.run===armed.run).target,pageId)
  await assert.rejects(inv.summary(),expect('CONTROL_BUSY'))
  await assert.rejects(inv.runGlint(plan),expect('CONTROL_BUSY'))
  await assert.rejects(contender.arm(),expect('CONTROL_BUSY'));assert.equal((await contender.cancel()).state,'not-started')
  assert.equal((await inv.status()).state,'armed')
  const unused=randomUUID();assert.equal(call(['capture-cancel',unused]).state,'not-started')
  assert.equal(call(['capture-arm',unused,pageId,app.origin,'10','both'],2).error.code,'INVESTIGATION_USED')
  assert.equal(call(['capture-status',unused]).state,'not-started')
  // An unrelated ticket's close cannot stop the selected page.
  await app.sibling.evaluate(()=> (window as any).act('peer'));assert.equal(await app.page.evaluate(()=> (window as any).act('main')),503)
  assert.equal(await app.page.locator('output').innerText(),'503')
  const done=await inv.stop();assert.equal(done.state,'done');assert.equal(done.cleanup,true);assert.equal(done.counts.requests,1)
  assert.equal((await inv.stop()).run,done.run);assert.equal((await inv.summary()).counts.console,null)
  const answer=await inv.runGlint(plan);assert.equal(answer.verdict,'unknown');assert.deepEqual(answer.result,{requests:1,console:null})
  assert.equal(answer.assertions[0].verdict,'pass');assert.equal(answer.assertions[1].verdict,'unknown')
  await assert.rejects(inv.runGlint('project within 10 http "/api/main" {code:number}'),expect('GLINT_FORM'))
  await assert.rejects(inv.runGlint('allow projected values\nlet n = network.requests | count\nreturn n.count'),expect('VALUES_NOT_GRANTED'))
  await assert.rejects(inv.arm(),expect('INVESTIGATION_USED'))
  assert.equal((await inv.close()).state,'done');await assert.rejects(inv.status(),expect('CLOSED'))
  assert.equal(call(['status']).binding[0],peerId)
  reports.push({exactTarget:armed,done,program:answer,alienTicketDidNotStop:true,lateArmFenced:true,hostStillBoundToPeer:true})
 }finally{await inv.close();await contender.close()}
 for(const [label,o] of [['wrong-origin',{...opts,origin:app.origin.replace('127.0.0.1','localhost')}],['missing-target',{...opts,targetId:randomUUID().replaceAll('-','')}]] as const){
  const bad=await openInvestigation(o);try{await assert.rejects(bad.arm(),expect('STALE_REF'));assert.equal((await bad.status()).state,'not-started')}finally{await bad.close()}
  reports.push({denied:label})
 }
 // Host already doing regular old-style capture. The SDK may not take it over.
 const old=call(['start','20']).run,blocked=await openInvestigation(opts)
 try{await assert.rejects(blocked.arm(),expect('CONTROL_BUSY'));await blocked.close();assert.equal(call(['status']).runs.find((r:any)=>r.run===old).state,'armed')
  await app.sibling.evaluate(()=> (window as any).act('legacy'));const sealed=call(['stop',String(old)]);assert.equal(sealed.coverage.requests,1);assert.equal(sealed.cleanup,true)
 }finally{await blocked.close()}
 // Simulate exactly one dropped IPC reply *after* the real native arm executed.
 // Relay is owned by this fixture and the bearer never appears in its output.
 const originalPort=Number(session.split('.')[0]),bearer=session.split('.')[1]
 relay=createServer(client=>{
  relaySockets.add(client);client.on('close',()=>relaySockets.delete(client));client.on('error',()=>{})
  let incoming=Buffer.alloc(0)
  client.on('data',fragment=>{
   incoming=Buffer.concat([incoming,fragment])
   if(incoming.length>16384){client.destroy();return}
   if(!incoming.includes(10))return
   client.removeAllListeners('data')
   const request=JSON.parse(incoming.toString('utf8')),isArm=request[1]?.[0]==='capture-arm'&&!droppedReply
   if(isArm)lostTicket=request[1][1]
   const upstream=createConnection({host:'127.0.0.1',port:originalPort})
   relaySockets.add(upstream);upstream.on('close',()=>relaySockets.delete(upstream));upstream.on('error',()=>client.destroy())
   const chunks:Buffer[]=[];upstream.on('connect',()=>upstream.write(incoming));upstream.on('data',b=>chunks.push(b))
   upstream.on('end',()=>{
    const result=Buffer.concat(chunks)
    if(isArm){const actual=JSON.parse(result.toString('utf8'));assert.equal(actual.state,'armed');droppedReply=true;client.end()}
    else client.end(result)
   })
  })
 })
 relay.listen(0,'127.0.0.1');await once(relay,'listening')
 const redirected=await openInvestigation({...opts,session:String((relay.address() as AddressInfo).port)+'.'+bearer})
 try{
  await assert.rejects(redirected.arm(10),expect('TIMEOUT'));assert.equal(droppedReply,true);assert.ok(lostTicket)
  const recovered=await redirected.status();assert.equal(recovered.state,'armed')
  await assert.rejects(redirected.arm(),expect('INVESTIGATION_USED'))
  assert.equal(call(['capture-arm',lostTicket!,pageId,app.origin,'10','network'],2).error.code,'INVESTIGATION_USED')
  await app.page.evaluate(()=> (window as any).act('lost-reply'))
  const recoveredEnd=await redirected.stop();assert.equal(recoveredEnd.run,recovered.run);assert.equal(recoveredEnd.counts.requests,1)
  assert.equal((await redirected.summary()).counts.requests,1)
  reports.push({loss:{recovered,finished:recoveredEnd,noReplay:true}})
 }finally{await redirected.close();await new Promise<void>(resolve=>{relay!.close(()=>resolve());for(const s of relaySockets)s.destroy()});relay=undefined}
 const expired=await openInvestigation({...opts,maxSeconds:1})
 try{
  await expired.arm();await delay(1250)
  const e=await expired.status();assert.equal(e.state,'expired');assert.equal(e.cleanup,true);assert.equal(e.status,'partial')
  const u=await expired.runGlint(known);assert.equal(u.verdict,'unknown')
  reports.push({expiry:e,absenceAssertion:u.verdict})
 }finally{await expired.close()}
 const cancelled=await openInvestigation({...opts,allowAdHocProgram:false,sources:'both'})
 try{
  await cancelled.arm();await app.page.evaluate(()=> (window as any).act('cancel'))
  const c=await cancelled.cancel();assert.equal(c.state,'cancelled');assert.equal(c.status,'partial');assert.equal(c.cleanup,true)
  await assert.rejects(cancelled.runGlint(known),expect('AD_HOC_NOT_GRANTED'));reports.push({cancel:c,adHocDefaultDeny:true})
 }finally{await cancelled.close()}
 const crossed=await openInvestigation(opts)
 try{
  await crossed.arm();await app.page.goto(app.origin.replace('127.0.0.1','localhost'));await delay(75)
  const c=await crossed.status();assert.equal(c.state,'scope_changed');assert.equal(c.status,'partial');assert.equal(c.cleanup,true)
  reports.push({crossOrigin:c})
 }finally{await crossed.close();await app.page.goto(app.origin)}
 const page=await app.page.context().newPage();await page.goto(app.origin)
 const closed=await openInvestigation({...opts,targetId:(await target(page)).targetId})
 try{
  await closed.arm();await page.close();await delay(80)
  const c=await closed.status();assert.equal(c.state,'target_closed');assert.equal(c.status,'partial')
  // CDP may report cleanup unconfirmed when its target closed first. No optimistic success.
  assert.equal(await app.page.evaluate(()=>21+21),42);reports.push({targetClosed:c,originalPageOperable:true})
 }finally{await closed.close()}
 // Seven distinct completed runs evict the recovered run, but cannot reuse ticket.
 assert.equal(call(['capture-status',lostTicket!],4).error.code,'EVICTED')
 assert.equal(call(['capture-arm',lostTicket!,pageId,app.origin,'10','network'],2).error.code,'INVESTIGATION_USED')
 // A bounded ticket registry retains the tombstones that prevent late replay.
 // Exhaust it only on this disposable daemon; no additional CDP subscription.
 const [port,key]=session.split('.')
 const rpc=async(args:string[])=>new Promise<any>((resolve,reject)=>{
  const socket=createConnection({host:'127.0.0.1',port:Number(port)}),parts:Buffer[]=[]
  socket.setTimeout(3000,()=>socket.destroy(Error('registry test timeout')))
  socket.once('error',reject);socket.on('data',b=>parts.push(b));socket.once('end',()=>{try{resolve(JSON.parse(Buffer.concat(parts).toString('utf8')))}catch(e){reject(e)}})
  socket.once('connect',()=>socket.write(JSON.stringify([key,args])+'\n'))
 })
 let extra=0
 for(;extra<=64;extra++){const result=await rpc(['capture-cancel',randomUUID()]);if(result.error){assert.equal(result.error.code,'INVESTIGATION_BUDGET');break}assert.equal(result.state,'not-started')}
 assert.ok(extra>0&&extra<64)
 assert.equal((await rpc(['capture-arm',randomUUID(),pageId,app.origin,'10','network'])).error.code,'INVESTIGATION_BUDGET')
 assert.equal((await rpc(['capture-status',lostTicket!])).error.code,'EVICTED')
 reports.push({registry:{additionalTombstones:extra,limitRefused:true,oldIdentityStillEvicted:true}})
 assert.deepEqual(backend,['/api/peer','/api/main','/api/legacy','/api/lost-reply','/api/cancel'])
 const path='output/m21-investigation-'+Date.now()+'.json'
 writeFileSync(path,JSON.stringify({utc:new Date().toISOString(),sha256:sha,backend,reports},null,2)+'\n',{flag:'wx'})
 console.log(path,'one-shot, exact grant, peer/old capture isolation, lost reply recovery, cancellation fence, expiry, eviction and target closure passed')
}finally{if(relay)await new Promise<void>(resolve=>{relay!.close(()=>resolve());for(const s of relaySockets)s.destroy()});try{if(session)cli(session,['detach'])}finally{await app.close()}}
