// Real upstream mixed-status TodoMVC, same already-owned document. One
// capture call returns both the original raw receipt and verified native focus
// without requiring a second caller tool invocation. Separate raw oracle and
// public CLI re-run are test-only verification, not hidden product behavior.
import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {createServer} from 'node:http'
import type {AddressInfo} from 'node:net'
import {once} from 'node:events'
import {readFileSync,writeFileSync,mkdtempSync,realpathSync,existsSync,unlinkSync,rmdirSync,lstatSync} from 'node:fs'
import {join,dirname} from 'node:path'
import {createHash} from 'node:crypto'
import {bin,cli} from './client.ts'
import {todoHandler,commit} from './todomvc-resources.ts'
import {seedPage,clickAction,exactView} from './m40-performance-cases.ts'
import {captureOwnedPage,captureOwnedHeap} from '../adapters/playwright/trace.mjs'
import {target} from './browser.ts'
const hash=(s:Buffer)=>createHash('sha256').update(s).digest('hex'),sha=hash(readFileSync(bin))
const root=realpathSync.native('output'),dir=mkdtempSync(join(root,'m41-focus-')),files:string[]=[]
let loads=0
const http=createServer(todoHandler(path=>{if(path==='index.html')loads++}));http.listen(0,'127.0.0.1');await once(http,'listening')
const origin='http://127.0.0.1:'+(http.address() as AddressInfo).port
const server=await chromium.launchServer({channel:'chrome',headless:true,chromiumSandbox:true,host:'127.0.0.1'}),browser=await chromium.connect(server.wsEndpoint())
const ctx=await browser.newContext({serviceWorkers:'block'}),page=await ctx.newPage()
const opts={server,page,expectedOrigin:origin,executable:bin,sha256:sha,syntheticLocalRaw:true as const,maxActionMs:5000}
const artifact=(label:string)=>join(dir,label+'.trace.json')
const result:any[]=[]
const events=(file:string)=>{const raw=readFileSync(file);return {raw,events:JSON.parse(raw.toString('utf8')).traceEvents as any[]}}
async function trial(size:number,salt:number,label:string,focus:any,executable=bin,digest=sha){
 const original=await seedPage(page,origin,size,salt,'all','mixed'),before=(await target(page)).targetId,loaded=loads,pid=server.process().pid
 const file=artifact(label);let action:any,calls=0
 const started=performance.now(),r=await captureOwnedPage({...opts,output:file,executable,sha256:digest,focus},async()=>{calls++;action=await clickAction(page,'clear')})
 const elapsed=performance.now()-started;assert.equal(calls,1);files.push(file);await exactView(page,original.filter(x=>!x.completed),'all')
 assert.equal((await target(page)).targetId,before);assert.equal(server.process().pid,pid);assert.equal(loads,loaded)
 const data=events(file);assert.equal(r.bytes,data.raw.length);assert.equal(r.startedNewBrowser,false);assert.equal(r.reloadedPage,false)
 assert.equal(r.focus?.rawSha256,hash(data.raw));assert.equal(r.focus?.hotspotsRequested,focus.hotspots===true)
 const marks=data.events.filter(e=>e.cat?.includes('blink.user_timing')&&['tg.clear.start','tg.clear.end'].includes(e.name));assert.equal(marks.length,2)
 const a=marks.find(e=>e.name==='tg.clear.start'),z=marks.find(e=>e.name==='tg.clear.end');assert.ok(a&&z&&a.tid===z.tid&&a.pid===z.pid)
 const proof={pid:a.pid,tid:a.tid,fromUs:Math.round(a.ts),toUs:Math.round(z.ts)}
 assert.ok(Math.abs((proof.toUs-proof.fromUs)/1000-action.dispatchMs)<3)
 if(executable===bin){
  const native=r.focus!;assert.ok(native.result,'same native analysis result unavailable')
  assert.equal(native.result.verifiedRawSha256,hash(data.raw));assert.equal(native.result.digestReads,2)
  const args=['trace-focus',file,'--expect-sha256',hash(data.raw),'--mark',focus.mark,...(focus.hotspots?['--hotspots']:[])]
  const verified=cli('',args,native.nativeExitCode!).result
  assert.deepEqual(native.result,verified)
  if(focus.mark==='clear'){
   assert.equal(native.result.selectionState,'selected-observed-window')
   const w=native.result.window!;assert.deepEqual({pid:w.pid,tid:w.tid,fromUs:w.fromUs,toUs:w.toUs},proof)
   if(focus.hotspots){
    assert.equal(native.result.profileSelection?.status,'ok')
    assert.ok(native.result.hotspots&&native.result.hotspots.topInclusive?.length)
    const names=new Set(data.events.flatMap(e=>(e.args?.data?.cpuProfile?.nodes??[]).map((n:any)=>n.callFrame?.functionName)))
    assert.ok(native.result.hotspots.topInclusive!.some((v:any)=>names.has(v.functionName)&&/^(Store|Controller)\./.test(v.functionName)))
   }else assert.equal(native.result.hotspots,null)
  }else{
   assert.equal(native.status,'partial');assert.equal(native.result.window,null);assert.equal(native.result.suggestedMarkLabel,'clear');assert.match(native.result.next!,/--mark clear/);assert.equal(native.result.hotspots,null)
  }
 }else{assert.equal(r.focus?.status,'unavailable');assert.equal(r.focus?.nativeExitCode,2);assert.equal(r.focus?.errorCode,'FOCUS_NATIVE_ERROR');assert.equal(r.focus?.result,null)}
 const row={size,actionCalls:calls,action,elapsedMs:elapsed,rawBytes:r.bytes,rawSHA256:hash(data.raw),rawMarks:proof,unchangedPage:true,unchangedBrowser:true,unchangedDocumentLoads:true,receipt:r,usingOldNative:executable!==bin}
 result.push(row);console.log(JSON.stringify({label,size,actionMs:action.dispatchMs,elapsedMs:elapsed,captureStatus:r.status,analysisStatus:r.focus?.status,focusState:r.focus?.result?.selectionState,reason:r.focus?.result?.reason,rawBytes:r.bytes}))
}
try{
 let called=false,getterCalled=false
 const bads:any[]=[{hotspots:'yes'},Object.create({hotspots:true}),Object.defineProperty({},'hotspots',{enumerable:true,get(){getterCalled=true;return true}}),{mark:'x'.repeat(33)},{extra:'not a setting'}]
 for(let i=0;i<bads.length;i++){const p=artifact('invalid'+i);await assert.rejects(captureOwnedPage({...opts,output:p,focus:bads[i]},()=>{called=true}),(e:any)=>e.code==='INVALID_FOCUS_OPTIONS');assert.equal(existsSync(p),false)}
 assert.equal(called,false);assert.equal(getterCalled,false)
 await assert.rejects(captureOwnedHeap({...opts,output:artifact('heap'),focus:{hotspots:true},gc:true,maxMiB:4,maxCaptureMs:5000} as any),(e:any)=>e.code==='INVALID_FOCUS_OPTIONS')
 await trial(640,21,'complex-selected',{mark:'clear',hotspots:true})
 await trial(24,12,'wrong-prefix',{mark:'tg.clear',hotspots:false})
 await trial(24,14,'no-name-projection',{mark:'clear'})
 const older=process.env.TRACEGLINT_ALPHA2_EXE
 if(older){const exact=realpathSync.native(older);assert.equal(hash(readFileSync(exact)),'777cf6a8f361ec7804e30f2369469164c86e987c71a05679fb329eee4ceb3332');await trial(16,17,'older-native-raw-kept',{mark:'clear',hotspots:false},exact,hash(readFileSync(exact)))}
 const record={utc:new Date().toISOString(),upstream:commit,chrome:browser.version(),sha256:sha,rows:result,invalidPriorToCapture:bads.length,invalidGetterNotInvoked:true,heapFocusRejected:true,legacyAlpha2OptInVerification:!!older,meaning:'One real owned capture and opt-in same-file native focus result. Raw capture and focus status separate; no new page/control grant or user timing advantage assumed. Separate actual CLI is test-only verification.'}
 const p='output/m41-capture-focus-'+Date.now()+'.json';writeFileSync(p,JSON.stringify(record,null,2)+'\n',{flag:'wx'});console.log(p)
}finally{
 await ctx.close();await browser.close().catch(()=>{});await server.close();http.closeAllConnections();await new Promise<void>(r=>http.close(()=>r()))
 // Only successfully recorded known artifacts in this precise owned directory;
 // if an earlier unexpected test fails, preserve that raw file for diagnosis.
 for(const file of files)if(existsSync(file)){const exact=realpathSync.native(file);assert.equal(dirname(exact),dir);assert.ok(lstatSync(exact).isFile());unlinkSync(exact)}
 try{rmdirSync(dir)}catch{/* preserve unexpected failed raw/partial artefact */}
}
