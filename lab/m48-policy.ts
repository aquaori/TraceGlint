// Actual isolated two-origin Chromium policy behavior and independent server/UI/CDP truth.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {fixture,target} from './browser.ts'
import {attach,bin} from './client.ts'
const qualify=process.env.TRACEGLINT_M48_QUALIFY==='1'
let pageOrigin='',cspServerCalls=0
const ledger:{path:string,method:string,status:number|null}[]=[]
const api=createServer((q,r)=>{
 const path=new URL(q.url??'/','http://127.0.0.1').pathname,method=q.method??'?',log={path,method,status:null as number|null};ledger.push(log)
 r.setHeader('Cache-Control','no-store');r.setHeader('Content-Type','text/plain')
 if(q.headers.origin===pageOrigin && path!=='/missing')r.setHeader('Access-Control-Allow-Origin',path==='/wrong'?'http://127.0.0.1:1':pageOrigin)
 const finish=(status:number)=>{if(r.destroyed)return;log.status=status;r.writeHead(status).end(status===204?'':'synthetic')}
 if(method==='OPTIONS'){
  r.setHeader('Access-Control-Allow-Methods',path==='/method'?'GET':'POST, PUT')
  if(path==='/header')r.setHeader('Access-Control-Allow-Headers','x-other-allowed')
  finish(204);return
 }
 if(path==='/abort'){const t=setTimeout(()=>finish(200),500);r.once('close',()=>clearTimeout(t));return}
 finish(path==='/http-error'?403:200)
})
api.listen(0,'127.0.0.1');await once(api,'listening');const address=api.address();assert.ok(address&&typeof address==='object');const apiOrigin='http://127.0.0.1:'+address.port
const paths=['allowed','missing','wrong','method','header','http-error','csp','csp-image','abort','decoy']
const markup='<link rel="icon" href="data:,"><output id="result">idle</output>'+paths.map(k=>`<button id="${k}">${k}</button>`).join('')+`<script>
 const api=${JSON.stringify(apiOrigin)},out=document.getElementById('result');
 for(const name of ${JSON.stringify(paths)})document.getElementById(name).onclick=async()=>{
  const ctrl=new AbortController(),opts={signal:ctrl.signal};if(name==='method')opts.method='PUT';if(name==='header'){opts.method='POST';opts.headers={'X-Fake-Secret':'FAKE_SECRET'}};
  out.textContent='running';out.dataset.case=name;
  if(name==='csp-image'){const img=new Image();img.onerror=()=>out.textContent='rejected';img.onload=()=>out.textContent='unexpected-loaded';img.src='/csp-image?attempt='+document.querySelectorAll('img').length;document.body.append(img);return}
  let timer;if(name==='abort')timer=setTimeout(()=>ctrl.abort(),120);
  try{const response=await fetch(name==='csp'?'/csp-denied':api+'/'+name+(['missing','allowed'].includes(name)?'?private=FAKE_SECRET':''),opts);await response.text();out.textContent='http:'+response.status}
  catch(e){out.textContent=e.name==='AbortError'?'aborted':'rejected'}finally{clearTimeout(timer)}
 }
 </script>`
