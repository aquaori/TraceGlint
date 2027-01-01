// Local developer-run Playwright adapter, not an MCP tool. Rust owns storage/analysis.
import {spawn,execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {createReadStream} from 'node:fs'
import {lstat,realpath} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {basename,dirname,isAbsolute,resolve} from 'node:path'
import {createHash} from 'node:crypto'
import {once} from 'node:events'

const busy=new WeakSet(),MiB=1048576
export class TraceCaptureError extends Error{constructor(code){super('TraceGlint capture: '+code);this.name='TraceCaptureError';this.code=code}}
const fail=c=>{throw new TraceCaptureError(c)}
const timebox=async(p,ms,code)=>{let t;try{return await Promise.race([p,new Promise((_,rej)=>{t=setTimeout(()=>rej(new TraceCaptureError(code)),ms)})])}finally{clearTimeout(t)}}
const isLocal=raw=>{try{const u=new URL(raw);return u.protocol==='http:'&&u.hostname==='127.0.0.1'&&u.port!==''&&!u.username&&!u.password}catch{return false}}
const allowed=(raw,origin)=>{if(raw==='data:,'||raw==='about:blank')return true;try{const u=new URL(raw);return (u.protocol==='http:'||u.protocol==='blob:')&&u.origin===origin&&!u.username&&!u.password}catch{return false}}
const inlineImage=(url,type)=>type.toLowerCase()==='image'&&url.length<=65536&&/^data:image\/(?:svg\+xml|png|jpeg|webp|gif)(?:[;,])/i.test(url)
async function checkBinary(input,expected){
 if(!isAbsolute(input)||input.startsWith('\\\\')||input.startsWith('//')||!/^[a-f0-9]{64}$/.test(expected))fail('INVALID_CONFIG')
 const s=await lstat(input);if(!s.isFile()||s.size<1||s.size>10_000_000)fail('INVALID_BINARY');const exact=await realpath(input),h=createHash('sha256');for await(const chunk of createReadStream(exact))h.update(chunk)
 if(h.digest('hex')!==expected)fail('BINARY_MISMATCH');return exact
}
async function newOutput(p,heap){
 const ext=heap?/^[A-Za-z0-9_.-]{1,145}\.heapsnapshot$/:/^[A-Za-z0-9_.-]{1,145}\.trace\.json$/
 if(typeof p!=='string'||!isAbsolute(p)||p.startsWith('\\\\')||p.startsWith('//')||!ext.test(basename(p)))fail('INVALID_OUTPUT')
 const dir=await realpath(dirname(p));if(dir!==resolve(dirname(p)))fail('INVALID_OUTPUT')
 try{await lstat(p);fail('OUTPUT_EXISTS')}catch(e){if(e.code!=='ENOENT')throw e}
}
async function owner(server,browser,root){
 if(!server||typeof server.process!=='function'||typeof server.wsEndpoint!=='function')fail('DEDICATED_OWNER_REQUIRED')
 const ep=new URL(server.wsEndpoint()),child=server.process(),argv=child?.spawnargs
 if(ep.protocol!=='ws:'||!['127.0.0.1','localhost','[::1]'].includes(ep.hostname)||!child.pid||!Array.isArray(argv)||child.exitCode!==null||child.signalCode!==null)fail('DEDICATED_OWNER_REQUIRED')
 const profiles=argv.filter(a=>a.startsWith('--user-data-dir=')).map(a=>a.slice(16))
 if(profiles.length!==1||!argv.includes('--remote-debugging-pipe')||argv.some(a=>/^(--no-sandbox|--disable-web-security|--remote-debugging-port|--load-extension|--disable-extensions-except)(=|$)/.test(a))||!argv.some(a=>/^--headless(=|$)/.test(a)))fail('DEDICATED_OWNER_REQUIRED')
 const path=await realpath(profiles[0]),base=await realpath(tmpdir())
 if(dirname(path)!==base||!/^playwright_chromiumdev_profile-[a-z0-9]{6}$/i.test(basename(path))||!(await lstat(profiles[0])).isDirectory())fail('DEDICATED_OWNER_REQUIRED')
 const info=await timebox(root.send('SystemInfo.getProcessInfo'),5000,'SCOPE_TIMEOUT')
 if(!info.processInfo.some(i=>i.type.toLowerCase()==='browser'&&i.id===child.pid)||browser.browserType().name()!=='chromium')fail('BROWSER_IDENTITY_MISMATCH')
}
async function store(exe,path,source,heapMiB=null){
 const args=heapMiB===null?['trace-store-stdin',path,'--local-raw']:['heap-store-stdin',path,'--local-raw','--max-mib',String(heapMiB)]
 const child=spawn(exe,args,{windowsHide:true,stdio:['pipe','pipe','ignore'],env:{SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR}})
 let output='',overflow=false;child.stdout.on('data',d=>{if(Buffer.byteLength(output)+d.length<=8192)output+=d.toString('utf8');else overflow=true});child.stdin.on('error',()=>{})
 const closed=once(child,'close');closed.catch(()=>{})
 const push=async buf=>{if(buf.length>65536)fail('CHUNK_LIMIT');let h=Buffer.alloc(4);h.writeUInt32LE(buf.length)
  await new Promise((res,rej)=>child.stdin.write(Buffer.concat([h,buf]),e=>e?rej(e):res()))}
 try{await new Promise((res,rej)=>child.stdin.write(heapMiB===null?'TGTRACE1':'TGHEAP01',e=>e?rej(e):res()));const bytes=await source(push)
  child.stdin.end(Buffer.alloc(4));const [exit]=await timebox(closed,20000,'STORE_TIMEOUT')
  let receipt;try{receipt=JSON.parse(output)}catch{fail('STORE_FAILED')}
  if(overflow||exit!==0||receipt.status!=='ok'||receipt.parsedBeforePublish!==true||receipt.bytes!==bytes||heapMiB!==null&&receipt.maxBytes!==heapMiB*MiB)fail('STORE_FAILED')
  return bytes
 }finally{if(child.exitCode===null&&child.signalCode===null){child.stdin.destroy();try{await timebox(closed,3000,'STORE_CLEANUP')}catch{child.kill();await timebox(closed,3000,'STORE_CLEANUP')}}}
}
// Both recorders use the same verified BrowserServer/process/profile, local
// context, page/document identity, resource fence and exclusive host lock.
async function withOwnedPage(opts,heap,action){
 if(!opts||opts.syntheticLocalRaw!==true||!isLocal(opts.expectedOrigin)||new URL(opts.expectedOrigin).origin!==opts.expectedOrigin||opts.signal?.aborted)fail('INVALID_CONFIG')
 const {page,server,expectedOrigin:origin,signal}=opts
 if(!server||typeof server!=='object'||!page)fail('DEDICATED_OWNER_REQUIRED')
 const ctx=page.context(),browser=ctx.browser();if(!browser||busy.has(browser)||busy.has(server))fail(heap?'HEAP_BUSY':'TRACE_BUSY');busy.add(browser);busy.add(server)
 let session,root,main,frameId,loader,drift=false,closed=false
 const control=new AbortController()
 const abort=()=>control.abort(),disallow=()=>{drift=true;abort()}
 const canceled=()=>{if(drift)fail('SCOPE_CHANGED');if(control.signal.aborted)fail('CAPTURE_CANCELLED')}
 signal?.addEventListener('abort',abort,{once:true})
 const acceptTarget=t=>t.type==='browser_ui'&&t.url==='chrome://omnibox-popup.top-chrome/'&&(!t.browserContextId||t.browserContextId===main.browserContextId)||t.type==='page'&&t.targetId===main.targetId&&t.browserContextId===main.browserContextId&&isLocal(t.url)&&allowed(t.url,origin)||t.type==='worker'&&t.browserContextId===main.browserContextId&&allowed(t.url,origin)&&t.url!=='about:blank'&&t.url!=='data:,'
 const newTarget=({targetInfo:t})=>{if(!acceptTarget(t))disallow()}
 const checkFrame=f=>{if(!allowed(f.url(),origin))disallow()}
 const checkReq=q=>{if(!allowed(q.url(),origin)&&!inlineImage(q.url(),q.resourceType()))disallow()}
 const checkDocument=({frame:f})=>{if(!allowed(f.url,origin)||!f.parentId&&f.loaderId!==loader||heap&&f.parentId)disallow()}
 const childFrame=()=>{if(heap)disallow()}
 const checkResource=t=>{if(!allowed(t.frame.url,origin)||(t.resources??[]).some(r=>!allowed(r.url,origin)&&!inlineImage(r.url,r.type)))fail('NONLOCAL_RESOURCE');for(const sub of t.childFrames??[])checkResource(sub)}
 const scope=async()=>{const all=await timebox(root.send('Target.getTargets'),5000,'SCOPE_TIMEOUT'),cs=await timebox(root.send('Target.getBrowserContexts'),5000,'SCOPE_TIMEOUT')
  if(cs.browserContextIds.length!==1||cs.browserContextIds[0]!==main.browserContextId||all.targetInfos.filter(t=>t.type==='page').length!==1||all.targetInfos.some(t=>!acceptTarget(t)))fail('SCOPE_CHANGED')
  const tree=(await timebox(session.send('Page.getFrameTree'),5000,'SCOPE_TIMEOUT')).frameTree;if(tree.frame.id!==frameId||tree.frame.loaderId!==loader||!allowed(tree.frame.url,origin)||!isLocal(tree.frame.url)||heap&&tree.childFrames?.length)fail('DOCUMENT_CHANGED')
  canceled()
 }
 const close=async()=>{if(closed)return;closed=true
  if(root){root.off('Target.targetCreated',newTarget);root.off('Target.targetInfoChanged',newTarget)}
  if(session){session.off('Page.frameNavigated',checkDocument);session.off('Page.frameAttached',childFrame)}
  page.off('framenavigated',checkFrame);page.off('request',checkReq)
  let ok=true;try{if(session)await timebox(session.detach(),3000,'SESSION_CLEANUP')}catch{ok=false}
  try{if(root)await timebox(root.detach(),3000,'SESSION_CLEANUP')}catch{ok=false}
  if(heap&&!ok)fail('HEAP_CLEANUP_UNCONFIRMED')
 }
 try{
  const exe=await checkBinary(opts.executable,opts.sha256);await newOutput(opts.output,heap)
  root=await browser.newBrowserCDPSession();await owner(server,browser,root);session=await ctx.newCDPSession(page);main=(await session.send('Target.getTargetInfo')).targetInfo
  if(!main.browserContextId||!isLocal(page.url())||new URL(page.url()).origin!==origin)fail('EXPECTED_TEST_PAGE_REQUIRED')
  const tree=(await session.send('Page.getFrameTree')).frameTree,frame=tree.frame;frameId=frame.id;loader=frame.loaderId;if(!loader||heap&&tree.childFrames?.length)fail('EXPECTED_TEST_PAGE_REQUIRED')
  root.on('Target.targetCreated',newTarget);root.on('Target.targetInfoChanged',newTarget);page.on('framenavigated',checkFrame);page.on('request',checkReq);session.on('Page.frameNavigated',checkDocument);session.on('Page.frameAttached',childFrame)
  await root.send('Target.setDiscoverTargets',{discover:true});await session.send('Page.enable');checkResource((await session.send('Page.getResourceTree')).frameTree);await scope()
  return await action({exe,session,scope,close,canceled,signal:control.signal,abort})
 }finally{try{await close()}finally{signal?.removeEventListener('abort',abort);busy.delete(browser);busy.delete(server)}}
}
// Optional analysis deliberately reuses the native executable and a freshly
// verified committed recording, never a second page capture or JS analysis.
const localExec=promisify(execFile)
const focusOptions=raw=>{
 if(raw===undefined)return null
 if(!raw||typeof raw!=='object'||![Object.prototype,null].includes(Object.getPrototypeOf(raw))||Reflect.ownKeys(raw).some(k=>!['mark','hotspots'].includes(k)))fail('INVALID_FOCUS_OPTIONS')
 const descriptors=Object.getOwnPropertyDescriptors(raw)
 if(Object.values(descriptors).some(d=>!Object.hasOwn(d,'value')))fail('INVALID_FOCUS_OPTIONS')
 const mark=descriptors.mark?.value,hotspots=descriptors.hotspots?.value
 if(mark!==undefined&&(typeof mark!=='string'||!/^[-A-Za-z0-9._$]{1,32}$/.test(mark)))fail('INVALID_FOCUS_OPTIONS')
 if(hotspots!==undefined&&typeof hotspots!=='boolean')fail('INVALID_FOCUS_OPTIONS')
 return Object.freeze({mark:mark??null,hotspots:hotspots===true})
}
const immutableJson=value=>{if(value&&typeof value==='object'){for(const v of Object.values(value))immutableJson(v);Object.freeze(value)}return value}
// Native focus verifies the *same opened file handle* twice against the
// captured SHA. The owner additionally verifies final path and identity; avoid
// redundant JS hashing of large traces just for the analysis handoff.
async function checkedFocusFile(path,bytes,signal,prior){
 try{
  if(signal?.aborted)fail('FOCUS_CANCELLED')
  const info=await lstat(path);if(!info.isFile()||info.size!==bytes||bytes<1||bytes>32*MiB)fail('FOCUS_ARTIFACT_CHANGED')
  const exact=await realpath(path);if(exact!==resolve(path))fail('FOCUS_ARTIFACT_CHANGED')
  const identity={exact,dev:info.dev,ino:info.ino,mtimeMs:info.mtimeMs,ctimeMs:info.ctimeMs,size:info.size}
  if(prior&&Object.keys(identity).some(k=>identity[k]!==prior[k]))fail('FOCUS_ARTIFACT_CHANGED')
  return identity
 }catch(e){if(e instanceof TraceCaptureError)throw e;fail('FOCUS_ARTIFACT_CHANGED')}
}
async function focusStored(opts,receipt,settings,rawSha256){
 const common={rawSha256,requestedMark:settings.mark,hotspotsRequested:settings.hotspots}
 const unavailable=(errorCode,nativeExitCode=null)=>immutableJson({...common,status:'unavailable',nativeExitCode,result:null,errorCode})
 try{
  if(opts.signal?.aborted)return unavailable('FOCUS_CANCELLED')
  const exe=await checkBinary(opts.executable,opts.sha256),file=await checkedFocusFile(opts.output,receipt.bytes,opts.signal)
  const args=['trace-focus',file.exact,'--expect-sha256',rawSha256];if(settings.mark!==null)args.push('--mark',settings.mark);if(settings.hotspots)args.push('--hotspots')
  let code=0,stdout=''
  try{stdout=(await localExec(exe,args,{windowsHide:true,encoding:'utf8',timeout:20000,maxBuffer:16384,signal:opts.signal,env:{SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR}})).stdout}
  catch(e){if(opts.signal?.aborted)return unavailable('FOCUS_CANCELLED');if(typeof e.code!=='number')return unavailable(e.killed?'FOCUS_TIMEOUT':'FOCUS_EXECUTION');code=e.code;stdout=e.stdout??''}
  if(code!==0&&code!==5){let err;try{err=JSON.parse(stdout)?.error?.code}catch{}return unavailable(err==='ARTIFACT_MISMATCH'?'FOCUS_ARTIFACT_CHANGED':'FOCUS_NATIVE_ERROR',code)}
  let result;try{if(Buffer.byteLength(stdout)>8192)fail('INVALID_FOCUS_RESULT');result=JSON.parse(stdout)}catch{return unavailable('INVALID_FOCUS_RESULT',code)}
  if(result?.schema!=='traceglint.trace-focus.v1'||!['ok','partial'].includes(result.status)||result.fileBytes!==receipt.bytes||result.verifiedRawSha256!==rawSha256||result.digestReads!==2||result.hotspotsRequested!==settings.hotspots||(code===0)!==(result.status==='ok')||!['unknown','selected-observed-window'].includes(result.selectionState)||(result.selectionState==='unknown'?result.window!==null:!result.window)||!settings.hotspots&&result.hotspots!==null)return unavailable('INVALID_FOCUS_RESULT',code)
  await checkedFocusFile(file.exact,receipt.bytes,opts.signal,file)
  return immutableJson({...common,status:result.status,nativeExitCode:code,result,errorCode:null})
 }catch(e){return unavailable(e instanceof TraceCaptureError?e.code:'FOCUS_EXECUTION')}
}
/**
 * The owner supplies an already-running BrowserServer process handle AND a page.
 * No browser launch, attach-by-port, navigate, reset, screenshot or extra page.
 * The action is existing test-runner code, not JS received from an agent.
 */
export async function captureOwnedPage(opts,action){
 if(typeof action!=='function')fail('INVALID_CONFIG')
 const focus=focusOptions(opts?.focus),rawDigest=focus?createHash('sha256'):null
 const ms=opts?.maxActionMs??5000
 if(!Number.isInteger(ms)||ms<100||ms>30000)fail('INVALID_CONFIG')
 const receipt=await withOwnedPage(opts,false,async ({exe,session,scope,signal,abort,canceled})=>{
  let started=false,ended=false,completed,stream,watchTimer,abortListener
  const stop=async()=>{ended=true;const done=once(session,'Tracing.tracingComplete');done.catch(()=>{});await timebox(session.send('Tracing.end'),5000,'TRACE_CLEANUP_UNCONFIRMED');return (await timebox(done,10000,'TRACE_CLEANUP_UNCONFIRMED'))[0]}
  try{
   try{await session.send('Tracing.start',{transferMode:'ReturnAsStream',streamFormat:'json',streamCompression:'none',traceConfig:{recordMode:'recordUntilFull',traceBufferSizeInKb:8192,includedCategories:['devtools.timeline','disabled-by-default-devtools.timeline','disabled-by-default-devtools.timeline.frame','blink.user_timing','toplevel','v8.execute','disabled-by-default-v8.cpu_profiler']}});started=true}catch{fail('TRACE_START_REFUSED')}
   await scope();const stopped=new Promise((_,reject)=>{abortListener=()=>{try{canceled()}catch(e){reject(e)}};if(signal.aborted)abortListener();else signal.addEventListener('abort',abortListener,{once:true});watchTimer=setTimeout(abort,ms)});stopped.catch(()=>{})
   await Promise.race([Promise.resolve().then(()=>action({signal})),stopped]);clearTimeout(watchTimer);await scope()
   completed=await stop();stream=completed.stream;if(typeof stream!=='string')fail('TRACE_INCOMPLETE');await scope()
   const bytes=await store(exe,opts.output,async push=>{let n=0,eof=false;for(let i=0;i<2048;i++){canceled();const x=await timebox(session.send('IO.read',{handle:stream,size:65536}),5000,'STREAM_TIMEOUT');if(x.base64Encoded||typeof x.data!=='string')fail('TRACE_FORMAT');const b=Buffer.from(x.data,'utf8');n+=b.length;if(n>32*MiB)fail('TRACE_LIMIT');if(b.length){if(rawDigest)rawDigest.update(b);await push(b)}if(x.eof){eof=true;break}}if(!eof)fail('TRACE_LIMIT');await timebox(session.send('IO.close',{handle:stream}),3000,'TRACE_CLEANUP_UNCONFIRMED');stream=undefined;await scope();return n})
   return Object.freeze({kind:'existing-playwright-trace',bytes,status:completed.dataLossOccurred===false?'ok':'partial',observedLoss:typeof completed.dataLossOccurred==='boolean'?completed.dataLossOccurred:null,startedNewBrowser:false,reloadedPage:false,scope:'dedicated temporary Chromium process; same test page/document; not a general per-tab privacy boundary'})
  }finally{
   clearTimeout(watchTimer);if(abortListener)signal.removeEventListener('abort',abortListener)
   if(started&&!ended){completed=await stop();stream=completed.stream}if(stream)await timebox(session.send('IO.close',{handle:stream}),3000,'TRACE_CLEANUP_UNCONFIRMED')
  }
 })
 // The original raw receipt and browser scope/cleanup behavior are unchanged
 // when analysis is omitted. A failed or cancelled offline analysis must not
 // imply rollback or erase the already-committed authorized recording.
 if(!focus)return receipt
 const rawSha256=rawDigest.digest('hex')
 return Object.freeze({...receipt,focus:await focusStored(opts,receipt,focus,rawSha256)})
}
/** One explicitly authorized snapshot of the original owned page. No action,
 * browser construction/reload, GC unless separately selected, or extra page. */
export async function captureOwnedHeap(opts){
 if(opts?.focus!==undefined)fail('INVALID_FOCUS_OPTIONS')
 const mib=opts?.maxMiB,ms=opts?.maxCaptureMs
 if(!Number.isInteger(mib)||mib<1||mib>32||!Number.isInteger(ms)||ms<1000||ms>30000||typeof opts?.gc!=='boolean')fail('INVALID_CONFIG')
 return withOwnedPage(opts,true,async ({exe,session,scope,close,signal,canceled})=>{
  let chunks=0
  const bytes=await store(exe,opts.output,async push=>{
   const limit=mib*MiB,deadline=Date.now()+ms
   let total=0,pending=0,carry='',queue=Promise.resolve(),problem=null,enabled=false,commandSettled=true,abortListener
   let rejectProblem
   const failed=new Promise((_,reject)=>{rejectProblem=reject});failed.catch(()=>{})
   const refuse=code=>{if(problem===null){problem=new TraceCaptureError(code);rejectProblem(problem)}}
   const stopped=new Promise((_,reject)=>{abortListener=()=>{try{canceled()}catch(e){reject(e)}};if(signal.aborted)abortListener();else signal.addEventListener('abort',abortListener,{once:true})});stopped.catch(()=>{})
   const wait=p=>timebox(Promise.race([p,failed,stopped]),Math.max(1,deadline-Date.now()),'HEAP_TIMEOUT')
   const send=async (method,params={})=>{
    canceled();if(Date.now()>=deadline)fail('HEAP_TIMEOUT')
    commandSettled=false
    const request=session.send(method,params);request.then(()=>{commandSettled=true},()=>{commandSettled=true})
    try{return await wait(request)}
    catch(e){
     // Snapshot commands cannot be forcibly canceled safely. Stop publishing,
     // await our own command when possible, never close the owner's page.
     if(!commandSettled){try{await timebox(request.then(()=>{},()=>{}),3000,'HEAP_CLEANUP_UNCONFIRMED')}catch{fail('HEAP_CLEANUP_UNCONFIRMED')}}
     if(e instanceof TraceCaptureError)throw e
     fail('HEAP_COMMAND_FAILED')
    }
   }
   const chunk=({chunk:text})=>{
    if(problem||signal.aborted)return
    if(typeof text!=='string'||text.length>limit||++chunks>4096){refuse('HEAP_LIMIT');return}
    text=carry+text;carry=''
    if(text.length){const c=text.charCodeAt(text.length-1);if(c>=0xd800&&c<=0xdbff){carry=text.at(-1);text=text.slice(0,-1)}}
    if(!text.isWellFormed()){refuse('HEAP_FORMAT');return}
    const n=Buffer.byteLength(text);if(total+n>limit){refuse('HEAP_LIMIT');return}
    if(pending+n>Math.min(limit,8*MiB)){refuse('HEAP_BACKPRESSURE');return}
    if(!n)return
    const buf=Buffer.from(text);pending+=n;total+=n
    queue=queue.then(async()=>{try{for(let i=0;i<buf.length&&!problem&&!signal.aborted;i+=65536)await push(buf.subarray(i,i+65536))}
     catch{refuse('STORE_FAILED')}finally{pending-=n}})
   }
   try{
    await wait(scope());enabled=true;await send('HeapProfiler.enable')
    if(opts.gc){await wait(scope());await send('HeapProfiler.collectGarbage')}
    await wait(scope());session.on('HeapProfiler.addHeapSnapshotChunk',chunk)
    await send('HeapProfiler.takeHeapSnapshot',{reportProgress:false,captureNumericValue:false,exposeInternals:false})
    session.off('HeapProfiler.addHeapSnapshotChunk',chunk);await wait(queue)
    if(problem)throw problem
    if(carry||chunks===0||total<2)fail('HEAP_FORMAT')
    await send('HeapProfiler.disable');enabled=false
    await wait(scope());await close();canceled()
    // Only now can the verified Rust spool receive its commit marker.
    return total
   }catch(e){if(!problem)problem=e;throw e}finally{
    session.off('HeapProfiler.addHeapSnapshotChunk',chunk);if(abortListener)signal.removeEventListener('abort',abortListener)
    if(enabled){
     if(!commandSettled)fail('HEAP_CLEANUP_UNCONFIRMED')
     try{await timebox(session.send('HeapProfiler.disable'),3000,'HEAP_CLEANUP_UNCONFIRMED')}catch{fail('HEAP_CLEANUP_UNCONFIRMED')}
    }
   }
  },mib)
  return Object.freeze({kind:'existing-playwright-heap',status:'ok',bytes,chunks,explicitGC:opts.gc,maxBytes:mib*MiB,startedNewBrowser:false,reloadedPage:false,scope:'dedicated temporary Chromium main page target; worker heaps not included; raw local artifact'})
 })
}
