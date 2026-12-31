import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {fixture,target} from './browser.ts'
import {attach,bin} from './client.ts'
// All writes below are independent actions by the owner of a disposable fixture.
// The Rust CLI under test is read-only; never choose an attached personal profile.
const lab=await fixture((q,r)=>{
 if(q.url==='/sw.js')return r.writeHead(200,{'Content-Type':'text/javascript'}).end('self.addEventListener("activate",e=>e.waitUntil(self.clients.claim()))')
 return r.writeHead(200,{'Content-Type':'text/html','Set-Cookie':'fixtureHttpOnly=FAKE_SECRET; HttpOnly; Path=/; SameSite=Strict'}).end('<link rel="icon" href="data:,"><p>fixture</p>')
})
try{
 const a=attach(lab.port),b=attach(lab.port),p=lab.page,sib=lab.sibling
 try{
  await a.asyncCmd(['bind',(await target(p)).targetId]);await b.asyncCmd(['bind',(await target(sib)).targetId])
  const snap=(kind:string,key:string,int=false,code=0)=>a.asyncCmd(['storage-snapshot',kind,key,...(int?['--integer']:[])],code)
  const diff=(a1:any,a2:any,code=0)=>a.asyncCmd(['storage-diff',a1.ref,a2.ref],code)
  await p.evaluate(()=>{localStorage.setItem('counter','7');localStorage.setItem('label','FAKE_SECRET-private');sessionStorage.setItem('theme','FAKE_SECRET');document.cookie='fixtureVisible=FAKE_SECRET; Path=/; SameSite=Strict'})
  const s1=await snap('local','counter',true),v1=await snap('session','theme')
  assert.equal(s1.present,true);assert.equal(s1.integer,7);assert.equal(v1.integer,null)
  await p.evaluate(()=>localStorage.setItem('counter','11'));await p.reload()
  const s2=await snap('local','counter',true),d=await diff(s1,s2)
  assert.deepEqual([d.before.integer,d.after.integer,d.differentDocument,d.observedProjectionChanged,d.businessVerdict],[7,11,true,true,'unknown'])
  assert.equal(await p.evaluate(()=>localStorage.getItem('counter')),'11')
  assert.equal((await b.asyncCmd(['storage-snapshot','local','counter','--integer'])).present,false)
  await b.asyncCmd(['storage-diff',s1.ref,s2.ref],4);await diff(s1,v1,2)
  const plain=await snap('local','label'),numeric=await snap('local','label',true,5)
  assert.equal(plain.present,true);assert.equal(numeric.present,true);assert.equal(numeric.integer,null)
  assert.equal((await snap('cookie','fixtureVisible')).present,true);assert.equal((await snap('cookie','fixtureHttpOnly')).present,false)
  assert.equal((await snap('local','access_token',false,3)).error.code,'PERMISSION_DENIED')
  assert.equal((await snap('cache','assets',true,2)).error.code,'INVALID_INPUT')
  const absent=await snap('indexed-db','fixtures');assert.equal(absent.present,false)
  await p.evaluate(async()=>{await new Promise<void>((resolve,reject)=>{const r=indexedDB.open('fixtures');r.onsuccess=()=>{r.result.close();resolve()};r.onerror=()=>reject(Error('fixture database unavailable'))});await caches.open('assets');await navigator.serviceWorker.register('/sw.js');await navigator.serviceWorker.ready})
  const present=await snap('indexed-db','fixtures');assert.equal(present.present,true);assert.equal((await diff(absent,present)).observedProjectionChanged,true)
  assert.equal((await snap('cache','assets')).present,true);assert.equal((await snap('service-worker','/')).present,true)
  assert.equal((await a.asyncCmd(['storage-diff',s1.ref,s2.ref],4)).error.code,'EVICTED')
  // Bound data remains readable; a different tab cannot inherit the default context.
  const other=(await target(sib)).targetId;await a.asyncCmd(['bind',other]);const sibling=await snap('indexed-db','fixtures')
  assert.equal(sibling.present,false);assert.equal((await diff(present,sibling,2)).error.code,'INCOMPARABLE_SCOPE')
  const check={chrome:lab.browser.version(),utc:new Date().toISOString(),sha256:createHash('sha256').update(readFileSync(bin)).digest('hex'),checks:{localAcrossReload:[d.before.integer,d.after.integer],differentDocument:d.differentDocument,businessVerdict:d.businessVerdict,session:true,privateStringNotReturned:true,visibleCookie:true,httpOnlyVisibility:'outside projection',indexedDB:[false,true],cache:true,serviceWorker:true,wrongTargetAndEvictionRejected:true}}
  const path='output/m2-storage-'+Date.now()+'.json';mkdirSync('output',{recursive:true});writeFileSync(path,JSON.stringify(check,null,2)+'\n',{flag:'wx'});console.log(path,JSON.stringify(check.checks))
 }finally{try{await a.asyncCmd(['detach'])}finally{await b.asyncCmd(['detach'])}}
}finally{await lab.close()}
