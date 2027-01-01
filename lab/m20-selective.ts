// Real Chromium acceptance: each selected CDP domain, exact browser identity,
// observed zeros vs unobserved, actual program/SDK and portable evidence.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync,mkdtempSync,realpathSync,lstatSync,unlinkSync,rmdirSync} from 'node:fs'
import {join,dirname,resolve} from 'node:path'
import {createRequire} from 'node:module'
import {setTimeout as delay} from 'node:timers/promises'
import {fixture,target} from './browser.ts'
import {attach,bin,cli} from './client.ts'
import {openEvidenceReader,parseSealedSummary,EvidenceError} from '../sdk/evidence.mjs'

const sha=createHash('sha256').update(readFileSync(bin)).digest('hex')
const dir=mkdtempSync(join(realpathSync.native('output'),'m20-selective-')),files:string[]=[]
const save=(name:string,v:unknown)=>{const p=join(dir,name);writeFileSync(p,JSON.stringify(v),{flag:'wx'});files.push(p);return p}
const backend:string[]=[]
const app=await fixture((q,r)=>{
 r.setHeader('Cache-Control','no-store')
 if(q.url?.startsWith('/api/')){backend.push(q.url);r.writeHead(503,{'Content-Type':'text/plain'}).end('synthetic unavailable');return}
 r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><output>idle</output><script>window.act=async id=>{const r=await fetch("/api/"+id,{method:"PUT"});await r.text();console.info("attempt",id);document.querySelector("output").textContent=String(r.status);return r.status}</script>')
})
const runId=(r:any)=>String(r.run)
const expectMissing=(e:any)=>e instanceof EvidenceError&&e.code==='NOT_CAPTURED'
const combined='let n = network.requests | count\nlet c = console.events | count\nassert observed: n.count == 1\nassert noConsole: c.count == 0\nreturn {requests:n.count,console:c.count}'
const cOnly='let c = console.events | count\nlet n = network.requests | count\nassert consoleObserved: c.count == 1\nassert noRequests: n.count == 0\nreturn {console:c.count,requests:n.count}'
let a:ReturnType<typeof attach>|undefined
const reports:any[]=[]
try{
 a=attach(app.port);const call=a.asyncCmd,pageId=(await target(app.page)).targetId
 await call(['bind',pageId])
 assert.equal((await call(['start','20','--sources','both'],2)).error.code,'INVALID_INPUT')
 const ordinary=runId(await call(['start','20']));await app.page.evaluate(()=> (window as any).act('normal'));await call(['stop',ordinary])
 const prime=await app.page.evaluate(()=> (window as any).act('before'));assert.equal(prime,503) // excluded by arming
 const n=runId(await call(['start','20','--sources','network']))
 assert.equal((await call(['watch-open',n,'2000',JSON.stringify({source:'console.events',min:1})],5)).error.code,'NOT_CAPTURED')
 const nw=await call(['watch-open',n,'4000',JSON.stringify({source:'network.requests',where:[['status','==',503]],min:1})])
 await app.sibling.evaluate(()=> (window as any).act('peer'))
 assert.equal(await app.page.evaluate(()=> (window as any).act('network')),503)
 assert.equal(await app.page.locator('output').innerText(),'503')
 assert.equal((await call(['await',nw.watch,'2500'])).state,'matched')
 const ended=await call(['stop',n]);assert.equal(ended.coverage.requests,1);assert.equal(ended.coverage.console,null);assert.equal(ended.coverage.sourceDrops.console,null);assert.equal(ended.status,'ok');assert.equal(ended.cleanup,true)
 const exported=await call(['export',n]);assert.equal(exported.scope.contract,7);assert.equal(exported.counts.requests,1);assert.equal(exported.counts.console,null);assert.equal(exported.counts.httpErrors,1)
 const scope=await call(['query',n,'run.coverage | where sourceName == "console.events" | select enabled,observedRows,sourceDrops'])
 assert.deepEqual(scope.rows,[{enabled:false,observedRows:null,sourceDrops:null}])
 assert.equal((await call(['query',n,'console.events | count'],5)).error.code,'NOT_CAPTURED')
 const prog=await call(['glint-program',n,'metadata',combined],5);assert.equal(prog.verdict,'unknown');assert.deepEqual(prog.result,{requests:1,console:null});assert.equal(prog.assertions[0].verdict,'pass');assert.equal(prog.assertions[1].verdict,'unknown');assert.equal(prog.bindings[1].state,'not-captured')
 const checks=save('checks.json',[{metric:'requests',op:'eq',value:1},{metric:'console',op:'eq',value:0}])
 const bundle=await call(['case-bundle',n,checks]);const replay=cli('',['case-replay',save('case.json',bundle)],5).result;assert.equal(replay.verdict,'unknown');assert.equal(replay.checks[0].verdict,'pass');assert.equal(replay.checks[1].observed,null)
 const fake=structuredClone(bundle);fake.summary.counts.console=0;assert.equal(cli('',['case-replay',save('forged.json',fake)],2).result.error.code,'INVALID_EVIDENCE')
 assert.throws(()=>parseSealedSummary(JSON.stringify(fake.summary)),(e:any)=>e.code==='INCONSISTENT_EVIDENCE')
 const empty=runId(await call(['start','20','--sources','network']));await call(['stop',empty]);assert.equal((await call(['query',empty,'network.requests | count'])).rows[0].count,0)
 const delta=await call(['compare',n,empty]);assert.equal(delta.comparisonContract,'traceglint.bound-scope.v7');assert.equal(delta.delta.requests,-1);assert.equal(delta.delta.console,null)
 assert.equal((await call(['compare',ordinary,n],2)).error.code,'INCOMPARABLE_SCOPE')
 const c=runId(await call(['start','20','--sources','console']))
 assert.equal((await call(['watch-open',c,'2000',JSON.stringify({source:'network.requests',min:1})],5)).error.code,'NOT_CAPTURED')
 const cw=await call(['watch-open',c,'4000',JSON.stringify({source:'console.events',where:[['level','==','info']],min:1})])
 await app.sibling.evaluate(()=> (window as any).act('peer-console'))
 await app.page.evaluate(()=> (window as any).act('console'))
 assert.equal((await call(['await',cw.watch,'2500'])).state,'matched')
 const ce=await call(['stop',c]);assert.equal(ce.coverage.console,1);assert.equal(ce.coverage.requests,null);assert.equal(ce.status,'ok')
 const cx=await call(['export',c]);assert.equal(cx.counts.requests,null);assert.equal(cx.counts.httpErrors,null);assert.equal(cx.counts.console,1)
 assert.equal((await call(['query',c,'network.requests | count'],5)).error.code,'NOT_CAPTURED')
 const cp=await call(['glint-program',c,'metadata',cOnly],5);assert.deepEqual(cp.result,{console:1,requests:null});assert.equal(cp.verdict,'unknown')
 assert.equal((await call(['compare',n,c],2)).error.code,'INCOMPARABLE_SCOPE')
 // SDK direct IPC, exact same frozen evidence and typed nulls; no separate semantics.
 // Use another daemon independently in the scope tests without touching these runs.
 // The CLI helper exposes no token, so use a separate explicit attach for SDK parity below.
 reports.push({network:ended,networkExport:exported,unobservedScope:scope.rows,program:prog,replay,delta,console:ce,consoleExport:cx,consoleProgram:cp})
 const second=cli('',['attach','--port',String(app.port)]).result.session
 try{
  cli(second,['bind',pageId])
  const r=cli(second,['start','20','--sources','console']).result.run
  await app.page.evaluate(()=>console.info('separate metadata'))
  await delay(100)
  cli(second,['stop',String(r)])
  const empty2=cli(second,['start','20','--sources','console']).result.run
  cli(second,['stop',String(empty2)])
  const reader=await openEvidenceReader({executable:bin,sha256:sha,session:second,runs:[r,empty2],adHocRuns:[r]})
  try{
   const s=await reader.summary(r);assert.equal(s.counts.requests,null);assert.equal(s.counts.console,1);assert.equal(s.scope.networkEnabled,false);assert.equal(s.scope.consoleEnabled,true)
   assert.equal((await reader.count(r,{source:'console.events'})).observed,1)
   await assert.rejects(reader.count(r,{source:'network.requests'}),expectMissing)
   await assert.rejects(reader.aggregate(r,{source:'network.requests',group:'statusClass'}),expectMissing)
   const v=await reader.runGlint(r,cOnly);assert.deepEqual(v.result,{console:1,requests:null});assert.equal(v.verdict,'unknown')
   const d=await reader.compare(r,empty2);assert.equal(d.delta.console,-1);assert.equal(d.delta.requests,null)
   reports.push({sdk:{summary:s,program:v,delta:d.delta,disabledCountAggregateDenied:true}})
  }finally{reader.close()}
  if(process.env.TRACEGLINT_TEST_MCP==='1'){
   const prefix=resolve(process.env.TRACEGLINT_MCP_PREFIX??'output/m6-official-mcp-oracle'),req=createRequire(join(prefix,'package.json')),{Client}=req('@modelcontextprotocol/client'),{StdioClientTransport}=req('@modelcontextprotocol/client/stdio')
   const grant=save('grant.json',{schema:'traceglint.mcp.sealed-session.v1',executable:bin,sha256:sha,runs:[{id:r,metadataQuery:true,adHocProgram:true}]})
   const client=new Client({name:'traceglint-selective-oracle',version:'0.1.0'},{versionNegotiation:{mode:'legacy'}})
   const transport=new StdioClientTransport({command:process.execPath,args:[join(prefix,'node_modules','traceglint-evidence-mcp','server.mjs'),'--session-manifest',grant],env:{TRACEGLINT_SESSION:second},stderr:'pipe'})
   try{
    await client.connect(transport)
    const summary=await client.callTool({name:'traceglint_read_summary',arguments:{ref:'r1'}});assert.ok(!summary.isError);assert.equal(summary.structuredContent.counts.requests,null);assert.equal(summary.structuredContent.counts.console,1)
    const unavailable=await client.callTool({name:'traceglint_query_metadata',arguments:{ref:'r1',source:'network.requests'}});assert.equal(unavailable.isError,true);assert.match(JSON.stringify(unavailable),/NOT_CAPTURED/)
    const program=await client.callTool({name:'traceglint_run_glint',arguments:{ref:'r1',source:cOnly}});assert.ok(!program.isError);assert.equal(program.structuredContent.verdict,'unknown');assert.deepEqual(program.structuredContent.result,{console:1,requests:null})
    reports.push({mcp:{version:client.getNegotiatedProtocolVersion(),summary:summary.structuredContent,unknownProgram:program.structuredContent,disabledSourceDenied:true}})
   }finally{await client.close()}
  }
 }finally{cli(second,['detach'])}
 // The network-only identity boundary does not require Runtime domain.
 const reload=runId(await call(['start','20','--sources','network']));await app.page.reload();await app.page.evaluate(()=> (window as any).act('reload'))
 const reloadEnd=await call(['stop',reload],[0,5]);assert.equal(reloadEnd.epoch,2);assert.equal(reloadEnd.state,'done');assert.ok((await call(['query',reload,'network.requests | where path == "/api/reload" | count'],[0,5])).rows[0].count===1)
 const crossed=runId(await call(['start','20','--sources','console']));await app.page.goto(app.origin.replace('127.0.0.1','localhost'));await delay(50)
 const closed=await call(['stop',crossed],5);assert.equal(closed.state,'scope_changed');assert.equal(closed.cleanup,true);assert.equal(closed.status,'partial')
 reports.push({reload:reloadEnd,crossed:closed})
 assert.deepEqual(backend,['/api/normal','/api/before','/api/peer','/api/network','/api/peer-console','/api/console','/api/reload'])
 const path='output/m20-selective-'+Date.now()+'.json';writeFileSync(path,JSON.stringify({utc:new Date().toISOString(),sha256:sha,backend,reports},null,2)+'\n',{flag:'wx'});console.log(path,'selected sources, disabled unknown, observed zero, portable/SDK and navigation boundaries passed')
}finally{
 try{if(a)await a.asyncCmd(['detach'])}finally{await app.close();for(const p of files){assert.ok(lstatSync(p).isFile()&&!lstatSync(p).isSymbolicLink()&&dirname(realpathSync.native(p))===realpathSync.native(dir));unlinkSync(p)}rmdirSync(dir)}
}
