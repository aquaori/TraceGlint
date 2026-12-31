// Existing, separately authored TodoMVC distribution. No lifecycle scripts or
// external website links/analytics; each served business resource is pinned.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {fixture,target} from './browser.ts'
import {attach,bin} from './client.ts'
const checkout=process.env.TRACEGLINT_TODOMVC_GIT;if(!checkout)throw Error('Optional official TodoMVC Git fixture not configured.')
const commit='ff43b02e59dfa604386bb382034b2cd07c2bcd8a',pins:Record<string,string>={"index.html":"0ca3f66d8bc9646cd5a565ef305875660270b53c","app.js":"c4bc5924db337b2cfe37f284c9892e2091206745","store.js":"2493c12aa2cf14ac5a8b6a8e1c89e07f34dc0259","controller.js":"229b19dde9700b91898ba1b23f1faad31e384f07","view.js":"b34323332f9f72c2719b64f0723d4dd70aa55e5b","model.js":"2268fe853901948354b96904dfb6e4b467ddffca","helpers.js":"de93a88f2dca3b777d9478e4750487f45aa20e3d","template.js":"fca160f3ba26ddcd5dcc8c6ff0574b6ed2bb5dbe","base.css":"da65968a7347fa325c9e59c125be2a2538a2e8ac","index.css":"fcc3da583a420a2c423e86ed1e512d4453e76af7"},cache=new Map<string,Buffer>(),env={...process.env,GIT_NO_LAZY_FETCH:'1',GIT_TERMINAL_PROMPT:'0'},sha=(b:Buffer)=>createHash('sha256').update(b).digest('hex')
const blob=(path:string,object:string)=>{const bytes=execFileSync('git',['--no-lazy-fetch','-C',checkout,'show',commit+':'+path],{env,windowsHide:true,timeout:8000,maxBuffer:65536});assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),object);return bytes}
const license=blob('license.md','9275d4371020294b6a107e454a0d1819f8b71c31');assert.ok(license.includes('MIT License'))
for(const [f,obj]of Object.entries(pins))cache.set(f,blob('examples/javascript-es5/dist/'+f,obj))
let requests=0;const lab=await fixture((req,res)=>{const path=(req.url??'/').slice(1)||'index.html';requests++;res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'")
 if(path==='base.js'){res.writeHead(200,{'Content-Type':'text/javascript'}).end('/* unrelated upstream website analytics/sidebar intentionally not served */');return}
 if(path==='favicon.ico'){res.writeHead(204).end();return}if(!cache.has(path)){res.writeHead(404).end();return}res.writeHead(200,{'Content-Type':path.endsWith('.html')?'text/html':path.endsWith('.css')?'text/css':'text/javascript'}).end(cache.get(path))})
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