const lab=await fixture((q,r)=>{if(q.url==='/csp-denied'||q.url==='/csp-image'){cspServerCalls++;r.writeHead(200).end('unexpected');return}r.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store','Content-Security-Policy':`default-src 'none'; script-src 'unsafe-inline'; connect-src ${apiOrigin}; img-src data:; base-uri 'none'`}).end(markup)})
pageOrigin=lab.origin
const safeCors=new Set(['MissingAllowOriginHeader','AllowOriginMismatch','MethodDisallowedByPreflightResponse','HeaderDisallowedByPreflightResponse'])
const rawRows=new Map<string,{path:string,method:string,response:number|null,wire:number|null,terminal:string|null,cors:string|null,blocked:string|null,canceled:boolean|null,failedParameterPresent:boolean}>()
const keys=new Set(['/allowed','/missing','/wrong','/method','/header','/http-error','/csp-denied','/csp-image','/abort','/decoy'])
const ui:Record<string,string>={};const audits:Record<string,number>={},unjoined:{cors:boolean,blocked:string|null}[]=[]
try{const a=attach(lab.port),p=lab.page,raw=await p.context().newCDPSession(p);try{
 raw.on('Network.requestWillBeSent',e=>{const path=new URL(e.request.url).pathname;if(keys.has(path))rawRows.set(e.requestId,{path,method:e.request.method,response:null,wire:null,terminal:null,cors:null,blocked:null,canceled:null,failedParameterPresent:false})})
 raw.on('Network.responseReceived',e=>{const v=rawRows.get(e.requestId);if(v)v.response=e.response.status})
 raw.on('Network.responseReceivedExtraInfo',e=>{const v=rawRows.get(e.requestId);if(v)v.wire=e.statusCode})
 raw.on('Network.loadingFinished',e=>{const v=rawRows.get(e.requestId);if(v)v.terminal='finished'})
 raw.on('Network.loadingFailed',e=>{const v=rawRows.get(e.requestId);if(v){v.terminal='failed';v.canceled=e.canceled??false;v.cors=e.corsErrorStatus?(safeCors.has(e.corsErrorStatus.corsError)?e.corsErrorStatus.corsError:'unrecognized'):null;v.blocked=e.blockedReason?(e.blockedReason==='csp'?'csp':'other-observed'):null;v.failedParameterPresent=!!e.corsErrorStatus?.failedParameter}else{unjoined.push({cors:!!e.corsErrorStatus,blocked:e.blockedReason==='csp'?'csp':e.blockedReason?'other-observed':null})}})
 raw.on('Audits.issueAdded',({issue})=>{if(['ContentSecurityPolicyIssue','CorsIssue'].includes(issue.code))audits[issue.code]=(audits[issue.code]??0)+1})
 await raw.send('Audits.enable')
 await raw.send('Network.enable');await p.bringToFront();await a.asyncCmd(['bind',(await target(p)).targetId]);const run=String((await a.asyncCmd(['start','30','--include-origin',apiOrigin])).run)
 for(const k of paths.filter(k=>k!=='decoy')){
  await p.locator('#'+k).click();await p.waitForFunction(k=>document.getElementById('result')?.dataset.case===k&&document.getElementById('result')?.textContent!=='running',k);ui[k]=(await p.locator('#result').textContent())??''
 }
 await lab.sibling.locator('#decoy').click();await lab.sibling.waitForFunction(()=>document.getElementById('result')?.textContent==='http:200')
 await raw.send('Page.getFrameTree');const waitTerminal=Date.now()+1500;while(Date.now()<waitTerminal&&!['/allowed','/http-error'].every(path=>[...rawRows.values()].some(r=>r.path===path&&r.terminal==='finished')))await delay(20);await delay(30)
 const sealed=await a.asyncCmd(['stop',run],[0,5]);const fields='seq,method,path,status,wireStatus,outcome,failureKind'+(qualify?'':',corsError,blockedReason');const query=await a.asyncCmd(['query',run,`network.requests | select ${fields} | take 20`],[0,5]);const observed=query.rows as any[]
 const native=(path:string,method:string)=>observed.find(x=>x.path===path&&x.method===method)
 const rawFind=(path:string,method:string)=>[...rawRows.values()].find(x=>x.path===path&&x.method===method)
 const server=(path:string)=>ledger.filter(x=>x.path===path).map(x=>[x.method,x.status])
 assert.deepEqual(ui,{allowed:'http:200',missing:'rejected',wrong:'rejected',method:'rejected',header:'rejected','http-error':'http:403',csp:'rejected','csp-image':'rejected',abort:'aborted'})
 assert.deepEqual(server('/allowed'),[['GET',200]]);assert.deepEqual(server('/missing'),[['GET',200]]);assert.deepEqual(server('/wrong'),[['GET',200]]);assert.deepEqual(server('/method'),[['OPTIONS',204]]);assert.deepEqual(server('/header'),[['OPTIONS',204]]);assert.deepEqual(server('/http-error'),[['GET',403]]);assert.equal(cspServerCalls,0);assert.deepEqual(server('/decoy'),[['GET',200]]);assert.ok(server('/abort').some(r=>r[0]==='GET'))
 assert.ok(!observed.some(r=>r.path==='/decoy'));assert.ok(!JSON.stringify(query).includes('FAKE_SECRET'))
 const expected=[['/missing','GET','MissingAllowOriginHeader'],['/wrong','GET','AllowOriginMismatch'],['/method','PUT','MethodDisallowedByPreflightResponse'],['/header','POST','HeaderDisallowedByPreflightResponse']] as const
 for(const [path,method,reason]of expected){const oracle=rawFind(path,method);assert.equal(oracle?.cors,reason,JSON.stringify([...rawRows.values()]));assert.equal(oracle?.terminal,'failed');const v=native(path,method);assert.ok(v,JSON.stringify(observed));assert.equal(v.outcome,'failed');if(!qualify)assert.equal(v.corsError,reason)}
 // Some CSP fetch failures do not create a correlatable Network row at
 // all. Retain actual absence rather than manufacture a request from Audits.
 const csp=rawFind('/csp-denied','GET'),cspNative=native('/csp-denied','GET'),image=rawFind('/csp-image','GET'),imageNative=native('/csp-image','GET')
 assert.ok((audits.ContentSecurityPolicyIssue??0)>0,'no actual CSP issue event');if(!csp)assert.equal(cspNative,undefined);assert.equal(image?.blocked,'csp')
 if(qualify)console.log('bounded CSP observation',JSON.stringify({fetch:csp??null,fetchNative:cspNative??null,image:image??null,imageNative:imageNative??null,audits,unjoined}))
 for(const [r,v]of [[csp,cspNative],[image,imageNative]]){
  if(r?.blocked==='csp'){assert.equal(r.terminal,'failed');assert.equal(v?.outcome,'failed');assert.equal(v?.failureKind,'browser-policy');if(!qualify){assert.equal(v.blockedReason,'csp');assert.equal(v.corsError,null)}}
  else{assert.ok(!v||v.outcome!=='finished');if(!qualify&&v)assert.equal(v.blockedReason,null)}
 }

 for(const [path,method,status]of [['/allowed','GET',200],['/http-error','GET',403],['/method','OPTIONS',204],['/header','OPTIONS',204]] as const){const v=native(path,method);assert.ok(v,JSON.stringify(observed));assert.equal(v.status,status);const r=rawFind(path,method);assert.ok(r,JSON.stringify([...rawRows.values()]));if(r.terminal==='finished')assert.equal(v.outcome,'finished');else{assert.equal(v.outcome,'pending');assert.equal(r.terminal,null)}if(!qualify){assert.equal(v.corsError,null);assert.equal(v.blockedReason,null)}}
 const abort=native('/abort','GET');assert.equal(rawFind('/abort','GET')?.canceled,true);assert.equal(abort?.outcome,'cancelled');assert.equal(abort.failureKind,'cancelled');if(!qualify){assert.equal(abort.corsError,null);assert.equal(abort.blockedReason,null)}
 if(qualify)console.log('bounded full observation',JSON.stringify({rows:observed,raw:[...rawRows.values()]}));const rawFirst=[...rawRows.values()].map(r=>({...r}));const coverage=await a.asyncCmd(['query',run,'run.coverage | take 8'],[0,5]);if(observed.some(r=>r.outcome==='pending'))assert.equal(coverage.rows.find((r:any)=>r.sourceName==='network.requests')?.sourceComplete,false);let scoped:any=null,typed:any=null
 if(!qualify){
  const full=await a.asyncCmd(['query',run,'requests | where path == "/header" | take 3'],[0,5]);assert.doesNotMatch(JSON.stringify(full),/FAKE_SECRET|failedParameter|errorText|headers/);const preset=await a.asyncCmd(['inspect','failed-requests',run],[0,5]);assert.equal(preset.results[1].matched,5);assert.equal(preset.results[1].first.corsError,'MissingAllowOriginHeader');
  // Omit additional-origin grant: the browser still performs the actual
  // request, but no CORS detail from that unselected origin is retained.
  const next=String((await a.asyncCmd(['start','15','--sources','network'])).run)
  await p.locator('#missing').click();await p.waitForFunction(()=>document.getElementById('result')?.dataset.case==='missing'&&document.getElementById('result')?.textContent==='rejected')
  await p.locator('#csp-image').click();await p.waitForFunction(()=>document.getElementById('result')?.dataset.case==='csp-image'&&document.getElementById('result')?.textContent==='rejected')
  await a.asyncCmd(['stop',next],[0,5]);scoped=await a.asyncCmd(['query',next,'network.requests | select method,path,corsError,blockedReason | take 20'],[0,5]);assert.ok(!scoped.rows.some((r:any)=>r.path==='/missing'));if(image?.blocked==='csp')assert.equal(scoped.rows.find((r:any)=>r.path==='/csp-image')?.blockedReason,'csp')
  // Text and typed plans consume the same authorized observed field.
  const text=await a.asyncCmd(['query',run,'requests | where corsError == "MissingAllowOriginHeader" | select method,path,corsError | take 5'],[0,5]);const plan={source:'network.requests',steps:[{where:['corsError','==','MissingAllowOriginHeader']},{select:['method','path','corsError']},{take:5}]};typed=await a.asyncCmd(['plan',run,JSON.stringify(plan)],[0,5]);assert.deepEqual(text.rows,typed.rows);assert.equal(text.rows.length,1);assert.equal(text.rows[0].path,'/missing')
 }
 const doc={nativeSHA256:createHash('sha256').update(readFileSync(bin)).digest('hex'),chrome:lab.browser.version(),qualification:qualify,ui,server:ledger.map(({path,method,status})=>({path,method,status})),cspServerCalls,audits,unjoined,raw:rawFirst,strictRaw:qualify?null:[...rawRows.values()].slice(rawFirst.length),sealedCoverage:sealed.coverage??null,coverage:coverage.rows,native:observed,scoped:scoped?.rows??null,typed:typed?.rows??null,scope:'real Chromium localhost fixture; fixed CDP enum metadata only, no raw errors/headers/failed parameters or URLs; app fetch and server observations independent'}
 const file='output/m48-policy-'+(qualify?'qualify-':'')+Date.now()+'.json';writeFileSync(file,JSON.stringify(doc,null,2)+'\n',{flag:'wx'});console.log(file,JSON.stringify({qualification:qualify,ui,native:observed.map(r=>({path:r.path,method:r.method,status:r.status,outcome:r.outcome,failureKind:r.failureKind,corsError:r.corsError,blockedReason:r.blockedReason})),raw:[...rawRows.values()].map(r=>({path:r.path,method:r.method,cors:r.cors,blocked:r.blocked,terminal:r.terminal})),coverage:sealed.coverage??null}))
 }finally{await raw.detach();assert.equal((await a.asyncCmd(['detach'])).browserClosed,false)}}finally{await lab.close();api.closeAllConnections();await new Promise<void>(resolve=>api.close(()=>resolve()))}
