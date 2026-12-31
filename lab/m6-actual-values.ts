// Two actors: a borrowed page and an enrolled fresh-context page. Only the latter's declared route/fields may appear.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync,mkdtempSync,unlinkSync,rmdirSync,realpathSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {setTimeout as delay} from 'node:timers/promises'
import {bin,cli} from './client.ts'
import {fixture,target} from './browser.ts'
import {oracle} from './m3-oracle.ts'
const {openEvidenceReader}=await import(pathToFileURL(resolve(process.env.TRACEGLINT_SDK_MODULE??'sdk/evidence.mjs')).href)
const folder=mkdtempSync(join(realpathSync.native('output'),'m6-projection-case-')),shape=join(folder,'schema.json'),bad=join(folder,'no.json')
const spec={fields:{result:{fields:{status:{text:20},revision:'number',ready:'boolean',jobs:{maxItems:2,items:{fields:{label:{text:24},done:'boolean'}}}}}}}
writeFileSync(shape,JSON.stringify(spec),{flag:'wx'});writeFileSync(bad,JSON.stringify({fields:{accessToken:{text:24}}}),{flag:'wx'})
const audit:any[]=[];const hash=createHash('sha256').update(readFileSync(bin)).digest('hex');let hits=0,mode='valid'
const lab=await fixture((q,res)=>{if(q.url==='/jobs'){hits++;const jobs=mode==='valid'?[{label:'mesh import',done:true,secret:'NEVER_PRINT'},{label:'build preview',done:false}]:[{label:'operator@example.test',done:true},{label:'z'.repeat(50),done:false},{label:'third',done:true}];res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify({result:{status:'in progress',revision:7,ready:mode==='valid'?false:'wrong',jobs},token:'NEVER_PRINT',unselected:{profile:'NEVER_PRINT'}}));return}res.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><output>no result</output>')})
try{const session=cli('',['attach','--port',String(lab.port)]).result.session,browser=await lab.browser.newBrowserCDPSession();const exec=promisify(execFile)
 const call=async(args:string[],codes=[0])=>{let n=0,s='';try{s=(await exec(bin,args,{windowsHide:true,encoding:'utf8',timeout:10000,env:{...process.env,TRACEGLINT_SESSION:session}})).stdout}catch(e:any){n=e.code;s=e.stdout??''}assert.ok(codes.includes(n),'unexpected '+args[0]+' exit '+n+' '+s.substring(0,140));assert.ok(!s.includes('NEVER_PRINT'));assert.ok(!s.includes('operator@example.test'));return JSON.parse(s)}
 try{const borrowed=(await target(lab.page)).targetId;await call(['bind',borrowed]);const cfg={executable:bin,sha256:hash,session,runs:[1,2,3,4]},ordinary=await openEvidenceReader(cfg),consented=await openEvidenceReader({...cfg,allowProjectedValues:true})
  const lease=await call(['sandbox-open',lab.origin+'/','120']);assert.notEqual(lease.target,borrowed);const owned=await oracle(browser,lease.target)
  try{assert.equal((await call(['response-project','not-a-lease','10','/jobs',shape],[3])).error.code,'CONTROL_BUSY');assert.equal((await call(['response-project',lease.lease,'10','/jobs',bad],[2])).error.code,'INVALID_INPUT')
   for(const variant of ['valid','bounded','not-observed']){mode=variant;const id=(await call(['response-project',lease.lease,'15','/jobs',shape])).run;assert.equal((await call(['status'])).binding[0],borrowed)
    await lab.page.evaluate(async()=>{await(await fetch('/jobs')).json()})
    if(variant!=='not-observed'){const state=(await owned.send('Runtime.evaluate',{awaitPromise:true,returnByValue:true,expression:'(async()=>{const r=await (await fetch("/jobs")).json();document.querySelector("output").textContent=r.result.status+" @"+r.result.revision;return document.querySelector("output").textContent})()'})).result.value;assert.equal(state,'in progress @7')}
    for(let i=0;variant!=='not-observed'&&i<40;i++){const c=(await call(['status'])).runs.find((x:any)=>x.run===id)?.coverage;if(c?.requests===1&&c?.pending===0)break;await delay(25)}
    await call(['stop',String(id)],[0,5]);await assert.rejects(ordinary.projectedResponse(id),(e:any)=>e.code==='VALUES_NOT_GRANTED')
    const abstract=await consented.summary(id),value=await consented.projectedResponse(id);const generic=(await call(['query',String(id),'network.requests | take 2'],[0,5])).rows;assert.doesNotMatch(JSON.stringify(generic),/mesh import|responseProjection/);assert.equal(abstract.scope.extended.responseValueRequested,true);assert.ok(!JSON.stringify(abstract).includes('mesh import'))
    if(variant==='valid'){assert.deepEqual(value.projection.value,{result:{status:'in progress',revision:7,ready:false,jobs:[{label:'mesh import',done:true},{label:'build preview',done:false}]}});assert.equal(value.status,'ok');assert.equal(value.projection.complete,true)}else if(variant==='bounded'){assert.equal(value.status,'partial');assert.equal(value.projection.value.result.ready,null);assert.deepEqual(value.projection.value.result.jobs,[{label:null,done:true},{label:null,done:false}]);assert.deepEqual(value.projection.issues.map((o:any)=>o.reason).sort(),['item-limit','redacted','text-limit','type-mismatch'].sort())}else{assert.equal(value.observed,false);assert.equal(value.projection,null);assert.equal(value.status,'partial');assert.equal(abstract.counts.requests,0)}
    audit.push({variant,status:value.status,observed:value.observed,safeData:value.projection?.value??null,issues:value.projection?.issues??[]})
   }
  }finally{ordinary.close();consented.close();await owned.close();await call(['sandbox',lease.lease,'close'])}
  assert.equal(await lab.page.locator('output').textContent(),'no result');assert.equal(hits,5)
  const f='output/m6-actual-values-'+Date.now()+'.json';writeFileSync(f,JSON.stringify({utc:new Date().toISOString(),binarySHA256:hash,actualHttpHits:hits,borrowedPageExcluded:true,invalidLeaseRefused:true,sensitiveSchemaRefused:true,defaultSDKDenied:true,compactExportsContainNoValues:true,scope:'fresh tool-owned loopback context, single exact route, one <=64 KiB JSON response, declared bounded projection only',audit},null,2)+'\n',{flag:'wx'});console.log(f,JSON.stringify(audit))
 }finally{await browser.detach();await call(['detach'])}}finally{await lab.close();unlinkSync(shape);unlinkSync(bad);rmdirSync(folder)}
