// Target ownership/control scope holdouts. All pages, frames and workers are test-owned.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import type {AddressInfo} from 'node:net'
import {fixture,target} from './browser.ts'
import {attach,bin} from './client.ts'
const f2=createServer((_,r)=>r.writeHead(200,{'Content-Type':'text/html'}).end('<p>owned foreign origin</p>'));f2.listen(0,'127.0.0.1');await once(f2,'listening');const foreign='http://127.0.0.1:'+(f2.address() as AddressInfo).port
const nested=process.argv.includes('--nested');const registrations:number[]=[]
const lab=await fixture((q,r)=>{if(q.url==='/inner.js'){r.writeHead(200,{'Content-Type':'text/javascript'}).end('onmessage=e=>postMessage({inner:e.data.x*2,kind:"known-independent-grandchild"})');return}
if(q.url==='/outer.js'){r.writeHead(200,{'Content-Type':'text/javascript'}).end('const child=new Worker("/inner.js");child.onmessage=e=>postMessage({outer:e.data.inner+1,kind:e.data.kind});onmessage=e=>child.postMessage(e.data)');return}
if(q.url==='/nested-frame'){r.writeHead(200,{'Content-Type':'text/html'}).end('<iframe src="/child-frame"></iframe>');return}
r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><main>fixture actions</main>')})
try{const a=attach(lab.port)
try{const p=lab.page,origin=lab.origin,anc=(await target(p)).targetId;await a.asyncCmd(['bind',anc]);const run=String((await a.asyncCmd(['start','65','--targets',...(nested?['--nested']:[])])).run)
const launch=async(page:typeof p,x:number)=>page.evaluate(x=>{const w=new Worker('/outer.js');(window as any).m5Outer=w;return new Promise<any>((res,rej)=>{w.onmessage=e=>res(e.data);w.onerror=()=>rej(Error('fixture worker'));w.postMessage({x})})},x)
const live=await launch(p,11),decoy=await launch(lab.sibling,13);assert.deepEqual(live,{outer:23,kind:'known-independent-grandchild'});assert.equal(decoy.outer,27);registrations.push(live.outer,decoy.outer)
for(const url of [origin+'/nested-frame',foreign+'/'])await p.evaluate(url=>new Promise<void>(r=>{const f=document.createElement('iframe');f.onload=()=>r();f.src=url;document.body.append(f)}),url)
await p.locator('iframe').first().waitFor();const frames=p.frames().map(f=>new URL(f.url()).origin);assert.ok(frames.filter(x=>x===origin).length>=3&&frames.includes(foreign))
await delay(100);const stop=await a.asyncCmd(['stop',run],[0,5]),v=await a.asyncCmd(['query',run,'targets.events'],[0,5]);const rows=v.rows,workers=rows.filter((r:any)=>r.kind==='dedicated-worker'&&r.event==='first-seen')
assert.ok(workers.length>=1&&workers.length<=2);if(nested){assert.equal(workers.length,2);const child=workers.find((r:any)=>r.depth===2),parent=workers.find((r:any)=>r.depth===1);assert.equal(child.parentInstance,parent.instance);assert.equal(v.coverage.generations.depth2Subscriptions,1)}assert.equal(v.coverage.generations.foreignFrameContents,'excluded');assert.ok(v.coverage.generations.nestedWorkerCoverage);assert.ok(!JSON.stringify(rows).includes(foreign))
const typed=process.argv.includes('--typed');if(typed){assert.ok(nested);const worker=workers.find((r:any)=>r.depth===2);const numeric=await a.asyncCmd(['query',run,'targets.events | where kind == "dedicated-worker" | where event == "first-seen" | where depth == 2 | where parentInstance == '+worker.parentInstance+' | count'],[0,5]);assert.equal(numeric.rows[0].count,1);const bad=await a.asyncCmd(['query',run,'targets.events | where depth == "2" | count'],[2]);assert.equal(bad.error.code,'TYPE_ERROR');}
const still=await p.evaluate(()=>new Promise<any>(r=>{const w=(window as any).m5Outer;w.onmessage=(e:MessageEvent)=>r(e.data);w.postMessage({x:21})}));assert.equal(still.outer,43)
const old=await a.asyncCmd(['storage-snapshot','local','m5-state']);await p.goto(origin+'/next');await p.evaluate(()=>localStorage.setItem('m5-state','88'));const newp=await a.asyncCmd(['storage-snapshot','local','m5-state']);const diff=await a.asyncCmd(['storage-diff',old.ref,newp.ref],[0,4,5]);assert.equal(old.present,false);assert.equal(newp.present,true)
const running=String((await a.asyncCmd(['start','20'])).run);await p.close();await delay(160);const lost=await a.asyncCmd(['status']);const row=lost.runs.find((r:any)=>String(r.run)===running);assert.ok(row&&row.status==='partial'&&row.state!=='done');assert.equal(await lab.sibling.locator('main').textContent(),'fixture actions')
const f='output/m5-lifecycle-'+Date.now()+'.json';writeFileSync(f,JSON.stringify({utc:new Date().toISOString(),sha256:createHash('sha256').update(readFileSync(bin)).digest('hex'),chrome:lab.browser.version(),optInNested:nested,numericWorkerQueryVerified:typed,workersKnownFromIndependentApplicationHandshake:2,workersFirstSeenByTool:workers.length,relatedFramesIndependent:frames.length,foreignContentsExcluded:true,borrowedSiblingStillFunctional:true,afterDetachEcho:still.outer,scope:v.coverage.generations,earlyHistory:v.coverage.generations.earlierHistory,controlPanel:stop.status,sameOriginStorageDiff:diff.status,closedTargetState:row.state,closedTargetVerdict:row.status},null,2)+'\n',{flag:'wx'});console.log(f,workers.length,frames.length,row.state,row.status)
}finally{await a.asyncCmd(['detach'])}}finally{await lab.close();f2.closeAllConnections();f2.close()}