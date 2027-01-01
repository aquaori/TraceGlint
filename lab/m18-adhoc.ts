// Actual dynamic sealed program over a controlled Chrome session. No ambient
// action, capture, raw view or actual data grant inherited from attachment.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync,mkdtempSync,realpathSync,lstatSync,unlinkSync,rmdirSync} from 'node:fs'
import {resolve,join,dirname} from 'node:path'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {createRequire} from 'node:module'
import {fixture,target} from './browser.ts'
import {bin,cli} from './client.ts'
import {oracle} from './m3-oracle.ts'
import {openEvidenceReader,EvidenceError} from '../sdk/evidence.mjs'
const sha=createHash('sha256').update(readFileSync(bin)).digest('hex')
const dir=mkdtempSync(join(realpathSync.native('output'),'m18-adhoc-')),files:string[]=[]
const save=(name:string,obj:object)=>{const p=join(dir,name);writeFileSync(p,JSON.stringify(obj),{flag:'wx'});files.push(p);return p}
const shape=save('shape.json',{fields:{parcel:{fields:{revision:'number',state:{text:32}}}}})
const serverTruth:{path:string;wire:number;code?:number}[]=[]
const lab=await fixture((q,r)=>{
 r.setHeader('Cache-Control','no-store')
 const m=/^\/status\/(500|502|503)$/.exec(q.url??'')
 if(m){const code=Number(m[1]);serverTruth.push({path:'/status',wire:code});r.writeHead(code).end('fixture');return}
 if(q.url==='/code'){serverTruth.push({path:'/code',wire:200,code:17});r.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({code:17,extra:'FAKE_SECRET'}));return}
 if(q.url==='/parcel'){serverTruth.push({path:'/parcel',wire:403});r.writeHead(403,{'Content-Type':'application/json'}).end(JSON.stringify({parcel:{revision:9,state:'awaiting approval'},secret:'FAKE_SECRET'}));return}
 r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><output>idle</output><script>window.readParcel=async()=>{const r=await fetch("/parcel");const v=await r.json();document.querySelector("output").textContent=v.parcel.state;return v.parcel.state}</script>')
},undefined,false,true)
const plain=`let first = network.requests | where status >= 500 | first status
let same = network.requests | where status == first.status | count
let all = network.requests | where status >= 500 | count
assert once: all.count == 1
return {status:first.status, same:same.count, count:all.count}`
const value=`allow projected values
let state = diagnostics.projected | where valuePath == "$.parcel.state" | first textValue,eventSeq
let response = network.requests | where seq == state.eventSeq | first status
assert denied: response.status == 403
return {state: state.textValue, wire: response.status}`
const code=`let n = network.requests | where code == 17 | count
return n.count`
const explicitCode='allow projected values\n'+code,wrong='let a = network.requests\n | where impossibleField == 17\n | count\nreturn a.count'
const expect=(code:string)=>(e:any)=>e instanceof EvidenceError&&e.code===code
let session='',report:any[]=[]
try{
 session=cli('',['attach','--port',String(lab.port)]).result.session
 const call=async(args:string[],codes:number[]=[0])=>{let code=0,raw='';try{raw=(await promisify(execFile)(bin,args,{encoding:'utf8',timeout:10000,windowsHide:true,env:{...process.env,TRACEGLINT_SESSION:session}})).stdout}catch(e:any){code=e.code;raw=e.stdout??''}assert.ok(codes.includes(code),args[0]+' exit '+code+' '+raw.slice(0,180));assert.doesNotMatch(raw,/FAKE_SECRET/);return JSON.parse(raw)}
 const targetId=(await target(lab.page)).targetId;await call(['bind',targetId])
 const first=(await call(['start','30'])).run
 const actual=await lab.page.evaluate(async()=>{let out=[];for(const n of [500,502,503]){const r=await fetch('/status/'+n);await r.text();out.push(r.status)}return out})
 assert.deepEqual(actual,[500,502,503]);await call(['stop',String(first)])
 const second=(await call(['start','30','--read-code','/code'])).run;assert.equal(await lab.page.evaluate(async()=> (await(await fetch('/code')).json()).code),17);await call(['stop',String(second)])
 const bs=await lab.browser.newBrowserCDPSession(),lease=await call(['sandbox-open',lab.origin+'/','90']),owned=await oracle(bs,lease.target)
 let third:number
 try{third=(await call(['response-project',lease.lease,'20','/parcel',shape])).run
  const r=await owned.send('Runtime.evaluate',{expression:'window.readParcel()',awaitPromise:true,returnByValue:true});assert.equal(r.result.value,'awaiting approval')
  assert.equal(await owned.run('document.querySelector("output").textContent'),'awaiting approval');await call(['stop',String(third)])
 }finally{try{await owned.close();await call(['sandbox',lease.lease,'close'])}finally{await bs.detach()}}
 const active=(await call(['start','20'])).run
 const runs=[first,second,third,active]
 const defaults=await openEvidenceReader({executable:bin,sha256:sha,session,runs})
 try{await assert.rejects(defaults.runGlint(first,plain),expect('AD_HOC_NOT_GRANTED'));await assert.rejects(defaults.glintCatalog(first),expect('AD_HOC_NOT_GRANTED'))}finally{defaults.close()}
 await assert.rejects(openEvidenceReader({executable:bin,sha256:sha,session,runs:[first],adHocRuns:[second]}),expect('INVALID_CONFIG'))
 await assert.rejects(openEvidenceReader({executable:bin,sha256:sha,session,runs:[first],adHocRuns:null as any}),expect('INVALID_CONFIG'))
 const metadata=await openEvidenceReader({executable:bin,sha256:sha,session,runs,adHocRuns:[first,second,third,active]})
 try{
  const schema=await metadata.glintCatalog(first);assert.equal(schema.viewImports,false);assert.equal(schema.allowProjectedValues,false);assert.ok(!schema.sources['diagnostics.projected']);assert.ok(!schema.sources['network.requests']?.code)
  const r=await metadata.runGlint(first,plain);assert.deepEqual(r.result,{status:500,same:1,count:3});assert.equal(r.verdict,'fail')
  const native=await call(['glint-program',String(first),'metadata',plain],[1]);assert.deepEqual(native.result,r.result);assert.equal(native.verdict,r.verdict)
  await assert.rejects(metadata.runGlint(second,code),expect('VALUES_NOT_GRANTED'));await assert.rejects(metadata.runGlint(second,explicitCode),expect('VALUES_NOT_GRANTED'))
  await assert.rejects(metadata.runGlint(third,value),expect('VALUES_NOT_GRANTED'))
  for(const source of ['project within 20 http "/parcel" {revision:number}','watch network.requests within 3000 | min 1','network.requests | count'])await assert.rejects(metadata.runGlint(first,source),expect('GLINT_FORM'))
  await assert.rejects(metadata.runGlint(first,'let x = view "@ungranted"\nreturn x.count'),expect('VIEW_NOT_GRANTED'))
  await assert.rejects(metadata.runGlint(first,wrong),(e:any)=>e instanceof EvidenceError&&e.code==='TYPE_ERROR'&&e.location?.line===2)
  await assert.rejects(metadata.runGlint(first,'x'.repeat(4097)),expect('INVALID_INPUT'))
  await assert.rejects(metadata.runGlint(active,plain),expect('CONTROL_BUSY'))
  await assert.rejects(metadata.runGlint(999,plain),expect('RUN_NOT_GRANTED'))
  report.push({metadata:{nativeSdkEqual:true,verdict:r.verdict,result:r.result,catalogSources:Object.keys(schema.sources),ungrantedValuesControlViewsAndActiveDenied:true,syntaxLine2:true}})
 }finally{metadata.close()}
 await call(['cancel',String(active)],[5])
 const vals=await openEvidenceReader({executable:bin,sha256:sha,session,runs,adHocRuns:[second,third,active],allowProjectedValues:true})
 try{
  const schema=await vals.glintCatalog(third);assert.equal(schema.allowProjectedValues,true);assert.ok(schema.sources['diagnostics.projected']);assert.equal(schema.sources['network.requests']?.code,'number')
  const out=await vals.runGlint(third,value);assert.deepEqual(out.result,{state:'awaiting approval',wire:403});assert.equal(out.verdict,'pass')
  assert.equal((await vals.runGlint(second,explicitCode)).result,1)
  await assert.rejects(vals.runGlint(second,code),expect('VALUES_NOT_GRANTED'))
  await assert.rejects(vals.runGlint(first,plain),expect('AD_HOC_NOT_GRANTED'))
  const cancelled=await vals.runGlint(active,plain);assert.equal(cancelled.verdict,'unknown')
  const cliReader=await openEvidenceReader({executable:bin,sha256:sha,session,runs:[third],adHocRuns:[third],allowProjectedValues:true,transport:'cli'})
  try{assert.deepEqual((await cliReader.runGlint(third,value)).result,out.result)}finally{cliReader.close()}
  report.push({projected:{result:out.result,explicitCodeOnly:true,cancelledUnknown:true,directIpcAndCLIEqual:true}})
 }finally{vals.close()}
 const prefix=resolve(process.env.TRACEGLINT_MCP_PREFIX??'output/m6-official-mcp-oracle'),req=createRequire(join(prefix,'package.json')),{Client}=req('@modelcontextprotocol/client'),{StdioClientTransport}=req('@modelcontextprotocol/client/stdio')
 for(const allow of [false,true]){
  const grant=save('grant-'+allow+'.json',{schema:'traceglint.mcp.sealed-session.v1',executable:bin,sha256:sha,runs:[{id:first,adHocProgram:true},{id:second},{id:third,adHocProgram:true}],allowProjectedValues:allow})
  const client=new Client({name:'traceglint-adhoc-oracle',version:'0.1.0'},{versionNegotiation:{mode:allow?{pin:'2026-07-28'}:'legacy'}})
  const transport=new StdioClientTransport({command:process.execPath,args:[join(prefix,'node_modules','traceglint-evidence-mcp','server.mjs'),'--session-manifest',grant],env:{TRACEGLINT_SESSION:session},stderr:'pipe'})
  try{
   await client.connect(transport)
   const tools=(await client.listTools()).tools.map((x:any)=>x.name).sort()
   assert.deepEqual(tools,['traceglint_glint_schema','traceglint_read_summary','traceglint_run_glint'])
   const catalog=await client.callTool({name:'traceglint_glint_schema',arguments:{ref:'r3'}})
   assert.ok(!catalog.isError,JSON.stringify(catalog));assert.equal(catalog.structuredContent.allowProjectedValues,allow)
   assert.equal(Object.hasOwn(catalog.structuredContent.sources,'diagnostics.projected'),allow)
   const r=await client.callTool({name:'traceglint_run_glint',arguments:{ref:'r1',source:plain}});assert.ok(!r.isError,JSON.stringify(r));assert.equal(r.structuredContent.verdict,'fail');assert.deepEqual(r.structuredContent.result,{status:500,same:1,count:3})
   const v=await client.callTool({name:'traceglint_run_glint',arguments:{ref:'r3',source:value}});assert.equal(v.isError===true,!allow);if(allow)assert.deepEqual(v.structuredContent.result,{state:'awaiting approval',wire:403})
   const denied=async(ref:string,source:string)=>{const x=await client.callTool({name:'traceglint_run_glint',arguments:{ref,source}});assert.equal(x.isError,true);return JSON.stringify(x)}
   await denied('r2',plain);await denied('r1','let x = view "@ungranted"\nreturn x.count')
   assert.match(await denied('r1',wrong),/line\\?"?:2/)
   assert.match(await denied('r1','project within 10 http "/code" {code:number}'),/GLINT_FORM/)
   report.push({mcp:{version:client.getNegotiatedProtocolVersion(),allow,tools,realResult:r.structuredContent.result,perRunAndControlDenied:true,fieldErrorLocation:true}})
  }finally{await client.close()}
 }
 // Actual eviction after the four-run retention limit: no fallback or new observation.
 const eviction=await openEvidenceReader({executable:bin,sha256:sha,session,runs:[first],adHocRuns:[first]})
 try{const next=(await call(['start','10'])).run;await call(['stop',String(next)]);await assert.rejects(eviction.runGlint(first,plain),expect('EVICTED'))}finally{eviction.close()}
 report.push({evictedAdHocRunDenied:true})
 assert.deepEqual(serverTruth.map(r=>r.wire),[500,502,503,200,403])
 const name='output/m18-adhoc-'+Date.now()+'.json';writeFileSync(name,JSON.stringify({utc:new Date().toISOString(),sha256:sha,serverTruth,report},null,2)+'\n',{flag:'wx'});console.log(name,JSON.stringify(report))
}finally{try{if(session)cli(session,['detach'])}finally{await lab.close();for(const p of files){assert.ok(lstatSync(p).isFile()&&!lstatSync(p).isSymbolicLink()&&dirname(realpathSync.native(p))===realpathSync.native(dir));unlinkSync(p)}rmdirSync(dir)}}
