// Real Aevia collaboration on a new isolated DB and pinned, offline-built Go
// backend. Unmodified existing frontend dist is snapshotted separately; do not
// claim it is built from backend HEAD. No production config, route mock or source write.
import assert from 'node:assert/strict'
import {createHash,randomUUID} from 'node:crypto'
import {createServer,request,type IncomingMessage,type ServerResponse} from 'node:http'
import {createServer as netServer} from 'node:net'
import type {AddressInfo} from 'node:net'
import type {Duplex} from 'node:stream'
import {spawn,execFile,execFileSync,type ChildProcess} from 'node:child_process'
import {promisify} from 'node:util'
import {readFileSync,writeFileSync,existsSync,lstatSync,realpathSync,readdirSync,mkdirSync,mkdtempSync,rmSync,copyFileSync} from 'node:fs'
import {join,resolve,dirname,basename,sep,extname} from 'node:path'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'
import {DatabaseSync} from 'node:sqlite'
import {inflateSync} from 'node:zlib'
import {parseSealedSummary} from '../sdk/evidence.mjs'
import type {Page,BrowserContext} from 'playwright-core'
import {fixture,target} from './browser.ts'
import {attach,bin} from './client.ts'
import {validateVariant} from './aevia-repair-variant.ts'
import {serveAeviaRepairDriver} from './aevia-repair-driver.ts'

const required=(key:string)=>{const p=process.env[key];if(!p)throw Error('Missing explicitly configured '+key);return realpathSync.native(p)}
const repo=required('TRACEGLINT_AEVIA_ROOT'),scratch=required('TRACEGLINT_AEVIA_BACKEND_ROOT'),out=realpathSync.native('output')
assert.equal(dirname(scratch),out);assert.match(basename(scratch),/^m23-aevia-backend-\d{13}$/)
const healthyExe=join(scratch,'aevia-backend.exe'),archive=join(scratch,'backend-source.tar')
const repairMode=process.env.TRACEGLINT_AEVIA_REPAIR_MODE??''
assert.ok(['','qualify-fault','qualify-repaired','blind-host'].includes(repairMode),'unknown isolated source repair qualification')
const variant=repairMode?validateVariant(scratch,required('TRACEGLINT_AEVIA_VARIANT_RECEIPT')):null
const faultWriter=process.env.TRACEGLINT_AEVIA_FAULT_WRITER??'A'
if(repairMode==='qualify-fault')assert.ok(['A','B'].includes(faultWriter))
if(variant){if(repairMode!=='blind-host')assert.equal(variant.receipt.role,repairMode==='qualify-fault'?'fault':'repaired');assert.equal(process.env.TRACEGLINT_AEVIA_ALLOW_QUERY,'1');assert.notEqual(process.env.TRACEGLINT_AEVIA_DISCONNECT,'1')}
const backendExe=variant?.exe??healthyExe
const sha=(v:Buffer|string)=>createHash('sha256').update(v).digest('hex')
const git=(args:string[])=>execFileSync('git',['-C',repo,...args],{encoding:'utf8'}).trim()
const head=git(['rev-parse','HEAD']),statusHash=sha(git(['status','--short','--untracked-files=no']))
const provenancePath=join(scratch,'fixture-provenance.json')
assert.ok(lstatSync(provenancePath).isFile()&&!lstatSync(provenancePath).isSymbolicLink()&&lstatSync(provenancePath).size<8192)
const provenance=JSON.parse(readFileSync(provenancePath,'utf8'))
assert.equal(provenance.schema,'traceglint.aevia-fixture.v1');assert.match(provenance.head,/^[a-f0-9]{40}$/);assert.equal(head,provenance.head);assert.equal(provenance.offlineBuild,true);assert.equal(provenance.testTrustOnly,true)
assert.ok(!existsSync(join(scratch,'ephemeral-apg-test.key')),'synthetic signing key must be removed before test')
for(const f of [archive,healthyExe])assert.ok(lstatSync(f).isFile()&&!lstatSync(f).isSymbolicLink()&&dirname(realpathSync.native(f))===scratch)
const sourceHash=sha(readFileSync(archive)),backendHash=sha(readFileSync(backendExe)),nativeHash=sha(readFileSync(bin))
assert.equal(sourceHash,provenance.sourceArchiveSHA256);assert.equal(sha(readFileSync(healthyExe)),provenance.backendSHA256);assert.equal(lstatSync(healthyExe).size,provenance.backendBytes)
if(variant){assert.equal(backendHash,variant.receipt.backendSHA256);assert.equal(lstatSync(backendExe).size,variant.receipt.backendBytes)}
// Snapshot the only files needed for actual compiled frontend; no dotenv,
// config, account data, original DB, original source tree, or original processes.
const dist=realpathSync.native(join(repo,'apps/frontend/dist')),assets=realpathSync.native(join(dist,'assets')),assetBytes=new Map<string,Buffer>()
const manifest:Record<string,{sha256:string;bytes:number}>={}
let total=0
function ingest(path:string,name:string){const st=lstatSync(path),canonical=realpathSync.native(path);assert.ok(st.isFile()&&!st.isSymbolicLink()&&canonical.startsWith(dist+sep)&&st.size<10*1024*1024)
 const b=readFileSync(canonical);total+=b.length;assert.ok(total<32*1024*1024);assetBytes.set(name,b);manifest[name]={sha256:sha(b),bytes:b.length}}
ingest(join(dist,'index.html'),'index.html')
for(const file of readdirSync(assets,{withFileTypes:true})){assert.ok(file.isFile()&&/^[A-Za-z0-9_.-]+$/.test(file.name));ingest(join(assets,file.name),'assets/'+file.name)}
const index=assetBytes.get('index.html')!.toString('utf8'),main=/src="\/(assets\/[^"]+\.js)"/.exec(index)?.[1];assert.ok(main&&assetBytes.has(main))
const bundle=assetBytes.get(main)!.toString('utf8');assert.ok(bundle.includes('http://127.0.0.1:4646')&&bundle.includes('ws://127.0.0.1:4646/ws'),'dist no longer uses expected local endpoints')
const origin='http://127.0.0.1:4646',gatewayKey='FAKE_SECRET_'+randomUUID(),room='682619'
const faultMode=process.env.TRACEGLINT_AEVIA_DISCONNECT==='1'
const workerMode=process.env.TRACEGLINT_AEVIA_WORKER_HTTP==='1'
if(workerMode){assert.equal(repairMode,'');assert.equal(faultMode,false);assert.equal(process.env.TRACEGLINT_AEVIA_ALLOW_QUERY,'1')}
const workerPaths=Object.keys(manifest).filter(p=>/^assets\/canvasWorker-[A-Za-z0-9_-]+\.js$/.test(p));if(workerMode)assert.equal(workerPaths.length,1,'exact compiled worker asset required');const workerPath=workerMode?'/'+workerPaths[0]:''
const trackedPeers=faultMode||!!repairMode
if(faultMode){assert.equal(process.env.TRACEGLINT_AEVIA_ALLOW_QUERY,'1');assert.notEqual(process.env.TRACEGLINT_AEVIA_SOURCE_PROOF,'1')}
const runDir=mkdtempSync(join(scratch,'real-run-')),db=join(runDir,'isolated.sqlite'),apg=join(runDir,'apg')
mkdirSync(apg);assert.equal(existsSync(db),false);assert.equal(dirname(realpathSync.native(runDir)),scratch)
 // The application gates pens by actual signed deployment catalog. These
 // two committed official manifests were packaged by its own APG CLI using
 // a fresh test-only signing key (already removed). Never use the user's trust.
 const template=realpathSync.native(join(scratch,'apg-catalog-template'));assert.equal(dirname(template),scratch)
 const apgHashes:Record<string,string>={}
 for(const name of ['aevia.native-brushes.apg','aevia.native-palette.apg','trust.json']){
  const s=join(template,name);assert.ok(lstatSync(s).isFile()&&!lstatSync(s).isSymbolicLink()&&dirname(realpathSync.native(s))===template)
  apgHashes[name]=sha(readFileSync(s));copyFileSync(s,join(apg,name))
 }
 assert.deepEqual(apgHashes,provenance.packages)
 const testTrust=JSON.parse(readFileSync(join(apg,'trust.json'),'utf8'));assert.equal(testTrust.version,1);assert.deepEqual(Object.keys(testTrust.keys),['fixture-native'])
