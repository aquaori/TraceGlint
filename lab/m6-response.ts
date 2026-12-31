// Known local UI state vs independent response observation; raw strings never leave the projection.
import {fixture,target} from './browser.ts'
import {cli,bin} from './client.ts'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
const {openEvidenceReader}=await import(pathToFileURL(resolve(process.env.TRACEGLINT_SDK_MODULE??'sdk/evidence.mjs')).href)
const marker='DO_NOT_EXPORT_PRIVATE_TEXT',claimed='holdoutState',route='/save';let payload:any={result:{state:claimed},irrelevant:marker};let hits=0
const lab=await fixture((q,res)=>{if(q.url?.startsWith(route)){hits++;res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify(payload));return}res.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><output>idle</output>')})
const sha=createHash('sha256').update(readFileSync(bin)).digest('hex'),results:any[]=[]
try{const {session}=cli('',['attach','--port',String(lab.port)]).result;const exec=promisify(execFile);const a={session,asyncCmd:async(args:string[],allowed=[0])=>{let code=0,raw='';try{raw=(await exec(bin,args,{encoding:'utf8',env:{...process.env,TRACEGLINT_SESSION:session},windowsHide:true,timeout:12000})).stdout}catch(e:any){code=e.code;raw=e.stdout??''}assert.ok(allowed.includes(code),'unexpected '+args[0]+' code '+code);assert.ok(!raw.includes(marker));return JSON.parse(raw)}};try{await a.asyncCmd(['bind',(await target(lab.page)).targetId]);const reader=await openEvidenceReader({executable:bin,sha256:sha,session:a.session,runs:[1,2,3,4]})
 const run=async(field:string,lit:string,value:any,expected:boolean|null,checkSdk:boolean,withQuery=false)=>{payload={result:value,irrelevant:marker};const r=await a.asyncCmd(['start','30','--response-match',route,field,lit]);const id=String(r.run)
  const actual=await lab.page.evaluate(async path=>{const r=await fetch(path);const d=await r.json();document.querySelector('output')!.textContent='response consumed';return {status:r.status,hasResult:Object.hasOwn(d,'result')}},route+(withQuery?'?ignore=1':''));assert.equal(actual.status,200);assert.equal(actual.hasResult,true)
  for(let i=0;i<30;i++){const s=(await a.asyncCmd(['status'])).runs.find((v:any)=>String(v.run)===id)?.coverage;if(s?.requests===1&&s?.pending===0)break;await delay(40)}
  const stopped=await a.asyncCmd(['stop',id],[0,5]);const q=await a.asyncCmd(['query',id,'network.requests | select responseMatches,responseCheckState,code,codeState'],[0,5]),row=q.rows[0];assert.equal(row.responseMatches,expected);assert.equal(row.code,null);assert.equal(row.codeState,'not_captured');assert.equal(row.responseCheckState,withQuery?'not_captured':expected===null?'unavailable':'captured');assert.equal(stopped.status,expected===null&&!withQuery?'partial':'ok')
  const exp=await a.asyncCmd(['export',id],[0,5]);assert.equal(exp.scope.contract,3);assert.equal(exp.scope.responseMatchRequested,true);assert.equal(exp.scope.integerCodeRequested,false);for(const secret of [marker,claimed,'result.state'])assert.ok(!JSON.stringify([exp,q,stopped]).includes(secret))
  if(checkSdk){const s=await reader.summary(r.run);assert.equal(s.scope.extended.responseMatchRequested,true);assert.equal(s.businessVerdict,'unknown');const counts=await reader.count(r.run,{source:'network.requests',where:{field:'responseMatches',op:'==',value:true}});assert.equal(counts.observed,expected===true?1:0);assert.equal(counts.unknownPredicateRows,expected===null?1:0)}
  results.push({expected,state:row.responseCheckState,status:stopped.status});return r.run
 }
 try{assert.equal((await a.asyncCmd(['start','30','--response-match',route,'credentials.secret','enum:test'],[2])).error.code,'INVALID_INPUT')
  const first=await run('result.state','enum:'+claimed,{state:claimed},true,true),second=await run('result.state','enum:'+claimed,{state:'different-state'},false,true)
  const comp=await reader.compare(first,second);assert.equal(comp.status,'ok');assert.equal(comp.businessVerdict,'unknown')
  const third=await run('result.state','enum:other',{state:'other'},true,true);assert.equal((await a.asyncCmd(['compare',String(first),String(third)],[2])).error.code,'INCOMPARABLE_SCOPE')
  const fourth=await run('result.state','enum:'+claimed,{state:123},null,true);assert.equal((await reader.summary(fourth)).status,'partial')
  await run('result.ready','bool:true',{ready:true},true,false);await run('result.code','int:-7',{code:-7},true,false);await run('result.state','enum:'+claimed,{state:claimed},null,false,true)
 }finally{reader.close()}
 const name='output/m6-response-'+Date.now()+'.json';writeFileSync(name,JSON.stringify({utc:new Date().toISOString(),binarySHA256:sha,serverCalls:hits,rawStringsAbsent:true,defaultCodeNotCaptured:true,scopeMismatchRefused:true,independentPageState:await lab.page.locator('output').textContent(),results},null,2)+'\n',{flag:'wx'});console.log(name,JSON.stringify(results))
 }finally{await a.asyncCmd(['detach'])}}finally{await lab.close()}
