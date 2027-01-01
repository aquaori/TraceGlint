// Actual independent pinned DUEL TodoMVC (native localStorage), plus a real
// local HTTP save/reload application with incorrect persisted typed state.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {readFileSync,writeFileSync} from 'node:fs'
import {fixture,target} from './browser.ts'
import {attach,bin} from './client.ts'
const hash=createHash('sha256').update(readFileSync(bin)).digest('hex'),commit='ff43b02e59dfa604386bb382034b2cd07c2bcd8a'
const checkout=process.env.TRACEGLINT_TODOMVC_GIT;if(!checkout)throw Error('Optional official TodoMVC Git fixture not configured.')
const env={...process.env,GIT_NO_LAZY_FETCH:'1',GIT_TERMINAL_PROMPT:'0'}
const pins:Record<string,string>={'index.html':'77975a72ff5f8488ced09139a4acee78181caf2a','cdn/3aba0c24fc2dfb2ef530691bf611672891b75c6d.js':'847a077874c0b08b6f86730266b1af784596e5c8','cdn/b12c1274056c76efb21a375280fdd622eb22b845.css':'c5d7aa6b9187f261a3f5e38c61c111d57a7f26ad'}
const blob=(path:string,pin:string)=>{const value=execFileSync('git',['--no-lazy-fetch','-C',checkout,'show',commit+':'+path],{env,windowsHide:true,timeout:8000,maxBuffer:65536});assert.equal(createHash('sha1').update('blob '+value.length+'\0').update(value).digest('hex'),pin);return value}
assert.ok(blob('license.md','9275d4371020294b6a107e454a0d1819f8b71c31').includes('MIT License'))
const files=new Map(Object.entries(pins).map(([path,pin])=>[path,blob('examples/duel/www/'+path,pin)])),report:any={nativeSha256:hash,upstream:{commit,pins},synthetic:{}}
const shape=JSON.stringify({items:{fields:{title:{text:32},completed:'boolean'}},maxItems:8})
const project=(kind:string,key:string,schema:string)=>['storage-snapshot',kind,key,'--json',schema,'--allow-projected-values']
const compare=(a:any,b:any)=>['storage-diff',a.ref,b.ref,'--allow-projected-values']
const upstream=await fixture((q,r)=>{const path=(q.url??'/').slice(1)||'index.html';r.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'");const data=files.get(path);if(!data){r.writeHead(404).end();return}r.writeHead(200,{'Content-Type':path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':'text/html'}).end(data)})
try{const a=attach(upstream.port),p=upstream.page;try{
 const main=(await target(p)).targetId,peer=(await target(upstream.sibling)).targetId;await a.asyncCmd(['bind',main]);await p.locator('.new-todo').waitFor()
 const sample=async()=>{const v=await a.asyncCmd(project('local','todos-duel',shape));const truth=await p.evaluate(()=>{const raw=localStorage.getItem('todos-duel');return raw===null?null:JSON.parse(raw).map((x:any)=>({title:x.title,completed:x.completed}))});assert.equal(v.present,truth!==null);assert.deepEqual(v.projection?.value??null,truth);assert.equal(v.cleanup,true);return {native:v,independent:truth,ui:await p.locator('.todo-list li').count()}}
 const empty=await sample();assert.equal(empty.native.present,false);assert.equal(empty.ui,0)
 const input=p.locator('.new-todo');await input.fill('first task');await input.press('Enter');await p.waitForFunction(()=>document.querySelectorAll('.todo-list li').length===1)
 const added=await sample();assert.deepEqual(added.independent,[{title:'first task',completed:false}]);assert.equal(added.ui,1)
 const d0=await a.asyncCmd(compare(empty.native,added.native));assert.equal(d0.observedProjectionChanged,true);assert.equal(d0.businessVerdict,'unknown')
 await p.locator('.todo-list li .toggle').check();await p.waitForFunction(()=>document.querySelectorAll('.todo-list li.completed').length===1)
 const done=await sample(),d1=await a.asyncCmd(compare(added.native,done.native));assert.equal(done.independent[0].completed,true);assert.equal(d1.observedProjectionChanged,true)
 await p.reload();await p.locator('.new-todo').waitFor();await p.waitForFunction(()=>document.querySelectorAll('.todo-list li.completed').length===1)
 const loaded=await sample(),d2=await a.asyncCmd(compare(done.native,loaded.native));assert.equal(d2.differentDocument,true);assert.equal(d2.observedProjectionChanged,false);assert.equal(d2.businessVerdict,'unknown');assert.equal(loaded.ui,1)
 assert.equal((await a.asyncCmd(['storage-diff',done.native.ref,loaded.native.ref],3)).error.code,'VALUES_NOT_GRANTED')
 // Canonically identical shape in a different JSON property ordering compares.
 const reordered=JSON.stringify({maxItems:8,items:{fields:{completed:'boolean',title:{text:32}}}}),same=await a.asyncCmd(project('local','todos-duel',reordered));assert.equal((await a.asyncCmd(compare(loaded.native,same))).observedProjectionChanged,false)
 const changedShape=await a.asyncCmd(project('local','todos-duel',JSON.stringify({maxItems:8,items:{fields:{completed:'boolean'}}})));assert.equal((await a.asyncCmd(compare(same,changedShape),2)).error.code,'INCOMPARABLE_SCOPE')
 const presence=await a.asyncCmd(['storage-snapshot','local','todos-duel']);assert.equal((await a.asyncCmd(compare(same,presence),2)).error.code,'INCOMPARABLE_SCOPE')
 await a.asyncCmd(['bind',peer]);const other=await a.asyncCmd(project('local','todos-duel',shape));assert.equal(other.present,false);await a.asyncCmd(['bind',main]);assert.equal((await a.asyncCmd(compare(same,other),2)).error.code,'INCOMPARABLE_SCOPE')
 await p.locator('.clear-completed').click();await p.waitForFunction(()=>document.querySelectorAll('.todo-list li').length===0);const cleared=await sample();assert.deepEqual(cleared.independent,[]);assert.equal(cleared.native.present,true);assert.equal((await a.asyncCmd(compare(loaded.native,cleared.native))).observedProjectionChanged,true)
 await p.reload();await p.locator('.new-todo').waitFor();const final=await sample();assert.deepEqual(final.independent,[]);assert.equal(final.ui,0);assert.equal((await a.asyncCmd(compare(cleared.native,final.native))).observedProjectionChanged,false)
 assert.equal(await upstream.sibling.locator('.todo-list li').count(),0)
 report.upstream={...report.upstream,chrome:upstream.browser.version(),storeKey:'todos-duel',transitions:[empty,added,done,loaded,cleared,final].map(x=>({present:x.native.present,value:x.independent,rendered:x.ui})),diffs:[d0.observedProjectionChanged,d1.observedProjectionChanged,d2.observedProjectionChanged],siblingExcluded:true,reloadConfirmed:true,untouchedDistribution:true}
 }finally{assert.equal((await a.asyncCmd(['detach'])).browserClosed,false)}}finally{await upstream.close()}

