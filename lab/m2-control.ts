import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {setTimeout as delay} from 'node:timers/promises'
import {fixture,target} from './browser.ts'
import {attach,bin} from './client.ts'
let hits=0
const lab=await fixture((q,r)=>{r.setHeader('Cache-Control','no-store');if(q.url==='/check'){hits++;r.writeHead(200).end('OK');return}r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,">owned fixture')})
try{
 const a=attach(lab.port),b=attach(lab.port),pid=a.pid
 const browser=await lab.browser.newBrowserCDPSession()
 const page=lab.page,real=(await target(page)).targetId
 let killed=false
 try{
  // Independent Playwright owner already controls a route on the borrowed page.
  await page.route('**/borrowed',r=>r.fulfill({body:'owner-retained'}))
  await a.asyncCmd(['bind',real]);await b.asyncCmd(['bind',real])
  assert.equal((await a.asyncCmd(['sandbox',real,'offline'],3)).error.code,'CONTROL_BUSY')
  const original=await page.evaluate(()=>({w:innerWidth,h:innerHeight}))
  const open=async(ttl:number)=>a.asyncCmd(['sandbox-open',lab.origin+'/',String(ttl)])
  const owned=await open(90)
  assert.notEqual(owned.target,real);await b.asyncCmd(['sandbox',owned.lease,'offline'],3)
  const info=(await browser.send('Target.getTargetInfo',{targetId:owned.target})).targetInfo
  assert.notEqual(info.browserContextId,(await target(page)).browserContextId)
  // Non-flattened *second* CDP session for independent oracle; only inspect
  // the fresh context/target created above, and use known local fixture inputs.
  const probe=(await browser.send('Target.attachToTarget',{targetId:owned.target,flatten:false})).sessionId
  let serial=0
  const read=async(expression:string)=>{
   const id=++serial
   const next=new Promise<any>((resolve,reject)=>{
     const timer=setTimeout(()=>{browser.off('Target.receivedMessageFromTarget',on);reject(Error('isolated fixture observation timed out'))},3500)
     const on=(p:any)=>{if(p.sessionId!==probe)return;const v=JSON.parse(p.message);if(v.id!==id)return;clearTimeout(timer);browser.off('Target.receivedMessageFromTarget',on);if(v.error||v.result?.exceptionDetails)reject(Error('isolated observation failed'));else resolve(v.result.result.value)}
     browser.on('Target.receivedMessageFromTarget',on)
   })
   await browser.send('Target.sendMessageToTarget',{sessionId:probe,message:JSON.stringify({id,method:'Runtime.evaluate',params:{expression,awaitPromise:true,returnByValue:true}})});return next
  }
  const fetchIt='fetch("/check",{cache:"no-store"}).then(r=>r.text()).catch(()=>"offline")'
  const before=await read('[innerWidth,innerHeight]')
  assert.equal(await read(fetchIt),'OK')
  await a.asyncCmd(['sandbox',owned.lease,'viewport','390','700'])
  assert.deepEqual(await read('[innerWidth,innerHeight]'),[390,700])
  assert.deepEqual(await page.evaluate(()=>({w:innerWidth,h:innerHeight})),original)
  await a.asyncCmd(['sandbox',owned.lease,'offline'])
  const old=hits;assert.equal(await read(fetchIt),'offline');assert.equal(hits,old)
  assert.equal(await page.evaluate(async()=>await(await fetch('/check')).text()),'OK')
  assert.equal(await page.evaluate(async()=>await(await fetch('/borrowed')).text()),'owner-retained')
  const clear=await a.asyncCmd(['sandbox',owned.lease,'clear']);assert.equal(clear.baselineViewportMatches,true)
  assert.equal(await read(fetchIt),'OK');assert.deepEqual(await read('[innerWidth,innerHeight]'),before)
  await browser.send('Target.detachFromTarget',{sessionId:probe})
  assert.equal((await a.asyncCmd(['sandbox',owned.lease,'close'])).disposed,true)
  const appeared=(id:string)=>browser.send('Target.getTargets').then(r=>r.targetInfos.some(t=>t.targetId===id))
  assert.equal(await appeared(owned.target),false)
  const exp=await open(3);await a.asyncCmd(['sandbox',exp.lease,'offline'])
  const waitGone=async(id:string)=>{for(let i=0;i<75;i++){if(!await appeared(id))return true;await delay(100)}return false}
  assert.equal(await waitGone(exp.target),true);assert.equal((await a.asyncCmd(['status'])).lastSandbox,'expired')
  const crash=await open(30);await a.asyncCmd(['sandbox',crash.lease,'offline'])
  // Kill only the PID just created by lab/client's verified local binary; do
  // not terminate Chrome or any unrelated user/agent process.
  assert.ok(Number.isInteger(pid)&&pid>0);process.kill(pid);killed=true
  assert.equal(await waitGone(crash.target),true)
  assert.equal(await page.evaluate(async()=>await(await fetch('/borrowed')).text()),'owner-retained')
  assert.equal(await appeared(real),true)
  const bytes=readFileSync(bin);const doc={utc:new Date().toISOString(),sha256:createHash('sha256').update(bytes).digest('hex'),bytes:bytes.length,chrome:lab.browser.version(),checks:{borrowedRoute:'unchanged',otherSessionRefused:true,ownedOnlineOfflineCleared:['OK','offline','OK'],viewport:[before,[390,700],before],confirmedDispose:true,ttlDisposed:true,daemonDeathDisposed:true}}
  const file='output/m2-control-'+Date.now()+'.json';mkdirSync('output',{recursive:true});writeFileSync(file,JSON.stringify(doc,null,2)+'\n',{flag:'wx'});console.log(file,JSON.stringify(doc))
 }finally{await browser.detach();if(!killed)await a.asyncCmd(['detach']);await b.asyncCmd(['detach'])}
}finally{await lab.close()}
