// Production CLI vs independent application click owner, including negative cases.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {fixture,target} from './browser.ts'
import {attach,bin} from './client.ts'
const css=[
'body {margin:0;height:3000px}',
'#save {position:absolute;left:100px;top:390px;width:140px;height:70px;padding:0;transform:rotate(8deg)}',
'#save span {position:absolute;inset:0;display:grid;place-items:center}',
'.glass {position:fixed;inset:0;pointer-events:auto;opacity:0}',
'.decor {pointer-events:auto}',
'.pass {pointer-events:none}',
'#child {position:fixed;inset:0;width:100vw;height:100vh;border:0}'
].join('\n')
const lab=await fixture((q,r)=>{
 if(q.url?.startsWith('/sheet.css'))return r.writeHead(200,{'Content-Type':'text/css'}).end(css)
 if(q.url==='/frame')return r.writeHead(200,{'Content-Type':'text/html'}).end('<html><body style="height:100vh">FAKE_SECRET</body></html>')
 return r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><link rel="stylesheet" href="/sheet.css?FAKE_SECRET"><button id="save"><span>FAKE_SECRET</span></button><div class="glass decor" id="shield" data-private="FAKE_SECRET"></div><script>document.addEventListener("click",e=>document.body.dataset.last=e.target.closest("button")?"button":e.target.id)</script>')
})
try{
 const {page,sibling}=lab,a=attach(lab.port), pageId=(await target(page)).targetId, results:Record<string,unknown>={}
 try{
  await a.asyncCmd(['hit-test','#save'],4);await a.asyncCmd(['bind',pageId])
  await page.evaluate(()=>scrollTo(0,300))
  const compare=()=>a.asyncCmd(['hit-test','#save','--suspect','#shield'])
  if(process.env.TRACEGLINT_LAB_DIAG==='1'){
    const z=await page.context().newCDPSession(page)
    try{
      await z.send('DOM.enable');await z.send('CSS.enable')
      const {root}=await z.send('DOM.getDocument',{depth:1});const {nodeIds}=await z.send('DOM.querySelectorAll',{nodeId:root.nodeId,selector:'#save'})
      const quad=(await z.send('DOM.getBoxModel',{nodeId:nodeIds[0]})).model.border
      const x=Math.round((quad[0]+quad[2]+quad[4]+quad[6])/4),y=Math.round((quad[1]+quad[3]+quad[5]+quad[7])/4)
      const {cssVisualViewport}=await z.send('Page.getLayoutMetrics')
      console.log('fixture geometry',quad,x,y,cssVisualViewport)
      for(const at of [{x,y},{x,y,includeUserAgentShadowDOM:false,ignorePointerEventsNone:false},{x,y:y+300},{x,y:Math.max(0,y-300)}]){try{const h=await z.send('DOM.getNodeForLocation',at);console.log('independent hit',at,Boolean(h.nodeId))}catch(e){console.log('fixture protocol error',String(e))}}
    }finally{await z.detach()}
  }
  const first=await compare()
  const oracle=await page.locator('#save').evaluate(e=>{const r=e.getBoundingClientRect(),x=Math.round(r.x+r.width/2),y=Math.round(r.y+r.height/2);return {x,y,hit:document.elementFromPoint(x,y)?.id}})
  assert.equal(oracle.hit,'shield')
  assert.deepEqual(first.point,{x:oracle.x,y:oracle.y});assert.equal(first.target,pageId)
  assert.equal(first.relation,'other');assert.equal(first.suspectIsHit,true);assert.equal(first.hitTag,'div')
  assert.deepEqual(first.computed,{'opacity':0,'pointer-events':'auto'})
  const lines=first.candidateRules.filter((r:any)=>r.property==='pointer-events').map((r:any)=>[r.sheet,r.line])
  assert.deepEqual(lines,[['/sheet.css',4],['/sheet.css',5]]);assert.equal(first.cleanup,true)
  const click=async()=>{await page.mouse.click(oracle.x,oracle.y);return page.locator('body').getAttribute('data-last')}
  assert.equal(await click(),'shield')
  await page.locator('#shield').evaluate(e=>e.classList.add('pass'))
  const after=await compare();assert.equal(after.suspectIsHit,false);assert.equal(after.relation,'descendant');assert.equal(await click(),'button')
  await page.locator('#shield').evaluate(e=>e.classList.remove('pass'))
  const again=await compare();assert.deepEqual(again,first);assert.equal(await click(),'shield')
  results.overlay={point:first.point,rules:lines,relation:[first.relation,after.relation,again.relation],actualClick:['shield','button','shield']}
  assert.equal(await sibling.locator('#shield').getAttribute('class'),'glass decor')
  await a.asyncCmd(['hit-test','#missing'],2);await a.asyncCmd(['hit-test','#save,div'],2)
  await page.evaluate(()=>document.body.append(document.createElement('span')))
  assert.equal((await a.asyncCmd(['hit-test','span'],2)).error.code,'AMBIGUOUS_NODE')
  await page.evaluate(()=>scrollTo(0,1800))
  assert.equal((await a.asyncCmd(['hit-test','#save'],2)).error.code,'NOT_VISIBLE');assert.equal(await page.evaluate(()=>scrollY),1800)
  await page.evaluate(()=>scrollTo(0,300))
  const run=String((await a.asyncCmd(['start'])).run)
  assert.equal((await a.asyncCmd(['hit-test','#save'],3)).error.code,'CONTROL_BUSY')
  assert.equal((await a.asyncCmd(['stop',run])).cleanup,true)
  await page.evaluate(async()=>{const f=document.createElement('iframe');f.id='child';f.src='/frame';await new Promise<void>(resolve=>{f.onload=()=>resolve();document.body.append(f)})})
  const boundary=await a.asyncCmd(['hit-test','#save'],2);assert.equal(boundary.error.code,'OUT_OF_SCOPE')
  await page.locator('#child').evaluate(e=>e.remove());assert.equal((await compare()).suspectIsHit,true)
  await page.goto(lab.origin+'/?new=1');await page.evaluate(()=>scrollTo(0,300));assert.equal((await compare()).cleanup,true)
  results.guards=['no binding','missing/invalid/ambiguous selector','offscreen/no scrolling','active capture busy','child excluded','new document fresh lookup','same-URL sibling unchanged']
  const file='output/m2-dom-'+Date.now()+'.json'
  mkdirSync('output',{recursive:true});writeFileSync(file,JSON.stringify({utc:new Date().toISOString(),chrome:lab.browser.version(),sha256:createHash('sha256').update(readFileSync(bin)).digest('hex'),results},null,2)+'\n',{flag:'wx'});console.log(file,JSON.stringify(results))
 }finally{await a.asyncCmd(['detach'])}
}finally{await lab.close()}
