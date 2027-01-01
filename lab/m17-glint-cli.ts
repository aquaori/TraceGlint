// Actual CLI text forms -> existing IR. Independent application/backend, not a parser-only test.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync,mkdtempSync,realpathSync,lstatSync,unlinkSync,rmdirSync} from 'node:fs'
import {join,dirname} from 'node:path'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {bin,cli} from './client.ts'
import {fixture,target} from './browser.ts'
import {oracle} from './m3-oracle.ts'
const dir=mkdtempSync(join(realpathSync.native('output'),'m17-glint-')),files:string[]=[]
const save=(name:string,text:string)=>{const p=join(dir,name);writeFileSync(p,text,{flag:'wx'});files.push(p);return p}
const grants=save('grants.glint',`# explicit operator policy; no action here
project within 20
http "/commit" {op: {id: text(24)}, stored: boolean}
console info prefix "apply:" max 1 json [1] {arg1: {op: {id: text(24)}}}
stream "/events" received {op: {id: text(24)}}
`)
const watch=save('watch.glint',`watch network.requests within 5000
 | where status >= 500
 | min 1 | select method, status, seq | retain 1
`)
const program=save('program.glint',`# compose one specific captured action, with explicit data permission
allow projected values
let arrival = diagnostics.projected
 | where sourceName=="transport.messages"
 | where valuePath=="$.op.id"
 | first textValue,eventSeq
let ack = diagnostics.projected
 | where sourceName == "network.requests"
 | where valuePath == "$.op.id"
 | first textValue,eventSeq
let log = diagnostics.projected
 | where sourceName == "console.events"
 | where valuePath == "$.arg1.op.id"
 | first textValue,eventSeq
let errors = network.requests
 | where status >= 500
 | count
assert sameAck: ack.textValue == arrival.textValue
assert sameConsole: log.textValue == arrival.textValue
assert exactlyOneFailure: errors.count == 1
return { arrival: arrival.textValue, ack: ack.textValue,
  log: log.textValue, errors: errors.count,
  receiptRows: rows(arrival,1,textValue,eventSeq) }
`)
const dependent=save('dependent.glint',`let bad = network.requests | where status >= 500 | first status,method
let same = network.requests | where status == bad.status | count
let all = network.requests | where status >= 500 | count
assert exactlyOneFailure: all.count == 1
return {status: bad.status, same: same.count, count: all.count}
`)
const badField=save('bad-field.glint','let valid = network.requests\n | where imaginaryStatus >= 500\n | count\nreturn valid.count')
const badRef=save('bad-ref.glint','let a = network.requests | count\nlet b = console.events | where level == a.count | count\nreturn b.count')
const noGrant=save('no-grant.glint','let a = diagnostics.projected | count\nreturn a.count')
const badWatch=save('bad-watch.glint','watch diagnostics.projected within 1000 | min 1')
const denied=save('denied.glint','project within 20\nhttp "/commit" {token: text(12)}')
const quoted=save('quoted.glint','let a = console.events | where level == "error | \\"escaped\\"" | count\nreturn a.count')
const single=save('single.glint','project within 20 http "/commit" {op:{id:text(24)},stored:boolean}')
const scopeWrong=save('scope.glint','allow projected values\nlet old = view "@fake"\nreturn old.integer')
const report:any[]=[]
let serial=0,mode='match',session=''
const backend:{received:string;actual:string;http:number}[]=[],transport:string[]=[]
const js=`window.act=()=>new Promise((resolve,reject)=>{
 const s=new EventSource('/events');
 s.onmessage=async e=>{s.close();try{const x=JSON.parse(e.data);
 const r=await fetch('/commit',{method:'POST',body:JSON.stringify(x.op)}),d=await r.json();
 if(window.logEnabled!==false)console.info('apply: outcome',JSON.stringify({op:d.op}));
 document.querySelector('output').textContent=d.op.id;resolve(d.op.id)}catch(e){reject(e)}};
 s.onerror=()=>{s.close();reject(Error('fixture'))}
});`
const lab=await fixture((q,r)=>{
 r.setHeader('Cache-Control','no-store');
 if(q.url==='/events'){const id=(mode==='redacted'?'task-':'record-')+(++serial);transport.push(id);r.writeHead(200,{'Content-Type':'text/event-stream'}).end('data: '+JSON.stringify({op:{id},extra:'FAKE_SECRET'})+'\n\n');return}
 if(q.url==='/commit'&&q.method==='POST'){let b='';q.on('data',c=>b+=c);q.on('end',()=>{
  const id=JSON.parse(b).id,actual=mode==='wrong'?'other-'+id:id;backend.push({received:id,actual,http:503});r.writeHead(503,{'Content-Type':'application/json'}).end(JSON.stringify({op:{id:actual},stored:mode!=='wrong',extra:'FAKE_SECRET'}))
 });return}
 r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><output>idle</output><script>'+js+'</script>')
},undefined,false,true)
try{
 const offline=(args:string[],code=0)=>cli('',args,code).result
 const compile=(f:string)=>offline(['compile',f])
 assert.equal(offline(['help','glint']).help.includes('let failed'),true)
 assert.equal(offline(['check',program]).kind,'program')
 assert.equal(offline(['check',watch]).kind,'watch')
 assert.equal(offline(['check',grants]).kind,'project')
 const pi=compile(program).ir,wi=compile(watch).ir,gi=compile(grants).ir
 const inputSizes=[['program',program,pi],['watch',watch,wi],['project',grants,gi]].map(([kind,path,ir])=>({kind,sourceBytes:readFileSync(path as string).length,compactIrBytes:Buffer.byteLength(JSON.stringify(ir))}))
 for(const path of ['examples/failure-program.glint','examples/failure-watch.glint','examples/granted-values.glint'])assert.equal(offline(['check',path]).status,'ok')
 assert.deepEqual(gi.http,{route:'/commit',shape:{fields:{op:{fields:{id:{text:24}}},stored:'boolean'}}})
 assert.equal(wi.min,1);assert.deepEqual(wi.where,[['status','>=',500]])
 assert.equal(pi.allowProjectedValues,true);assert.equal(pi.let.length,4)
 assert.equal(offline(['check',badField],2).error.line,2)
 assert.equal(offline(['check',badRef],2).error.line,2)
 assert.equal(offline(['check',noGrant],3).error.code,'VALUES_NOT_GRANTED')
 assert.equal(offline(['check',badWatch],2).status,'error')
 assert.equal(offline(['check',denied],2).status,'error')
 assert.equal(compile(quoted).ir.let[0].query.steps[0].where[2],'error | "escaped"')
 assert.equal(offline(['check',scopeWrong]).semantic,'view-types-deferred-to-runtime')
 // Wrong forms are refused even without any session: compile does not create a control lease.
 assert.equal(offline(['run','1',watch],2).error.code,'GLINT_FORM')
 assert.equal(offline(['run','1',grants],2).error.code,'GLINT_FORM')
 assert.equal(offline(['project','fake',program],2).error.code,'GLINT_FORM')
 session=cli('',['attach','--port',String(lab.port)]).result.session
 const call=async(args:string[],codes:number[]=[0])=>{let code=0,raw='';try{raw=(await promisify(execFile)(bin,args,{encoding:'utf8',timeout:10000,windowsHide:true,env:{...process.env,TRACEGLINT_SESSION:session}})).stdout}catch(e:any){code=e.code;raw=e.stdout??''}assert.ok(codes.includes(code),args[0]+' exit '+code+' '+raw.slice(0,180));assert.doesNotMatch(raw,/FAKE_SECRET/);return JSON.parse(raw)}
 const targetId=(await target(lab.page)).targetId;await call(['bind',targetId])
 const bs=await lab.browser.newBrowserCDPSession(),lease=await call(['sandbox-open',lab.origin+'/','120']),owned=await oracle(bs,lease.target)
 const evalOwned=async(expression:string)=>{const v=await owned.send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});assert.ok(!v.exceptionDetails);return v.result.value}
 try{
  assert.equal((await call(['project',targetId,grants],[3])).error.code,'CONTROL_BUSY')
  assert.equal((await call(['project',lease.lease,denied],[2])).status,'error')
  assert.equal((await call(['status'])).runs.length,0)
  for(mode of ['match','wrong','missing','redacted']){
   await evalOwned('window.logEnabled='+String(mode!=='missing')+';true')
   const start=backend.length,run=String((await call(['project',lease.lease,grants])).run)
   // Text and JSON watch share the same active run and see only subsequently observed events.
   const a=await call(['watch',run,watch]),b=await call(['watch-open',run,'5000',JSON.stringify(wi)])
   const wa=call(['await',a.watch,'3000'],[0,5]),wb=call(['await',b.watch,'3000'],[0,5])
   const displayed=await evalOwned('window.act()'),actual=backend[start]
   assert.equal(backend.length,start+1);assert.equal(actual.received,transport.at(-1));assert.equal(displayed,actual.actual)
   const both=await Promise.all([wa,wb]);for(const w of both){assert.equal(w.state,'matched');assert.equal(w.witnesses[0].fields.status,503)}
   assert.deepEqual(both[0].witnesses,both[1].witnesses)
   const stop=await call(['stop',run],[0,5]);assert.equal(stop.coverage.valueGrantCount,3)
   assert.equal(stop.status,mode==='missing'||mode==='redacted'?'partial':'ok',JSON.stringify({mode,state:stop.state,coverage:stop.coverage}))
   const code=mode==='match'?0:mode==='wrong'?1:5,r=await call(['run',run,program],[code]),same=await call(['program',run,JSON.stringify(pi)],[code]);assert.deepEqual(r,same)
   assert.equal(r.verdict,mode==='match'?'pass':mode==='wrong'?'fail':'unknown')
   assert.deepEqual([r.result.arrival,r.result.ack,r.result.log,r.result.errors],[mode==='redacted'?null:actual.received,mode==='redacted'?null:actual.actual,mode==='missing'||mode==='redacted'?null:actual.actual,1])
   assert.equal(r.result.receiptRows.rows[0].textValue,mode==='redacted'?null:actual.received)
   report.push({mode,oracle:actual,displayed,verdict:r.verdict,watchState:both[0].state,watchStatus:both[0].status,watchUnknownRows:both[0].unknownRows,watchTextJsonEqual:true,programTextJsonEqual:true})
  }
  mode='match';const r=String((await call(['project',lease.lease,single])).run);await evalOwned('window.act()');await call(['stop',r])
  const info=await call(['export',r]);assert.equal(info.scope.contract,4);assert.equal(info.scope.streamValueRequested,false);assert.equal(info.scope.consoleValueRequested,false)
  const dyn=await call(['run',r,dependent]);assert.equal(dyn.result.status,503);assert.equal(dyn.result.same,1);assert.equal(dyn.verdict,'pass')
  report.push({singleProjection:true,legacyGrantContract:info.scope.contract,dependentField:dyn.result})
 }finally{try{await owned.close();await call(['sandbox',lease.lease,'close'])}finally{await bs.detach()}}
 // Frozen views: no new observation during program; actual delegate performs state change.
 await lab.page.evaluate(()=>localStorage.setItem('revision','7'))
 const pre=await call(['storage-snapshot','local','revision','--integer'])
 const id=String((await call(['start','15'])).run);await lab.page.evaluate(()=>localStorage.setItem('revision','11'));await call(['stop',id])
 const post=await call(['storage-snapshot','local','revision','--integer'])
 const view=save('views.glint','allow projected values\nlet before = view '+JSON.stringify(pre.ref)+'\nlet after = view '+JSON.stringify(post.ref)+'\nassert sameKey: before.projectionId == after.projectionId\nassert updated: after.integer == 11\nreturn {before:before.integer,after:after.integer}')
 const checked=offline(['check',view]);assert.equal(checked.semantic,'view-types-deferred-to-runtime')
 const read=await call(['run',id,view]);assert.deepEqual(read.result,{before:7,after:11});assert.equal(read.verdict,'pass')
 const missingField=save('view-invalid.glint','allow projected values\nlet before = view '+JSON.stringify(pre.ref)+'\nreturn before.absentColumn')
 assert.equal((await call(['run',id,missingField],[2])).error.code,'PROGRAM_REF')
 report.push({viewIdentity:true,offlineTypeDeferred:true,invalidImportedColumnDenied:true,returnValue:read.result})
 const legacy=save('old.glint','network.requests | count\n\nconsole.events | count')
 assert.equal(offline(['check',legacy]).pipelines,2)
 const out=await call(['run',id,legacy]);assert.equal(out.results.length,2)
 report.push({oldPipelineCompatibility:true})
 const dest='output/m17-glint-cli-'+Date.now()+'.json';writeFileSync(dest,JSON.stringify({utc:new Date().toISOString(),sha256:createHash('sha256').update(readFileSync(bin)).digest('hex'),inputSizes,measurement:'authoring text bytes versus compact typed IR bytes, not token counts or model performance',report},null,2)+'\n',{flag:'wx'});console.log(dest,JSON.stringify(report))
}finally{try{if(session)cli(session,['detach'])}finally{await lab.close();for(const p of files){assert.ok(lstatSync(p).isFile()&&!lstatSync(p).isSymbolicLink()&&dirname(realpathSync.native(p))===realpathSync.native(dir));unlinkSync(p)}rmdirSync(dir)}}
