import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {fixture,target} from './browser.ts'
import {attach,bin} from './client.ts'
let variant='idle',assetHits=0
const observed:number[]=[]
const lab=await fixture((q,r)=>{
 r.setHeader('Cache-Control','no-store')
 if(q.url==='/asset'){assetHits++;return r.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({code:3,body:'FAKE_SECRET'}))}
 if(q.url==='/sw.js')return r.writeHead(200,{'Content-Type':'text/javascript'}).end('self.oninstall=e=>self.skipWaiting();self.onactivate=e=>e.waitUntil(self.clients.claim());self.onfetch=e=>{if(new URL(e.request.url).pathname==="/asset")e.respondWith(caches.match(e.request,{cacheName:"fixture-cache"}).then(r=>r||fetch(e.request)))}')
 if(q.url==='/applied'&&q.method==='POST'){let n='';q.on('data',b=>n+=b);return q.on('end',()=>{observed.push(Number(n));r.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({code:Number(n)}))})}
 if(q.url==='/from-db.js')return r.writeHead(200,{'Content-Type':'text/javascript'}).end('const open=indexedDB.open("prefs");open.onsuccess=()=>{const db=open.result;const req=db.transaction("settings","readonly").objectStore("settings").get("scale");req.onsuccess=async function applyFromDatabase(){const n=req.result.value;console.info("preference applied");await(await fetch("/applied",{method:"POST",body:String(n)})).text();document.querySelector("output").textContent=String(n);db.close()}}')
 if(q.url==='/from-local.js')return r.writeHead(200,{'Content-Type':'text/javascript'}).end('(async function applyFromLocal(){const n=Number(localStorage.getItem("scale"));console.info("preference applied");await(await fetch("/applied",{method:"POST",body:String(n)})).text();document.querySelector("output").textContent=String(n)})()')
 r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><output></output>'+(variant==='idle'?'':'<script src="/from-'+variant+'.js"></script>'))
})
try{
 const {page:p}=lab,a=attach(lab.port),result:unknown[]=[]
 try{
  await a.asyncCmd(['bind',(await target(p)).targetId])
  const put=async(n:number)=>{await p.evaluate(n=>new Promise<void>((resolve,reject)=>{const o=indexedDB.open('prefs',1);o.onupgradeneeded=()=>o.result.createObjectStore('settings');o.onerror=()=>reject(Error('fixture database'));o.onsuccess=()=>{const db=o.result,t=db.transaction('settings','readwrite');t.objectStore('settings').put({value:n,private:'FAKE_SECRET'},'scale');t.oncomplete=()=>{db.close();resolve()};t.onerror=()=>reject(Error('fixture write'))}}),n)}
  await p.evaluate(()=>localStorage.setItem('scale','9'));await put(3)
  assert.equal((await a.asyncCmd(['record-snapshot','idb','never-created','settings','scale'])).lookup,'database-missing')
  assert.equal(await p.evaluate(async()=>(await indexedDB.databases()).some(db=>db.name==='never-created')),false)
  const beforeRecord=await a.asyncCmd(['record-snapshot','idb','prefs','settings','scale','--field','value'])
  for(const story of [['db',3],['db',4],['local',9]] as const){
   variant=story[0];if(story[1]===4)await put(4)
   const db=await a.asyncCmd(['record-snapshot','idb','prefs','settings','scale','--field','value']),ls=await a.asyncCmd(['storage-snapshot','local','scale','--integer'])
   assert.equal(ls.integer,9);assert.equal(db.integer,story[1]===3?3:4)
   if(story[1]===4){const d=await a.asyncCmd(['storage-diff',beforeRecord.ref,db.ref]);assert.equal(d.observedProjectionChanged,true);assert.equal(d.businessVerdict,'unknown')}
   const run=String((await a.asyncCmd(['start','30','--read-code','/applied'])).run)
   await p.reload();await p.getByText(String(story[1]),{exact:true}).waitFor();const stop=await a.asyncCmd(['stop',run]);assert.equal(stop.cleanup,true)
   const rows=(await a.asyncCmd(['query',run,'network.requests | where path == "/applied"'])).rows
   assert.equal(rows.length,1);assert.equal(rows[0].code,story[1]);assert.equal(rows[0].initiator.path,'/from-'+story[0]+'.js')
   assert.equal(observed.at(-1),story[1])
   result.push({source:rows[0].initiator.path,function:rows[0].initiator.function,local:ls.integer,idb:db.integer,appliedCode:rows[0].code,visible:Number(await p.locator('output').textContent())})
  }
  // A controlled service worker serves a versioned entry, with independent server truth.
  variant='idle';await p.reload();await p.evaluate(async()=>{const c=await caches.open('fixture-cache');await c.put('/asset',new Response(JSON.stringify({code:1,s:'FAKE_SECRET'}),{headers:{'Content-Type':'application/json'}}));await c.put('/untouched',new Response('sentinel'));await c.put('/large',new Response(JSON.stringify({code:1,s:'x'.repeat(8192)}),{headers:{'Content-Type':'application/json'}}));await navigator.serviceWorker.register('/sw.js');await navigator.serviceWorker.ready})
  await p.waitForFunction(()=>!!navigator.serviceWorker.controller)
  const origin=await(await fetch(lab.origin+'/asset')).json() as {code:number};assert.equal(origin.code,3)
  const beforeNet=assetHits
  assert.equal((await a.asyncCmd(['record-snapshot','cache','fixture-cache','/large','--field','code'],5)).lookup,'budget-exceeded')
  assert.equal((await a.asyncCmd(['record-snapshot','cache','fixture-cache','/absent','--field','code'])).present,false)
  const cacheEvidence=[]
  for(const v of [1,3]){
   if(v===3)await p.evaluate(async()=>{const c=await caches.open('fixture-cache');await c.put('/asset',new Response('{"code":3}',{headers:{'Content-Type':'application/json'}}))})
   const snap=await a.asyncCmd(['record-snapshot','cache','fixture-cache','/asset','--field','code']);assert.equal(snap.integer,v)
   const run=String((await a.asyncCmd(['start','30','--read-code','/asset'])).run)
   const shown=await p.evaluate(async()=>Number((await(await fetch('/asset')).json()).code));assert.equal(shown,v)
   await a.asyncCmd(['stop',run])
   const row=(await a.asyncCmd(['query',run,'network.requests | where path == "/asset"'])).rows[0]
   assert.equal(row.cacheSource,'service_worker');assert.equal(row.code,v);assert.equal(assetHits,beforeNet)
   cacheEvidence.push({cached:snap.integer,observed:row.code,source:row.cacheSource,server:origin.code})
  }
  assert.equal(await p.evaluate(async()=>(await(await caches.match('/untouched'))?.text())), 'sentinel')
  const bytes=readFileSync(bin);const doc={utc:new Date().toISOString(),chrome:lab.browser.version(),sha256:createHash('sha256').update(bytes).digest('hex'),bytes:bytes.length,T11:result,T12:cacheEvidence,caveat:'The synthetic application source and intervention provide read-path evidence. Snapshots alone do not establish which source an arbitrary app used.',guards:['missing database not created','private payload not exported','oversized cache projection partial','unrelated cache entry intact']}
  const file='output/m2-records-'+Date.now()+'.json';mkdirSync('output',{recursive:true});writeFileSync(file,JSON.stringify(doc,null,2)+'\n',{flag:'wx'});console.log(file,JSON.stringify(doc))
 }finally{await a.asyncCmd(['detach'])}
}finally{await lab.close()}
