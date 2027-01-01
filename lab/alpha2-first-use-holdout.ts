// Independent documentation-only first-use and one unfamiliar query.
// The agent receives only the actual portable archive, checksums, README
// and a bounded local action driver. This private evaluator stays separate.
import assert from 'node:assert/strict'
import {createHash,randomUUID,randomInt} from 'node:crypto'
import {createServer} from 'node:http'
import {copyFileSync,existsSync,mkdirSync,readFileSync,realpathSync,unlinkSync,writeFileSync,lstatSync} from 'node:fs'
import {dirname,join,basename} from 'node:path'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'
import type {AddressInfo} from 'node:net'
import {fixture} from './browser.ts'
const out=realpathSync.native('output'),releases=realpathSync.native(join(out,'release')),stage=realpathSync.native(process.argv[2]??'')
assert.equal(dirname(stage),releases)
const manifest=JSON.parse(readFileSync(join(stage,'SHA256SUMS.json'),'utf8'))
assert.equal(manifest.version,'0.1.0-alpha-2');assert.equal(manifest.releaseTag,'v0.1.0-alpha-2')
const portable=manifest.archives.find((x:any)=>x.file==='traceglint-windows-x64.zip')
const sha=(b:Buffer)=>createHash('sha256').update(b).digest('hex')
assert.equal(sha(readFileSync(join(stage,portable.file))),portable.sha256)
const id=Date.now()+'-'+randomUUID().slice(0,8),kit=join(out,'alpha2-first-use-kit-'+id),scratch=join(out,'alpha2-first-use-scratch-'+id),admin=join(out,'alpha2-first-use-admin-'+id)
for(const p of [kit,scratch,admin])mkdirSync(p)
for(const f of [portable.file,'SHA256SUMS.json'])copyFileSync(join(stage,f),join(kit,f))
copyFileSync('README.md',join(kit,'README.md'))
const code=randomInt(2)===0?502:503,extra=randomInt(2)===1
const statuses=[204,code,...(extra?[409]:[]),204],paths=statuses.map(()=>'/api/check/'+randomUUID().slice(0,8))
const writes:{method:string,path:string,status:number}[]=[]
let actionCount=0,driverCalls=0,busy=false,closed=false
const pageMarkup='<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><title>Release smoke check</title><button id="run">Run service check</button><output id="state">Ready</output><script>document.querySelector("#run").onclick=async function(){this.disabled=true;let n=0;for(const p of '+JSON.stringify(paths)+'){const r=await fetch(p,{method:"POST"});await r.text();n++}document.querySelector("#state").textContent="Check complete ("+n+" service calls)"}</script>'
const lab=await fixture((q,r)=>{
 const path=q.url??'',index=paths.indexOf(path)
 r.setHeader('Cache-Control','no-store')
 if(path==='/'&&q.method==='GET'){r.writeHead(200,{'Content-Type':'text/html'}).end(pageMarkup);return}
 if(index>=0&&q.method==='POST'){const status=statuses[index];writes.push({method:'POST',path,status});r.writeHead(status,{'Content-Type':'text/plain'}).end(status===204?'':'Local fixture response');return}
 r.writeHead(404).end()
},undefined,false,true)
const token=randomUUID(),driver=createServer((q,r)=>{
 if(q.method!=='POST'||q.headers['x-first-use-key']!==token||!['/state','/click'].includes(q.url??'')||busy||closed||driverCalls>=8){r.writeHead(403).end('{}');return}
 busy=true;driverCalls++
 void (async()=>{
  if(q.url==='/click'){assert.equal(actionCount,0,'only one authorized test action');actionCount++;await lab.page.locator('#run').click();await lab.page.waitForFunction(()=>document.querySelector('#state')?.textContent?.startsWith('Check complete'))}
  return {status:'ok',visibleState:await lab.page.locator('#state').innerText(),actions:actionCount}
 })().then(x=>r.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify(x))).catch(()=>r.writeHead(409).end('{"status":"error"}')).finally(()=>{busy=false})
})
let report:any
try{
 driver.listen(0,'127.0.0.1');await once(driver,'listening')
 writeFileSync(join(kit,'driver-connection.json'),JSON.stringify({url:'http://127.0.0.1:'+(driver.address() as AddressInfo).port,key:token}),{flag:'wx'})
 writeFileSync(join(kit,'driver.mjs'),'import {readFileSync} from "node:fs";const c=JSON.parse(readFileSync(new URL("./driver-connection.json",import.meta.url),"utf8"));const op=process.argv[2]??"state";if(!["state","click"].includes(op))throw Error("state or click");const r=await fetch(c.url+"/"+op,{method:"POST",headers:{"x-first-use-key":c.key}});console.log(await r.text());if(!r.ok)process.exitCode=1;',{flag:'wx'})
 const task='First-use evaluation: read only the root README and packaged docs. Verify the portable ZIP checksum against SHA256SUMS.json, extract it to an ordinary folder inside your assigned scratch, run the real doctor and demo, and report what you observed. Do not use source code, a package manager, compiler, outside network or any existing browser. Then use the same extracted TraceGlint to attach to the already running isolated test Chrome (CDP port '+lab.port+', page '+lab.origin+' titled Release smoke check). Use node driver.mjs state / click from this kit; click once only. Investigate how many POST requests from that one action returned an HTTP failure, and the actual returned status codes; verify what the page itself displayed. Use any documented/native read-only query and discovery interface, without looking at the test app source or evaluator. Detach only your own TraceGlint runtime; leave the test Chrome running for the owner. Write answers.json under scratch with failedPostCount (number), statuses (array of numbers for failing POSTs), queryEvidence (the actual JSON response from your query; include returned rows showing request method, path and status), visibleState, doctor/demo result, detach confirmation and any documentation/command friction. Keep exact output/evidence in scratch if useful. No other task directory, development repository, personal browser or external action. Scratch: '+scratch
 writeFileSync(join(kit,'TASK.md'),task+'\n',{flag:'wx'})
 const ready={id,kit,scratch,ready:true,version:manifest.version,sha256:manifest.exe.sha256,deadline:new Date(Date.now()+8*60*1000).toISOString()}
 writeFileSync(join(admin,'ready.json'),JSON.stringify(ready,null,2),{flag:'wx'});console.log(JSON.stringify(ready))
 const deadline=Date.now()+8*60*1000
 while(Date.now()<deadline&&!existsSync(join(admin,'score-request.json')))await delay(250)
 closed=true
 for(let i=0;busy&&i<100;i++)await delay(100)
 assert.equal(busy,false)
 const truth=writes.filter(x=>x.status>=400),file=join(scratch,'answers.json')
 let answer:any=null
 if(existsSync(file)&&lstatSync(file).isFile()&&!lstatSync(file).isSymbolicLink()&&lstatSync(file).size<=65536){assert.equal(dirname(realpathSync.native(file)),scratch);try{answer=JSON.parse(readFileSync(file,'utf8'))}catch{}}
 const visible=await lab.page.locator('#state').innerText(),expected=statuses.filter(s=>s>=400).sort((a,b)=>a-b),actual=truth.map(w=>w.status).sort((a,b)=>a-b)
 const supplied=Array.isArray(answer?.statuses)?[...answer.statuses].sort((a,b)=>a-b):null
 const rows=answer?.queryEvidence?.rows
 const matched=Array.isArray(rows)?rows.filter((x:any)=>x.method==='POST'&&typeof x.status==='number'&&x.status>=400).map((x:any)=>x.status).sort((a:number,b:number)=>a-b):null
 const pathStatus=(x:any)=>String(x.path)+':'+String(x.status)
 const observedPaths=Array.isArray(rows)?rows.filter((x:any)=>x.method==='POST'&&typeof x.path==='string'&&typeof x.status==='number'&&x.status>=400).map(pathStatus).sort():null
 const expectedPaths=truth.map(pathStatus).sort()
 report={utc:new Date().toISOString(),version:manifest.version,sha256:manifest.exe.sha256,actionCount,driverCalls,independentServerWrites:writes,independentUI:visible,expectedFailureStatuses:expected,serverPass:actionCount===1&&writes.length===statuses.length&&JSON.stringify(actual)===JSON.stringify(expected),answersProvided:!!answer,answerCountCorrect:answer?.failedPostCount===expected.length,answerStatusesCorrect:JSON.stringify(supplied)===JSON.stringify(expected),queryRowsMatch:answer?.queryEvidence?.status==="ok"&&JSON.stringify(matched)===JSON.stringify(expected),queryPathsMatch:JSON.stringify(observedPaths)===JSON.stringify(expectedPaths),visibleStateMatches:answer?.visibleState===visible,answer}
 writeFileSync(join(admin,'score.json'),JSON.stringify(report,null,2),{flag:'wx'});console.log(JSON.stringify({id,serverPass:report.serverPass,answersProvided:report.answersProvided,answerCountCorrect:report.answerCountCorrect,answerStatusesCorrect:report.answerStatusesCorrect,queryRowsMatch:report.queryRowsMatch,queryPathsMatch:report.queryPathsMatch,visibleStateMatches:report.visibleStateMatches}))
}finally{
 closed=true;await new Promise<void>(resolve=>{driver.close(()=>resolve());driver.closeAllConnections()});await lab.close()
 const p=join(kit,'driver-connection.json');if(existsSync(p)&&dirname(realpathSync.native(p))===kit&&basename(p)==='driver-connection.json')unlinkSync(p)
 writeFileSync(join(admin,'closed.json'),JSON.stringify({utc:new Date().toISOString(),closed:true}),{flag:'wx'})
}