const mime:Record<string,string>={'.js':'text/javascript','.html':'text/html','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.wasm':'application/wasm','.webp':'image/webp','.woff2':'font/woff2'}
let backendPort=0,backend:ChildProcess|undefined,backendOutputBytes=0,unauthorized=0,proxiedHttp=0,proxiedWs=0,proxyUp=false
const openSockets=new Set<Duplex>(),served=new Set<string>(),deniedExternal={http:0,ws:0},servedHttpStatuses:Record<string,number>={}
const guard=(q:IncomingMessage)=>q.headers.host==='127.0.0.1:4646'&&q.headers.cookie?.split(';').some(v=>v.trim()==='tg_m23='+gatewayKey)===true&&typeof q.url==='string'&&q.url.startsWith('/')&&!q.url.startsWith('//')
const headers=(q:IncomingMessage)=>{const h={...q.headers};const rest=h.cookie?.split(';').filter(v=>!v.trim().startsWith('tg_m23=')&&!v.trim().startsWith('tg_m28_peer=')).join(';').trim();if(rest)h.cookie=rest;else delete h.cookie;return h}
type Peer='A'|'B'
const socketPairs={A:new Set<{front:Duplex,back:Duplex}>(),B:new Set<{front:Duplex,back:Duplex}>()}
const peerStats={A:{upgrades:0,closed:0,blocked:0},B:{upgrades:0,closed:0,blocked:0}}
let blockB=false
const label=(q:IncomingMessage):Peer|null=>{const tags=q.headers.cookie?.split(';').map(x=>x.trim()).filter(x=>x.startsWith('tg_m28_peer='))??[];return tags.length===1&&tags[0]==='tg_m28_peer=A'?'A':tags.length===1&&tags[0]==='tg_m28_peer=B'?'B':null}
const track=(s:Duplex)=>{openSockets.add(s);s.on('error',()=>{});s.once('close',()=>openSockets.delete(s));return s}
const proxy=createServer((q,r)=>{
 if(!guard(q)){unauthorized++;r.writeHead(403).end();return}
 const u=new URL(q.url!,origin),path=u.pathname
 const name=path==='/'||path==='/room'?'index.html':path.startsWith('/assets/')?path.slice(1):null
 if(q.method==='GET'&&name!==null&&assetBytes.has(name)){
  served.add(name);r.writeHead(200,{'Content-Type':mime[extname(name)]??'application/octet-stream','Cache-Control':'no-store','Content-Security-Policy':"default-src 'self'; connect-src 'self' ws://127.0.0.1:4646; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; worker-src 'self' blob:; object-src 'none'; frame-ancestors 'none'"});r.end(assetBytes.get(name));return
 }
 if(!backendPort){r.writeHead(503).end();return}
 // Actual Go gateway on its unique owned localhost port; no mock or response rewrite.
 const upstream=request({hostname:'127.0.0.1',port:backendPort,path:q.url,method:q.method,headers:headers(q)},u=>{
  proxiedHttp++;const status=String(u.statusCode??0);servedHttpStatuses[status]=(servedHttpStatuses[status]??0)+1
  r.writeHead(u.statusCode??502,u.headers);u.pipe(r)
 });upstream.on('error',()=>{if(!r.headersSent)r.writeHead(502);r.end()});q.pipe(upstream)
})
proxy.on('connection',s=>track(s))
proxy.on('upgrade',(q,socket,headBytes)=>{
 const s=track(socket)
 if(!guard(q)||new URL(q.url!,origin).pathname!=='/ws'||!backendPort){unauthorized++;s.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');return}
 const peer=trackedPeers?label(q):null
 if(trackedPeers&&!peer){unauthorized++;s.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');return}
 if(peer==='B'&&blockB){peerStats.B.blocked++;s.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');return}
 const upstream=request({hostname:'127.0.0.1',port:backendPort,path:q.url,method:q.method,headers:headers(q)})
 upstream.on('upgrade',(res,remote,remoteHead)=>{
  if(peer==='B'&&blockB){peerStats.B.blocked++;remote.destroy();s.destroy();return}
  if(peer){const pair={front:s,back:remote};socketPairs[peer].add(pair);peerStats[peer].upgrades++;s.once('close',()=>{socketPairs[peer].delete(pair);peerStats[peer].closed++})}
  proxiedWs++;track(remote);let handshake='HTTP/1.1 101 Switching Protocols\r\n'
  for(let i=0;i<res.rawHeaders.length;i+=2)handshake+=res.rawHeaders[i]+': '+res.rawHeaders[i+1]+'\r\n'
  s.write(handshake+'\r\n');if(remoteHead.length)s.write(remoteHead);if(headBytes.length)remote.write(headBytes)
  s.pipe(remote);remote.pipe(s);s.once('close',()=>remote.destroy());remote.once('close',()=>s.destroy())
 })
 upstream.on('response',res=>{s.end('HTTP/1.1 '+(res.statusCode??502)+' Rejected\r\nConnection: close\r\n\r\n');res.resume()})
 upstream.on('error',()=>s.destroy());upstream.end()
})
async function freePort(){const s=netServer();s.listen(0,'127.0.0.1');await once(s,'listening');const n=(s.address() as AddressInfo).port;await new Promise<void>(r=>s.close(()=>r()));return n}
async function owner(port:number,pid:number){assert.ok(Number.isSafeInteger(port)&&Number.isSafeInteger(pid))
 const {stdout}=await promisify(execFile)('powershell.exe',['-NoProfile','-NonInteractive','-Command','@(Get-NetTCPConnection -State Listen -LocalPort '+port+' | Select-Object LocalAddress,OwningProcess) | ConvertTo-Json -Compress'],{timeout:8000,windowsHide:true})
 const raw=JSON.parse(stdout),rows=Array.isArray(raw)?raw:[raw];assert.equal(rows.length,1);assert.equal(rows[0].LocalAddress,'127.0.0.1');assert.equal(rows[0].OwningProcess,pid)}
const wait=async<T>(f:()=>Promise<T>|T,p:(v:T)=>boolean,deadline=8000)=>{const until=performance.now()+deadline;let v:T|undefined;while(performance.now()<until){v=await f();if(p(v))return v;await delay(120)}throw Error('fixture independent condition timed out')}
type Frame={direction:'sent'|'received';format:'text'|'binary';bytes:number;kind:string|null;cmdHash:string|null;socketOrdinal:number}
function wire(p:Page){
 const state={sockets:0,queries:0,frames:[] as Frame[],closed:0}
 p.on('websocket',s=>{const u=new URL(s.url());if(u.origin.replace(/^ws/,'http')!==origin||u.pathname!=='/ws')return
  const socketOrdinal=++state.sockets;if(u.search)state.queries++
  const capture=(direction:'sent'|'received',payload:string|Buffer)=>{
   assert.ok(state.frames.length<2500)
   let kind:string|null=null,cmdHash:string|null=null
   if(typeof payload==='string'&&payload.length<65536)try{const j=JSON.parse(payload);if(typeof j.type==='string'&&/^[A-Za-z0-9_.-]{1,64}$/.test(j.type))kind=j.type
    const id=j.data?.cmd?.id??j.data?.id;if(typeof id==='string'&&id.length<=128)cmdHash=sha(id)
   }catch{}
   state.frames.push({direction,format:typeof payload==='string'?'text':'binary',bytes:Buffer.byteLength(payload),kind,cmdHash,socketOrdinal})
  }
  s.on('framesent',({payload})=>capture('sent',payload));s.on('framereceived',({payload})=>capture('received',payload));s.on('close',()=>state.closed++)
 });return state
}
const frameCounts=(rows:Frame[])=>{const count:Record<string,number>={};for(const f of rows){const k=f.direction+':'+f.format;count[k]=(count[k]??0)+1}return count}
function dbTruth(){
 const d=new DatabaseSync(db,{readOnly:true});try{
  const r=d.prepare('SELECT durable_seq,total_page FROM rooms WHERE room_id=?').get(room) as any
  const guests=(d.prepare('SELECT COUNT(DISTINCT user_id) AS n FROM guest_sessions WHERE room_id=?').get(room) as any).n
  const cmds=(d.prepare('SELECT cmd_id,type,room_seq FROM commands WHERE room_id=? ORDER BY room_seq,cmd_id').all(room) as any[]).map(x=>({hash:sha(String(x.cmd_id)),type:String(x.type),seq:Number(x.room_seq)}))
  return {durableSeq:Number(r?.durable_seq??-1),pages:Number(r?.total_page??0),guests:Number(guests),count:cmds.length,cmds}
 }finally{d.close()}
}
async function guest(p:Page,name:string){
 await p.goto(origin,{waitUntil:'domcontentloaded',timeout:12000});const submit=p.getByTestId('guest-join-submit');await submit.waitFor({state:'visible',timeout:10000})
 await p.getByPlaceholder('输入名字').fill(name)
 const digits=p.locator('.studio-keycaps input');assert.equal(await digits.count(),6);for(const [i,n]of Array.from(room).entries())await digits.nth(i).fill(n)
 return submit
}
const canvas=(p:Page)=>p.locator('.af-room-paper canvas').first()
type XY={x:number;y:number}
async function canHit(p:Page,xy:XY){return canvas(p).evaluate((el,pt)=>[0,17,34,51,68].every(x=>document.elementFromPoint(pt.x+x,pt.y)===el),xy)}
const clip=(pt:XY)=>({x:pt.x-8,y:pt.y-10,width:84,height:20})
function darkPng(png:Buffer){
 assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a');let w=0,h=0,bpp=0,i=8;const parts:Buffer[]=[]
 while(i+12<=png.length){const n=png.readUInt32BE(i),kind=png.toString('ascii',i+4,i+8),data=png.subarray(i+8,i+8+n);assert.equal(data.length,n);i+=12+n
  if(kind==='IHDR'){w=data.readUInt32BE(0);h=data.readUInt32BE(4);assert.equal(data[8],8);assert.equal(data[12],0);bpp=data[9]===2?3:data[9]===6?4:0;assert.ok(bpp>0&&w<=200&&h<=100)}
  else if(kind==='IDAT')parts.push(data);else if(kind==='IEND')break
 }
 const raw=inflateSync(Buffer.concat(parts)),stride=w*bpp;assert.equal(raw.length,(stride+1)*h)
 const paeth=(a:number,b:number,c:number)=>{const p=a+b-c,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c);return pa<=pb&&pa<=pc?a:pb<=pc?b:c}
 let previous=Buffer.alloc(stride),dark=0
 for(let y=0;y<h;y++){const offset=y*(stride+1),filter=raw[offset],row=Buffer.alloc(stride);assert.ok(filter<=4)
  for(let x=0;x<stride;x++){const a=x>=bpp?row[x-bpp]:0,b=previous[x],c=x>=bpp?previous[x-bpp]:0,base=filter===0?0:filter===1?a:filter===2?b:filter===3?Math.floor((a+b)/2):paeth(a,b,c);row[x]=(raw[offset+1+x]+base)&255}
  for(let x=0;x<stride;x+=bpp)if(Math.max(row[x],row[x+1],row[x+2])<100&&(bpp===3||row[x+3]>128))dark++
  previous=row
 }
 return dark
}
const visible=async(p:Page,pt:XY)=>{const bytes=await p.screenshot({clip:clip(pt),animations:'disabled',caret:'hide',timeout:5000});return {hash:sha(bytes),dark:darkPng(bytes)}}
const pixels=async(p:Page,pt:XY)=>(await visible(p,pt)).hash
async function stable(p:Page,pt:XY){
 let previous='',same=0;return wait(async()=>{const current=await pixels(p,pt);same=current===previous?same+1:0;previous=current;return current},()=>same>=2,5000)
}
async function stroke(p:Page,pt:XY){
 assert.ok(await canHit(p,pt))
 await p.mouse.move(pt.x,pt.y);await p.mouse.down();await p.mouse.move(pt.x+68,pt.y,{steps:12});await p.mouse.up();await p.mouse.move(100,95);await delay(150)
}
let lab:Awaited<ReturnType<typeof fixture>>|undefined,contexts:BrowserContext[]=[],a:ReturnType<typeof attach>|undefined,b:ReturnType<typeof attach>|undefined,c:ReturnType<typeof attach>|undefined,attemptPages:Page[]=[]
const mark=()=>({utc:new Date().toISOString()})
try{
 // Bind the compiled artifact's expected default origin only if free.
 proxy.listen(4646,'127.0.0.1');await once(proxy,'listening');proxyUp=true;await owner(4646,process.pid)
 const reserved=await freePort(),jwt=randomUUID()+randomUUID()
 const env:Record<string,string>={SystemRoot:process.env.SystemRoot!,WINDIR:process.env.WINDIR!,SYSTEMDRIVE:process.env.SYSTEMDRIVE!,TEMP:runDir,TMP:runDir,APP_ENV:'development',HOST:'127.0.0.1',PORT:String(reserved),DB_PATH:db,APG_DIR:apg,APG_TRUST_STORE:join(apg,'trust.json'),APG_TRUST_POLICY:'require-signed',ALLOWED_ORIGINS:origin,DEFAULT_ROOM_ID:room,JWT_SECRET:jwt,PPROF_ADDR:'',LOG_FORMAT:'console',LOG_LEVEL:'warn'}
 backend=spawn(backendExe,[],{cwd:runDir,env,stdio:['ignore','pipe','pipe'],windowsHide:true})
 backend.stdout!.on('data',x=>{backendOutputBytes+=x.length});backend.stderr!.on('data',x=>{backendOutputBytes+=x.length})
 await wait(async()=>{if(backend!.exitCode!==null)throw Error('isolated Go backend exited');try{await owner(reserved,backend!.pid!);return true}catch{return false}},Boolean,15000)
 // Owner check preceded first backend request.
 backendPort=reserved
 await wait(async()=>{try{const r=await fetch('http://127.0.0.1:'+backendPort+'/health/ready',{signal:AbortSignal.timeout(1800)});return r.status}catch{return 0}},n=>n===200,10000)
 assert.deepEqual({...dbTruth(),cmds:[]},{durableSeq:0,pages:1,guests:0,count:0,cmds:[]})
 const cat=await fetch('http://127.0.0.1:'+backendPort+'/api/apg/catalog',{signal:AbortSignal.timeout(2500)});assert.equal(cat.status,200)
 const catalog=(await cat.json()).plugins.map((p:any)=>({id:p.manifest.id,enabled:p.enabled,signedBy:p.signedBy}))
 assert.deepEqual(catalog.map((p:any)=>p.id).sort(),['aevia.native-brushes','aevia.native-palette']);assert.ok(catalog.every((p:any)=>p.enabled===true&&p.signedBy==='fixture-native'))
 lab=await fixture((q,r)=>r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,">isolated launcher'),undefined,false,true)
 for(let i=0;i<2;i++){
  const c=await lab.browser.newContext({serviceWorkers:'block',viewport:{width:1280,height:720},deviceScaleFactor:1});contexts.push(c)
  await c.addCookies([{name:'tg_m23',value:gatewayKey,url:origin,httpOnly:true,sameSite:'Strict'},...(trackedPeers?[{name:'tg_m28_peer',value:i===0?'A':'B',url:origin,httpOnly:true,sameSite:'Strict' as const}]:[])])
  await c.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin===origin)return r.continue();deniedExternal.http++;return r.abort()})
  // Do not route the actual local socket at all: Chromium speaks to the
  // transparent real gateway. Explicitly block only other destinations.
  await c.routeWebSocket(/^(?!ws:\/\/127\.0\.0\.1:4646\/ws(?:\?|$)).+/i,s=>{deniedExternal.ws++;s.close({code:1000,reason:'test isolation'})})
 }
 const [pa,pb]=await Promise.all(contexts.map(c=>c.newPage())),wa=wire(pa),wb=wire(pb);attemptPages=[pa,pb]
 const [ja,jb]=await Promise.all([guest(pa,'TraceAlice'),guest(pb,'TraceBob')])
 const aid=(await target(pa)).targetId,bid=(await target(pb)).targetId;assert.notEqual(aid,bid)
 const workerWitness={A:{created:0,finished:0,statuses:[] as (number|null)[]},B:{created:0,finished:0,statuses:[] as (number|null)[]}},workerResponses:Promise<void>[]= []
 if(workerMode)for(const [page,side]of [[pa,'A'],[pb,'B']]as const){page.on('worker',w=>{if(w.url()===origin+workerPath)workerWitness[side].created++});page.on('requestfinished',r=>{if(r.url()===origin+workerPath){workerWitness[side].finished++;workerResponses.push(r.response().then(v=>{workerWitness[side].statuses.push(v?.status()??null)}).catch(()=>{workerWitness[side].statuses.push(null)}))}})}

 const selectPen=async(p:Page)=>{

  const enter=p.getByRole('button',{name:'直接画画'});try{await enter.waitFor({state:'visible',timeout:3000});await enter.click({timeout:2500})}catch{/* card may already have been dismissed */}
  const expand=p.getByTitle('展开工具栏');if(await expand.count()===1&&await expand.isVisible())await expand.click({timeout:2500})
  await delay(150)
  // Prefer p without opening the pen menu. A visible open brush menu causes
  // the first canvas pointerdown to dismiss it instead of drawing.
  await p.keyboard.press('Escape');await p.keyboard.press('p');await delay(200)
  if(await canvas(p).evaluate(e=>getComputedStyle(e).cursor!=='crosshair')){
   const buttons=p.locator('button[aria-label*="画笔"],button[title*="画笔"],button[aria-label="钢笔"],button[title="钢笔"]')
   for(let i=0;i<await buttons.count();i++){if(await buttons.nth(i).isVisible()){await buttons.nth(i).click({timeout:2500});break}}
   await p.keyboard.press('Escape');await p.keyboard.press('p');await delay(200)
  }
  assert.equal(await canvas(p).evaluate(e=>getComputedStyle(e).cursor),'crosshair','actual pen tool was not activated')

 }
 const prepareBoard=async(needed:number)=>{
 await ja.click();await pa.waitForURL(u=>u.pathname==='/room',{timeout:15000})
 await jb.click();await pb.waitForURL(u=>u.pathname==='/room',{timeout:15000})
 await Promise.all([canvas(pa).waitFor({state:'visible',timeout:12000}),canvas(pb).waitFor({state:'visible',timeout:12000})])
 await wait(()=>dbTruth(),s=>s.guests===2,8000);await wait(()=>[wa.frames.length,wb.frames.length],v=>v.every(n=>n>2),8000)
 await delay(400)

 const findCorridors=async()=>{const pts:XY[]=[]
  for(let y=190;y<530&&pts.length<needed;y+=70){for(let x=260;x<950&&pts.length<needed;x+=90){const pt={x,y};if(pts.every(q=>Math.abs(q.y-y)>80||Math.abs(q.x-x)>150)&&await canHit(pa,pt)&&await canHit(pb,pt)){pts.push(pt);if(needed<=2)break}}}
  return pts
 }
 let corridor:XY[]
 try{corridor=await wait(findCorridors,pts=>pts.length===needed,10000)}catch{
  const info=async(p:Page)=>p.evaluate(()=>({tags:Array.from(document.querySelectorAll('canvas')).map(e=>({cls:e.className,box:[e.getBoundingClientRect().x,e.getBoundingClientRect().y,e.getBoundingClientRect().width,e.getBoundingClientRect().height],pointer:getComputedStyle(e).pointerEvents})),hit:[{x:300,y:220},{x:530,y:360},{x:800,y:480}].map(pt=>({pt,stack:document.elementsFromPoint(pt.x,pt.y).slice(0,5).map(e=>({tag:e.tagName,cls:String(e.className).slice(0,180),pointer:getComputedStyle(e).pointerEvents}))})),bodyText:(document.body.innerText??'').slice(0,600)}))
  const suffix=Date.now(),file='output/m23-aevia-corridor-'+suffix+'.json'
  const d={utc:new Date().toISOString(),nativeSHA256:nativeHash,backendGuests:dbTruth().guests,backendCommands:dbTruth().count,realFrames:{a:frameCounts(wa.frames),b:frameCounts(wb.frames)},a:await info(pa),b:await info(pb)}
  writeFileSync(file,JSON.stringify(d,null,2)+'\n',{flag:'wx'})
  await pa.screenshot({path:'output/m23-aevia-corridor-'+suffix+'-a.png'});await pb.screenshot({path:'output/m23-aevia-corridor-'+suffix+'-b.png'})
  throw Error('two actual shared pointer corridors unavailable; diagnostic '+file)
 }
 // The actual compiled guest UI opens a first-visit card and collapsed
 // dock. Dismiss it through the real "draw directly" action and expand the
 // toolbar, then use the visible pen button (or its normal p shortcut).

  for(const p of [pa,pb])await selectPen(p)
  return corridor
 }
 const reloadPage=async(p:Page)=>{
  await p.reload({waitUntil:'domcontentloaded'});await p.waitForURL(u=>u.pathname==='/room',{timeout:10000});await canvas(p).waitFor({state:'visible',timeout:10000})
  await delay(400);await selectPen(p)
 }
 if(repairMode==='blind-host'){
  assert.ok(variant)
  await serveAeviaRepairDriver({variantRoot:variant.root,admin:required('TRACEGLINT_AEVIA_HOST_ADMIN'),scratch:required('TRACEGLINT_AEVIA_PUBLIC_SCRATCH'),port:lab.port,targets:{A:aid,B:bid},pages:{A:pa,B:pb},prepare:()=>prepareBoard(4),stroke,visible,stable,reload:reloadPage,connections:()=>({A:{open:socketPairs.A.size===1,sockets:wa.sockets,closes:wa.closed},B:{open:socketPairs.B.size===1,sockets:wb.sockets,closes:wb.closed}}),privateTruth:dbTruth})
 }else{
 a=attach(lab.port);b=attach(lab.port)
 await a.asyncCmd(['bind',aid]);await b.asyncCmd(['bind',bid])
 const streamArgs=['start','60','--stream','/ws',...(process.env.TRACEGLINT_AEVIA_ALLOW_QUERY==='1'?['--allow-query-metadata']:[])]
 const ar=String((await a.asyncCmd(streamArgs)).run),br=String((await b.asyncCmd(streamArgs)).run)
 let workerRun:string|undefined
 if(workerMode){c=attach(lab.port);await c.asyncCmd(['bind',aid]);const armed=await c.asyncCmd(['start','60','--worker-http',workerPath]);assert.equal(armed.state,'armed');workerRun=String(armed.run)}


 const corridor=await prepareBoard(faultMode?4:2)
 const before=dbTruth(),startA=wa.frames.length,startB=wb.frames.length
 const stages:any[]=[],blankB:number[]=[],blankA:number[]=[]
 // Qualify each direction of the delivery fault in a separate fresh room:
 // a missing sequence can legitimately trigger client resync on a later write.
 const writers=repairMode==='qualify-fault'?[faultWriter==='A'?pa:pb]:[pa,pb]
 for(const [i,p]of writers.entries()){
  const other=p===pa?pb:pa,pt=corridor[i],initial=await dbTruth()
  await Promise.all([stable(p,pt),stable(other,pt)])
  const [oldLocal,oldPeer]=await Promise.all([visible(p,pt),visible(other,pt)]);blankB.push(p===pb?oldLocal.dark:oldPeer.dark);blankA.push(p===pa?oldLocal.dark:oldPeer.dark)
  const otherWire=p===pa?wb:wa,peerFrameStart=otherWire.frames.length
  const beforeSockets={a:wa.sockets,b:wb.sockets,aClosed:wa.closed,bClosed:wb.closed,aUpgrades:peerStats.A.upgrades,bUpgrades:peerStats.B.upgrades}
  await stroke(p,pt)
  const afterLocal=await wait(()=>visible(p,pt),v=>v.hash!==oldLocal.hash&&v.dark>oldLocal.dark+5)
  const afterPeer=repairMode==='qualify-fault'?null:await wait(()=>visible(other,pt),v=>v.hash!==oldPeer.hash&&v.dark>oldPeer.dark+5)
  const persistence=await wait(()=>dbTruth(),v=>v.count>initial.count&&v.durableSeq>initial.durableSeq,8000)
  if(repairMode==='qualify-fault'){
   // Observe the real persisted local action, then wait for peer paint to
   // settle while its real WebSocket remains connected. No blocked proxy.
   await delay(1250)
   const [localStable,peerStable]=await Promise.all([stable(p,pt),stable(other,pt)])
   const peerInk=await visible(other,pt)
   assert.notEqual(localStable,oldLocal.hash);assert.equal(peerStable,oldPeer.hash);assert.equal(peerInk.dark,oldPeer.dark,'fault must be live invisibility, not simply slow/partial paint')
   assert.equal(socketPairs.A.size,1,'A actual socket open');assert.equal(socketPairs.B.size,1,'B actual socket open')
   assert.deepEqual({a:wa.sockets,b:wb.sockets,aClosed:wa.closed,bClosed:wb.closed,aUpgrades:peerStats.A.upgrades,bUpgrades:peerStats.B.upgrades},beforeSockets,'source fault must be observed on the existing sockets, not a proxy disconnect/reconnect')
   assert.equal(peerStats.A.blocked+peerStats.B.blocked,0)
   stages.push({writer:p===pa?'A':'B',localPixelChanged:true,peerPixelChanged:false,stableLocalChanged:true,stablePeerChanged:false,localDarkPixels:[oldLocal.dark,afterLocal.dark],peerDarkPixels:[oldPeer.dark,peerInk.dark],durableCommandsBefore:initial.count,durableCommandsAfter:persistence.count,durableSeqBefore:initial.durableSeq,durableSeqAfter:persistence.durableSeq,peerObservedFrames:otherWire.frames.length-peerFrameStart,peerPushCommandFrames:otherWire.frames.slice(peerFrameStart).filter(f=>f.direction==='received'&&f.kind==='push-cmd').length})
   continue
  }
  assert.ok(afterPeer)
  const [localStable,peerStable]=await Promise.all([stable(p,pt),stable(other,pt)])
  assert.notEqual(localStable,oldLocal.hash);assert.notEqual(peerStable,oldPeer.hash)
  stages.push({writer:p===pa?'A':'B',localPixelChanged:afterLocal.hash!==oldLocal.hash,peerPixelChanged:afterPeer.hash!==oldPeer.hash,stableLocalChanged:true,stablePeerChanged:true,localDarkPixels:[oldLocal.dark,afterLocal.dark],peerDarkPixels:[oldPeer.dark,afterPeer.dark],durableCommandsBefore:initial.count,durableCommandsAfter:persistence.count,durableSeqBefore:initial.durableSeq,durableSeqAfter:persistence.durableSeq})
 }
 let faultEvidence:any=null
 if(faultMode){
  // Isolate the actual peer B WebSocket only; HTTP and peer A remain
  // available to the real Go backend. No synthetic business messages inserted.
  assert.equal(socketPairs.A.size,1);assert.equal(socketPairs.B.size,1)
  const pt=corridor[2],beforeFault=dbTruth()
  await Promise.all([stable(pa,pt),stable(pb,pt)])
  const [oldA,oldB]=await Promise.all([visible(pa,pt),visible(pb,pt)]);blankB.push(oldB.dark)
  const oldClosed={a:wa.closed,b:wb.closed},oldUpgrades={a:peerStats.A.upgrades,b:peerStats.B.upgrades}
  blockB=true
  const cut=[...socketPairs.B];assert.equal(cut.length,1)
  for(const pair of cut){pair.front.destroy();pair.back.destroy()}
  await wait(()=>socketPairs.B.size===0&&wb.closed>oldClosed.b,Boolean,4000)
  assert.equal(socketPairs.A.size,1);assert.equal(wa.closed,oldClosed.a)
  const beforeBlockedFrames=wb.frames.length
  await stroke(pa,pt)
  const [aInk,durableDuring]=await Promise.all([
   wait(()=>visible(pa,pt),v=>v.dark>oldA.dark+5,8000),
   wait(()=>dbTruth(),v=>v.durableSeq>beforeFault.durableSeq&&v.count>beforeFault.count,8000)
  ])
  assert.equal(socketPairs.B.size,0);assert.equal(socketPairs.A.size,1)
  // Keep this disposable outage long enough to witness one actual automatic
  // handshake retry rejected, if the application's backoff allows it.
  // Timeout records absence of that observation rather than inventing a retry.
  let rejectedObserved=false
  try{await wait(()=>peerStats.B.blocked>0,Boolean,5000);rejectedObserved=true}catch{}
  assert.equal(socketPairs.B.size,0);assert.equal(socketPairs.A.size,1)
  const bCanvasReachable=await canHit(pb,pt)
  const inkBlocked=bCanvasReachable?await visible(pb,pt):null
  const blocked={cutSockets:cut.length,peerAStayedConnected:wa.closed===oldClosed.a,peerBClosed:wb.closed>oldClosed.b,peerBFrameDelta:wb.frames.length-beforeBlockedFrames,peerBRejectedRetries:peerStats.B.blocked,rejectedObserved,bCanvasReachable,bVisibleInk:inkBlocked?inkBlocked.dark>oldB.dark+5:null,localInk:[oldA.dark,aInk.dark],dbBefore:beforeFault.count,dbAfter:durableDuring.count}
  const beforeReconnect={frames:wb.frames.length,sockets:wb.sockets,db:dbTruth().count}
  blockB=false
  let reconnected=false,peerCatchup:any=null,backStroke:any=null
  try{
   await wait(()=>peerStats.B.upgrades>oldUpgrades.b&&socketPairs.B.size>0&&wb.sockets>beforeReconnect.sockets&&wb.frames.length>beforeReconnect.frames,Boolean,12000)
   reconnected=true
  }catch{/* A real application recovery gap is recorded, not converted to success. */}
  if(reconnected){
   try{await wait(()=>canHit(pb,pt),Boolean,5000);const v=await wait(()=>visible(pb,pt),v=>v.dark>oldB.dark+5,8000);peerCatchup={inkPresent:true,dark:v.dark}}
   catch{peerCatchup={inkPresent:false,dark:null}}
  }
  const afterReconnect=dbTruth()
  if(reconnected&&peerCatchup?.inkPresent){
   const fourth=corridor[3]
   await Promise.all([stable(pa,fourth),stable(pb,fourth)])
   const [baseA,baseB]=await Promise.all([visible(pa,fourth),visible(pb,fourth)]);blankB.push(baseB.dark)
   try{
    await pb.keyboard.press('Escape');await pb.keyboard.press('p')
    await stroke(pb,fourth)
    const [local,peer,durable]=await Promise.all([
     wait(()=>visible(pb,fourth),v=>v.dark>baseB.dark+5,8000),
     wait(()=>visible(pa,fourth),v=>v.dark>baseA.dark+5,8000),
     wait(()=>dbTruth(),v=>v.count>afterReconnect.count,8000)
    ])
    backStroke={localInk:local.dark,peerInk:peer.dark,dbBefore:afterReconnect.count,dbAfter:durable.count,verified:true}
   }catch{backStroke={verified:false,dbBefore:afterReconnect.count,dbAfter:dbTruth().count}}
  }
  faultEvidence={blocked,reconnected,peerCatchup,dbBeforeReconnect:beforeReconnect.db,dbAfterReconnect:afterReconnect.count,backStroke,independentConnectionStats:{a:{...peerStats.A},b:{...peerStats.B}},actualSocketCloses:{a:wa.closed,b:wb.closed},actualOpenAttempts:{a:wa.sockets,b:wb.sockets},backendWasReal:true,onlyPeerBWebSocketFault:true}
 }
 const persisted=dbTruth()
 await delay(250)
 const beforeWire={a:wa.frames.length,b:wb.frames.length}
 const [aseal,bseal]=await Promise.all([a.asyncCmd(['stop',ar],[0,5]),b.asyncCmd(['stop',br],[0,5])])
 let workerEvidence:any=null
 if(c&&workerRun){const stopped=await c.asyncCmd(['stop',workerRun],[0,5]),w=await c.asyncCmd(['worker-http',workerRun],[0,5]);await Promise.all(workerResponses);const pageRows=(await c.asyncCmd(['query',workerRun,'requests | where path == '+JSON.stringify(workerPath)+' | select seq,path,method,status,outcome,wireStatus'],[0,5])).rows;assert.ok(pageRows.some((r:any)=>r.path===workerPath&&r.method==='GET'));assert.ok(served.has(workerPath.slice(1)),'real gateway served selected worker script');assert.ok(workerWitness.A.created>=1&&workerWitness.B.created>=1,'independent actual Worker creation required');const boot=w.worker.bootstrap;if(boot?.state==='terminal-linked'){const row=pageRows.find((r:any)=>r.seq===boot.pageSeq);assert.ok(row&&row.outcome===boot.outcome&&row.status===boot.effectiveStatus);assert.equal(boot.terminalSource,'exact-owned-worker-session');assert.ok(boot.effectiveStatus===null||boot.effectiveStatus===200);assert.equal(w.worker.attachedOne,true)}workerEvidence={selectedPeer:'A only',workerPath,independent:workerWitness,native:{state:stopped.state,status:stopped.status,worker:w.worker,rows:w.rows,pageRows,cleanup:stopped.cleanup},terminalLinked:boot?.state==='terminal-linked',note:'Actual independent worker creation/gateway/app oracle; no inferred effective status, no scope claim for other peer or arbitrary workers.'}}

 const afterWire={a:wa.frames.slice(),b:wb.frames.slice()}
 const count=async(api:ReturnType<typeof attach>,id:string,source:string,filter='')=>(await api.asyncCmd(['query',id,source+(filter?' | '+filter:'')+' | count'],[0,5])).rows[0].count
 const aud=(api:ReturnType<typeof attach>,id:string)=>count(api,id,'network.requests','where path == "/v2/rooms/'+room+'/admission"')
 const [aAdmit,bAdmit,aRows,bRows]=await Promise.all([aud(a,ar),aud(b,br),count(a,ar,'transport.messages'),count(b,br,'transport.messages')])
 if(faultMode){assert.ok(aAdmit>=1&&bAdmit>=1);assert.ok(persisted.guests>=2)}else{assert.equal(aAdmit,1);assert.equal(bAdmit,1);assert.equal(persisted.guests,2)}
 const meta=async(api:ReturnType<typeof attach>,id:string)=>{
  let pg=await api.asyncCmd(['query',id,'transport.messages | select seq,channel,direction,format,bytes'],[0,5]);const all=[...pg.rows]
  while(pg.cursor!==null){pg=await api.asyncCmd(['inspect',pg.ref,String(pg.cursor)],[0,5]);all.push(...pg.rows)}return all
 }
 const [actualA,actualB]=await Promise.all([meta(a,ar),meta(b,br)])
 const equal=(native:any[],independent:Frame[],minimum:number)=>{const same=native.every((r,i)=>independent[i]&&r.direction===independent[i].direction&&r.format===independent[i].format&&r.bytes===independent[i].bytes);return same&&native.length>=minimum&&native.length<=independent.length}
 const allow=process.env.TRACEGLINT_AEVIA_ALLOW_QUERY==='1'
 const parity={a:equal(actualA,afterWire.a,beforeWire.a),b:equal(actualB,afterWire.b,beforeWire.b),beforeWire,afterWire:{a:afterWire.a.length,b:afterWire.b.length}}
 const [sx,sy]=await Promise.all([a.asyncCmd(['export',ar],[0,5]),b.asyncCmd(['export',br],[0,5])])
 const pending=async(api:ReturnType<typeof attach>,id:string)=>(await api.asyncCmd(['query',id,'network.requests | where outcome == "pending" | select path,method,status'],[0,5])).rows
 const pendingRequests={a:await pending(a,ar),b:await pending(b,br)}
 assert.equal(pendingRequests.a.length,aseal.coverage.pending);assert.equal(pendingRequests.b.length,bseal.coverage.pending)
 for(const s of [sx,sy])assert.equal(parseSealedSummary(JSON.stringify(s)).scope.queryMetadataAllowed,allow)
 if(allow){
  assert.ok(aRows>0&&bRows>0);assert.equal(aseal.coverage.transport.urlScopeExcludedChannels,0);assert.equal(bseal.coverage.transport.urlScopeExcludedChannels,0)
  if(!faultMode){
   assert.equal(aseal.coverage.transport.gaps,0);assert.equal(bseal.coverage.transport.gaps,0);assert.equal(aseal.coverage.sourceDrops.transport,0);assert.equal(bseal.coverage.sourceDrops.transport,0)
   assert.deepEqual([parity.a,parity.b],[true,true],'native selected metadata must match independent per-page actual frame sequences')
  }else if(faultEvidence){
   faultEvidence.nativeChannels={a:[...new Set(actualA.map(r=>r.channel))],b:[...new Set(actualB.map(r=>r.channel))]}
   faultEvidence.exactIndependentFrameMetadata={a:parity.a,b:parity.b}
   const channelParity=(native:any[],independent:Frame[])=>native.every((r,i)=>independent[i]?.socketOrdinal===r.channel)
   faultEvidence.independentConnectionOrdinalParity={a:channelParity(actualA,afterWire.a),b:channelParity(actualB,afterWire.b)}
   faultEvidence.nativeCaptureCoverage={a:aseal.coverage.transport,b:bseal.coverage.transport}
   // Explicit same-run separate channel inquiries demonstrate what is known
   // without asserting business operation semantics across reconnect.
   const scoped=async(api:ReturnType<typeof attach>,id:string,rows:any[])=>{
    const count=await api.asyncCmd(['query',id,'transport.messages | count'],[0,5])
    const channels=[...new Set(rows.map(r=>Number(r.channel)))]
    const perChannel=[]
    for(const ch of channels){const q=await api.asyncCmd(['query',id,'transport.messages | where channel == '+ch+' | count'],[0,5]);perChannel.push({channel:ch,count:q.rows[0].count,sourceStatus:q.sourceStatus,sourceComplete:q.sourceComplete})}
    return {runStatus:count.runStatus,sourceStatus:count.sourceStatus,sourceComplete:count.sourceComplete,completenessBasis:count.completenessBasis,perChannel}
   }
   faultEvidence.scopedTransportProof={a:await scoped(a,ar,actualA),b:await scoped(b,br,actualB)}
   if(process.env.TRACEGLINT_AEVIA_CHANNELS==='1'){
    const rejected=faultEvidence.blocked.peerBRejectedRetries as number
    assert.ok(rejected>=1,'fixture requires an actual rejected reconnect')
    const lifecycle=async(api:ReturnType<typeof attach>,id:string,rows:any[],statuses:number[])=>{
     const q=await api.asyncCmd(['query',id,'transport.channels'],[0,5])
     assert.equal(q.sourceComplete,true);assert.equal(q.rows.length,statuses.length)
     for(const [i,r] of q.rows.entries()){
      assert.equal(r.channel,i+1)
      assert.equal(r.retainedMessages,rows.filter(x=>x.channel===r.channel).length)
      if(r.handshakeStatus!==null)assert.equal(r.handshakeStatus,statuses[i])
      if(r.handshakeAtMs!==null)assert.ok(r.handshakeAtMs>=r.atMs)
      if(r.closedAtMs!==null)assert.ok(r.closedAtMs>=r.atMs)
     }
     assert.equal(q.rows[0].handshakeStatus,101)
     assert.equal(q.rows.at(-1).handshakeStatus,101)
     return {rows:q.rows,sourceComplete:q.sourceComplete,runStatus:q.runStatus,completenessBasis:q.completenessBasis,independentUpgradeStatuses:statuses}
    }
    const lcA=await lifecycle(a,ar,actualA,[101]),lcB=await lifecycle(b,br,actualB,[101,...Array(rejected).fill(503),101])
    assert.notEqual(lcB.rows[0].closedAtMs,null);assert.equal(lcA.rows[0].closedAtMs,null);assert.equal(lcB.rows.at(-1).closedAtMs,null)
    assert.ok(lcB.rows.slice(1,-1).every((r:any)=>r.errorCount>0&&r.errorAtMs!==null))
    assert.equal(lcA.rows[0].errorCount,0);assert.equal(lcB.rows.at(-1).errorCount,0)
    faultEvidence.channelLifecycle={a:lcA,b:lcB,failedAttemptErrorObserved:lcB.rows.slice(1,-1).every((r:any)=>r.errorCount>0),failedHTTPStatusObservedByCDP:lcB.rows.slice(1,-1).every((r:any)=>r.handshakeStatus===503)}
   }
  }
 }else{
  assert.equal(aRows,0);assert.equal(bRows,0);assert.ok(aseal.coverage.transport.urlScopeExcludedChannels>0&&bseal.coverage.transport.urlScopeExcludedChannels>0);assert.equal(aseal.status,'partial');assert.equal(bseal.status,'partial')
 }
 // M24: independently witnessed transport metadata remains known only when
 // unfinished main-frame HTTP alone caused the sealed run to be partial.
 // Do not use this assertion to claim any decoded business operation.
 let sourceCompleteness:any=null
 if(process.env.TRACEGLINT_AEVIA_SOURCE_PROOF==='1'){
  assert.equal(allow,true)
  const local=async(api:ReturnType<typeof attach>,id:string,seal:any,n:number,requests:any[])=>{
   assert.equal(seal.status,'partial');assert.equal(seal.state,'done');assert.equal(seal.cleanup,true)
   assert.equal(seal.coverage.pending,1);assert.equal(seal.coverage.gaps,0);assert.equal(seal.coverage.dropped,0);assert.equal(seal.epoch,1);assert.equal(seal.coverage.defaultContextStable,true)
   assert.equal(requests[0].method,'GET');assert.match(requests[0].path,/^\/assets\/canvasWorker-[A-Za-z0-9_-]+\.js$/);assert.equal(requests[0].status,null)
   const t=await api.asyncCmd(['query',id,'transport.messages | count'],5)
   assert.equal(t.runStatus,'partial');assert.equal(t.status,'partial');assert.equal(t.sourceStatus,'ok');assert.equal(t.sourceComplete,true);assert.equal(t.completenessBasis,'isolated-pending-http');assert.equal(t.rows[0].count,n)
   const h=await api.asyncCmd(['query',id,'network.requests | where outcome == "pending" | count'],5)
   assert.equal(h.sourceComplete,false)
   const program=await api.asyncCmd(['glint-program',id,'metadata','let w = transport.messages | count\nlet h = network.requests | where outcome == "pending" | count\nassert transportObserved: w.count >= 1\nassert httpKnown: h.count == 1\nreturn {frames:w.count,pendingObserved:h.count}'],5)
   assert.equal(program.status,'partial');assert.equal(program.runStatus,'partial');assert.equal(program.verdict,'unknown');assert.deepEqual(program.assertions.map((x:any)=>x.verdict),['pass','unknown']);assert.equal(program.metadataSourceBasis['transport.messages'],'isolated-pending-http');assert.equal(program.metadataSourceBasis['network.requests'],'incomplete')
   return {transport:{count:t.rows[0].count,runStatus:t.runStatus,sourceStatus:t.sourceStatus,sourceComplete:t.sourceComplete,completenessBasis:t.completenessBasis},httpSourceComplete:h.sourceComplete,program}
  }
  sourceCompleteness={a:await local(a,ar,aseal,aRows,pendingRequests.a),b:await local(b,br,bseal,bRows,pendingRequests.b)}
 }
 const realFrames={a:frameCounts(wa.frames.slice(startA)),b:frameCounts(wb.frames.slice(startB))}
 if(repairMode==='qualify-fault'){
  const writerFrames=faultWriter==='A'?realFrames.a:realFrames.b
  assert.ok(writerFrames['sent:text']||writerFrames['sent:binary'])
  assert.ok(writerFrames['received:text']||writerFrames['received:binary'])
 }else{
  assert.ok(realFrames.a['sent:text']||realFrames.a['sent:binary']);assert.ok(realFrames.b['sent:text']||realFrames.b['sent:binary'])
  assert.ok(realFrames.a['received:text']||realFrames.a['received:binary']);assert.ok(realFrames.b['received:text']||realFrames.b['received:binary'])
 }
 assert.ok(wa.queries>0&&wb.queries>0&&proxiedWs>=2)
 // Reconnect B from the real backend; compare both previous stroke strips with
 // their stable original blank baselines indirectly via A/B synchronized pixels.
 // This is not needed to infer DB persistence, which was independently read.
 const drawnCorridors=corridor.slice(0,blankB.length)
 const ref=await Promise.all(drawnCorridors.map(pt=>stable(pb,pt)));await pb.reload({waitUntil:'domcontentloaded'});await pb.waitForURL(u=>u.pathname==='/room',{timeout:10000});await canvas(pb).waitFor({state:'visible',timeout:10000})
 const reloadedInk=await Promise.all(drawnCorridors.map(async(pt,i)=>{try{const v=await wait(()=>visible(pb,pt),v=>v.dark>blankB[i]+5,8000);await stable(pb,pt);const stableInk=await visible(pb,pt);return {blankDark:blankB[i],reloadedDark:stableInk.dark,inkPresent:stableInk.dark>blankB[i]+5,exactHashMatch:stableInk.hash===ref[i]}}catch{return {blankDark:blankB[i],reloadedDark:null,inkPresent:false,exactHashMatch:false}}}))
 const readBack=reloadedInk.map(x=>x.exactHashMatch)
 let sourceRepairQualification:any=null
 if(repairMode){
  assert.ok(reloadedInk.every(x=>x.inkPresent),'real peer B reload must recover persisted strokes')
  await pa.reload({waitUntil:'domcontentloaded'});await pa.waitForURL(u=>u.pathname==='/room',{timeout:10000});await canvas(pa).waitFor({state:'visible',timeout:10000})
  const aReload=await Promise.all(drawnCorridors.map((pt,i)=>wait(()=>visible(pa,pt),v=>v.dark>blankA[i]+5,8000)))
  const aReloadInk=aReload.map((v,i)=>({blankDark:blankA[i],reloadedDark:v.dark,inkPresent:v.dark>blankA[i]+5}))
  const afterReload=dbTruth();assert.equal(afterReload.count,persisted.count);assert.equal(afterReload.durableSeq,persisted.durableSeq);assert.deepEqual(afterReload.cmds,persisted.cmds)
  assert.equal(peerStats.A.blocked+peerStats.B.blocked,0)
  assert.ok(stages.every(v=>v.localPixelChanged&&v.durableCommandsAfter>v.durableCommandsBefore&&v.durableSeqAfter>v.durableSeqBefore))
  if(repairMode==='qualify-fault'){assert.ok(stages.every(v=>!v.peerPixelChanged&&v.peerPushCommandFrames===0))}
  else assert.ok(stages.every(v=>v.peerPixelChanged))
  sourceRepairQualification={mode:repairMode,writer:repairMode==="qualify-fault"?faultWriter:"both",variant:variant?.receipt,live:stages,reload:{a:aReloadInk,b:reloadedInk,durableUnchanged:true},gatewayNoBlockedConnections:true,actualFaultIsSourceNotProxy:true,allPersistedVisibleAfterReload:true}
 }
 const committedHashes=new Set(persisted.cmds.map(c=>c.hash)),matchingWire=(s:typeof wa)=>s.frames.filter(f=>f.cmdHash&&committedHashes.has(f.cmdHash)).length
 const receipt={...mark(),nativeSHA256:nativeHash,backend:{head,sourceArchiveSHA256:sourceHash,binarySHA256:backendHash,offlineBuild:true,sourceVariant:variant?.receipt??null,bytes:readFileSync(backendExe).length,goReal:true,goVersion:provenance.goVersion,freshDB:true,signedTestCatalog:catalog,apgPackageHashes:apgHashes,trustPolicy:'require-signed (fixture-only public key)',initial:before,after:persisted,outputBytes:backendOutputBytes},frontend:{artifactManifest:manifest,served:[...served],provenance:'Bytes snapshotted from existing ignored dist; not claimed to match committed backend source',userCheckoutStatusUnchanged:sha(git(['status','--short','--untracked-files=no']))===statusHash,realDualUI:stages,reloadStripHashMatches:readBack,reloadInk:reloadedInk,faultEvidence,sourceRepairQualification},network:{sameOriginTransparentRealGoProxy:true,proxiedHttp,proxiedWs,servedHttpStatuses,unauthorized,deniedExternal,independentFrames:{a:frameCounts(wa.frames),b:frameCounts(wb.frames),duringStrokes:realFrames,socketQueryPresent:true,backendCommandIdMatches:{a:matchingWire(wa),b:matchingWire(wb)}},traceglint:{separateExactTargetDaemons:true,admission:{a:aAdmit,b:bAdmit},aRows,bRows,aSeal:aseal,bSeal:bseal,pendingRequests,parity,queryMetadataOptIn:allow,sourceCompleteness,workerEvidence,noBinaryAppDecoderClaim:true}}}
 const file='output/m23-aevia-real-'+Date.now()+'.json';writeFileSync(file,JSON.stringify(receipt,null,2)+'\n',{flag:'wx'});console.log(file,JSON.stringify({stages,readBack,reloadedInk,faultEvidence,sourceRepairQualification,passivePending:pendingRequests,parity,realFrames,admissions:[aAdmit,bAdmit],streams:[aRows,bRows],sourceCompleteness,workerEvidence,transport:[aseal.coverage.transport,bseal.coverage.transport],guestCount:persisted.guests,dbCount:persisted.count}))
 }
}catch(error){
 // Only synthetic fixture views, no storage/session values and no raw network payload.
 if(attemptPages.length){
  const suffix=Date.now(),views=[]
  for(const [i,p]of attemptPages.entries())if(!p.isClosed())try{
   const v=await p.evaluate(()=>({bodyText:(document.body.innerText??'').slice(0,600),canvas:Array.from(document.querySelectorAll('canvas')).map(e=>({cls:e.className,cursor:getComputedStyle(e).cursor,pointer:getComputedStyle(e).pointerEvents})),buttons:Array.from(document.querySelectorAll('button')).filter(e=>e.getBoundingClientRect().width>0&&e.getBoundingClientRect().height>0).slice(0,70).map(e=>({title:e.title,label:e.getAttribute('aria-label'),text:(e.innerText??'').slice(0,80)}))}))
   views.push(v);await p.screenshot({path:'output/m23-aevia-attempt-'+suffix+'-'+i+'.png',timeout:5000})
  }catch{}
  const path='output/m23-aevia-attempt-'+suffix+'.json';writeFileSync(path,JSON.stringify({utc:new Date().toISOString(),views,backend:existsSync(db)?dbTruth():null,error:error instanceof Error?error.name:'error'},null,2)+'\n',{flag:'wx'});console.log('synthetic failure diagnostic',path)
 }
 throw error
}finally{
 try{if(c)await c.asyncCmd(['detach'],[0,5])}finally{try{if(a)await a.asyncCmd(['detach'])}finally{try{if(b)await b.asyncCmd(['detach'])}finally{
  try{for(const c of contexts)await c.close().catch(()=>{});if(lab)await lab.close()}
  finally{
   try{if(proxyUp){for(const s of openSockets)s.destroy();await new Promise<void>(r=>proxy.close(()=>r()))}}
   finally{
    if(backend&&backend.exitCode===null&&backend.signalCode===null){const done=once(backend,'exit');backend.kill();await Promise.race([done,delay(5000,undefined,{ref:false})]);assert.ok(backend.exitCode!==null||backend.signalCode!==null,'owned backend did not exit; preserve scratch')}
    const runRoot=realpathSync.native(runDir);assert.equal(dirname(runRoot),scratch);assert.match(basename(runRoot),/^real-run-[A-Za-z0-9]{6}$/)
    const verify=(p:string)=>{const s=lstatSync(p),resolved=realpathSync.native(p);assert.ok(!s.isSymbolicLink()&&(resolved===runRoot||resolved.startsWith(runRoot+sep)));if(s.isDirectory())for(const n of readdirSync(p))verify(join(p,n))}
    verify(runDir);rmSync(runDir,{recursive:true,force:false,maxRetries:4,retryDelay:150})
   }
  }
 }}}
}
