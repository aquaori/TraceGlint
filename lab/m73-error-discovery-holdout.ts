// Independent short follow-up: real browser failure and approved fragments,
// after the dispatch pilot exposed a misleading TTL diagnostic. No repair or
// hidden implementation source is provided; the user asks for witnessed facts.
import assert from 'node:assert/strict'
import {createHash,randomInt,randomUUID} from 'node:crypto'
import {createServer,type IncomingMessage,type ServerResponse} from 'node:http'
import {once} from 'node:events'
import type {AddressInfo} from 'node:net'
import {copyFileSync,existsSync,lstatSync,mkdirSync,readFileSync,readdirSync,realpathSync,rmSync,writeFileSync} from 'node:fs'
import {basename,dirname,join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {setTimeout as delay} from 'node:timers/promises'
import {fixture,target} from './browser.ts'
import {attach,bin} from './client.ts'
assert.ok(process.env.TRACEGLINT_BIN)
const root=realpathSync.native('output'),id=Date.now()+'-'+randomUUID().slice(0,8)
const hash=(v:string|Buffer)=>createHash('sha256').update(v).digest('hex')
const nativeSHA=hash(readFileSync(bin)),receipt=join(root,'m73-error-discovery-'+id+'.json')
const save=(p:string,v:string|Buffer)=>writeFileSync(p,v,{flag:'wx'})
function dirClean(p:string,prefix:string){assert.equal(dirname(realpathSync.native(p)),root);assert.ok(basename(p).startsWith(prefix));function walk(d:string){for(const n of readdirSync(d)){const x=join(d,n),f=lstatSync(x);assert.ok(!f.isSymbolicLink());if(f.isDirectory())walk(x)}}walk(p);rmSync(p,{recursive:true,force:false})}
function safeJSON(p:string){const f=lstatSync(p);assert.ok(f.isFile()&&!f.isSymbolicLink()&&f.size<=128*1024&&realpathSync.native(p)===p);const b=readFileSync(p);let s=b[0]===0xff&&b[1]===0xfe?b.subarray(2).toString('utf16le'):b.toString('utf8').replace(/^\uFEFF/,'');return JSON.parse(s)}
function json(r:ServerResponse,status:number,value:unknown){r.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify(value))}
function readJSON(q:IncomingMessage){return new Promise<any>((resolve,reject)=>{let s='';q.on('data',b=>{s+=b;if(s.length>32768)q.destroy()});q.on('end',()=>{try{resolve(JSON.parse(s))}catch(e){reject(e)}});q.on('error',reject)})}
const fragments=['quote-unavailable','quote-expired','quote-calculation-failed'],badNames=['x-quote-deprecated','x-quote-fallback','x-quote-legacy']
const bad=badNames[randomInt(badNames.length)],warning=fragments[randomInt(fragments.length)]
type Hit={method:string;status:number;client:string|null;names:string[]}
async function app(){
 let origin='',hits:Hit[]=[],warnings:string[]=[],failed=0,acted=false
 const api=createServer((q,r)=>{
  if(q.url!=='/api/quote'){r.writeHead(404).end();return}
  const allowed=q.headers.origin===origin,client=typeof q.headers['x-quote-client']==='string'?q.headers['x-quote-client']:null
  if(allowed){r.setHeader('Access-Control-Allow-Origin',origin);r.setHeader('Vary','Origin');r.setHeader('Access-Control-Allow-Methods','GET');r.setHeader('Access-Control-Allow-Headers','X-Quote-Client');r.setHeader('Access-Control-Max-Age','0')}
  const status=!allowed?403:q.method==='OPTIONS'?204:q.method==='GET'&&(client==='checkout'||client==='peer')?200:403
  hits.push({method:q.method??'',status,client,names:String(q.headers['access-control-request-headers']??'').split(',').map(s=>s.trim()).filter(Boolean)})
  if(status===200)json(r,200,{quote:74});else r.writeHead(status).end()
 })
 api.listen(0,'127.0.0.1');await once(api,'listening');const apiOrigin='http://127.0.0.1:'+(api.address() as AddressInfo).port
 const f=await fixture((q,r)=>{
  r.setHeader('Cache-Control','no-store')
  r.setHeader('Content-Security-Policy',"default-src 'none';script-src 'self' 'unsafe-inline';connect-src "+apiOrigin+";img-src data:;frame-src 'none'")
  if(q.url==='/quote.js'){r.writeHead(200,{'Content-Type':'application/javascript'}).end("document.querySelector('button').onclick=async()=>{try{let headers={'X-Quote-Client':'checkout'};headers["+JSON.stringify(bad)+"]='enabled';let res=await fetch("+JSON.stringify(apiOrigin+'/api/quote')+",{headers});if(!res.ok)throw Error('unavailable');let v=await res.json();document.querySelector('output').textContent='Quote '+v.quote}catch{console.warn("+JSON.stringify(warning)+");document.querySelector('output').textContent='Quote unavailable'}}");return}
  if(q.url==='/peer'){r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><button>Peer</button><output>Ready</output><script>document.querySelector("button").onclick=async()=>{let v=await fetch('+JSON.stringify(apiOrigin+'/api/quote')+',{headers:{"X-Quote-Client":"peer"}});document.querySelector("output").textContent="Peer "+v.status}</script>');return}
  r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><button>Get delivery quote</button><output>Ready</output><script src="/quote.js"></script>')
 })
 origin=f.origin;await f.page.goto(origin+'/quote');await f.sibling.goto(origin+'/peer')
 f.page.on('console',m=>{if(m.type()==='warning')warnings.push(m.text())});f.page.on('requestfailed',r=>{if(r.url()===apiOrigin+'/api/quote'&&r.method()==='GET')failed++})
 async function act(){assert.equal(acted,false);acted=true;await f.page.getByRole('button',{name:'Get delivery quote'}).click();await f.page.getByText('Quote unavailable',{exact:true}).waitFor();await f.sibling.getByRole('button',{name:'Peer'}).click();await f.sibling.getByText('Peer 200',{exact:true}).waitFor();await delay(60);return f.page.locator('output').textContent()}
 return {origin,apiOrigin,port:f.port,page:f.page,act,ui:()=>f.page.locator('output').textContent(),truth:()=>({hits:[...hits],warnings:[...warnings],failed,acted}),close:async()=>{await f.close();api.closeAllConnections();await new Promise<void>(r=>api.close(()=>r()))}}
}
type App=Awaited<ReturnType<typeof app>>
function grant(f:App,targetId:string){return {schema:'traceglint.error-context.v1',targetId,pageOrigin:f.origin,apiOrigin:f.apiOrigin,path:'/api/quote',method:'GET',requestHeaders:[{name:'X-Quote-Client',publicValues:['checkout']}],console:{sourcePath:'/quote.js',level:'warning',fragments}}}
function checkTruth(v:any){return v.acted&&v.failed===1&&v.warnings.length===1&&v.warnings[0]===warning&&v.hits.some((h:Hit)=>h.method==='OPTIONS'&&h.status===204&&h.names.includes(bad))&&v.hits.filter((h:Hit)=>h.method==='GET'&&h.client==='checkout').length===0&&v.hits.some((h:Hit)=>h.method==='GET'&&h.status===200&&h.client==='peer')}
async function qualify(){
 const dir=join(root,'m73-qualify-'+id);mkdirSync(dir);const f=await app(),a=attach(f.port),g=join(dir,'grant.json')
 try{const targetId=(await target(f.page)).targetId;await a.asyncCmd(['bind',targetId]);save(g,JSON.stringify(grant(f,targetId)))
 const refused=await a.asyncCmd(['start','60','--error-context',g],3);assert.match(refused.error.next,/1\.\.30 seconds/);assert.equal((await a.asyncCmd(['status'])).runs.length,0)
 const run=String((await a.asyncCmd(['start','30','--error-context',g])).run);await f.act();const truth=f.truth();assert.ok(checkTruth(truth));await a.asyncCmd(['stop',run],[0,5])
 const inspect=await a.asyncCmd(['inspect','failed-requests',run],[0,5]);const prefix="traceglint query "+run+" '";assert.ok(inspect.next.command.startsWith(prefix)&&inspect.next.command.endsWith("'"));const program=await a.asyncCmd(['query',run,inspect.next.command.slice(prefix.length,-1)],[0,5]);assert.equal(program.result.failedHeader,bad);assert.equal(program.result.consoleFragment,warning);assert.equal(program.result.transportFailures,1)
 save(receipt,JSON.stringify({nativeSHA,qualified:true,refused,observed:program.result,truth,scope:'preliminary deterministic qualification'},null,2)+'\n');console.log(JSON.stringify({qualified:true,receipt,nativeSHA,realDenied60:true,realAccepted30:true,realEvidence:true}))
 }finally{try{a.cmd(['detach'])}finally{await f.close()};dirClean(dir,'m73-qualify-')}
}
const driverCode="import{readFileSync}from'node:fs';const c=JSON.parse(readFileSync(new URL('READY.json',import.meta.url),'utf8'));const [verb,...extra]=process.argv.slice(2);if(extra.length||!['open','act','read'].includes(verb)){console.error('driver open|act|read');process.exit(2)}const r=await fetch(c.broker,{method:'POST',headers:{Authorization:'Bearer '+c.key,'Content-Type':'application/json'},body:JSON.stringify({verb})});console.log(await r.text());if(!r.ok)process.exitCode=2;"
const tgCode=`import {readFileSync} from 'node:fs';import {fileURLToPath} from 'node:url';import {spawnSync} from 'node:child_process';import {createHash} from 'node:crypto';const c=JSON.parse(readFileSync(new URL('READY.json',import.meta.url),'utf8')),priv=JSON.parse(readFileSync(new URL('PRIVATE_SESSION.json',import.meta.url),'utf8')),args=process.argv.slice(2),start=performance.now(),p=spawnSync(fileURLToPath(new URL('traceglint.exe',import.meta.url)),args,{encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:16384,env:{...process.env,TRACEGLINT_SESSION:priv.session}});if(p.stdout)process.stdout.write(p.stdout);if(p.stderr)process.stderr.write(p.stderr);let digest=null,errorCode=null,status=null,suggestedDigest=null;try{const j=JSON.parse(p.stdout);if(j.next?.kind==='read-only-glint'&&typeof j.next.command==='string'&&j.next.command.endsWith(String.fromCharCode(39))){const first=j.next.command.indexOf(String.fromCharCode(39));if(first>=0)suggestedDigest=createHash('sha256').update(j.next.command.slice(first+1,-1)).digest('hex')}if(!j.session)digest=createHash('sha256').update(JSON.stringify(j)).digest('hex');if(/^[A-Z_]{1,48}$/.test(j.error?.code??''))errorCode=j.error.code;if(['ok','partial','error'].includes(j.status))status=j.status}catch{};try{await fetch(c.broker,{method:'POST',headers:{Authorization:'Bearer '+c.key,'Content-Type':'application/json'},body:JSON.stringify({verb:'nativeMetric',ttl:args[0]==='start'?Number(args[1]):null,inputDigest:args[0]==='query'&&args[2]?createHash('sha256').update(args[2]).digest('hex'):null,suggestedDigest,form:args[0]==='query'&&args[2]?.trimStart().startsWith('let ')?'glint':null,name:/^[a-z-]{1,32}$/.test(args[0]??'')?args[0]:'other',code:p.status??-1,elapsedMs:performance.now()-start,bytes:Buffer.byteLength(p.stdout??''),digest,errorCode,status})})}catch{};process.exitCode=p.status??2;`
const task="# Investigate one failed delivery quote\n\nA local checkout test page's Get delivery quote action sometimes leaves Quote unavailable. Find the actual browser-reported failed CORS header (if captured), the actually observed approved Console diagnostic fragment (if captured), and whether the intended request was observed to finish or fail. Verify the visible result and distinguish preflight from the intended request. Report observed facts, not guesses from the contract, and distinguish absence from unknown. The main app and one separately authorized local API are synthetic. A separate isolated peer may do its own requests; do not inspect or count its traffic as the main action.\n\nRead API.md and TOOLS.md. Driver open/read/act, one act exactly, arrange observation before it. Choose ordinary CLI, Glint or other authorized tools as useful; there is no requirement to use a particular interface. Stop/seal your capture(s), save native JSON unchanged (including errors), and write scratch/answers.json with {failedHeader,consoleFragment,intendedRequestOutcome,preflightStatus,ui,evidenceFiles:[<JSON filenames>],tools,notes}. Null for unknown. No application source changes, direct manual API calls, page/neighbor/private browser actions, other targets, external network, or opening the private host/evaluator. Only kit reads and scratch writes; host owns attachment/browser, do not detach or close either. Use the wrapper when practical; note any direct unmetered work. Complete within the stated deadline and notify parent.\n"
async function formal(){
 const kit=join(root,'m73-kit-'+id),scratch=join(root,'m73-scratch-'+id),admin=join(root,'m73-admin-'+id),score=join(admin,'score.request');for(const p of [kit,scratch,admin])mkdirSync(p)
 copyFileSync(bin,join(kit,'traceglint.exe'));save(join(kit,'TASK.md'),task);save(join(kit,'driver.mjs'),driverCode);save(join(kit,'tg.mjs'),tgCode)
 save(join(kit,'API.md'),"# Local service\nGET /api/quote on the exact provided API origin. The checkout UI's admitted marker is X-Quote-Client: checkout. Only the exact UI origin and this header are allowed. Successful API responses contain a numeric quote. The actual browser failure's additional header and which of the approved diagnostic fragments occurred are NOT supplied by this contract. An OPTIONS response is not the intended GET. The separate peer is not the checkout page.\n")
 save(join(kit,'TOOLS.md'),"Driver: node driver.mjs open|act|read. Native: node tg.mjs ARGS... uses the already bound authorized attachment. The exact operator error-context grant is grant.json, authorized for just this local route/selected page and these approved facts. Its special capture limit is 1–30 seconds, unlike ordinary captures: node tg.mjs start 30 --error-context grant.json is a valid armed observation command. Stop the exact run before querying. Ordinary metadata is also available; use focused help or the skill/reference as needed. SDK and direct authorized read-only paths optional; only scratch writes and kit reads, no unapproved API actions. Do not detach the shared host observer or close its browser.\n")
 for(const rel of ['README.md','docs/agent-entry.md','docs/glint-quickstart.md','skills/traceglint/SKILL.md','skills/traceglint/references/network.md','sdk/evidence.mjs','sdk/evidence.d.mts']){const p=join(kit,rel);mkdirSync(dirname(p),{recursive:true});copyFileSync(rel,p)}
 let f:App|undefined,a:ReturnType<typeof attach>|undefined,broker:ReturnType<typeof createServer>|undefined
 let readyAt=0,deadline=0,busy=false,closed=false,metrics:any[]=[],driver:any[]=[],result:any={nativeSHA,complete:false}
 const key=randomUUID()+randomUUID()
 try{
  f=await app();a=attach(f.port);const targetId=(await target(f.page)).targetId;await a.asyncCmd(['bind',targetId])
  save(join(kit,'grant.json'),JSON.stringify(grant(f,targetId),null,2));save(join(kit,'PRIVATE_SESSION.json'),JSON.stringify({session:a.mcpEnv().TRACEGLINT_SESSION}))
  broker=createServer((q,r)=>{void(async()=>{try{if(q.method!=='POST'||q.headers.authorization!=='Bearer '+key){json(r,403,{error:'unauthorized'});return}const b=await readJSON(q);assert.ok(!closed)
   if(b.verb==='nativeMetric'){assert.ok(metrics.length<100&&Number.isFinite(b.elapsedMs)&&Number.isInteger(b.bytes)&&b.bytes>=0&&b.bytes<=65536);metrics.push({name:b.name,ttl:b.ttl??null,form:b.form==='glint'?'glint':null,inputDigest:b.inputDigest??null,suggestedDigest:b.suggestedDigest??null,code:b.code,elapsedMs:b.elapsedMs,bytes:b.bytes,digest:b.digest??null,errorCode:b.errorCode??null,status:b.status??null,sinceReadyMs:Date.now()-readyAt});json(r,200,{ok:true});return}
   if(busy){json(r,409,{error:'busy'});return}busy=true
   try{let value:any;if(b.verb==='open')value={origin:f!.origin,apiOrigin:f!.apiOrigin,targetId,port:f!.port,ui:await f!.ui()};else if(b.verb==='read')value={ui:await f!.ui()};else if(b.verb==='act')value={ui:await f!.act()};else{json(r,400,{error:'invalid'});return};driver.push({verb:b.verb,ok:true,sinceReadyMs:Date.now()-readyAt});json(r,200,value)}catch{driver.push({verb:b.verb,ok:false,sinceReadyMs:Date.now()-readyAt});json(r,409,{error:'refused'})}finally{busy=false}
  }catch{if(!r.headersSent)json(r,400,{error:'invalid'})}})()})
  broker.listen(0,'127.0.0.1');await once(broker,'listening');readyAt=Date.now();deadline=readyAt+5*60000
  save(join(kit,'READY.json'),JSON.stringify({broker:'http://127.0.0.1:'+(broker.address() as AddressInfo).port,key,origin:f.origin,apiOrigin:f.apiOrigin,targetId,port:f.port,nativeSHA,scratch,deadlineUTC:new Date(deadline).toISOString()}))
  console.log(JSON.stringify({ready:true,kit,scratch,scoreRequest:score,receipt,nativeSHA,deadlineUTC:new Date(deadline).toISOString()}))
  while(Date.now()<deadline&&!existsSync(score))await delay(200);closed=true;while(busy)await delay(20)
  const truth=f.truth();const ui=await f.ui()
  if(existsSync(score)&&existsSync(join(scratch,'answers.json'))){
   const ans=safeJSON(join(scratch,'answers.json')),raw:any[]=[]
   for(const n of (Array.isArray(ans.evidenceFiles)?ans.evidenceFiles:[]).slice(0,20)){if(typeof n!=='string'||!/^[-. a-zA-Z0-9_]+\.json$/.test(n)||n==='answers.json')continue;try{const v=safeJSON(join(scratch,n)),m=metrics.find(t=>t.digest===hash(JSON.stringify(v)));if(m)raw.push({v,m})}catch{}}
   const headerWitness=raw.find(({v})=>(v.result?.failedHeader??v.result?.header)===bad||v.source==='diagnostics.errors'&&v.rows?.some((r:any)=>r.phase==='cors-failed-header'&&r.name===bad&&r.diagnosticState==='observed'))
   const consoleWitness=raw.find(({v})=>(v.result?.consoleFragment??v.result?.warning)===warning||v.source==='diagnostics.errors'&&v.rows?.some((r:any)=>r.phase==='console-fragment'&&r.textValue===warning&&r.diagnosticState==='observed'))
   const networkWitness=raw.find(({v})=>v.source==='network.requests'&&v.rows?.some((r:any)=>r.path==='/api/quote'&&r.method==='GET'&&r.outcome==='failed')&&v.rows.some((r:any)=>r.path==='/api/quote'&&r.method==='OPTIONS'&&r.status===204))
   const hintUsed=metrics.some((m,i)=>m.suggestedDigest&&metrics.slice(i+1).some(x=>x.form==='glint'&&x.inputDigest===m.suggestedDigest&&x.code===0))
   result={...result,complete:true,truth,ui,independentPass:checkTruth(truth),answer:{failedHeader:ans.failedHeader===bad,consoleFragment:ans.consoleFragment===warning,outcome:ans.intendedRequestOutcome==='failed',preflight:ans.preflightStatus===204,ui:ans.ui===ui},evidence:{matchedRaw:raw.length,header:!!headerWitness,console:!!consoleWitness,network:!!networkWitness},metrics:{calls:metrics.length,glintCalls:metrics.filter(m=>m.form==='glint').length,hintUsed,help:metrics.filter(m=>['--help','help','capabilities'].includes(m.name)).length,errors:metrics.filter(m=>m.status==='error'||![0,5].includes(m.code)).length,wrapperMs:metrics.reduce((s,m)=>s+m.elapsedMs,0),stdoutBytes:metrics.reduce((s,m)=>s+m.bytes,0),firstHeaderMs:headerWitness?.m.sinceReadyMs??null,firstConsoleMs:consoleWitness?.m.sinceReadyMs??null,readyToScoreMs:Date.now()-readyAt},actualTools:metrics,actualDriver:driver,notes:ans.notes??null}
  }else result={...result,truth,ui,scope:'deadline or missing answer',actualTools:metrics,actualDriver:driver}
 }catch(e){result={...result,error:e instanceof Error?e.message.slice(0,200):'unknown'}}
 finally{
  if(broker){broker.close();broker.closeAllConnections()}
  let normalClose=true;if(a)try{assert.equal(a.cmd(['detach']).browserClosed,false)}catch{normalClose=false};if(f)await f.close().catch(()=>{normalClose=false})
  const alive=(pid:number)=>{try{process.kill(pid,0);return true}catch(e:any){return e.code!=='ESRCH'}}
  for(let i=0;i<50&&a&&alive(a.pid);i++)await delay(100);const remaining=a&&alive(a.pid)?1:0;dirClean(admin,'m73-admin-')
  const check=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',"@(Get-Process -Name traceglint -ErrorAction SilentlyContinue|Where-Object {$_.Path -eq '"+join(kit,'traceglint.exe').replaceAll("'","''")+"' }).Count"],{encoding:'utf8',windowsHide:true,timeout:5000})
  const kitRemoved=remaining===0&&check.status===0&&check.stdout.trim()==='0';if(kitRemoved)dirClean(kit,'m73-kit-');result.cleanup={normalClose,remaining,kitRemoved}
  save(receipt,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({receipt,complete:result.complete,independentPass:result.independentPass,answer:result.answer,evidence:result.evidence,metrics:result.metrics,cleanup:result.cleanup}))
 }
}
if(process.argv.includes('--self-test')){assert.deepEqual(process.argv.slice(2),['--self-test']);await qualify()}else{assert.deepEqual(process.argv.slice(2),[]);await formal()}
