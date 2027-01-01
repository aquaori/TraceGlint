// Offline discovery and bounded presets on actual isolated Chromium. Independent
// HTTP server, page state and console observer provide the expected observations.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {setTimeout as delay} from 'node:timers/promises'
import {fixture,target} from './browser.ts'
import {attach,bin,cli} from './client.ts'

const topics=['attach','capture','query','inspect','transport','network','performance','memory','debugging','mcp','glint']
for(const topic of topics)assert.equal(cli('',['help',topic]).result.status,'ok')
assert.match(cli('',['query','--help']).result.help,/capabilities sources/)
assert.equal(cli('',['help','wrong'],2).result.error.code,'HELP_TOPIC')
assert.equal(cli('',['inspect','errors'],2).result.error.code,'RUN_REQUIRED')
const catalog=cli('',['capabilities','sources'])
const full=cli('',['capabilities'])
assert.ok(full.bytes<8192);assert.ok(catalog.bytes<full.bytes)
assert.deepEqual(Object.keys(catalog.result.sources),Object.keys(full.result.sources));for(const [source,fields] of Object.entries(full.result.sources))assert.deepEqual(Object.keys(catalog.result.sources[source]).sort(),(fields as string[]).slice().sort())
assert.equal(catalog.result.textAliases.requests,'network.requests')
assert.equal(catalog.result.textAliases.logs,'console.events')
assert.deepEqual(catalog.result.groups['transport.messages'],['direction','format'])

