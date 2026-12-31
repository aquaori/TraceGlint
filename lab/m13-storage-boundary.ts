// T11 real save/reload on a disposable app, independent backend and actual
// IndexedDB read report. Reuse existing storage-snapshot/record-snapshot refs.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {createRequire} from 'node:module'
import {readFileSync,writeFileSync,mkdtempSync,realpathSync,lstatSync,unlinkSync,rmdirSync} from 'node:fs'
import {resolve,join,dirname} from 'node:path'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {setTimeout as delay} from 'node:timers/promises'
import {bin,cli} from './client.ts'
import {fixture,target} from './browser.ts'
import {openEvidenceReader,type FrozenProgram} from '../sdk/evidence.mjs'
const hydration=`
const open=()=>new Promise((resolve,reject)=>{const q=indexedDB.open("prefs",1);q.onupgradeneeded=()=>q.result.createObjectStore("settings");q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error)})
const write=async n=>{const db=await open();try{await new Promise((resolve,reject)=>{const tx=db.transaction("settings","readwrite");tx.objectStore("settings").put({value:n,unselected:"FAKE_SECRET"},"revision");tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error)})}finally{db.close()}}
const read=async()=>{const db=await open();try{return await new Promise((resolve,reject)=>{const q=db.transaction("settings","readonly").objectStore("settings").get("revision");q.onsuccess=()=>resolve(q.result?.value??7);q.onerror=()=>reject(q.error)})}finally{db.close()}}
window.reset=async()=>{localStorage.setItem("revision","7");await write(7);document.querySelector("output").textContent="7"}
window.actualRead=read
async function restoreFromDb(){const revision=await read();const response=await fetch("/restore-report",{method:"POST",body:String(revision)});await response.text();document.querySelector("output").textContent=String(revision)}
document.querySelector("button").onclick=async()=>{localStorage.setItem("revision","11");if(window.fixed)await write(11);const response=await fetch("/save",{method:"PUT",body:"11"});await response.text();document.querySelector("output").textContent="saved"}
restoreFromDb()
`
const serverTruth:{path:string;value:number}[]=[]
const lab=await fixture((q,r)=>{
 r.setHeader('Cache-Control','no-store')
 if(q.url==='/hydrate-db.js'){r.writeHead(200,{'Content-Type':'application/javascript'}).end(hydration);return}
 if((q.url==='/save'&&q.method==='PUT')||(q.url==='/restore-report'&&q.method==='POST')){let body='';q.on('data',b=>body+=b);q.on('end',()=>{serverTruth.push({path:q.url!,value:Number(body)});if(q.url==='/save')r.writeHead(204).end();else r.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({code:Number(body),private:'FAKE_SECRET'}))});return}
 r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><button>Save</button><output>loading</output><script src="/hydrate-db.js"></script>')
})
const sha=createHash('sha256').update(readFileSync(bin)).digest('hex'),ref=(from:string,field:string)=>({from,row:0,field}),bind=(name:string,v:any)=>({name,view:v.ref})
const recipeMap:Record<string,FrozenProgram>={},runs:number[]=[],report:any[]=[]
let session=''
try{
 session=cli('',['attach','--port',String(lab.port)]).result.session
 const call=async(args:string[],codes:number[]=[0])=>{let code=0,raw='';try{raw=(await promisify(execFile)(bin,args,{encoding:'utf8',timeout:10000,windowsHide:true,env:{...process.env,TRACEGLINT_SESSION:session}})).stdout}catch(e:any){code=e.code;raw=e.stdout??''}assert.ok(codes.includes(code),args[0]+' exit '+code+' '+raw.slice(0,240));assert.doesNotMatch(raw,/FAKE_SECRET|frameStamp|loaderStamp/);return JSON.parse(raw)}
 const p=lab.page,main=(await target(p)).targetId,peer=(await target(lab.sibling)).targetId
 await p.waitForFunction(()=>document.querySelector('output')?.textContent==='7')
 await lab.sibling.waitForFunction(()=>document.querySelector('output')?.textContent==='7')
 await call(['bind',main])
 const local=()=>call(['storage-snapshot','local','revision','--integer'])
 const db=()=>call(['record-snapshot','idb','prefs','settings','revision','--field','value'])
 const invoke=(run:string,recipe:any,codes:number[]=[0])=>call(['program',run,JSON.stringify(recipe)],codes)
 const assertion=(name:string,from:string,field:string,right:any)=>({name,left:ref(from,field),op:'==',right})
 for(const fixed of [false,true]){
  await p.evaluate(async fixed=>{await (window as any).reset();(window as any).fixed=fixed},fixed)
  const preLocal=await local(),preRecord=await db();assert.equal(preLocal.integer,7);assert.equal(preRecord.integer,7)
  const start=serverTruth.length,run=String((await call(['start','30','--read-code','/restore-report'])).run);runs.push(Number(run))
  assert.equal((await call(['storage-snapshot','local','revision','--integer'],[3])).error.code,'CONTROL_BUSY')
  await p.getByRole('button').click();await p.waitForFunction(()=>document.querySelector('output')?.textContent==='saved')
  await p.reload();await p.waitForFunction(expected=>document.querySelector('output')?.textContent===String(expected),fixed?11:7)
  const sealed=await call(['stop',run],[0,5]);assert.ok(sealed.epoch>1,'actual same-origin navigation must be observed');assert.equal(sealed.cleanup,true)
  const postLocal=await local(),postRecord=await db();assert.equal(postLocal.integer,11);assert.equal(postRecord.integer,fixed?11:7)
  const direct=await call(['storage-diff',preLocal.ref,postLocal.ref]);assert.equal(direct.differentDocument,true);assert.equal(direct.observedProjectionChanged,true)
  const recordDiff=await call(['storage-diff',preRecord.ref,postRecord.ref]);assert.equal(recordDiff.differentDocument,true);assert.equal(recordDiff.observedProjectionChanged,fixed)
  const network=(await call(['query',run,'network.requests | where path == "/restore-report"'],[0,5])).rows;assert.equal(network.length,1);assert.equal(network[0].code,fixed?11:7);assert.equal(network[0].initiator.path,'/hydrate-db.js')
  const actual=serverTruth.slice(start);assert.deepEqual(actual,[{path:'/save',value:11},{path:'/restore-report',value:fixed?11:7}])
  const recipe={allowProjectedValues:true,let:[bind('prev',preLocal),bind('local',postLocal),bind('record',postRecord),{name:'applied',query:{source:'network.requests',steps:[{where:['path','==','/restore-report']},{select:['status','code']},{take:1}]}}],return:{before:ref('prev','integer'),local:ref('local','integer'),record:ref('record','integer'),applied:ref('applied','code'),beforePhase:ref('prev','phase'),afterPhase:ref('local','phase'),afterEpoch:ref('local','boundaryEpoch'),differentDocument:ref('record','differentDocument')},assert:[assertion('sameKey','prev','projectionId',ref('local','projectionId')),assertion('consistentStorage','local','integer',ref('record','integer')),assertion('readReport','applied','code',ref('record','integer'))]}
  const expected=sealed.status==='partial'?5:fixed?0:1
  const result=await invoke(run,recipe,[expected]);assert.deepEqual(result.result,{before:7,local:11,record:fixed?11:7,applied:fixed?11:7,beforePhase:'before',afterPhase:'after',afterEpoch:sealed.epoch,differentDocument:true});assert.equal(result.verdict,sealed.status==='partial'?'unknown':fixed?'pass':'fail')
  assert.equal(result.bindings[0].origin,'boundary-snapshot')
  const paired={allowProjectedValues:true,let:[bind('old',preRecord),bind('new',postRecord)],return:{old:ref('old','projectionId'),next:ref('new','projectionId'),previous:ref('old','integer'),current:ref('new','integer')}}
  const match=await invoke(run,paired,[sealed.status==='partial'?5:0]);assert.equal(match.result.old,match.result.next);assert.equal(match.result.previous,7)
  assert.equal((await invoke(run,{...recipe,allowProjectedValues:false},[3])).error.code,'VALUES_NOT_GRANTED')
  const name=fixed?'Fixed':'Rollback';recipeMap[name]=recipe as FrozenProgram
  await assert.rejects(openEvidenceReader({executable:bin,sha256:sha,session,runs:[Number(run)],programs:{[name]:recipe as FrozenProgram}}),(e:any)=>e.code==='VALUES_NOT_GRANTED')
  const reader=await openEvidenceReader({executable:bin,sha256:sha,session,runs:[Number(run)],allowProjectedValues:true,programs:{[name]:recipe as FrozenProgram}})
  try{const sdk=await reader.runProgram(Number(run),name);assert.deepEqual(sdk.result,result.result);assert.equal(sdk.verdict,result.verdict)}finally{reader.close()}
  assert.equal(await p.evaluate(()=>localStorage.getItem('revision')),'11');assert.equal(await p.evaluate(()=> (window as any).actualRead()),fixed?11:7)
  report.push({fixed,independentBackend:actual,visible:Number(await p.locator('output').textContent()),sourceLocation:network[0].initiator.path,runEpochs:sealed.epoch,runStatus:sealed.status,result:result.result,assertions:result.assertions,verdict:result.verdict})
 }
 let mcpParity=false
 if(process.env.TRACEGLINT_TEST_MCP==='1'){
  const prefix=resolve(process.env.TRACEGLINT_MCP_PREFIX??'output/m6-official-mcp-oracle'),req=createRequire(join(prefix,'package.json')),{Client}=req('@modelcontextprotocol/client'),{StdioClientTransport}=req('@modelcontextprotocol/client/stdio')
  const dir=mkdtempSync(join(realpathSync.native('output'),'m13-mcp-')),manifest=join(dir,'grant.json')
  try{writeFileSync(manifest,JSON.stringify({schema:'traceglint.mcp.sealed-session.v1',executable:bin,sha256:sha,runs:[{id:runs[0],programs:['Rollback']},{id:runs[1],programs:['Fixed']}],programs:recipeMap,allowProjectedValues:true}),{flag:'wx'})
   const client=new Client({name:'traceglint-storage-boundary-oracle',version:'0.1.0'},{versionNegotiation:{mode:'legacy'}}),t=new StdioClientTransport({command:process.execPath,args:[join(prefix,'node_modules','traceglint-evidence-mcp','server.mjs'),'--session-manifest',manifest],env:{TRACEGLINT_SESSION:session},stderr:'pipe'})
   try{await client.connect(t);for(const [slot,name,i]of [['r1','Rollback',0],['r2','Fixed',1]]as const){const a=await client.callTool({name:'traceglint_run_program',arguments:{ref:slot,program:name}});assert.ok(!a.isError,JSON.stringify(a));assert.deepEqual(a.structuredContent.result,report[i].result);assert.equal(a.structuredContent.verdict,report[i].verdict);assert.doesNotMatch(JSON.stringify(a),/FAKE_SECRET|frameStamp|loaderStamp/)}mcpParity=true}finally{await client.close()}
  }finally{if(lstatSync(manifest,{throwIfNoEntry:false})){assert.ok(lstatSync(manifest).isFile()&&!lstatSync(manifest).isSymbolicLink()&&dirname(realpathSync.native(manifest))===realpathSync.native(dir));unlinkSync(manifest)}rmdirSync(dir)}
 }
 const simple=(v:any,allow=true)=>({allowProjectedValues:allow,let:[bind('v',v)],return:ref('v','present')})
 await call(['bind',peer]);const other=await local();await call(['bind',main]);assert.equal((await invoke(String(runs[1]),simple(other),[2])).error.code,'SCOPE_MISMATCH')
 // Unlike an explicitly observed reload *within* the run, a later reload is not its final document.
 await p.reload();await p.waitForFunction(()=>document.querySelector('output')?.textContent==='11');const outside=await local();assert.equal((await invoke(String(runs[1]),simple(outside),[2])).error.code,'SCOPE_MISMATCH')
 await p.evaluate(()=>{localStorage.setItem('label','FAKE_SECRET');localStorage.removeItem('notPresent')})
 const invalid=await call(['storage-snapshot','local','label','--integer'],[5]),absent=await call(['storage-snapshot','local','notPresent','--integer']),presence=await call(['storage-snapshot','local','revision'])
 const safeRun=String((await call(['start','12'])).run);await call(['stop',safeRun])
 const noGrant=await invoke(safeRun,simple(presence,false));assert.equal(noGrant.result,true)
 const incomplete=await invoke(safeRun,{allowProjectedValues:true,let:[bind('bad',invalid),bind('missing',absent)],return:{badPresent:ref('bad','present'),badNumber:ref('bad','integer'),absentPresent:ref('missing','present'),absentNumber:ref('missing','integer')},assert:[assertion('bad','bad','integer',{literal:0}),assertion('missing','missing','present',{literal:false})]},[5]);assert.deepEqual(incomplete.result,{badPresent:true,badNumber:null,absentPresent:false,absentNumber:null});assert.equal(incomplete.verdict,'unknown')
 // Independent cache change, no network fallback: reuse the existing cache-record projection.
 await p.evaluate(async()=>{const c=await caches.open('boundary-cache');await c.put('/cached',new Response(JSON.stringify({value:9,secret:'FAKE_SECRET'}),{headers:{'Content-Type':'application/json'}}))})
 const cachedBefore=await call(['record-snapshot','cache','boundary-cache','/cached','--field','value']),localBeforeCache=await local(),cacheRun=String((await call(['start','12'])).run)
 await p.evaluate(async()=>{const c=await caches.open('boundary-cache');await c.put('/cached',new Response('{"value":10}',{headers:{'Content-Type':'application/json'}}))});await call(['stop',cacheRun])
 const cachedAfter=await call(['record-snapshot','cache','boundary-cache','/cached','--field','value'])
 const cacheResult=await invoke(cacheRun,{allowProjectedValues:true,let:[bind('old',cachedBefore),bind('new',cachedAfter),bind('separate',localBeforeCache)],return:{before:ref('old','integer'),after:ref('new','integer'),beforeId:ref('old','projectionId'),afterId:ref('new','projectionId'),differentKey:ref('separate','projectionId')}});assert.equal(cacheResult.result.before,9);assert.equal(cacheResult.result.after,10);assert.equal(cacheResult.result.beforeId,cacheResult.result.afterId);assert.notEqual(cacheResult.result.beforeId,cacheResult.result.differentKey);assert.equal(await p.evaluate(async()=>Number((await (await caches.match('/cached'))?.json()).value)),10)
 const old=await local();await delay(5200);const stale=String((await call(['start','12'])).run);await call(['stop',stale]);assert.equal((await invoke(stale,simple(old),[2])).error.code,'SCOPE_MISMATCH')
 const cancelledPre=await local(),cancelled=String((await call(['start','12'])).run);await call(['cancel',cancelled],[5]);assert.equal((await invoke(cancelled,simple(cancelledPre),[2])).error.code,'SCOPE_MISMATCH')
 assert.equal((await call(['storage-snapshot','local','access_token'],[3])).error.code,'PERMISSION_DENIED')
 const receipt='output/m13-storage-boundary-'+Date.now()+'.json';writeFileSync(receipt,JSON.stringify({utc:new Date().toISOString(),sha256:sha,cases:report,cacheRecordBoundary:cacheResult.result,officialMcpParity:mcpParity,guards:['same URL peer','later reload not run final document','cancelled/stale refused','active read refused','value grant required','presence-only allowed','wrong type vs absent null','legacy storage diff unchanged','exact retained projection identity','independent source/report/UI oracle']},null,2)+'\n',{flag:'wx'});console.log(receipt,report)
}finally{try{if(session)cli(session,['detach'])}finally{await lab.close()}}
