// Actual native private launcher JS range results, independent raw-CDP
// brute-offset and separately recorded Playwright raw coverage; no live
// shared profiler or source text in the product output.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {createConnection,type AddressInfo} from 'node:net'
import {createHash} from 'node:crypto'
import {existsSync,readFileSync,readdirSync,writeFileSync,realpathSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawn,execFile,type ChildProcess} from 'node:child_process'
import {promisify} from 'node:util'
import {once} from 'node:events'
import {createInterface} from 'node:readline'
import {setTimeout as delay} from 'node:timers/promises'
import {chromium,type Browser} from 'playwright-core'
import {fixture,target} from './browser.ts'
import {bin,attach} from './client.ts'
import {serveCoverage,coverageCases,action,independentCoverage,playwrightCoverage,normalizeUsed} from './m52-coverage-fixture.ts'
const hash=createHash('sha256').update(readFileSync(bin)).digest('hex'),base=realpathSync.native(tmpdir()),profiles=()=>readdirSync(base).filter(n=>n.startsWith('traceglint-profile-')).sort(),baseline=profiles(),env={...process.env,TRACEGLINT_SESSION:''},exec=promisify(execFile)
const proof:any[]=[];let duplicateCount=0
const oracle=await fixture(serveCoverage)
try{for(const entry of coverageCases){const raw=await independentCoverage(oracle,entry),pw=await playwrightCoverage(oracle,entry);assert.deepEqual(raw.truth,pw.truth);assert.deepEqual(normalizeUsed(raw.proof.rows.filter(r=>r.used).map(({start,end})=>({start,end}))),pw.used);assert.equal(raw.proof.used,pw.units);proof.push(raw)}
 const ctx=await oracle.browser.newContext(),p=await ctx.newPage();try{const c=await ctx.newCDPSession(p);try{await c.send('Profiler.enable');await c.send('Profiler.startPreciseCoverage',{detailed:true,callCount:false,allowTriggeredUpdates:false});await p.goto(oracle.origin+'/duplicate');assert.equal(await p.evaluate(()=> (window as any).duplicateRuns),2);const raw=await c.send('Profiler.takePreciseCoverage');duplicateCount=raw.result.filter(s=>s.url===oracle.origin+'/duplicate.js').length;assert.equal(duplicateCount,2,"qualification must witness two different script records with one URL label");await c.send('Profiler.stopPreciseCoverage');await c.send('Profiler.disable')}finally{await c.detach()}}finally{await ctx.close()}
}finally{await oracle.close()}
// Do not leave even the independent browser alive during native runs.
const server=createServer(serveCoverage);server.listen(0,'127.0.0.1');await once(server,'listening');const origin='http://127.0.0.1:'+(server.address() as AddressInfo).port
const children=new Set<ChildProcess>(),browsers=new Set<Browser>(),report:any={nativeSha256:hash,cases:[],scope:'actual independent short isolated JS precise coverage; one exact selected URL, no source/whole-file proof',duplicateCount}
async function call(session:string,args:string[],expected=0){let out='',code=0;try{out=(await exec(bin,args,{encoding:'utf8',env:{...env,TRACEGLINT_SESSION:session},windowsHide:true,timeout:15000,maxBuffer:16384})).stdout}catch(e:any){out=e.stdout??'';code=e.code}assert.equal(code,expected,args[0]+' exit '+code+' '+out.slice(0,240));assert.doesNotMatch(out,/FAKE_SECRET|functionName|scriptId|window\.trace|sourceCode/);return JSON.parse(out)}
async function deadline<T>(p:Promise<T>,ms:number){let t:ReturnType<typeof setTimeout>|undefined;try{return await Promise.race([p,new Promise<never>((_,j)=>{t=setTimeout(()=>j(Error('owned launcher deadline')),ms)})])}finally{if(t)clearTimeout(t)}}
async function closedPort(port:number){return new Promise<boolean>(resolve=>{const sock=createConnection({host:'127.0.0.1',port},()=>{sock.destroy();resolve(false)});sock.setTimeout(500,()=>{sock.destroy();resolve(true)});sock.on('error',()=>resolve(true))})}
async function go(page:string,path:string,ttl=30){
 const child=spawn(bin,['launch',origin+page,'--js-coverage',path,'--ttl',String(ttl)],{env,windowsHide:true,stdio:['ignore','pipe','ignore']});children.add(child);const ended=once(child,'close');ended.then(()=>children.delete(child),()=>children.delete(child));ended.catch(()=>{})
 const lines=createInterface({input:child.stdout!})[Symbol.asyncIterator]();const first=await deadline(lines.next(),15000);assert.equal(first.done,false);const ready=JSON.parse(first.value);assert.equal(ready.state,'ready','launcher refused: '+ready.error?.code+' '+ready.error?.next);assert.equal(ready.scope,'exact-owned-test-page-js-coverage');assert.equal(ready.origin,origin)
 const diff=profiles().filter(n=>!baseline.includes(n));assert.equal(diff.length,1);const profile=diff[0]
 const browser=await chromium.connectOverCDP('http://127.0.0.1:'+ready.browserPort);browsers.add(browser);const ctx=browser.contexts()[0],p=ctx.pages()[0];assert.equal((await target(p)).targetId,ready.targetId)
 const finish=async(wait=false)=>{if(!wait){const detach=await call(ready.session,['detach']);assert.equal(detach.ownerClosing,true)}const last=await deadline(lines.next(),15000);assert.equal(last.done,false);const receipt=JSON.parse(last.value);assert.equal(receipt.browserClosed,true);assert.equal(receipt.reason,wait?'ttl':'detached');assert.ok(wait?['ok','partial'].includes(receipt.status):receipt.status==='ok');assert.equal((await ended)[0],receipt.status==='partial'?5:0);await browser.close().catch(()=>{});browsers.delete(browser);const due=Date.now()+10000;while(Date.now()<due&&existsSync(join(base,profile)))await delay(25);assert.equal(existsSync(join(base,profile)),false);assert.equal(await closedPort(ready.browserPort),true);assert.equal(await closedPort(Number(ready.session.split('.')[0])),true);assert.deepEqual(profiles(),baseline);if(process.platform==='win32'){const q="@(Get-CimInstance Win32_Process -Filter \"Name='chrome.exe' AND CommandLine LIKE '%"+profile+"%'\").Count";const own=await exec('powershell.exe',['-NoProfile','-NonInteractive','-Command',q],{windowsHide:true,timeout:6000});assert.equal(Number(own.stdout.trim()),0)}return receipt}
 return {ready,p,ctx,finish}
}
try{
 for(const [i,entry]of coverageCases.entries()){
  const x=await go(entry.page,entry.path);try{
   if(i===0){assert.equal((await call(x.ready.session,['issues'],3)).error.code,'PERMISSION_DENIED');assert.equal((await call(x.ready.session,['start','10'],3)).error.code,'PERMISSION_DENIED');const borrowed=attach(x.ready.browserPort);try{await borrowed.asyncCmd(['bind',x.ready.targetId]);assert.equal((await borrowed.asyncCmd(['coverage'],3)).error.code,'PERMISSION_DENIED')}finally{await borrowed.asyncCmd(['detach'])}}
   const real=await action(x.p,entry.name);const expected=proof[i];assert.deepEqual(real,expected.truth);if(i===0)assert.equal(await x.p.evaluate(()=> (window as any).otherEvidence),true)
   const v=await call(x.ready.session,['coverage']);assert.equal(v.schema,'traceglint.js-coverage.v1');assert.equal(v.observedScript,true);assert.equal(v.cleanup,true);assert.equal(v.scriptPath,entry.path);assert.equal(v.usedUnits,expected.proof.used);assert.equal(v.uncoveredUnits,expected.proof.unused);assert.equal(v.unknownUnits,0);assert.equal(v.representedUnits,v.usedUnits+v.uncoveredUnits+v.unknownUnits);assert.equal(v.representedUnits,expected.sourceUnits);assert.equal(v.executedFunctionGranularityOnly,0);assert.equal(v.observedEnvelope.endOffset,expected.reportedMaxEnd)
   const unused=expected.proof.rows.filter((r:any)=>!r.used).map(({start,end}:any)=>({startOffset:start,endOffset:end})).sort((a:any,b:any)=>(b.endOffset-b.startOffset)-(a.endOffset-a.startOffset)||a.startOffset-b.startOffset);assert.deepEqual(v.uncoveredRanges,unused.slice(0,16));assert.equal(v.uncoveredRangeCount,unused.length);assert.equal(v.uncoveredRangesTruncated,unused.length>16)
   assert.deepEqual(await call(x.ready.session,['coverage']),v);report.cases.push({name:entry.name,truth:real,independentSourceUnits:expected.sourceUnits,independentUtf8Bytes:expected.utf8Bytes,oracle:{used:expected.proof.used,uncovered:expected.proof.unused,functions:expected.functions},native:v})
  }finally{await x.finish()}
 }
 const missing=await go('/synthetic','/absent.js');try{await action(missing.p,'synthetic');const v=await call(missing.ready.session,['coverage'],5);assert.equal(v.observedScript,false);assert.equal(v.usedUnits,null);assert.equal(v.representedUnits,null);assert.equal(v.cleanup,true);report.absent=v}finally{await missing.finish()}
 const dup=await go('/duplicate','/duplicate.js');try{assert.equal(await dup.p.evaluate(()=> (window as any).duplicateRuns),2);const v=await call(dup.ready.session,['coverage'],2);assert.equal(v.error.code,'COVERAGE_AMBIGUOUS');assert.ok(!Object.hasOwn(v,'usedUnits'));report.duplicate='two distinct script records with same URL label refused'}finally{await dup.finish()}
 for(const kind of ['child','reload'] as const){const x=await go('/synthetic','/branch.js');try{await action(x.p,'synthetic');if(kind==='child')await x.p.evaluate(async()=>{const f=document.createElement('iframe');f.src='/blank';await new Promise<void>(r=>{f.onload=()=>r();document.body.append(f)});f.remove()});else await x.p.reload();await delay(60);const v=await call(x.ready.session,['coverage'],3);assert.equal(v.error.code,'PERMISSION_DENIED');assert.ok(!Object.hasOwn(v,'usedUnits'));report[kind]=v.error.code}finally{await x.finish()}}
 for(const [args,error]of [[['launch',origin+'/synthetic','--js-coverage','/branch.js?FAKE_SECRET'],'INVALID_INPUT'],[['launch',origin+'/synthetic','--js-coverage','//other.js'],'INVALID_INPUT'],[['launch',origin+'/synthetic','--js-coverage','/branch.js','--ttl','9'],'LAUNCH_TTL']]as const){const v=await call('',[...args],2);assert.equal(v.error.code,error);assert.deepEqual(profiles(),baseline)}
 const expiry=await go('/synthetic','/branch.js',10);report.ttl=await expiry.finish(true)
 const output='output/m52-js-coverage-'+Date.now()+'.json';writeFileSync(output,JSON.stringify(report,null,2)+'\n',{flag:'wx'});console.log(output,JSON.stringify({sha:hash,cases:report.cases.map((r:any)=>({name:r.name,used:r.native.usedUnits,uncovered:r.native.uncoveredUnits,represented:r.native.representedUnits,uncoveredRanges:r.native.uncoveredRangeCount})),absent:report.absent.observedScript,duplicateCount,duplicate:report.duplicate,scopeRefused:[report.child,report.reload],ttl:report.ttl}))
}finally{for(const c of children)if(c.exitCode===null&&c.signalCode===null){c.kill();await once(c,'close').catch(()=>{})}for(const b of browsers)await b.close().catch(()=>{});server.close();server.closeAllConnections()}
