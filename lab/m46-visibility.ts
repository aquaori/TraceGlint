// Original pinned TodoMVC UI behavior and synthetic CSS controls, independent page truth.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {fixture,target} from './browser.ts'
import {attach,bin} from './client.ts'
import {todoHandler,cache,commit} from './todomvc-resources.ts'
import type {Page} from 'playwright-core'

const hash=createHash('sha256').update(readFileSync(bin)).digest('hex')
const report:any={nativeSHA256:hash,upstreamCommit:commit,scope:'actual untouched upstream TodoMVC and separately generated synthetic CSS counterexamples; point-in-time computed styles, not universal visibility or clickability',upstream:{},synthetic:{}}
const blocker=(v:any,reason:string,depth?:number)=>v.blockers.some((r:any)=>r.reason===reason&&(depth===undefined||r.depth===depth))
async function oracle(p:Page,selector:string){return p.locator(selector).evaluate(e=>{
 const chain:{tag:string,computed:Record<string,string|number>}[]=[];let n:Element|null=e
 while(n){const style=getComputedStyle(n);chain.push({tag:n.localName,computed:{display:style.display,visibility:style.visibility,opacity:Number(style.opacity),'content-visibility':style.contentVisibility}});n=n.parentElement}
 return {chain,rects:e.getClientRects().length,scrollY:window.scrollY}
})}
function verify(actual:any,truth:Awaited<ReturnType<typeof oracle>>){
 assert.equal(actual.ancestorChainComplete,truth.chain.length<=12);assert.equal(actual.elements.length,Math.min(truth.chain.length,12));assert.equal(actual.cleanup,true)
 assert.deepEqual(actual.elements.map((e:any)=>e.computed),truth.chain.slice(0,12).map(e=>e.computed))
}
const lab=await fixture(todoHandler(()=>{}))
try{const a=attach(lab.port),p=lab.page;try{
 const pageId=(await target(p)).targetId;await a.asyncCmd(['bind',pageId]);const inspect=async(s:string)=>{const v=await a.asyncCmd(['visibility',s]);assert.equal(v.target,pageId);const truth=await oracle(p,s);verify(v,truth);return {v,truth}}
 const model=()=>p.evaluate(()=>{let rows:{completed:boolean}[]=[];new (window as any).app.Store('javascript-es5').findAll((data:any)=>rows=data);return {all:rows.length,completed:rows.filter(x=>x.completed).length,rendered:document.querySelectorAll('.todo-list li').length}})
 assert.deepEqual(await model(),{all:0,completed:0,rendered:0})
 const empty=await inspect('.toggle-all-label');assert.equal(empty.v.elements[0].computed.display,'flex');assert.equal(empty.truth.rects,0);assert.ok(blocker(empty.v,'display-none',2));assert.equal(empty.v.elements[2].tag,'main');assert.equal(empty.v.candidateRules.filter((r:any)=>r.depth===2&&r.property==='display'&&r.value==='none'&&r.sourceKind==='inline').length,1)
 await p.locator('.new-todo').fill('one retained item');await p.locator('.new-todo').press('Enter');await p.waitForFunction(()=>document.querySelectorAll('.todo-list li').length===1)
 assert.deepEqual(await model(),{all:1,completed:0,rendered:1})
 const nonempty=await inspect('.toggle-all-label');assert.equal(nonempty.v.result,'no-supported-blocker-observed');assert.ok(nonempty.truth.rects>0)
 const notCompleted=await inspect('.clear-completed');assert.ok(blocker(notCompleted.v,'display-none',0));assert.equal(notCompleted.truth.rects,0)
 // Actual upstream editing class activates a same-origin stylesheet rule on
 // the view itself. Independently map its returned 1-based CSS line.
 await p.locator('.todo-list li label').dblclick();await p.locator('.edit').waitFor({state:'visible'});
 const editing=await inspect('.view');assert.ok(blocker(editing.v,'display-none',0));assert.equal(editing.truth.rects,0)
 const sheet=cache.get('index.css')!.toString('utf8').split(/\r?\n/)
 const editRules=editing.v.candidateRules.filter((r:any)=>r.sourceKind==='stylesheet'&&r.sheet==='/index.css'&&r.property==='display'&&r.value==='none')
 assert.ok(editRules.some((r:any)=>sheet[r.line-1].trim().startsWith('display: none')),'no verified stylesheet candidate')
 await p.locator('.edit').press('Escape');await p.locator('.todo-list li .toggle').check();await p.waitForFunction(()=>document.querySelectorAll('.todo-list li.completed').length===1)
 const completed=await inspect('.clear-completed');assert.equal(completed.v.result,'no-supported-blocker-observed');assert.ok(completed.truth.rects>0);assert.deepEqual(await model(),{all:1,completed:1,rendered:1})
 await p.locator('.clear-completed').click();await p.waitForFunction(()=>document.querySelectorAll('.todo-list li').length===0);const cleared=await inspect('.toggle-all-label');assert.ok(blocker(cleared.v,'display-none',2));assert.equal(cleared.truth.rects,0);assert.deepEqual(await model(),{all:0,completed:0,rendered:0});assert.equal(await lab.sibling.locator('.todo-list li').count(),0)
 report.upstream={chrome:lab.browser.version(),empty,nonempty,notCompleted,editing,completed,cleared,modelTransitions:['0/0','1/0','1/1','0/0'],independentCssLine:editRules.map((r:any)=>r.line),siblingUnchanged:true}
 }finally{assert.equal((await a.asyncCmd(['detach'])).browserClosed,false)}}finally{await lab.close()}

