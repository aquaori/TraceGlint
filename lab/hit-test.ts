// T09 protocol experiment only. The disposable fixture owns the reversible style change.
import assert from 'node:assert/strict'
import {fixture,target} from './browser.ts'
import type {Page} from 'playwright-core'

const css = [
  '#save { position:absolute; left:80px; top:60px; width:120px; height:50px }',
  '#save:disabled { pointer-events:none }',
  '.glass { position:fixed; inset:0; opacity:0; pointer-events:auto }',
  '.passthrough { pointer-events:none }'
].join('\n')
const lab=await fixture((req,res)=>{
  if(req.url==='/sheet.css')return res.writeHead(200,{'Content-Type':'text/css'}).end(css)
  res.writeHead(200,{'Content-Type':'text/html'}).end(`<link rel="icon" href="data:,"><link rel="stylesheet" href="/sheet.css">
    <button id="save">Save</button><div id="shield" class="glass"></div><output></output>
    <script>document.addEventListener("click",e=>document.querySelector("output").textContent=e.target.id)</script>`)
})
async function inspect(page:Page, selector:string){
  const raw=await page.context().newCDPSession(page)
  try {
    const {targetInfo}=await raw.send('Target.getTargetInfo')
    const styles=new Map<string,string>()
    raw.on('CSS.styleSheetAdded',({header})=>styles.set(header.styleSheetId,header.sourceURL))
    await raw.send('DOM.enable')
    await raw.send('CSS.enable')
    const {root}=await raw.send('DOM.getDocument')
    const {nodeId}=await raw.send('DOM.querySelector',{nodeId:root.nodeId,selector})
    assert.ok(nodeId)
    const {model}=await raw.send('DOM.getBoxModel',{nodeId})
    const center=(index:number)=>Math.round((model.border[index]+model.border[index+4])/2)
    const point={x:center(0),y:center(1)}
    const hit=await raw.send('DOM.getNodeForLocation',point)
    const {node}=await raw.send('DOM.describeNode',{backendNodeId:hit.backendNodeId})
    const attrs=node.attributes ?? []
    const index=attrs.findIndex((name,i)=>i%2===0 && name==='id')
    const id=index<0?null:attrs[index+1]
    const hitNode=hit.nodeId
    assert.ok(hitNode)
    const {computedStyle}=await raw.send('CSS.getComputedStyleForNode',{nodeId:hitNode})
    const value=(name:string)=>computedStyle.find(p=>p.name===name)?.value
    const matched=await raw.send('CSS.getMatchedStylesForNode',{nodeId:hitNode})
    const candidates=matched.matchedCSSRules?.flatMap(({rule})=>
      rule.style.cssProperties.filter(p=>p.name==='pointer-events' && p.range && !p.disabled).map(p=>({
        sheet:styles.get(rule.styleSheetId ?? ''),line:p.range!.startLine+1,selector:rule.selectorList.text,value:p.value
      }))) ?? []
    return {targetId:targetInfo.targetId,point,id,opacity:value('opacity'),pointer:value('pointer-events'),candidates}
  } finally {await raw.detach()}
}

try {
  const {page,sibling,origin}=lab
  const a=await target(page)
  const before=await inspect(page,'#save')
  assert.equal(before.targetId,a.targetId)
  assert.deepEqual([before.id,before.opacity,before.pointer],['shield','0','auto'])
  assert.deepEqual(before.candidates,[{sheet:origin+'/sheet.css',line:3,selector:'.glass',value:'auto'}])
  const click=async(p:Page)=>{
    await p.mouse.click(before.point.x,before.point.y)
    return p.locator('output').textContent()
  }
  assert.equal(await click(page),'shield')
  const mask=page.locator('#shield')
  const original=await mask.getAttribute('class')
  assert.ok(original)
  try{
    await mask.evaluate(el=>el.classList.add('passthrough'))
    const after=await inspect(page,'#save')
    assert.equal(after.id,'save')
    assert.equal(await click(page),'save')
    assert.equal(await click(sibling),'shield')
  }finally{
    await mask.evaluate((el,value)=>el.setAttribute('class',value),original)
  }
  assert.deepEqual(await inspect(page,'#save'),before)
  assert.equal(await click(page),'shield')
  console.log('T09',lab.browser.version(),before.point,'shield -> save -> shield, sheet.css:3, sibling unchanged')
}finally{await lab.close()}