const backend:number[]=[]
const app=await fixture((q,r)=>{
 r.setHeader('Cache-Control','no-store')
 if(q.url?.startsWith('/api/')){
  const code=Number(q.url.split('/').at(-1));backend.push(code)
  setTimeout(()=>r.writeHead(code).end(code===204?undefined:'test response'),code===503?85:5)
  return
 }
 if(q.url==='/interrupted'){q.socket.destroy();return}
 r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><button>Run</button><output>idle</output><script>async function act(codes){const result=[];for(const c of codes){const r=await fetch("/api/"+c);await r.text();result.push(r.status)}console.error("explicit error");document.querySelector("output").textContent=result.join(",");return result}window.act=act;window.oops=()=>setTimeout(()=>{throw Error("explicit exception")},0);</script>')
})
let a:ReturnType<typeof attach>|undefined
try{
 a=attach(app.port);const cmd=a.asyncCmd
 const targetId=(await target(app.page)).targetId
 await cmd(['bind',targetId])
 let independentErrors=0,independentExceptions=0
 app.page.on('console',v=>{if(v.type()==='error'&&v.text()==='explicit error')independentErrors++})
 app.page.on('pageerror',v=>{if(v.message==='explicit exception')independentExceptions++})
 const run=String((await cmd(['start','20'])).run)
 for(const name of ['errors','failed-requests','http-errors','console-errors','slow-requests'])assert.equal((await cmd(['inspect',name,run],2)).error.code,'SEAL_FIRST')
 assert.deepEqual(await app.page.evaluate(()=> (window as any).act([204,409,503])),[204,409,503])
 await app.page.evaluate(()=> (window as any).oops())
 await delay(150)
 assert.equal(await app.page.locator('output').innerText(),'204,409,503')
 assert.deepEqual(backend,[204,409,503]);assert.equal(independentErrors,1);assert.equal(independentExceptions,1)
 const sealed=await cmd(['stop',run]);assert.equal(sealed.coverage.requests,3);assert.equal(sealed.cleanup,true)
 const stat=await cmd(['inspect','errors',run])
 assert.equal(stat.preset,'errors')
 assert.deepEqual(stat.result,{httpErrors:2,transportFailures:0,consoleErrors:1,consoleExceptions:1})
 const query=' | where status >= 400 | select path,status | take 10'
 const standard=await cmd(['query',run,'network.requests'+query])
 for(const source of ['requests','network','http'])assert.deepEqual((await cmd(['query',run,source+query])).rows,standard.rows)
 const ambiguous=await cmd(['query',run,'ws | count'],2);assert.equal(ambiguous.error.code,'AMBIGUOUS_SOURCE');assert.match(JSON.stringify(ambiguous),/transport.messages/)
 const unknown=await cmd(['query',run,'typo | count'],2);assert.equal(unknown.error.code,'UNKNOWN_SOURCE')
 const prog=await cmd(['glint-program',run,'metadata','let x = requests | where status >= 400 | count\nlet y = logs | where level == "error" | count\nreturn {bad:x.count,errors:y.count}'])
 assert.deepEqual(prog.result,{bad:2,errors:1})
 const blocked=await cmd(['glint-program',run,'metadata','let x = projected | count\nreturn x.count'],3);assert.equal(blocked.error.code,'VALUES_NOT_GRANTED')
 const jsonAlias=await cmd(['plan',run,JSON.stringify({source:'requests',steps:['count']})],2);assert.equal(jsonAlias.error.code,'UNKNOWN_SOURCE')
 const failed=await cmd(['inspect','failed-requests',run])
 assert.deepEqual(failed.results.map((v:any)=>v.kind),['httpErrorResponses','transportFailures'])
 assert.deepEqual(failed.results.map((v:any)=>v.matched),[2,0])
 assert.equal(failed.results[0].first.status,409)
 assert.deepEqual((await cmd(['inspect',failed.results[0].ref])).rows.map((v:any)=>v.status),[409,503])
 const consoleView=await cmd(['inspect','console-errors',run])
 assert.deepEqual(consoleView.results.map((v:any)=>[v.kind,v.matched]),[['errors',1],['exceptions',1]])
 const direct=await cmd(['inspect','http-errors',run]);assert.equal(direct.matched,2)
 const slow=await cmd(['inspect','slow-requests',run,'40'])
 assert.equal(slow.minimumMs,40);assert.ok(slow.rows.some((v:any)=>v.status===503))
 assert.ok(slow.rows.every((v:any)=>v.durationMs>=40))
 assert.deepEqual(slow.rows.map((v:any)=>v.durationMs),slow.rows.map((v:any)=>v.durationMs).sort((a:number,b:number)=>b-a))
 assert.equal((await cmd(['inspect','slow-requests',run,'300001'],2)).error.code,'DURATION_LIMIT')
 const n=String((await cmd(['start','20','--sources','network'])).run)
 await app.page.evaluate(()=> (window as any).act([503]));await cmd(['stop',n])
 const networkOnly=await cmd(['inspect','errors',n],5)
 assert.deepEqual(networkOnly.result,{httpErrors:1,transportFailures:0,consoleErrors:null,consoleExceptions:null})
 assert.equal((await cmd(['inspect','console-errors',n],5)).error.code,'NOT_CAPTURED')
 const c=String((await cmd(['start','20','--sources','console'])).run)
 await app.page.evaluate(()=> (window as any).act([409]));await cmd(['stop',c])
 const consoleOnly=await cmd(['inspect','errors',c],5)
 assert.deepEqual(consoleOnly.result,{httpErrors:null,transportFailures:null,consoleErrors:1,consoleExceptions:0})
 assert.equal((await cmd(['inspect','failed-requests',c],5)).error.code,'NOT_CAPTURED')
 const interrupted=String((await cmd(['start','20','--sources','network'])).run)
 assert.equal(await app.page.evaluate(async()=>{try{await fetch('/interrupted');return false}catch{return true}}),true)
 await delay(100);await cmd(['stop',interrupted])
 const broken=await cmd(['inspect','failed-requests',interrupted],[0,5])
 assert.equal(broken.results[1].matched,1)
 assert.equal(broken.results[1].first.outcome,'failed')
 const brokenCounts=await cmd(['inspect','errors',interrupted],5)
 assert.equal(brokenCounts.result.transportFailures,1)
 assert.equal(brokenCounts.result.consoleErrors,null)
 // Independent known request counts, view access, failed response and transport
 // failure shown separately. Unknown status on interrupted request stays unknown.
 const receipt={sha256:createHash('sha256').update(readFileSync(bin)).digest('hex'),chrome:app.browser.version(),utc:new Date().toISOString(),offlineTopics:topics,fullCatalogBytes:full.bytes,focusedCatalogBytes:catalog.bytes,backend,initialCounts:stat.result,networkOnly:networkOnly.result,consoleOnly:consoleOnly.result,interrupted:brokenCounts.result,slowCount:slow.rows.length,noCaptureFromPreset:true,guards:['active capture rejected','unknown and ambiguous sources are actionable','typed JSON canonical source only','projected alias cannot grant values','unselected remains null']}
 writeFileSync('output/m38-agent-entry-'+Date.now()+'.json',JSON.stringify(receipt,null,2)+'\n',{flag:'wx'})
 console.log(JSON.stringify(receipt))
}finally{try{if(a)await a.asyncCmd(['detach'])}finally{await app.close()}}
