import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {fixture,target} from './browser.ts'
import {bin} from './client.ts'
const {openEvidenceReader,parseSealedSummary,EvidenceError}=await import(pathToFileURL(resolve(process.env.TRACEGLINT_SDK_MODULE??'sdk/evidence.mjs')).href)
const exec=promisify(execFile),sha=(f:string)=>createHash('sha256').update(readFileSync(f)).digest('hex')
const raw=async(binary:string,session:string,args:string[],allow=[0])=>{let status=0,stdout='';try{stdout=(await exec(binary,args,{encoding:'utf8',env:{...process.env,TRACEGLINT_SESSION:session},timeout:15000,windowsHide:true})).stdout}catch(e:any){status=e.code;stdout=e.stdout??''}assert.ok(allow.includes(status),'Unexpected '+args[0]+' result: '+status);assert.ok(!stdout.includes('FAKE_SECRET'));return JSON.parse(stdout)}
const expected=(code:string)=>(err:any)=>err instanceof EvidenceError&&err.code===code&&!String(err.message).includes('FAKE_SECRET')
let hits=0,success=false;const lab=await fixture((q,r)=>{if(q.url==='/save'){hits++;r.writeHead(success?204:503).end();return}r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><button>save</button><output>idle</output><script>document.querySelector("button").onclick=async()=>{const r=await fetch("/save",{method:"POST"});await r.text();document.querySelector("output").textContent=r.ok?"saved":"rejected"}</script>')})
const results:any[]=[]
try{for(const [binary,enhanced]of [[bin,true],...(process.env.TRACEGLINT_V010_BIN?[[resolve(process.env.TRACEGLINT_V010_BIN),false]]:[])] as [string,boolean][]){
 const {session}=await raw(binary,'',['attach','--port',String(lab.port)]),digest=sha(binary),startHits=hits;const reader=await openEvidenceReader({executable:binary,sha256:digest,session,runs:[1,2,3,4]})
 try{await raw(binary,session,['bind',(await target(lab.page)).targetId]);for(const mode of [false,true]){success=mode;const run=await raw(binary,session,['start','30']);await lab.page.getByRole('button').click();await lab.page.waitForFunction(t=>document.querySelector('output')?.textContent===t,mode?'saved':'rejected');await raw(binary,session,['stop',String(run.run)],[0,5])}
 assert.equal(hits-startHits,2);const one=await reader.summary(1);assert.equal(one.counts.httpErrors,1);assert.equal(one.status,'ok');assert.equal(one.scope.extended!==null,enhanced);assert.equal(one.businessVerdict,'unknown')
 const after=await reader.count(2,{source:'network.requests',where:{field:'status',op:'>=',value:400}});assert.equal(after.observed,0);assert.equal(after.unknownPredicateRows,0);assert.equal(after.status,'ok');const post=await reader.count(2,{source:'network.requests',where:{field:'method',op:'==',value:'POST'}});assert.equal(post.observed,1)
 if(enhanced){const a=await reader.aggregate(1,{source:'network.requests',group:'statusClass',window:[0,300000]});assert.deepEqual(a.buckets,[{bucket:'5xx',count:1}]);assert.equal(a.matched,1);const b=await reader.aggregate(2,{source:'network.requests',where:{field:'status',op:'==',value:418},summarize:'durationMs'});assert.equal(b.observed,0);assert.equal(b.mean,null);await assert.rejects(reader.aggregate(1,{source:'console.events',summarize:'bytes'}),expected('INVALID_PLAN'));await assert.rejects(reader.aggregate(1,{source:'network.requests',window:[100,20],group:'method'}),expected('INVALID_PLAN'));const d=await reader.compare(1,2);assert.equal(d.delta.httpErrors,-1);assert.equal(d.businessVerdict,'unknown')}else{await assert.rejects(reader.compare(1,2),expected('UNSUPPORTED_COMPARISON_CONTRACT'))}
 await assert.rejects(reader.summary(77),expected('RUN_NOT_GRANTED'));await assert.rejects(reader.count(1,{source:'network.requests',where:{field:'path',op:'==',value:'FAKE_SECRET'}}),expected('INVALID_PLAN'))
 const r3=await raw(binary,session,['start','45']);await assert.rejects(reader.summary(3),expected('CONTROL_BUSY'));await raw(binary,session,['cancel',String(r3.run)],[5]);assert.equal((await reader.summary(3)).status,'partial')
 const exported=await raw(binary,session,['export','1']);const projected=parseSealedSummary(JSON.stringify({...exported,unused:'FAKE_SECRET',scope:{...exported.scope,private:'FAKE_SECRET'}}));assert.ok(!JSON.stringify(projected).includes('FAKE_SECRET'));assert.ok(Object.isFrozen(projected.counts));assert.throws(()=>parseSealedSummary(JSON.stringify({...exported,coverage:{...exported.coverage,gaps:1}})),expected('INCONSISTENT_EVIDENCE'));assert.throws(()=>parseSealedSummary('x'.repeat(8193)),expected('INVALID_EVIDENCE'))
 await assert.rejects(openEvidenceReader({executable:binary,sha256:'0'.repeat(64),session,runs:[1]}),expected('BINARY_MISMATCH'))
 reader.close();await assert.rejects(reader.summary(1),expected('CLOSED'));results.push({enhanced,sha256:digest,serverCalls:2,observedHttpErrors:1,afterHttpErrors:0,admittedPost:1,oldCompareRefused:!enhanced,realAppResult:'saved',cancelledRemainsPartial:true,notGrantedDenied:true})
 }finally{reader.close();await raw(binary,session,['detach'])}
}}finally{await lab.close()}
const f='output/m6-sdk-'+Date.now()+'.json';writeFileSync(f,JSON.stringify({utc:new Date().toISOString(),sha256:sha(bin),usingInstalledPackage:!!process.env.TRACEGLINT_SDK_MODULE,aggregateOracle:'new-engine real 503 -> 5xx bucket; filtered empty duration statistics stay null; invalid dimensions/window rejected; native aggregation only',results},null,2)+'\n',{flag:'wx'});console.log(f,JSON.stringify(results))