// Separate app: actual 204 save and independent server state, but the initial
// implementation forgets to update JSON storage and reload restores old value.
const requests:{revision:number}[]=[],schema=JSON.stringify({fields:{revision:'number',flags:{fields:{enabled:'boolean'}},label:{text:24},tags:{items:{text:12},maxItems:8},blank:'null'}}),make=(revision:number)=>({revision,flags:{enabled:revision===11},label:'draft',tags:[],blank:null})
let serverRevision=7
const app=`const fixed=()=>location.search==='?fixed';const init={revision:7,flags:{enabled:false},label:'draft',tags:[],blank:null,unselected:'FAKE_SECRET'};if(!localStorage.getItem('draft'))localStorage.setItem('draft',JSON.stringify(init));document.querySelector('output').textContent=String(JSON.parse(localStorage.getItem('draft')).revision);document.querySelector('button').onclick=async()=>{const r=await fetch('/save',{method:'PUT',body:'11'});await r.text();if(r.status===204){if(fixed())localStorage.setItem('draft',JSON.stringify({...init,revision:11,flags:{enabled:true}}));document.querySelector('output').textContent='saved'}}`
const lab=await fixture((q,r)=>{r.setHeader('Cache-Control','no-store');if(q.url==='/app.js'){r.writeHead(200,{'Content-Type':'text/javascript'}).end(app);return}if(q.url==='/save'&&q.method==='PUT'){let body='';q.on('data',x=>body+=x);q.on('end',()=>{const revision=Number(body);requests.push({revision});serverRevision=revision;r.writeHead(204).end()});return}r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><button>Save</button><output></output><script src="/app.js"></script>')})
try{const a=attach(lab.port),p=lab.page;try{
 const main=(await target(p)).targetId;await a.asyncCmd(['bind',main]);const snap=()=>a.asyncCmd(project('local','draft',schema))
 for(const fixed of [false,true]){
  await p.evaluate(()=>localStorage.removeItem('draft'));await p.goto(lab.origin+(fixed?'/?fixed':'/'));await p.waitForFunction(()=>document.querySelector('output')?.textContent==='7');serverRevision=7
  const before=await snap();assert.deepEqual(before.projection.value,make(7));const run=String((await a.asyncCmd(['start','20','--sources','network'])).run)
  assert.equal((await a.asyncCmd(project('local','draft',schema),3)).error.code,'CONTROL_BUSY')
  const offset=requests.length;await p.getByRole('button').click();await p.waitForFunction(()=>document.querySelector('output')?.textContent==='saved');const sealed=await a.asyncCmd(['stop',run]);assert.equal(sealed.cleanup,true)
  const net=(await a.asyncCmd(['query',run,'requests | where path == "/save" | select method,status,outcome | take 2'])).rows;assert.deepEqual(net,[{method:'PUT',status:204,outcome:'finished'}]);assert.deepEqual(requests.slice(offset),[{revision:11}]);assert.equal(serverRevision,11)
  await p.reload();await p.waitForFunction(n=>document.querySelector('output')?.textContent===String(n),fixed?11:7)
  const after=await snap(),diff=await a.asyncCmd(compare(before,after));const raw=await p.evaluate(()=>JSON.parse(localStorage.getItem('draft')!));assert.deepEqual(after.projection.value,make(fixed?11:7));assert.equal(raw.revision,fixed?11:7);assert.equal(diff.observedProjectionChanged,fixed);assert.equal(diff.differentDocument,true);assert.equal(diff.businessVerdict,'unknown')
  report.synthetic[fixed?'fixed':'stale']={http:net,server:serverRevision,actualReload:Number(await p.locator('output').textContent()),nativeRevision:after.projection.value.revision,changed:diff.observedProjectionChanged,businessVerdict:diff.businessVerdict}
  const recipe={allowProjectedValues:true,let:[{name:'storage',view:after.ref}],return:{from:'storage',row:0,field:'present'}};assert.equal((await a.asyncCmd(['program',run,JSON.stringify(recipe)],2)).error.code,'SCOPE_MISMATCH')
 }
 assert.equal((await a.asyncCmd(['storage-snapshot','local','draft','--json',schema],3)).error.code,'VALUES_NOT_GRANTED');assert.equal((await a.asyncCmd(['storage-snapshot','local','access_token','--json','"number"','--allow-projected-values'],3)).error.code,'PERMISSION_DENIED');assert.equal((await a.asyncCmd(project('local','profileEmail',schema),3)).error.code,'PERMISSION_DENIED');assert.equal((await a.asyncCmd(project('local','draft','{"fields":{"accessToken":{"text":20}}}'),2)).error.code,'INVALID_INPUT')
 // Real browser storage for malformed, too-large, redacted, wrong-type,
 // empty/null and truncated-list values; no raw strings outside authorized fields.
 const cases:{key:string,raw:string,shape:string,lookup:string,status:number,reason?:string}[]=[
  {key:'malformed',raw:'{broken',shape:'"number"',lookup:'invalid-json',status:5},
  {key:'tooBig',raw:'"'+ 'x'.repeat(4097)+'"',shape:'{"text":128}',lookup:'input-limit',status:5},
  {key:'utf8Big',raw:'"'+ '\u4e2d'.repeat(1400)+'"',shape:'{"text":128}',lookup:'input-limit',status:5},
  {key:'redacted',raw:'"person@example.invalid"',shape:'{"text":32}',lookup:'projection-incomplete',status:5,reason:'redacted'},
  {key:'wrongType',raw:'"false"',shape:'"boolean"',lookup:'projection-incomplete',status:5,reason:'type-mismatch'},
  {key:'overList',raw:'[1,2,3]',shape:'{"items":"number","maxItems":2}',lookup:'projection-incomplete',status:5,reason:'item-limit'},
  {key:'actualNull',raw:'null',shape:'"null"',lookup:'projected',status:0},
  {key:'emptyList',raw:'[]',shape:'{"items":"number","maxItems":2}',lookup:'projected',status:0}]
 const checks=[];for(const c of cases){await p.evaluate(({key,raw})=>localStorage.setItem(key,raw),c);const v=await a.asyncCmd(project('local',c.key,c.shape),c.status);assert.equal(v.present,true);assert.equal(v.lookup,c.lookup);if(c.reason)assert.ok(v.projection.issues.some((i:any)=>i.reason===c.reason));assert.doesNotMatch(JSON.stringify(v),/person@example.invalid|FAKE_SECRET|\b[x]{50}\b/);checks.push({key:c.key,lookup:v.lookup,status:v.status,reason:c.reason??null})}
 const base=await snap();await p.evaluate(()=>localStorage.setItem('draft',JSON.stringify({revision:'wrong',flags:{enabled:true},label:'draft',tags:[],blank:null})));const bad=await a.asyncCmd(project('local','draft',schema),5),uncertain=await a.asyncCmd(compare(base,bad),5);assert.equal(uncertain.observedProjectionChanged,null);assert.equal(uncertain.businessVerdict,'unknown')
 await p.evaluate(()=>{sessionStorage.setItem('draft','0');localStorage.setItem('draft','0')});const session=await a.asyncCmd(project('session','draft','"number"')),local=await a.asyncCmd(project('local','draft','"number"'));assert.equal(session.projection.value,0);assert.equal((await a.asyncCmd(compare(local,session),2)).error.code,'INCOMPARABLE_SCOPE')
 report.synthetic.guards=checks;report.synthetic.partialComparison=uncertain;report.synthetic.sessionChecked=true;report.synthetic.noArbitraryImport=true
 }finally{assert.equal((await a.asyncCmd(['detach'])).browserClosed,false)}}finally{await lab.close()}
const output='output/m50-storage-json-'+Date.now()+'.json';writeFileSync(output,JSON.stringify(report,null,2)+'\n',{flag:'wx'});console.log(output,JSON.stringify({sha:hash,upstream:report.upstream.transitions,stale:report.synthetic.stale,fixed:report.synthetic.fixed,guards:report.synthetic.guards,partialComparison:report.synthetic.partialComparison.observedProjectionChanged}))
