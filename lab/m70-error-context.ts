// Real selected-page CORS and business-failure diagnostic evidence, plus actual
// authorized replay and unrelated-page/message/secret negatives. No raw data
// captured/returned by the production tool; all sensitive sentinels synthetic.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import type {AddressInfo} from 'node:net'
import {createHash,randomUUID} from 'node:crypto'
import {writeFileSync,readFileSync,mkdirSync,realpathSync,rmSync,lstatSync,readdirSync} from 'node:fs'
import {join,dirname,basename} from 'node:path'
import {fixture,target} from './browser.ts'
import {attach,bin} from './client.ts'
import {verifyScopedProgram} from './m57-report-oracle.ts'
const out=realpathSync.native('output'),dir=join(out,'m70-context-'+randomUUID()),sha=createHash('sha256').update(readFileSync(bin)).digest('hex')
mkdirSync(dir)
const secret='FAKE_SECRET_CONTEXT_CANARY_A1',other='FAKE_SECRET_CONTEXT_CANARY_B2'
type Mode='blocked'|'allowed'|'credential'|'opaque'|'withheld'|'query'|'message'|'server'
let mode:Mode='blocked',origin='',hits:{method:string,phase:string,client:string|null,status:number}[]=[]
let warningCount=0
const api=createServer((q,r)=>{
 const allowed=q.headers.origin===origin
 if(allowed){
  r.setHeader('Access-Control-Allow-Origin',origin);r.setHeader('Access-Control-Allow-Methods','GET')
  r.setHeader('Access-Control-Allow-Headers',mode==='credential'?'X-Report-Client,X-Debug-Note':'X-Report-Client,Authorization,X-Debug-Note')
  r.setHeader('Access-Control-Max-Age','0')
 }
 r.setHeader('X-Private-Token',other)
 r.setHeader('Cache-Control','no-store')
 const client=typeof q.headers['x-report-client']==='string'?q.headers['x-report-client']:null
 const status=!allowed?403:q.method==='OPTIONS'?204:q.method==='GET'?mode==='server'?503:200:405
 // Independent truth does not retain the synthetic credentials.
 hits.push({method:q.method??'',phase:mode,client:client==='dashboard'?'dashboard':client==='peer'?'peer':client===null?null:'other',status})
 if(status===200)r.writeHead(status,{'Content-Type':'application/json'}).end(JSON.stringify({revision:6,total:68}))
 else r.writeHead(status).end()
});api.listen(0,'127.0.0.1');await once(api,'listening')
const apiOrigin='http://127.0.0.1:'+(api.address() as AddressInfo).port
const app=await fixture((q,r)=>{
 r.setHeader('Cache-Control','no-store')
 if(q.url==='/report.js'){
  r.writeHead(200,{'Content-Type':'application/javascript'}).end(`
 const output=document.querySelector('output');
 document.querySelector('button').onclick=async()=>{
   const headers={'X-Report-Client':window.mode==='withheld'?${JSON.stringify(secret)}:'dashboard',
     'Authorization':${JSON.stringify('Bearer '+secret)},'X-Debug-Note':${JSON.stringify(other)}};
   if(window.mode==='blocked')headers['X-Report-Legacy']='enabled';
   if(window.mode==='opaque')headers['X-Report-42']='enabled';
   try{const res=await fetch(${JSON.stringify(apiOrigin+'/api/report')}+(window.mode==='query'?${JSON.stringify('?id='+secret)}:''),{headers});if(!res.ok)throw Error('unavailable');const data=await res.json();localStorage.setItem('report-summary',JSON.stringify(data));output.textContent='Updated '+data.total;
    if(window.mode==='message')console.warn('report-refresh-unavailable '+${JSON.stringify(secret)});
   }catch{console.warn('report-refresh-unavailable');output.textContent='Cached 12';}
   document.querySelector('button').disabled=true;
 };
 `);return
 }
 if(q.url==='/noise.js'){
  r.writeHead(200,{'Content-Type':'application/javascript'}).end("window.noise=()=>console.warn('report-refresh-unavailable');");return
 }
 if(q.url==='/peer.js'){
  r.writeHead(200,{'Content-Type':'application/javascript'}).end(`
 document.querySelector('button').onclick=async()=>{console.warn('report-refresh-unavailable');const r=await fetch(${JSON.stringify(apiOrigin+'/api/report')},{headers:{'X-Report-Client':'peer'}});document.querySelector('output').textContent='Peer '+r.status}
 `);return
 }
 if(q.url==='/peer'){
  r.writeHead(200,{'Content-Type':'text/html'}).end('<button>Peer</button><output>Idle</output><script src="/peer.js"></script>');return
 }
 r.writeHead(200,{'Content-Type':'text/html'}).end('<button>Refresh</button><output>Ready</output><script>window.mode='+JSON.stringify(mode)+';if(!localStorage.getItem("report-summary"))localStorage.setItem("report-summary",'+"'"+'{"revision":5,"total":12}'+"'"+');</script><script src="/noise.js"></script><script src="/report.js"></script>')
})
origin=app.origin
const page=app.page,peer=app.sibling
await page.goto(origin+'/report');await peer.goto(origin+'/peer')
page.on('console',m=>{if(m.type()==='warning')warningCount++})
const main=(await target(page)).targetId,otherTarget=(await target(peer)).targetId
const a=attach(app.port)
const grant={schema:'traceglint.error-context.v1',targetId:main,pageOrigin:origin,apiOrigin,path:'/api/report',method:'GET',requestHeaders:[{name:'X-Report-Client',publicValues:['dashboard']}],console:{sourcePath:'/report.js',level:'warning',fragments:['report-refresh-unavailable']}}
let current=0
function manifest(v:any){const p=join(dir,'grant-'+(++current)+'.json');writeFileSync(p,JSON.stringify(v),{flag:'wx'});return p}
function noSecrets(v:any){const s=JSON.stringify(v);assert.doesNotMatch(s,/FAKE_SECRET_CONTEXT_CANARY|authorization|x-private-token|x-debug-note|Bearer |\?id=/i)}
async function reset(next:Mode){mode=next;hits=[];warningCount=0;await page.evaluate(()=>localStorage.removeItem('report-summary'));await page.reload();await peer.reload();assert.equal(await page.locator('output').textContent(),'Ready')}
async function act(peerAction=false,noise=false){if(noise)await page.evaluate(()=>{(window as any).noise()});await page.getByRole('button',{name:'Refresh'}).click();await page.waitForFunction(()=>document.querySelector('button')?.disabled);if(peerAction){await peer.getByRole('button',{name:'Peer'}).click();await peer.getByText(/^Peer /).waitFor()}}
async function capture(next:Mode,v:any=grant,peerAction=false,noise=false){
 await reset(next)
 const r=await a.asyncCmd(['start','15','--error-context',manifest(v)]);assert.equal(r.state,'armed')
 assert.equal((await a.asyncCmd(['query',String(r.run),'error_context | take 5'],2)).error.code,'SEAL_FIRST')
 await act(peerAction,noise)
 const s=await a.asyncCmd(['stop',String(r.run)],[0,5]);assert.equal(s.cleanup,true)
 const q=await a.asyncCmd(['query',String(r.run),'error_context | select sourceName,eventSeq,parentSeq,phase,name,present,textValue,diagnosticState | take 20'],[0,5])
 const network=await a.asyncCmd(['query',String(r.run),'requests | select seq,method,path,status,outcome,corsError | take 10'],[0,5])
 const ui=await page.locator('output').textContent(),cache=await page.evaluate(()=>JSON.parse(localStorage.getItem('report-summary')??'null'))
 const result={run:r.run,stat:q.status,sourceComplete:q.sourceComplete,rows:q.rows,network:network.rows,ui,cache,hits:[...hits],warningCount}
 for(const value of [s,q,network])noSecrets(value)
 return result
}
const result:any={nativeSHA:sha}
try{
 await a.asyncCmd(['bind',main])
 for(const bad of [
  {...grant,targetId:otherTarget},{...grant,pageOrigin:apiOrigin},{...grant,apiOrigin:'https://example.test'},
  {...grant,path:'/api/report?x=1'},{...grant,requestHeaders:[{name:'authorization'}]},
  {...grant,requestHeaders:[{name:'X-API-Key',publicValues:['abc']}]},
  {...grant,requestHeaders:[{name:'x-report-client'},{name:'X-Report-Client'}]},
  {...grant,console:{...grant.console,fragments:['report-refresh-unavailable','report-refresh']}}
 ]){
  const r=await a.asyncCmd(['start','15','--error-context',manifest(bad)],[2,3]);assert.equal(r.status,'error')
 }
 // A fresh independent Agent tried ordinary start 60 twice against the
 // explicit error context; this must remain refused but explain correct usage.
 const retryGrant=manifest(grant)
 const tooLong=await a.asyncCmd(['start','60','--error-context',retryGrant],3)
 assert.equal(tooLong.error.code,'PERMISSION_DENIED')
 assert.match(tooLong.error.next,/1\.\.30 seconds.*start 30 --error-context GRANT\.json/)
 assert.equal((await a.asyncCmd(['status'])).runs.length,0)
 await reset('blocked')
 const retry=await a.asyncCmd(['start','30','--error-context',retryGrant])
 assert.equal(retry.state,'armed')
 await act()
 await a.asyncCmd(['stop',String(retry.run)],[0,5])
 const retryEvidence=await a.asyncCmd(['query',String(retry.run),'error_context | select phase,name,textValue | take 12'],[0,5])
 assert.ok(retryEvidence.rows.some((r:any)=>r.phase==='cors-failed-header'&&r.name==='x-report-legacy'))
 result.ttlCorrection={wrong60Refused:true,correct30Armed:true,actualEvidence:true}
 const blocked=await capture('blocked',grant,true,true)
 result.blocked=blocked;console.log('blocked',JSON.stringify(blocked))
 assert.equal(blocked.ui,'Cached 12');assert.equal(blocked.cache.total,12)
 assert.equal(blocked.hits.filter(h=>h.method==='GET'&&h.client==='dashboard').length,0)
 assert.equal(blocked.hits.filter(h=>h.method==='GET'&&h.client==='peer'&&h.status===200).length,1)
 const discovery=blocked.rows.filter((r:any)=>r.phase==='cors-failed-header')
 assert.equal(discovery.length,1);assert.equal(discovery[0].name,'x-report-legacy');assert.equal(discovery[0].diagnosticState,'observed')
 const request=blocked.rows.find((r:any)=>r.phase==='request'&&r.name==='x-report-client')
 assert.equal(request?.present,true);assert.equal(request?.textValue,'dashboard')
 const warning=blocked.rows.filter((r:any)=>r.phase==='console-fragment')
 assert.equal(warning.length,1);assert.equal(warning[0].textValue,'report-refresh-unavailable');assert.equal(warning[0].parentSeq,null);assert.equal(blocked.warningCount,2)
 assert.equal(blocked.network.filter((r:any)=>r.method==='GET').length,1)
 // Same selected field queried from the existing typed IR. Exact host scope
 // independently supplies separate read authority; default readable metadata
 // never implies permission to this new source.
 const program='let d = error_context | where phase == "cors-failed-header" | select name,eventSeq | take 1\nlet w = error_context | where phase == "console-fragment" | select textValue | take 1\nlet n = requests | where outcome == "failed" | count\nreturn {header:d.name,warning:w.textValue,failed:n.count}'
 const direct=await a.asyncCmd(['query',String(blocked.run),program],[0,5]);noSecrets(direct)
 assert.equal(direct.result?.header,'x-report-legacy')
 const inspect=await a.asyncCmd(['inspect','failed-requests',String(blocked.run)],[0,5]);noSecrets(inspect)
 assert.equal(inspect.next.kind,'read-only-glint')
 const prefix="traceglint query "+blocked.run+" '"
 assert.ok(inspect.next.command.startsWith(prefix)&&inspect.next.command.endsWith("'"))
 // No shell evaluation: use the exact literal suggested Glint body as the
 // existing CLI query parameter, not a string-built shell command.
 const advised=await a.asyncCmd(['query',String(blocked.run),inspect.next.command.slice(prefix.length,-1)],[0,5])
 assert.equal(advised.result.failedHeader,'x-report-legacy');assert.equal(advised.result.consoleFragment,'report-refresh-unavailable');assert.equal(advised.result.transportFailures,1)
 result.advice={actualExecute:true,sameEvidence:direct.result.header===advised.result.failedHeader&&direct.result.warning===advised.result.consoleFragment&&direct.result.failed===advised.result.transportFailures,sourceCount:advised.bindings.length,kind:inspect.next.kind}
 assert.equal(result.advice.sameEvidence,true)
 // Fresh independent trial naturally chose the general inspect errors.
 // Same optional read-only suggestion now appears here as well; the
 // unknown HTTP status still makes the original metadata binding partial.
 const basicInspect=await a.asyncCmd(['inspect','errors',String(blocked.run)],[0,5])
 assert.equal(basicInspect.status,'partial');assert.equal(basicInspect.result.transportFailures,1)
 assert.equal(basicInspect.next.command,inspect.next.command)
 result.advice.generalPresetPreservesPartial=true

 result.scoped=await verifyScopedProgram(a,String(blocked.run),['diagnostics.errors','network.requests'],program,direct,main,'let s = worker_requests | count\nreturn s.count')
 // Repeat with explicit additional field only after first diagnosis.
 const replay=await capture('blocked',{...grant,requestHeaders:[...grant.requestHeaders,{name:'x-report-legacy',publicValues:['enabled']}]})
 result.expanded=replay;console.log('expanded',JSON.stringify(replay))
 assert.equal(replay.rows.find((r:any)=>r.phase==='request'&&r.name==='x-report-legacy')?.textValue,'enabled')
 assert.equal(replay.rows.find((r:any)=>r.phase==='preflight-response'&&r.name==='x-report-legacy')?.present,false)
 const allowed=await capture('allowed',grant,true)
 assert.equal(allowed.ui,'Updated 68');assert.equal(allowed.cache.total,68);assert.equal(allowed.hits.filter(h=>h.method==='GET'&&h.client==='dashboard'&&h.status===200).length,1)
 assert.equal(allowed.rows.filter((r:any)=>r.phase==='cors-failed-header'||r.phase==='console-fragment').length,0)
 await page.reload();assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('report-summary')??'null').total),68)
 result.allowed=allowed
 const credential=await capture('credential')
 assert.equal(credential.ui,'Cached 12')
 assert.ok(credential.rows.some((r:any)=>r.phase==='cors-failed-header'&&r.name===null&&r.diagnosticState==='withheld'))
 assert.equal(credential.sourceComplete,false);result.credential=credential
 const opaque=await capture('opaque')
 assert.ok(opaque.rows.some((r:any)=>r.phase==='cors-failed-header'&&r.name===null));result.opaque=opaque
 const withheld=await capture('withheld')
 assert.equal(withheld.rows.find((r:any)=>r.phase==='request')?.textValue,null);assert.equal(withheld.sourceComplete,false);result.withheld=withheld
 const query=await capture('query')
 assert.equal(query.rows.length,0);assert.equal(query.sourceComplete,false);result.query=query
 const message=await capture('message')
 assert.ok(message.rows.some((r:any)=>r.phase==='console-fragment'&&r.diagnosticState==='withheld'&&r.textValue===null));assert.equal(message.sourceComplete,false);result.message=message
 const server=await capture('server')
 assert.ok(server.network.some((r:any)=>r.status===503));assert.equal(server.ui,'Cached 12');assert.equal(server.rows.filter((r:any)=>r.phase==='cors-failed-header').length,0);result.server=server
 await reset('blocked')
 const ungranted=await a.asyncCmd(['start','15','--include-origin',apiOrigin]);await act();await a.asyncCmd(['stop',String(ungranted.run)],[0,5])
 assert.equal((await a.asyncCmd(['query',String(ungranted.run),'error_context | take 5'],5)).error.code,'NOT_CAPTURED')
 const general=await a.asyncCmd(['inspect','failed-requests',String(ungranted.run)],[0,5])
 assert.equal(general.next.kind,'read-only-glint');assert.ok(!general.next.command.includes('error_context'))
 await reset('blocked')
 const networkOnly=await a.asyncCmd(['start','15','--sources','network']);await act();await a.asyncCmd(['stop',String(networkOnly.run)],[0,5])
 const noHint=await a.asyncCmd(['inspect','failed-requests',String(networkOnly.run)],[0,5]);assert.equal(noHint.next,undefined);assert.equal((await a.asyncCmd(['inspect','errors',String(networkOnly.run)],[0,5])).next,undefined)
 // The grant cannot survive navigation/document mismatch, even same origin.
 await reset('blocked')
 const reload=await a.asyncCmd(['start','15','--error-context',manifest(grant)]);await act();await page.reload();await a.asyncCmd(['stop',String(reload.run)],[0,5])
 assert.equal((await a.asyncCmd(['query',String(reload.run),'error_context | take 5'],5)).error.code,'NOT_CAPTURED')
 result.negatives={invalidGrants:8,ungranted:true,reload:true,activeRefused:true,neighborAndNoiseExcluded:true,canariesAbsent:true}
 const f=join(out,'m70-error-context-'+Date.now()+'.json');writeFileSync(f,JSON.stringify(result,null,2)+'\n',{flag:'wx'})
 console.log(JSON.stringify({receipt:f,actualContext:true,scopeParity:result.scoped.replies.map((x:any)=>x.entry),negative:result.negatives,advice:result.advice}))
}finally{
 try{a.cmd(['detach'])}finally{await app.close();api.closeAllConnections();await new Promise<void>(r=>api.close(()=>r()))}
 assert.equal(dirname(realpathSync.native(dir)),out);assert.ok(basename(dir).startsWith('m70-context-'));for(const n of readdirSync(dir)){const f=join(dir,n);assert.ok(lstatSync(f).isFile()&&!lstatSync(f).isSymbolicLink())};rmSync(dir,{recursive:true,force:false})
}
