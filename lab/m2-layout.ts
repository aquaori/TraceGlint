import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {fixture,target} from './browser.ts'
import {attach,bin} from './client.ts'
const css=['body{font-size:14px}','.shell{font-size:16px}','#panel{font-size:18px}','.tag{font-size:inherit}','@media(max-width:600px){#panel{font-size:24px}}','#complex{--f:14px;font-size:var(--f)}'].join('\n')
const lab=await fixture((q,r)=>{if(q.url==='/layout.css')return r.writeHead(200,{'Content-Type':'text/css'}).end(css);r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><link rel="stylesheet" href="/layout.css"><main id="panel" class="shell"><span class="tag" id="badge">badge</span><span id="complex">complex</span></main>')})
try{
 const a=attach(lab.port),raw=await lab.browser.newBrowserCDPSession()
 try{
  const rp=lab.page;await a.asyncCmd(['bind',(await target(rp)).targetId]);const leased=await a.asyncCmd(['sandbox-open',lab.origin+'/', '90'])
  const sid=(await raw.send('Target.attachToTarget',{targetId:leased.target,flatten:false})).sessionId
  let next=0
  const oracle=async()=>{
   const id=++next;const answer=new Promise<any>((yes,no)=>{
    const timer=setTimeout(()=>{raw.off('Target.receivedMessageFromTarget',handle);no(Error('owned oracle timeout'))},3500)
    const handle=(e:any)=>{if(e.sessionId!==sid)return;const x=JSON.parse(e.message);if(x.id!==id)return;clearTimeout(timer);raw.off('Target.receivedMessageFromTarget',handle);if(x.result?.result?.value)yes(x.result.result.value);else no(Error('fixture not ready'))};raw.on('Target.receivedMessageFromTarget',handle)
   })
   // Independent observer returns only computed width/font and a fixture
   // integrity bit; exact baseline source is known, never inspect a real page.
   await raw.send('Target.sendMessageToTarget',{sessionId:sid,message:JSON.stringify({id,method:'Runtime.evaluate',params:{expression:'[innerWidth,getComputedStyle(document.querySelector("#badge")).fontSize,[...document.styleSheets[0].cssRules].map(r=>r.cssText).join(" ") ]',returnByValue:true}})});return answer
  }
  const before=await oracle(),cases=[]
  const probe=()=>a.asyncCmd(['sandbox',leased.lease,'probe-style','#badge','font-size'])
  const desktop=await probe();assert.equal(desktop.computedPx,18);assert.equal(desktop.restored,true);assert.equal(desktop.winner.sheet,'/layout.css');assert.deepEqual(desktop.winner.ruleIndexPath,[2]);assert.equal(desktop.winner.inheritedDepth,1);assert.deepEqual(await oracle(),before)
  cases.push({viewport:desktop.viewport,computed:desktop.computedPx,winner:desktop.winner,restored:true})
  await a.asyncCmd(['sandbox',leased.lease,'viewport','390','730'])
  const phone=await oracle();assert.equal(phone[0],390);assert.equal(phone[1],'24px')
  const mobile=await probe();assert.equal(mobile.computedPx,24);assert.equal(mobile.winner.activeMedia,true);assert.equal(mobile.winner.inheritedDepth,1);assert.deepEqual(mobile.winner.ruleIndexPath,[4,0]);assert.deepEqual(await oracle(),phone)
  cases.push({viewport:mobile.viewport,computed:mobile.computedPx,winner:mobile.winner,restored:true})
  const uncertain=await a.asyncCmd(['sandbox',leased.lease,'probe-style','#complex','font-size'],5);assert.equal(uncertain.winner,null)
  await a.asyncCmd(['sandbox',leased.lease,'clear']);assert.deepEqual(await oracle(),before)
  assert.equal(await rp.locator('#badge').evaluate(e=>getComputedStyle(e).fontSize),'18px')
  await raw.send('Target.detachFromTarget',{sessionId:sid});assert.equal((await a.asyncCmd(['sandbox',leased.lease,'close'])).disposed,true)
  const data=readFileSync(bin),doc={utc:new Date().toISOString(),chrome:lab.browser.version(),bytes:data.length,sha256:createHash('sha256').update(data).digest('hex'),cases,unsupportedVar:'unknown',independentCSSOMAndComputedRestored:true,borrowedPageUnchanged:true}
  const file='output/m2-layout-'+Date.now()+'.json';mkdirSync('output',{recursive:true});writeFileSync(file,JSON.stringify(doc,null,2)+'\n',{flag:'wx'});console.log(file,JSON.stringify(doc))
 }finally{await raw.detach();await a.asyncCmd(['detach'])}
}finally{await lab.close()}
