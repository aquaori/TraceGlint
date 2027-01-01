// Real owned-policy launch: CSP notifications independent of Network rows.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {createConnection,type AddressInfo} from 'node:net'
import {createHash} from 'node:crypto'
import {existsSync,readFileSync,readdirSync,realpathSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawn,execFile,type ChildProcess} from 'node:child_process'
import {promisify} from 'node:util'
import {once} from 'node:events'
import {createInterface} from 'node:readline'
import {setTimeout as delay} from 'node:timers/promises'
import {chromium,type Browser,type Page} from 'playwright-core'
import {attach,bin} from './client.ts'
import {target} from './browser.ts'

const base=realpathSync.native(tmpdir()),profiles=()=>readdirSync(base).filter(n=>/^traceglint-profile-[a-f0-9]{32}$/.test(n)).sort(),baseline=profiles()
const exec=promisify(execFile),children=new Set<ChildProcess>(),detachedBrowsers=new Set<Browser>()
const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>k.toLowerCase()!=='traceglint_session'))
const apiLedger:string[]=[],serverLedger:string[]=[]
const api=createServer((q,r)=>{apiLedger.push(q.method??'?');r.writeHead(200,{'Content-Type':'text/plain','Cache-Control':'no-store'}).end('synthetic')});api.listen(0,'127.0.0.1');await once(api,'listening');const apiOrigin='http://127.0.0.1:'+(api.address() as AddressInfo).port
const html='<link rel="icon" href="data:,"><button id="fetch">fetch</button><button id="image">image</button><button id="cors">cors</button><output id="result">idle</output><script>const out=document.querySelector("output");for(const k of ["fetch","image","cors"])document.getElementById(k).onclick=async()=>{out.textContent="running";if(k==="image"){const img=new Image;img.onload=()=>out.textContent="loaded";img.onerror=()=>out.textContent="rejected";img.src="/blocked-image?private=FAKE_SECRET";document.body.append(img);return}try{const r=await fetch(k==="cors"?'+JSON.stringify(apiOrigin+'/cors?private=FAKE_SECRET')+':"/served?private=FAKE_SECRET");await r.text();out.textContent="http:"+r.status}catch{out.textContent="rejected"}}</script>'
const app=createServer((q,r)=>{
 const u=new URL(q.url??'/','http://127.0.0.1');r.setHeader('Cache-Control','no-store')
 if(u.pathname==='/served'||u.pathname==='/blocked-image'){serverLedger.push(u.pathname);r.writeHead(200,{'Content-Type':'text/plain'}).end('synthetic');return}
 if(u.pathname==='/child'){r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><p>child</p>');return}
 if(u.pathname==='/worker.js'){r.writeHead(200,{'Content-Type':'text/javascript'}).end('postMessage("worker-ready")');return}
 const reporting=u.pathname==='/report-only';r.setHeader('Content-Security-Policy',`default-src 'none'; script-src 'unsafe-inline'; img-src data:; connect-src ${reporting?"'self' ":''}${apiOrigin}; frame-src 'self'; worker-src 'self'; base-uri 'none'`)
 if(reporting)r.setHeader('Content-Security-Policy-Report-Only',"connect-src 'none'")
 r.writeHead(200,{'Content-Type':'text/html'}).end(html)
});app.listen(0,'127.0.0.1');await once(app,'listening');const origin='http://127.0.0.1:'+(app.address() as AddressInfo).port
const hash=createHash('sha256').update(readFileSync(bin)).digest('hex')
const deadline=<T>(p:Promise<T>,ms:number)=>new Promise<T>((resolve,reject)=>{const t=setTimeout(()=>reject(Error('owned launcher deadline')),ms);p.then(v=>{clearTimeout(t);resolve(v)},e=>{clearTimeout(t);reject(e)})})
async function call(session:string,args:string[],codes:number|number[]=0){let out='',code=0;try{out=(await exec(bin,args,{env:{...env,TRACEGLINT_SESSION:session},windowsHide:true,timeout:25000,maxBuffer:16384})).stdout}catch(e){const x=e as {stdout?:string,code?:number};if(typeof x.code!=='number')throw Error('CLI process failure');code=x.code;out=x.stdout??''}const v=JSON.parse(out);assert.ok(!session||!out.includes(session));assert.ok((Array.isArray(codes)?codes:[codes]).includes(code),args[0]+' unexpected '+code+' '+String(v.error?.code));return v}
const closedPort=(port:number)=>new Promise<boolean>(resolve=>{const sock=createConnection({host:'127.0.0.1',port},()=>{sock.destroy();resolve(false)});sock.setTimeout(500,()=>{sock.destroy();resolve(true)});sock.on('error',()=>resolve(true))})
async function go(path:string,ttl=30){
 const child=spawn(bin,['launch',origin+path,'--policy-issues','--ttl',String(ttl)],{env,windowsHide:true,stdio:['ignore','pipe','ignore']});children.add(child);const ended=once(child,'close');ended.then(()=>children.delete(child),()=>children.delete(child));ended.catch(()=>{})
 const lines=createInterface({input:child.stdout!})[Symbol.asyncIterator]();const first=await deadline(lines.next(),15000);assert.equal(first.done,false);const ready=JSON.parse(first.value);assert.equal(ready.state,'ready','launcher refused: '+String(ready.error?.code)+' '+String(ready.error?.next));assert.equal(ready.scope,'exact-owned-test-page-policy-issues');assert.equal(ready.origin,origin);assert.equal(ready.ttlSeconds,ttl)
 const diff=profiles().filter(n=>!baseline.includes(n));assert.equal(diff.length,1);const profile=diff[0]
 const b=await chromium.connectOverCDP('http://127.0.0.1:'+ready.browserPort);detachedBrowsers.add(b);const ctx=b.contexts()[0],p=ctx.pages()[0];assert.equal((await target(p)).targetId,ready.targetId)
 const finish=async(waitTtl=false)=>{if(!waitTtl){const detach=await call(ready.session,['detach']);assert.equal(detach.ownerClosing,true)}const last=await deadline(lines.next(),15000);assert.equal(last.done,false);const closure=JSON.parse(last.value);assert.equal(closure.browserClosed,true);if(waitTtl){assert.equal(closure.reason,'ttl');assert.ok(['ok','partial'].includes(closure.status))}else assert.equal(closure.status,'ok');assert.equal((await ended)[0],closure.status==='partial'?5:0);await b.close().catch(()=>{});detachedBrowsers.delete(b);const due=Date.now()+10000;while(Date.now()<due&&existsSync(join(base,profile)))await delay(30);assert.equal(existsSync(join(base,profile)),false);assert.equal(await closedPort(ready.browserPort),true);assert.equal(await closedPort(Number(ready.session.split('.')[0])),true);assert.deepEqual(profiles(),baseline);const q="@(Get-CimInstance Win32_Process -Filter \"Name='chrome.exe' AND CommandLine LIKE '%"+profile+"%'\").Count";const own=await exec('powershell.exe',['-NoProfile','-NonInteractive','-Command',q],{windowsHide:true,timeout:6000});assert.equal(Number(own.stdout.trim()),0);return closure}
 return {p,ctx,ready,finish}
}
const oracleDirectives=new Set(['connect-src','img-src','default-src','script-src','script-src-elem'])
const independent=async(p:Page)=>{const c=await p.context().newCDPSession(p);const counts=new Map<string,number>();let otherCors=0;c.on('Audits.issueAdded',({issue})=>{if(issue.code==='CorsIssue'){otherCors++;return}if(issue.code!=='ContentSecurityPolicyIssue')return;const d=issue.details.contentSecurityPolicyIssueDetails!;const dir=oracleDirectives.has(d.violatedDirective)?d.violatedDirective:null;const key=JSON.stringify([d.contentSecurityPolicyViolationType,d.isReportOnly,dir]);counts.set(key,(counts.get(key)??0)+1)});await c.send('Audits.enable');return {c,counts,cors:()=>otherCors}}
const click=async(p:Page,k:string,want:string)=>{await p.locator('#'+k).click();await p.waitForFunction(w=>document.querySelector('output')?.textContent===w,want)}
const rows=(v:any)=>Object.fromEntries(v.rows.map((r:any)=>[JSON.stringify([r.violationType,r.reportOnly,r.directive]),r.notifications]))
const report:any={nativeSHA256:hash,scope:'actual owned two loopback servers and independently observed CSP notifications, no Network row or unique-issue/timing inference'}
try{
 const x=await go('/blocked');try{
  const raw=await independent(x.p);try{
   // A new arbitrary attach cannot inherit the launcher proof even when
   // it points to the same physical private browser and exact target.
   const borrowed=attach(x.ready.browserPort);try{await borrowed.asyncCmd(['bind',x.ready.targetId]);assert.equal((await borrowed.asyncCmd(['issues'],3)).error.code,'PERMISSION_DENIED')}finally{await borrowed.asyncCmd(['detach'])}
   assert.equal((await call(x.ready.session,['start','15'],3)).error.code,'PERMISSION_DENIED');assert.equal((await call(x.ready.session,['coverage'],3)).error.code,'PERMISSION_DENIED')
   await click(x.p,'fetch','rejected');await click(x.p,'image','rejected');await click(x.p,'cors','rejected');await raw.c.send('Page.getFrameTree');await delay(30)
   assert.equal(serverLedger.length,0);assert.equal(apiLedger.length,1);assert.ok(raw.cors()>=1);assert.ok([...raw.counts.values()].reduce((a,b)=>a+b,0)>=2)
   const audit=await call(x.ready.session,['issues']);assert.equal(audit.schema,'traceglint.policy-issues.v1');assert.equal(audit.cleanup,true);assert.equal(audit.historicalReplayPossible,true);assert.equal(audit.uniqueIssues,null);assert.ok(audit.rows.every((r:any)=>r.code==='ContentSecurityPolicyIssue'&&r.reportOnly===false));assert.deepEqual(rows(audit),Object.fromEntries(raw.counts));assert.doesNotMatch(JSON.stringify(audit),/FAKE_SECRET|blockedURL|sourceCodeLocation|violatedDirective|failedParameter|issueId/)
   assert.deepEqual(await call(x.ready.session,['issues']),audit)
   report.enforced={audit,independent:Object.fromEntries(raw.counts),otherCorsOmitted:raw.cors(),actualFetch:'rejected',actualImage:'rejected',serverRequests:serverLedger.length,actualCors:'rejected',corsServerRequests:apiLedger.length}
  }finally{await raw.c.detach()}
 }finally{await x.finish()}
 const rep=await go('/report-only');try{const raw=await independent(rep.p);try{await click(rep.p,'fetch','http:200');await raw.c.send('Page.getFrameTree');await delay(30);const audit=await call(rep.ready.session,['issues']);assert.equal(serverLedger.filter(x=>x==='/served').length,1);assert.ok(audit.rows.some((r:any)=>r.reportOnly===true));assert.deepEqual(rows(audit),Object.fromEntries(raw.counts));report.reportOnly={audit,independent:Object.fromEntries(raw.counts),actual:'http:200',serverReceived:true}}finally{await raw.c.detach()}}finally{await rep.finish()}
 const zero=await go('/blocked');try{const v=await call(zero.ready.session,['issues']);assert.equal(v.observedPolicyNotifications,0);assert.equal(v.rows.length,0);assert.match(v.meaning,/Empty means no supported retained/);report.zero=v}finally{await zero.finish()}
 for(const kind of ['child','navigation','worker','popup'] as const){const y=await go('/blocked');try{
  await click(y.p,'fetch','rejected')
  if(kind==='child')await y.p.evaluate(async()=>{const f=document.createElement('iframe');f.src='/child';await new Promise<void>(r=>{f.onload=()=>r();document.body.append(f)});f.remove()});
  else if(kind==='navigation')await y.p.reload()
  else if(kind==='worker')await y.p.evaluate(async()=>{const w=new Worker('/worker.js');await new Promise<void>((r,j)=>{w.onmessage=()=>r();w.onerror=()=>j(Error('worker setup failed'))});w.terminate()})
  else{const popup=await y.ctx.newPage();await popup.goto(origin+'/child');await popup.close()}
  await delay(50);const refused=await call(y.ready.session,['issues'],3);assert.equal(refused.error.code,'PERMISSION_DENIED');assert.ok(!Object.hasOwn(refused,'rows')&&!Object.hasOwn(refused,'observedPolicyNotifications'));report[kind]={refused:refused.error.code,transientRemoved:kind!=='navigation'}
 }finally{await y.finish()}}
 for(const ttl of ['4','61']){assert.equal((await call('', ['launch',origin+'/blocked','--policy-issues','--ttl',ttl],2)).error.code,'LAUNCH_TTL');assert.deepEqual(profiles(),baseline)}
 const ttlCase=await go('/blocked',8);report.ttl=await ttlCase.finish(true);
 const output='output/m49-policy-issues-'+Date.now()+'.json';writeFileSync(output,JSON.stringify(report,null,2)+'\n',{flag:'wx'});console.log(output,JSON.stringify({sha256:hash,enforced:report.enforced.independent,reportOnly:report.reportOnly.independent,zero:report.zero.observedPolicyNotifications,refusals:['child','navigation','worker','popup'].map(k=>report[k].refused),corsOmitted:report.enforced.otherCorsOmitted,ttl:report.ttl}))
}finally{
 // Only children we started, not arbitrary processes or profiles.
 for(const c of children)if(c.exitCode===null&&c.signalCode===null){c.kill();await once(c,'close').catch(()=>{})}
 for(const b of detachedBrowsers)await b.close().catch(()=>{})
 api.closeAllConnections();app.closeAllConnections();await Promise.all([new Promise<void>(r=>api.close(()=>r())),new Promise<void>(r=>app.close(()=>r()))])
}
