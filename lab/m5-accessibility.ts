import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {fixture,target} from './browser.ts'
import {attach,bin} from './client.ts'
const html='<meta charset="utf-8"><button id="hidden" hidden>FAKE_SECRET</button><div class="dup"></div><div class="dup"></div><x-open></x-open><x-closed></x-closed><script>for(const mode of ["open","closed"]){customElements.define("x-"+mode,class extends HTMLElement{constructor(){super();this.attachShadow({mode}).innerHTML=\'<label><input type="checkbox" id="flag">FAKE_SECRET</label>\'}})}</script>'
const lab=await fixture((_q,r)=>r.writeHead(200,{'Content-Type':'text/html'}).end(html))
try{const a=attach(lab.port),p=lab.page;try{await a.asyncCmd(['bind',(await target(p)).targetId])
 const semantic=()=>a.asyncCmd(['accessibility','#flag','--in-open-shadow','x-open'])
 const ref=p.getByRole('checkbox',{name:'FAKE_SECRET'});assert.equal(await ref.count(),1)
 const before=await semantic();assert.equal(before.role,'checkbox');assert.equal(before.namePresent,true);assert.equal(before.ignored,false);assert.equal(before.states.checked,'false')
 const box=await ref.boundingBox();assert.ok(box);assert.ok(Math.abs(before.box.width-box.width)<1&&Math.abs(before.box.borderQuad[0]-box.x)<1)
 await ref.check();assert.equal(await ref.isChecked(),true);assert.equal(await lab.sibling.getByRole('checkbox').isChecked(),false)
 assert.equal((await semantic()).states.checked,'true')
 const hidden=await a.asyncCmd(['accessibility','#hidden'],[0,5]);assert.equal(hidden.box,null);assert.notEqual(hidden.ignored,false)
 for(const [args,code] of [[['#flag'],'NODE_NOT_FOUND'],[['.dup'],'AMBIGUOUS_NODE'],[['#flag','--in-open-shadow','x-closed'],'UNSUPPORTED']] as const){const out=await a.asyncCmd(['accessibility',...args],[1,2,3,4,5]);assert.ok(JSON.stringify(out).includes(code),JSON.stringify(out))}
 const file='output/m5-accessibility-'+Date.now()+'.json';writeFileSync(file,JSON.stringify({utc:new Date().toISOString(),sha256:createHash('sha256').update(readFileSync(bin)).digest('hex'),chrome:lab.browser.version(),before,hidden,independent:{namedCheckbox:true,toggled:true,siblingUnchanged:true,boxMatched:true,closedRefused:true,ambiguousRefused:true}},null,2)+'\n',{flag:'wx'});console.log(file)
 }finally{await a.asyncCmd(['detach'])}}finally{await lab.close()}
