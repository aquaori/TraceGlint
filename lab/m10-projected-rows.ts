// Explicit nested-value dataflow over independently driven, isolated HTTP/Console fixtures.
// Both authorizations are separate captures; the production engine never executes fixture JS.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync,mkdtempSync,unlinkSync,rmdirSync,realpathSync,lstatSync} from 'node:fs'
import {join,dirname} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {bin,cli} from './client.ts'
import {fixture,target} from './browser.ts'
import {oracle} from './m3-oracle.ts'
import {openEvidenceReader,type FrozenProgram} from '../sdk/evidence.mjs'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
const out=realpathSync.native('output'),dir=mkdtempSync(join(out,'m10-leaf-')),shape=join(dir,'shape.json'),logger=join(dir,'logger.json'),sha=createHash('sha256').update(readFileSync(bin)).digest('hex')
const config={fields:{shipment:{fields:{state:{text:24},revision:'number',ready:'boolean',reason:'null',lines:{items:{fields:{kind:{text:24},weight:'number'}},maxItems:2},notes:{items:{text:12},maxItems:2}}}}}
writeFileSync(shape,JSON.stringify(config),{flag:'wx'})
writeFileSync(logger,JSON.stringify({level:'info',prefix:'cargo:',maxEvents:1,fields:{message:{text:40},arg1:{fields:{items:{items:{fields:{state:{text:16},ok:'boolean'}},maxItems:2},count:'number'}}},jsonArgs:[1]}),{flag:'wx'})
let mode='valid';const actual:{mode:string;status:number}[]=[],report:any[]=[]
const lab=await fixture((q,r)=>{
 if(q.url==='/shipment'){actual.push({mode,status:409});r.writeHead(409,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify({shipment:{state:'blocked cargo',revision:mode==='valid'?0:'wrong',ready:false,reason:null,lines:[{kind:'rail',weight:5},{kind:mode==='bounded'?'operator@example.test':'lift',weight:8}],notes:[]},token:'NEVER_PRINT'}));return}
 r.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store'}).end('<link rel="icon" href="data:,"><button>Dispatch</button><output>idle</output><script>document.querySelector("button").onclick=async()=>{const x=await fetch("/shipment",{method:"PUT"});const y=await x.json();document.querySelector("output").textContent=y.shipment.state;};</script>')
})
const ref=(from:string,field:string)=>({from,row:0,field}),source='diagnostics.projected'
const get=(name:string,path:string,fields:string[])=>({name,query:{source,steps:[{where:['valuePath','==',path]},{select:fields},{take:1}]}})
const recipe={allowProjectedValues:true,let:[get('revision','$.shipment.revision',['eventSeq','numberValue']),{name:'http',query:{source:'network.requests',steps:[{where:['seq','==',ref('revision','eventSeq')]},{select:['status','method','path']},{take:1}]}},get('state','$.shipment.state',['textValue']),get('reason','$.shipment.reason',['valueKind'])],return:{version:ref('revision','numberValue'),wire:ref('http','status'),method:ref('http','method'),state:ref('state','textValue'),reasonKind:ref('reason','valueKind')},assert:[{name:'revision',left:ref('revision','numberValue'),op:'==',right:{literal:0}},{name:'rejected',left:ref('http','status'),op:'==',right:{literal:409}}]}
let session=''
try{
 session=cli('',['attach','--port',String(lab.port)]).result.session
 const call=async(args:string[],codes:number[]=[0])=>{let code=0,raw='';try{raw=(await promisify(execFile)(bin,args,{encoding:'utf8',timeout:10000,windowsHide:true,env:{...process.env,TRACEGLINT_SESSION:session}})).stdout}catch(e:any){code=e.code;raw=e.stdout??''}assert.ok(codes.includes(code),args[0]+' exit '+code+' '+raw.slice(0,200));assert.doesNotMatch(raw,/NEVER_PRINT|operator@example.test/);return JSON.parse(raw)}
 await call(['bind',(await target(lab.page)).targetId]);const ordinary=String((await call(['start','30'])).run);await call(['stop',ordinary]);assert.equal((await call(['query',ordinary,source+' | count'],[5])).error.code,'NOT_CAPTURED');const ordinaryScope=(await call(['query',ordinary,'run.coverage | where sourceName == "diagnostics.projected" | select enabled,observedRows'])).rows[0];assert.deepEqual(ordinaryScope,{enabled:false,observedRows:null})
 const browser=await lab.browser.newBrowserCDPSession(),lease=await call(['sandbox-open',lab.origin+'/','120']),owned=await oracle(browser,lease.target)
 try{
  for(mode of ['valid','bounded','none']){
   const id=Number((await call(['response-project',lease.lease,'15','/shipment',shape])).run),run=String(id)
   assert.equal((await call(['query',run,source+' | count'],[2])).error.code,'SEAL_FIRST')
   await lab.page.evaluate(()=>fetch('/shipment',{method:'PUT'}).then(r=>r.json()))
   if(mode!=='none'){await owned.run('document.querySelector("button").click();0');let ui='';for(let i=0;i<40;i++){ui=await owned.run('document.querySelector("output").textContent');const c=(await call(['status'])).runs.find((r:any)=>r.run===id)?.coverage;if(ui==='blocked cargo'&&c?.requests===1&&c.pending===0)break;await delay(30)}assert.equal(ui,'blocked cargo')}
   await call(['stop',run],[0,5]);const code=mode==='valid'?0:5
   const hidden=await call(['query',run,source+' | take 16'],[code]);assert.doesNotMatch(JSON.stringify(hidden.rows),/blocked cargo|textValue|numberValue|booleanValue/)
   const selected=(await call(['query',run,source+' | select valuePath,valueKind,textValue,numberValue,booleanValue,unavailableReason,eventSeq | take 16'],[code])).rows
   const invoke=(p:any,c:number)=>call(['program',run,JSON.stringify(p)],[c])
   const nope={...recipe,allowProjectedValues:false};assert.equal((await invoke(nope,3)).error.code,'VALUES_NOT_GRANTED')
   const openView=await call(['query',run,source+' | where valuePath == "$.shipment.state" | select textValue | take 1'],[code]);assert.equal((await invoke({let:[{name:'old',view:openView.ref}],return:ref('old','textValue')},3)).error.code,'VALUES_NOT_GRANTED');const reused=await invoke({allowProjectedValues:true,let:[{name:'old',view:openView.ref}],return:ref('old','textValue')},code);assert.equal(reused.result,mode==='none'?null:'blocked cargo')
   const projected=await invoke(recipe,code)
   await assert.rejects(openEvidenceReader({executable:bin,sha256:sha,session,runs:[id],programs:{Check:recipe as FrozenProgram}}),(e:any)=>e.code==='VALUES_NOT_GRANTED')
   const granted=await openEvidenceReader({executable:bin,sha256:sha,session,runs:[id],allowProjectedValues:true,programs:{Check:recipe as FrozenProgram}})
   try{const v=await granted.runProgram(id,'Check');assert.deepEqual(v.result,projected.result);assert.equal(v.verdict,projected.verdict)}finally{granted.close()}
   const field=(path:string)=>selected.find((r:any)=>r.valuePath===path)
   if(mode==='valid'){assert.deepEqual(projected.result,{version:0,wire:409,method:'PUT',state:'blocked cargo',reasonKind:'null'});assert.equal(projected.verdict,'pass');assert.equal(field('$.shipment.notes').valueKind,'empty-array');assert.equal(field('$.shipment.ready').booleanValue,false);assert.equal(field('$.shipment.reason').unavailableReason,null)}
   else if(mode==='bounded'){assert.equal(projected.verdict,'unknown');assert.equal(projected.result.version,null);assert.equal(field('$.shipment.revision').unavailableReason,'type-mismatch');assert.equal(field('$.shipment.lines[1].kind').unavailableReason,'redacted');assert.equal(field('$.shipment.reason').valueKind,'null')}
   else{assert.equal(projected.verdict,'unknown');assert.deepEqual(projected.result,{version:null,wire:null,method:null,state:null,reasonKind:null});assert.equal(selected.length,0)}
   report.push({kind:'HTTP',mode,status:projected.status,verdict:projected.verdict,rows:selected.length,result:projected.result,hiddenDefault:true,sdkValueGrantRequired:true,viewGrantRequired:true,authorizedFrozenImport:true})
  }
  // Separate console-granted run; query actual approved nested leaf, correlate with its original event.
  const id=Number((await call(['console-project',lease.lease,'15',logger])).run),run=String(id)
  await lab.page.evaluate(()=>console.info('cargo: borrowed','NEVER_PRINT'))
  await owned.run('console.info("wrong prefix","NEVER_PRINT");console.info("cargo: dispatch",JSON.stringify({items:[{state:"queued",ok:false}],count:1,secret:"NEVER_PRINT"}));document.querySelector("output").textContent="queued";0')
  for(let i=0;i<25;i++){if((await call(['status'])).runs.find((r:any)=>r.run===id)?.coverage?.consoleValueMatches===1)break;await delay(30)}
  assert.equal(await owned.run('document.querySelector("output").textContent'),'queued');await call(['stop',run])
  const consoleRecipe={allowProjectedValues:true,let:[get('state','$.arg1.items[0].state',['eventSeq','textValue']),{name:'log',query:{source:'console.events',steps:[{where:['seq','==',ref('state','eventSeq')]},{select:['level']},{take:1}]}},get('ready','$.arg1.items[0].ok',['booleanValue'])],return:{state:ref('state','textValue'),level:ref('log','level'),ready:ref('ready','booleanValue')},assert:[{name:'blocked',left:ref('ready','booleanValue'),op:'==',right:{literal:false}}]}
  const pr=await call(['program',run,JSON.stringify(consoleRecipe)]);assert.deepEqual(pr.result,{state:'queued',level:'info',ready:false});assert.equal(pr.verdict,'pass')
  const wide=await call(['query',run,source+' | count']);assert.equal(wide.rows[0].count,4)
  assert.doesNotMatch(JSON.stringify((await call(['query',run,'console.events | take 4'])).rows),/cargo:|queued/)
  assert.equal(await lab.page.locator('output').textContent(),'idle');report.push({kind:'Console',result:pr.result,verdict:pr.verdict,leaves:wide.rows[0].count,borrowedAndWrongPrefixExcluded:true})
 }finally{try{await owned.close();await call(['sandbox',lease.lease,'close'])}finally{await browser.detach()}}
 assert.equal(actual.length,5);const name='output/m10-projected-rows-'+Date.now()+'.json';writeFileSync(name,JSON.stringify({utc:new Date().toISOString(),sha256:sha,independentServerTruth:actual,report},null,2)+'\n',{flag:'wx'});console.log(name,report)
}finally{try{if(session)cli(session,['detach'])}finally{await lab.close();for(const f of [shape,logger]){assert.ok(lstatSync(f).isFile()&&!lstatSync(f).isSymbolicLink()&&dirname(realpathSync.native(f))===realpathSync.native(dir));unlinkSync(f)}rmdirSync(dir)}}
