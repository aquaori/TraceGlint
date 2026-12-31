// Local developer-run Playwright adapter, not an MCP tool. Rust owns storage/analysis.
import {spawn} from 'node:child_process'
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
// A small inline image is a document subresource, not permission to open data: frames or scripts.
const inlineImage=(url,type)=>type.toLowerCase()==='image'&&url.length<=65536&&/^data:image\/(?:svg\+xml|png|jpeg|webp|gif)(?:[;,])/i.test(url)
async function checkBinary(input,expected){
 if(!isAbsolute(input)||input.startsWith('\\\\')||input.startsWith('//')||!/^[a-f0-9]{64}$/.test(expected))fail('INVALID_CONFIG')
 const s=await lstat(input);if(!s.isFile()||s.size<1||s.size>10_000_000)fail('INVALID_BINARY');const exact=await realpath(input),h=createHash('sha256');for await(const chunk of createReadStream(exact))h.update(chunk)
 if(h.digest('hex')!==expected)fail('BINARY_MISMATCH');return exact
}
async function newOutput(p){
 if(typeof p!=='string'||!isAbsolute(p)||p.startsWith('\\\\')||p.startsWith('//')||!/^[A-Za-z0-9_.-]{1,145}\.trace\.json$/.test(basename(p)))fail('INVALID_OUTPUT')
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
 const info=await root.send('SystemInfo.getProcessInfo')
 if(!info.processInfo.some(i=>i.type.toLowerCase()==='browser'&&i.id===child.pid)||browser.browserType().name()!=='chromium')fail('BROWSER_IDENTITY_MISMATCH')
}
async function store(exe,path,source){
 const child=spawn(exe,['trace-store-stdin',path,'--local-raw'],{windowsHide:true,stdio:['pipe','pipe','ignore'],env:{SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR}})
 let output='',overflow=false;child.stdout.on('data',d=>{if(Buffer.byteLength(output)+d.length<=8192)output+=d.toString('utf8');else overflow=true});child.stdin.on('error',()=>{})
 const closed=once(child,'close');closed.catch(()=>{})
 const push=async buf=>{if(buf.length>65536)fail('CHUNK_LIMIT');let h=Buffer.alloc(4);h.writeUInt32LE(buf.length)
  await new Promise((res,rej)=>child.stdin.write(Buffer.concat([h,buf]),e=>e?rej(e):res()))}
 try{await new Promise((res,rej)=>child.stdin.write('TGTRACE1',e=>e?rej(e):res()));const bytes=await source(push)
  child.stdin.end(Buffer.alloc(4));const [exit]=await timebox(closed,20000,'STORE_TIMEOUT')
  let receipt;try{receipt=JSON.parse(output)}catch{fail('STORE_FAILED')}
  if(overflow||exit!==0||receipt.status!=='ok'||receipt.parsedBeforePublish!==true||receipt.bytes!==bytes)fail('STORE_FAILED')
  return bytes
 }finally{if(child.exitCode===null&&child.signalCode===null){child.stdin.destroy();try{await timebox(closed,3000,'STORE_CLEANUP')}catch{child.kill();await timebox(closed,3000,'STORE_CLEANUP')}}}
}
/**
 * The owner supplies an already-running BrowserServer process handle AND a page.
 * No browser launch, attach-by-port, navigate, reset, screenshot or extra page.
 * The action is existing test-runner code, not JS received from an agent.
 */