const moving='<div>'.repeat(6)+'<button id="moving">moving</button>'+'</div>'.repeat(6)
const deep='<div style="display:none">'+'<div>'.repeat(14)+'<button id="deep">deep</button>'+'</div>'.repeat(15)
const html='<link rel="icon" href="data:,"><link rel="stylesheet" href="/FAKE_SECRET.css?FAKE_SECRET"><div id="fade" style="opacity:0"><button id="fadeChild" data-private="FAKE_SECRET">private</button></div><div style="visibility:hidden"><button id="inherited">inherited</button><button id="override" style="visibility:visible">override</button></div><div style="display:contents;opacity:0"><button id="contentsChild">contents</button></div><button id="offscreen" style="position:absolute;top:100000px">far</button><x-fake-secret id="privateTag" style="display:none">FAKE_SECRET</x-fake-secret><div class="duplicate"></div><div class="duplicate"></div><button id="rule">rule</button>'+moving+'<x-closed></x-closed><iframe src="/child"></iframe>'+deep+'<script>customElements.define("x-closed",class extends HTMLElement{constructor(){super();this.attachShadow({mode:"closed"}).innerHTML=\'<button id="closed">FAKE_SECRET</button>\'}})</script>'
const synthetic=await fixture((q,r)=>{if(q.url?.startsWith('/FAKE_SECRET.css'))r.writeHead(200,{'Content-Type':'text/css'}).end('#rule {display:none}');else if(q.url==='/child')r.writeHead(200,{'Content-Type':'text/html'}).end('<button id="foreign">foreign</button>');else r.writeHead(200,{'Content-Type':'text/html'}).end(html)})
try{const a=attach(synthetic.port),p=synthetic.page;try{
 assert.equal((await a.asyncCmd(['visibility','#fadeChild'],4)).error.code,'AMBIGUOUS_TARGET');await a.asyncCmd(['bind',(await target(p)).targetId]);const get=async(s:string,code=0)=>{const v=await a.asyncCmd(['visibility',s],code),truth=await oracle(p,s);verify(v,truth);return {v,truth}}
 const fade=await get('#fadeChild');assert.ok(blocker(fade.v,'opacity-zero',1));assert.equal(fade.truth.chain[1].computed.opacity,0)
 const inherit=await get('#inherited');assert.ok(blocker(inherit.v,'target-computed-visibility',0));assert.ok(inherit.v.candidateRules.some((r:any)=>r.depth===1&&r.property==='visibility'&&r.value==='hidden'))
 const override=await get('#override');assert.equal(override.v.result,'no-supported-blocker-observed');assert.equal(override.truth.chain[1].computed.visibility,'hidden');assert.equal(override.truth.chain[0].computed.visibility,'visible')
 const contents=await get('#contentsChild');assert.equal(contents.v.result,'no-supported-blocker-observed');assert.equal(contents.truth.chain[1].computed.display,'contents');assert.equal(contents.truth.chain[1].computed.opacity,0)
 const off=await get('#offscreen');assert.equal(off.v.result,'no-supported-blocker-observed');assert.equal(off.truth.scrollY,0);assert.equal(await p.evaluate(()=>scrollY),0)
 const priv=await get('#privateTag');assert.equal(priv.v.elements[0].tag,null);assert.ok(blocker(priv.v,'display-none',0));assert.doesNotMatch(JSON.stringify(priv.v),/x-fake-secret|FAKE_SECRET/)
 const rule=await get('#rule');assert.ok(blocker(rule.v,'display-none',0));assert.ok(rule.v.candidateRules.some((r:any)=>r.sourceKind==='unlocated-matched'&&r.sheet===null));assert.doesNotMatch(JSON.stringify(rule.v),/FAKE_SECRET/)
 const capped=await get('#deep',5);assert.equal(capped.v.status,'partial');assert.equal(capped.v.ancestorChainComplete,false);assert.equal(capped.v.result,'no-supported-blocker-observed');assert.ok(capped.truth.chain.some((x,i)=>i>=12&&x.computed.display==='none'))
 for(const [s,error]of [['#missing','NODE_NOT_FOUND'],['.duplicate','AMBIGUOUS_NODE'],['#closed','NODE_NOT_FOUND'],['#foreign','NODE_NOT_FOUND'],['#fadeChild,#override','INVALID_INPUT']]){
  const v=await a.asyncCmd(['visibility',s],2);assert.equal(v.error.code,error)
 }
 const run=String((await a.asyncCmd(['start','10','--sources','network'])).run);try{assert.equal((await a.asyncCmd(['visibility','#override'],3)).error.code,'CONTROL_BUSY')}finally{await a.asyncCmd(['stop',run])}
 assert.equal(await synthetic.sibling.locator('#moving').getAttribute('style'),null)
 // A background tab can throttle its interval and make a two-read
 // inspection legitimately stable. Foreground the owned page and verify the
 // test-only timer is actually advancing; keep successes rather than forcing
 // every asynchronous sample to be a failure.
 await p.bringToFront();await p.evaluate(()=>{const el=document.getElementById('moving')!,w=window as any;w.__visibilityTicks=0;w.__visibilityTimer=setInterval(()=>{el.style.visibility=++w.__visibilityTicks%2?'hidden':'visible'},1)})
 const attempts:any[]=[];let changing:any
 try{
  await p.waitForFunction(()=>(window as any).__visibilityTicks>=5)
  for(let i=0;i<4;i++){
   const before=await p.evaluate(()=>(window as any).__visibilityTicks),v=await a.asyncCmd(['visibility','#moving'],[0,4,5]),after=await p.evaluate(()=>(window as any).__visibilityTicks)
   attempts.push({status:v.status,code:v.error?.code??null,ticks:after-before})
   if(v.error?.code==='STALE_REF'){changing=v;break}
   if(v.status==='ok'){assert.equal(v.cleanup,true);assert.equal(v.schema,'traceglint.visibility.v1')}
  }
  assert.ok(changing,'no actual observed stale mutation in the bounded foreground trial')
 }finally{await p.evaluate(()=>{clearInterval((window as any).__visibilityTimer);document.getElementById('moving')!.style.visibility='visible'})}
 const stable=await get('#moving');assert.equal(stable.v.result,'no-supported-blocker-observed')
 report.synthetic={fade,inherit,override,contents,offscreen:off,privateTag:priv,hiddenPath:rule,capped,changing:{code:changing.error.code,attempts},stable,guards:['no binding','missing/ambiguous/non-simple','closed root and foreign child selectors excluded','active capture refused','no scroll or mutation','sibling unchanged','changing DOM refused and stable fresh lookup']}
 }finally{assert.equal((await a.asyncCmd(['detach'])).browserClosed,false)}}finally{await synthetic.close()}
const output='output/m46-visibility-'+Date.now()+'.json';writeFileSync(output,JSON.stringify(report,null,2)+'\n',{flag:'wx'});console.log(output,JSON.stringify({upstream:Object.keys(report.upstream),synthetic:Object.keys(report.synthetic),nativeSHA256:hash}))
