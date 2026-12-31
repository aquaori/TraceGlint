import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {setTimeout as delay} from 'node:timers/promises'
import {fixture,target} from './browser.ts'
import {attach,bin} from './client.ts'
import {oracle} from './m3-oracle.ts'
let hits=0
const lab=await fixture((q,r)=>{if(q.url==='/tile'){r.writeHead(200,{'Cache-Control':'public,max-age=3600','Content-Type':'text/plain'}).end(String(++hits));return}
if(q.url==='/ping'){r.writeHead(200,{'Cache-Control':'no-store'}).end('ok');return}r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><button>stable</button>')})
try{const a=attach(lab.port),b=attach(lab.port),br=await lab.browser.newBrowserCDPSession()
try{const id=(await target(lab.page)).targetId;await a.asyncCmd(['bind',id]);await b.asyncCmd(['bind',id]);const l=await a.asyncCmd(['sandbox-open',lab.origin+'/','60']),s=await oracle(br,l.target)
const get=async(source:string)=>{const r=await s.send('Runtime.evaluate',{expression:source,awaitPromise:true,returnByValue:true});assert.ok(!r.exceptionDetails);return r.result.value}
const tile=()=>get('fetch("/tile").then(r=>r.text())'),time=()=>get('(async()=>{const a=performance.now();await(await fetch("/ping")).text();return performance.now()-a})()')
try{const initial=await tile();assert.equal(await tile(),initial);assert.equal(hits,1)
 await a.asyncCmd(['sandbox',l.lease,'cache-off']);assert.notEqual(await tile(),initial);assert.equal(hits,2);await tile();assert.equal(hits,3)
 await a.asyncCmd(['sandbox',l.lease,'clear']);await tile();const warmed=hits;await tile();assert.equal(hits,warmed)
 const before=[await time(),await time(),await time()]
 assert.equal((await a.asyncCmd(['sandbox',l.lease,'throttle','5000','1'],2)).error.code,'INVALID_INPUT')
 assert.equal((await b.asyncCmd(['sandbox',l.lease,'cache-off'],3)).error.code,'CONTROL_BUSY')
 const slow=await a.asyncCmd(['sandbox',l.lease,'throttle','240','1024']);assert.equal(slow.control.networkThrottled,true)
 const throttled=[await time(),await time(),await time()]
 const original=await lab.page.evaluate(async()=>{const s=performance.now();await(await fetch('/ping')).text();return performance.now()-s})
 await a.asyncCmd(['sandbox',l.lease,'clear']);const restored=[await time(),await time(),await time()]
 const median=(x:number[])=>[...x].sort((a,b)=>a-b)[1];assert.ok(median(throttled)>median(before)+150&&median(throttled)>median(restored)+150&&original<median(throttled)-100,JSON.stringify({before,throttled,restored,original}))
 const caps=await a.asyncCmd(['capabilities']);for(const k of ['trace-index','trace-window','heap-compare'])assert.ok(caps.offlineArtifacts[k]);assert.ok(caps.debugger['source-map'])
 await s.close();const gone=await a.asyncCmd(['sandbox',l.lease,'close']);assert.ok(gone.disposed)
 const f='output/m5-control-'+Date.now()+'.json';writeFileSync(f,JSON.stringify({utc:new Date().toISOString(),sha256:createHash('sha256').update(readFileSync(bin)).digest('hex'),chrome:lab.browser.version(),hitsAfterTwoOriginal:1,hitsAfterTwoBypassed:3,warmedCacheSurvived: wWith(warmed,hits),before,throttled,restored,original,disposed:gone.disposed,discovery:true,deniedForeignLease:true},null,2)+'\n',{flag:'wx'});console.log(f,JSON.stringify({before,throttled,restored,original}))
}finally{await delay(10)}
}finally{await br.detach();await a.asyncCmd(['detach']);await b.asyncCmd(['detach'])}
}finally{await lab.close()}
function wWith(a:number,b:number){return a===b}