// A real, local, disposable example: two editors, stale save, reload/retest.
// Run from this source tree with its existing playwright-core dev dependency.
// TraceGlint only observes; Playwright performs the explicitly chosen actions.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {createServer} from 'node:http'
import {execFile,spawn} from 'node:child_process'
import {once} from 'node:events'
import {createInterface} from 'node:readline'
import {createRequire} from 'node:module'
import {mkdtempSync,readFileSync,writeFileSync,realpathSync,unlinkSync,rmdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,dirname,basename,resolve} from 'node:path'
import {promisify,parseArgs} from 'node:util'
import {chromium} from 'playwright-core'
import {launchTestPage} from '../sdk/evidence.mjs'

const {values}=parseArgs({options:{exe:{type:'string'},sha256:{type:'string'},mode:{type:'string',default:'sdk'},'mcp-root':{type:'string'}}})
const mode=values.mode
assert.ok(['cli','sdk','glint','mcp'].includes(mode),'Choose cli, sdk, glint or mcp')
assert.match(values.sha256??'',/^[a-f0-9]{64}$/,'Provide the trusted executable SHA-256 from its matching manifest')
const executable=realpathSync.native(values.exe??'')
assert.equal(createHash('sha256').update(readFileSync(executable)).digest('hex'),values.sha256,'Executable pin mismatch')
const sha256=values.sha256,exec=promisify(execFile)
const dir=mkdtempSync(join(realpathSync.native(tmpdir()),'traceglint-note-example-')),file=join(dir,'note.json')
const read=()=>JSON.parse(readFileSync(file,'utf8')),write=v=>writeFileSync(file,JSON.stringify(v),'utf8')
write({version:1,text:'Original note'})
const attempts=[]
const html=state=>`<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><label>Note <input aria-label="Note"></label><button>Save</button><output role="status">Ready</output><script>
let note=${JSON.stringify(state).replaceAll('<','\\u003c')};
const input=document.querySelector('input'),status=document.querySelector('output');
input.value=note.text;
document.querySelector('button').onclick=async()=>{
 const r=await fetch('/api/save',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({version:note.version,text:input.value})});
 if(r.status===204){status.textContent='Saved'}else{status.textContent='Conflict: reload the note';console.warn('Stale note revision')}
}
</script>`
const app=createServer(async(req,res)=>{
 try{
 res.setHeader('Cache-Control','no-store')
 if(req.method==='GET'&&req.url==='/'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end(html(read()));return}
 if(req.method!=='POST'||req.url!=='/api/save'){res.writeHead(404).end();return}
 let body='';for await(const chunk of req){body+=chunk;if(body.length>1024){res.writeHead(413).end();return}}
 const v=JSON.parse(body),current=read()
 if(!Number.isSafeInteger(v.version)||typeof v.text!=='string'||v.text.length>100){res.writeHead(400).end();return}
 const status=v.version===current.version?204:409
 if(status===204)write({version:current.version+1,text:v.text})
 attempts.push({status,version:v.version})
 res.writeHead(status).end()
 }catch{if(!res.headersSent)res.writeHead(400);res.end()}
})
app.listen(0,'127.0.0.1');await once(app,'listening')
const origin='http://127.0.0.1:'+app.address().port
const plan=`investigate within 15s observe network
watch network.requests within 5000ms | where status >= 100 | min 1 | select method,status | retain 1
then
let post = requests | where method == "POST" | first status
let n = requests | where method == "POST" | count
let errors = requests | where status >= 400 | count
return {httpStatus:post.status,requests:n.count,httpErrors:errors.count}`
const options={executable,sha256,url:origin+'/',sources:'network',maxSeconds:15,ttlSeconds:60}
const cleanEnv={...process.env,TRACEGLINT_SESSION:undefined}