export async function captureOwnedPage(opts,action){
 if(!opts||typeof action!=='function'||opts.syntheticLocalRaw!==true||!isLocal(opts.expectedOrigin)||new URL(opts.expectedOrigin).origin!==opts.expectedOrigin)fail('INVALID_CONFIG')
 const {page,server,expectedOrigin:origin,signal}=opts,ms=opts.maxActionMs??5000
 if(!Number.isInteger(ms)||ms<100||ms>30000||signal?.aborted)fail('INVALID_CONFIG')
 const ctx=page.context(),browser=ctx.browser();if(!browser||busy.has(browser))fail('TRACE_BUSY');busy.add(browser)
 let session,root,started=false,ended=false,drift=false,ready=false,completed,stream,watchTimer,abortListener
 const actionControl=new AbortController();const disallow=()=>{drift=true;if(ready)actionControl.abort()}
 const scope=async()=>{const all=await root.send('Target.getTargets'),cs=await root.send('Target.getBrowserContexts')
  if(cs.browserContextIds.length!==1||cs.browserContextIds[0]!==main.browserContextId||all.targetInfos.filter(t=>t.type==='page').length!==1||all.targetInfos.some(t=>!acceptTarget(t)))fail('SCOPE_CHANGED')
  const tree=(await session.send('Page.getFrameTree')).frameTree;if(tree.frame.id!==frameId||tree.frame.loaderId!==loader||!allowed(tree.frame.url,origin)||!isLocal(tree.frame.url))fail('DOCUMENT_CHANGED')
  if(drift)fail('SCOPE_CHANGED')
 }
 let main,frameId,loader
 const acceptTarget=t=>t.type==='browser_ui'&&t.url==='chrome://omnibox-popup.top-chrome/'&&(!t.browserContextId||t.browserContextId===main.browserContextId)||t.type==='page'&&t.targetId===main.targetId&&t.browserContextId===main.browserContextId&&isLocal(t.url)&&allowed(t.url,origin)||t.type==='worker'&&t.browserContextId===main.browserContextId&&allowed(t.url,origin)&&t.url!=='about:blank'&&t.url!=='data:,'
 const newTarget=({targetInfo:t})=>{if(!acceptTarget(t))disallow()}
 const checkFrame=f=>{if(!allowed(f.url(),origin))disallow()}
 const checkReq=q=>{if(!allowed(q.url(),origin)&&!inlineImage(q.url(),q.resourceType()))disallow()}
 const checkDocument=({frame:f})=>{if(!allowed(f.url,origin)||!f.parentId&&f.loaderId!==loader)disallow()}
 const checkResource=t=>{if(!allowed(t.frame.url,origin)||(t.resources??[]).some(r=>!allowed(r.url,origin)&&!inlineImage(r.url,r.type)))fail('NONLOCAL_RESOURCE');for(const sub of t.childFrames??[])checkResource(sub)}
 const stop=async()=>{ended=true;const done=once(session,'Tracing.tracingComplete');done.catch(()=>{});await timebox(session.send('Tracing.end'),5000,'TRACE_CLEANUP_UNCONFIRMED');return (await timebox(done,10000,'TRACE_CLEANUP_UNCONFIRMED'))[0]}
 try{
  const exe=await checkBinary(opts.executable,opts.sha256);await newOutput(opts.output)
  root=await browser.newBrowserCDPSession();await owner(server,browser,root);session=await ctx.newCDPSession(page);main=(await session.send('Target.getTargetInfo')).targetInfo
  if(!main.browserContextId||!isLocal(page.url())||new URL(page.url()).origin!==origin)fail('EXPECTED_TEST_PAGE_REQUIRED')
  const frame=(await session.send('Page.getFrameTree')).frameTree.frame;frameId=frame.id;loader=frame.loaderId;if(!loader)fail('EXPECTED_TEST_PAGE_REQUIRED')
  root.on('Target.targetCreated',newTarget);root.on('Target.targetInfoChanged',newTarget);page.on('framenavigated',checkFrame);page.on('request',checkReq);session.on('Page.frameNavigated',checkDocument)
  await root.send('Target.setDiscoverTargets',{discover:true});await session.send('Page.enable');checkResource((await session.send('Page.getResourceTree')).frameTree);await scope()
  try{await session.send('Tracing.start',{transferMode:'ReturnAsStream',streamFormat:'json',streamCompression:'none',traceConfig:{recordMode:'recordUntilFull',traceBufferSizeInKb:8192,includedCategories:['devtools.timeline','disabled-by-default-devtools.timeline','disabled-by-default-devtools.timeline.frame','blink.user_timing','toplevel','v8.execute','disabled-by-default-v8.cpu_profiler']}});started=true}catch{fail('TRACE_START_REFUSED')}
  ready=true;await scope();const canceled=new Promise((_,reject)=>{abortListener=()=>{actionControl.abort();reject(new TraceCaptureError(drift?'SCOPE_CHANGED':'CAPTURE_CANCELLED'))};if(signal?.aborted||actionControl.signal.aborted)abortListener();else{signal?.addEventListener('abort',abortListener,{once:true});actionControl.signal.addEventListener('abort',abortListener,{once:true})}
   watchTimer=setTimeout(abortListener,ms)});canceled.catch(()=>{})
  await Promise.race([Promise.resolve().then(()=>action({signal:actionControl.signal})),canceled]);clearTimeout(watchTimer);await scope()
  completed=await stop();stream=completed.stream;if(typeof stream!=='string')fail('TRACE_INCOMPLETE');await scope()
  const bytes=await store(exe,opts.output,async push=>{let n=0,eof=false;for(let i=0;i<2048;i++){if(drift||signal?.aborted)fail('CAPTURE_CANCELLED');const x=await timebox(session.send('IO.read',{handle:stream,size:65536}),5000,'STREAM_TIMEOUT');if(x.base64Encoded||typeof x.data!=='string')fail('TRACE_FORMAT');const b=Buffer.from(x.data,'utf8');n+=b.length;if(n>32*MiB)fail('TRACE_LIMIT');if(b.length)await push(b);if(x.eof){eof=true;break}}if(!eof)fail('TRACE_LIMIT');await timebox(session.send('IO.close',{handle:stream}),3000,'TRACE_CLEANUP_UNCONFIRMED');stream=undefined;await scope();return n})
  return Object.freeze({kind:'existing-playwright-trace',bytes,status:completed.dataLossOccurred===false?'ok':'partial',observedLoss:typeof completed.dataLossOccurred==='boolean'?completed.dataLossOccurred:null,startedNewBrowser:false,reloadedPage:false,scope:'dedicated temporary Chromium process; same test page/document; not a general per-tab privacy boundary'})
 }finally{
  clearTimeout(watchTimer);if(abortListener){signal?.removeEventListener('abort',abortListener);actionControl.signal.removeEventListener('abort',abortListener)}
  try{if(started&&!ended){completed=await stop();stream=completed.stream}if(stream)await timebox(session.send('IO.close',{handle:stream}),3000,'TRACE_CLEANUP_UNCONFIRMED')}
  finally{if(root){root.off('Target.targetCreated',newTarget);root.off('Target.targetInfoChanged',newTarget)}if(session)session.off('Page.frameNavigated',checkDocument);page.off('framenavigated',checkFrame);page.off('request',checkReq);await session?.detach().catch(()=>{});await root?.detach().catch(()=>{});busy.delete(browser)}
 }
}
