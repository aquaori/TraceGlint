// Existing, separately authored TodoMVC distribution. No lifecycle scripts or
// external website links/analytics; each served business resource is pinned.
import assert from 'node:assert/strict'
import {todoHandler,cache,sha,commit} from './todomvc-resources.ts'
import {readFileSync,writeFileSync} from 'node:fs'
import {fixture,target} from './browser.ts'
import {attach,bin} from './client.ts'
let requests=0;const lab=await fixture(todoHandler(()=>{requests++}))
try{const a=attach(lab.port),p=lab.page;try{await a.asyncCmd(['bind',(await target(p)).targetId]);await p.waitForLoadState('networkidle');const count=requests
 const before=await a.asyncCmd(['storage-snapshot','local','javascript-es5']);const run=(await a.asyncCmd(['start','45'])).run
 await p.locator('.new-todo').fill('fixture item');await p.locator('.new-todo').press('Tab');await p.locator('.todo-list li').waitFor();assert.equal(await p.locator('.todo-list li label').innerText(),'fixture item');assert.equal(await lab.sibling.locator('.todo-list li').count(),0)
 await p.locator('.todo-list .toggle').check();assert.equal(await p.locator('.todo-list li.completed').count(),1)
 const seal=await a.asyncCmd(['stop',String(run)]);const rows=(await a.asyncCmd(['query',String(run),'network.requests | count'])).rows;assert.equal(requests,count);assert.equal(rows[0].count,0)
 const state=await a.asyncCmd(['accessibility','.toggle']);assert.equal(state.role,'checkbox');assert.equal(state.states.checked,'true')
 const after=await a.asyncCmd(['storage-snapshot','local','javascript-es5']);assert.equal(before.present,false);assert.equal(after.present,false);assert.equal(await p.evaluate(()=>localStorage.getItem('javascript-es5')),null)
 await p.reload();assert.equal(await p.locator('.todo-list li').count(),0)
 const f='output/m5-todomvc-'+Date.now()+'.json';writeFileSync(f,JSON.stringify({utc:new Date().toISOString(),sha256:sha(readFileSync(bin)),upstream:'tastejs/todomvc examples/javascript-es5 committed distribution',commit,hashes:Object.fromEntries([...cache].map(([f,b])=>[f,sha(b)])),websiteOnlyBaseScriptReplaced:true,chrome:lab.browser.version(),network:{observed:rows[0].count,serverBetweenArmAndSeal:0,status:seal.status},ui:{rowAdded:true,rowChecked:true,role:state.role,checked:state.states.checked,otherContextUnaffected:true,rowsAfterReload:0},storage:{before,after,independentValueAbsent:true},interpretation:'This actual upstream uses MemoryStorage, not browser localStorage. An empty network query was correct but did not mean the UI action failed.'},null,2)+'\n',{flag:'wx'});console.log(f)
 }finally{await a.asyncCmd(['detach'])}}finally{await lab.close()}