// A minimal native-CLI launcher for this example only. The SDK already
// handles private ready framing, cancellation and verified owner cleanup.
async function launchCli(ops){
 const host=spawn(executable,['launch',options.url,'--ttl','60'],{env:cleanEnv,windowsHide:true,stdio:['ignore','pipe','ignore']})
 const finished=once(host,'close'),lines=createInterface({input:host.stdout})[Symbol.asyncIterator]()
 let session='',closed=false,run
 const next=async()=>{let timer;try{
  const r=await Promise.race([lines.next(),new Promise((_,reject)=>timer=setTimeout(()=>reject(Error('Native ready/close timed out')),20000))])
  assert.equal(r.done,false);return JSON.parse(r.value)
 }finally{clearTimeout(timer)}}
 const cmd=async(args,label=args[0])=>{ops.push(label);const out=await exec(executable,args,{env:{...cleanEnv,TRACEGLINT_SESSION:session},timeout:15000,maxBuffer:8192,windowsHide:true});return JSON.parse(out.stdout)}
 try{
  const ready=await next();assert.equal(ready.status,'ok');assert.equal(ready.origin,origin)
  assert.equal(ready.state,'ready');session=ready.session
  return {page:{browserEndpoint:'http://127.0.0.1:'+ready.browserPort,targetId:ready.targetId},arm:async()=>{const v=await cmd(['start','15','--sources','network']);assert.equal(v.state,'armed');run=String(v.run)},finish:async()=>{
    const end=await cmd(['stop',run]);assert.equal(end.state,'done');assert.equal(end.status,'ok')
    const q=await cmd(['query',run,'requests | where method == "POST" | select status | take 1'])
    assert.equal(q.status,'ok');return {status:q.status,requests:end.coverage.requests,httpStatus:q.rows[0].status,httpErrors:Number(q.rows[0].status>=400)}
  },close:async()=>{if(closed)return;closed=true;try{await cmd(['detach']);const final=await next();const [code]=await finished;assert.equal(code,0);assert.equal(final.browserClosed,true);assert.equal(final.captureCleanupConfirmed,true);return final}finally{session='';if(host.exitCode===null&&host.signalCode===null){host.kill();await finished}}}}
 }catch(e){if(host.exitCode===null&&host.signalCode===null){host.kill();await finished}throw e}
}
async function launch(ops){
 ops.push('launch')
 if(mode==='cli')return launchCli(ops)
 const owner=await launchTestPage({...options,...(mode==='mcp'?{mode:'mcp'}:{}),...(mode==='glint'?{allowAdHocProgram:true}:{})})
 if(mode==='mcp'){
  let client
  try{
   // Optional example dependency: install/use the official client in your
   // own trusted tool environment. No download or installation here.
   const req=values['mcp-root']?createRequire(join(realpathSync.native(values['mcp-root']),'package.json')):createRequire(import.meta.url)
   const {Client}=req('@modelcontextprotocol/client'),{StdioClientTransport}=req('@modelcontextprotocol/client/stdio')
   const c=owner.takeMcpConfiguration();client=new Client({name:'note-save-example',version:'0.1'})
   ops.push('mcp.connect')
   await client.connect(new StdioClientTransport({command:c.command,args:[...c.args],env:{...c.env},stderr:'pipe'}))
   ops.push('mcp.tools/list')
   const names=(await client.listTools()).tools.map(t=>t.name);assert.deepEqual(names,['traceglint_begin_investigation','traceglint_investigation_status','traceglint_finish_investigation','traceglint_investigation_summary'])
   const call=async(name,args={})=>{ops.push(name);const r=await client.callTool({name:'traceglint_'+name,arguments:args});assert.notEqual(r.isError,true,'MCP '+name+' refused');return r.structuredContent}
   return {page:owner.page,arm:async()=>assert.equal((await call('begin_investigation')).state,'armed'),finish:async()=>{assert.equal((await call('finish_investigation',{mode:'stop'})).state,'done');const s=await call('investigation_summary');return {status:s.status,requests:s.counts.requests,httpErrors:s.counts.httpErrors,httpStatus:null}},close:async()=>{ops.push('mcp.close');let receipt;try{await client.close()}finally{receipt=await owner.close()}return receipt}}
  }catch(e){await client?.close().catch(()=>{});await owner.close();throw e}
 }
 const inv=owner.investigation
 if(mode==='glint')return {page:owner.page,arm:async()=>{ops.push('beginPlan');assert.equal((await inv.beginPlan(plan)).ready,true)},finish:async()=>{ops.push('finishPlan');const r=await inv.finishPlan();return {status:r.status,...r.analysis.result}},close:async()=>{ops.push('close');return owner.close()}}
 return {page:owner.page,arm:async()=>{ops.push('arm');assert.equal((await inv.arm()).state,'armed')},finish:async()=>{ops.push('stop');assert.equal((await inv.stop()).state,'done');ops.push('summary');const r=await inv.summary();return {status:r.status,requests:r.counts.requests,httpErrors:r.counts.httpErrors,httpStatus:null}},close:async()=>{ops.push('close');return owner.close()}}
}

async function round(stale){
 const started=performance.now(),ops=[],owner=await launch(ops)
 let browser,result,closed
 try{
  browser=await chromium.connectOverCDP(owner.page.browserEndpoint)
  const context=browser.contexts()[0];assert.equal(context.pages().length,1)
  const page=context.pages()[0];assert.equal(new URL(page.url()).origin,origin)
  const cdp=await context.newCDPSession(page)
  try{assert.equal((await cdp.send('Target.getTargetInfo')).targetInfo.targetId,owner.page.targetId)}finally{await cdp.detach()}
  page.setDefaultTimeout(5000)
  if(stale){
   // Another real HTTP editor succeeds AFTER this page loaded revision 1,
   // before the selected page observation. Its request is not this action.
   assert.equal(await page.getByRole('textbox',{name:'Note'}).inputValue(),'Original note')
   const r=await fetch(origin+'/api/save',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({version:1,text:'Other editor update'})})
   assert.equal(r.status,204);assert.deepEqual(read(),{version:2,text:'Other editor update'})
  }
  await page.getByRole('textbox',{name:'Note'}).fill('My revised note')
  const before=read()
  await owner.arm()
  const [http]=await Promise.all([page.waitForResponse(r=>r.url()===origin+'/api/save'&&r.request().method()==='POST'),page.getByRole('button',{name:'Save'}).click()])
  const expected=stale?409:204;assert.equal(http.status(),expected)
  await page.getByText(stale?'Conflict: reload the note':'Saved',{exact:true}).waitFor()
  const evidence=await owner.finish(),firstTraceGlintEvidenceMs=performance.now()-started
  assert.equal(evidence.status,'ok');assert.equal(evidence.requests,1);assert.equal(evidence.httpErrors,Number(stale))
  if(evidence.httpStatus!==null)assert.equal(evidence.httpStatus,expected)
  // The actual persisted file is independent of the browser observation.
  const after=read();assert.deepEqual(after,stale?before:{version:3,text:'My revised note'})
  // Reload AFTER sealing. The new document must agree with disk, not UI text
  // or the HTTP status alone. The one-use grant is not armed a second time.
  await page.reload();const reload=await page.getByRole('textbox',{name:'Note'}).inputValue();assert.equal(reload,after.text)
  result={name:stale?'stale-save':'reload-and-retry',evidence,httpStatusFromDriver:http.status(),independentDisk:{before,after},reload,firstTraceGlintEvidenceMs,observerOperationsBeforeResult:[...ops]}
 }finally{
  try{closed=await owner.close()}finally{await browser?.close().catch(()=>{})}
 }
 assert.equal(closed.browserClosed,true);assert.equal(closed.captureCleanupConfirmed,true)
 return {...result,cleanupConfirmed:true,observerOperations:ops}
}
try{
 const before=await round(true),after=await round(false)
 assert.deepEqual(attempts,[{status:204,version:1},{status:409,version:1},{status:204,version:2}])
 console.log(JSON.stringify({mode,exercise:'real local two-editor note save; no production data',before,after,serverAttempts:attempts,finalPersisted:read(),conclusion:'A stale version was rejected; a new page/retest successfully wrote and reload saw the independent stored note. HTTP alone is not proof.',timingScope:'Top-level observer operations and wall-clock to sealed evidence, including launch, driver, actual action and local protocol. Not model tokens or a matched efficiency benchmark.'},null,2))
}finally{
 app.closeAllConnections();await new Promise(r=>app.close(()=>r()))
 assert.equal(dirname(realpathSync.native(dir)),realpathSync.native(tmpdir()));assert.ok(basename(dir).startsWith('traceglint-note-example-'));unlinkSync(file);rmdirSync(dir)
}
