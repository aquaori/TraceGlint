// Actual isolated Aevia UI action driver, private child of the blind host.
// The public broker admits fixed operations; no arbitrary JS/HTTP/WS/source.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {createServer,type IncomingMessage} from 'node:http'
import type {AddressInfo} from 'node:net'
import {existsSync,lstatSync,realpathSync,unlinkSync,writeFileSync} from 'node:fs'
import {basename,dirname,join} from 'node:path'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'
import type {Page} from 'playwright-core'
type Peer='A'|'B'
type Point={x:number,y:number}
type Pixel={hash:string,dark:number}
type Config={
 variantRoot:string,admin:string,scratch:string,port:number,targets:Record<Peer,string>,pages:Record<Peer,Page>,
 prepare:()=>Promise<Point[]>,stroke:(p:Page,pt:Point)=>Promise<void>,
 visible:(p:Page,pt:Point)=>Promise<Pixel>,stable:(p:Page,pt:Point)=>Promise<string>,
 reload:(p:Page)=>Promise<void>,connections:()=>unknown,privateTruth:()=>unknown
}
const peerOf=(v:unknown):Peer=>{assert.ok(v==='A'||v==='B','select A or B');return v}
const json=(v:unknown)=>JSON.stringify(v)
function readBody(q:IncomingMessage){
 return new Promise<any>((resolve,reject)=>{const parts:Buffer[]=[];let n=0;q.on('data',b=>{n+=b.length;if(n>2048){q.destroy();reject(Error('request too large'))}else parts.push(b)});q.on('end',()=>{try{resolve(JSON.parse(Buffer.concat(parts).toString('utf8')))}catch{reject(Error('invalid JSON'))}});q.on('error',reject)})
}
export async function serveAeviaRepairDriver(c:Config){
 const out=realpathSync.native('output')
 assert.equal(realpathSync.native(c.admin),c.admin);assert.equal(dirname(c.admin),c.variantRoot);assert.match(basename(c.admin),/^host-\d{13}-[a-f0-9]{8}$/)
 assert.equal(realpathSync.native(c.scratch),c.scratch);assert.equal(dirname(c.scratch),out);assert.match(basename(c.scratch),/^aevia-repair-scratch-\d{13}-[a-f0-9]{8}$/)
 assert.ok(!lstatSync(c.admin).isSymbolicLink()&&!lstatSync(c.scratch).isSymbolicLink())
 const key=randomUUID()+randomUUID(),logs:any[]=[],used=new Set<number>()
 let joined=false,corridors:Point[]=[],busy=false,closing=false,calls=0,shots=0,reloads=0
 const getTargets=()=>({status:'ok',chromePort:c.port,targets:c.targets,origin:'http://127.0.0.1:4646',joined,availableSlots:joined?corridors.map((_,i)=>i).filter(x=>!used.has(x)):[]})
 const region=async(i:number)=>({slot:i,A:await c.visible(c.pages.A,corridors[i]),B:await c.visible(c.pages.B,corridors[i])})
 const state=async()=>({status:'ok',joined,connections:c.connections(),regions:joined?await Promise.all(corridors.map((_,i)=>region(i))):[],availableSlots:joined?corridors.map((_,i)=>i).filter(x=>!used.has(x)):[]})
 const act=async(d:any)=>{
  assert.ok(d&&typeof d==='object'&&!Array.isArray(d))
  if(d.op==='targets')return getTargets()
  if(d.op==='join'){
   assert.equal(joined,false,'each fixture joins once')
   corridors=await c.prepare();assert.ok(corridors.length>=2&&corridors.length<=4);joined=true;return state()
  }
  if(d.op==='state')return state()
  assert.ok(joined,'join first')
  if(d.op==='draw'){
   const peer=peerOf(d.peer),i=d.slot
   assert.ok(Number.isInteger(i)&&i>=0&&i<corridors.length&&!used.has(i),'choose a fresh slot')
   const pt=corridors[i],before=await region(i)
   await Promise.all([c.stable(c.pages.A,pt),c.stable(c.pages.B,pt)])
   used.add(i);await c.stroke(c.pages[peer],pt)
   await delay(950)
   await Promise.all([c.stable(c.pages.A,pt),c.stable(c.pages.B,pt)])
   const after=await region(i)
   return {status:'ok',writer:peer,slot:i,before,after,localInk:after[peer].dark>before[peer].dark+5,peerInk:after[peer==='A'?'B':'A'].dark>before[peer==='A'?'B':'A'].dark+5,connections:c.connections(),availableSlots:corridors.map((_,n)=>n).filter(n=>!used.has(n))}
  }
  if(d.op==='reload'){
   const peer=peerOf(d.peer);assert.ok(++reloads<=4,'reload budget reached')
   await c.reload(c.pages[peer]);await delay(350);return state()
  }
  if(d.op==='snapshot'){
   const peer=peerOf(d.peer);assert.ok(++shots<=4,'snapshot budget reached')
   const name=basename(c.admin)+'-screenshot-'+shots+'-'+peer+'.png',path=join(c.scratch,name);assert.equal(dirname(path),c.scratch);assert.ok(!existsSync(path))
   await c.pages[peer].screenshot({path,animations:'disabled',caret:'hide',timeout:6000})
   return {status:'ok',file:name,peer}
  }
  throw Error('allowed actions: targets, join, state, draw, reload, snapshot')
 }
 const srv=createServer((q,r)=>{
  if(q.method!=='POST'||q.url!=='/cmd'||q.headers['x-repair-key']!==key||closing||busy||calls>=48){r.writeHead(403).end('{"status":"denied"}');return}
  busy=true;calls++;const started=performance.now()
  void readBody(q).then(async input=>{
   try{
    const value=await act(input);logs.push({call:calls,utc:new Date().toISOString(),input,value,ms:Math.round(performance.now()-started),privateTruth:joined?c.privateTruth():null})
    r.writeHead(200,{'Content-Type':'application/json'}).end(json(value))
   }catch(e){
    const message=String((e as Error)?.message??'operation failed').replaceAll(c.admin,'[host]').replaceAll(c.variantRoot,'[variant]').slice(0,200)
    logs.push({call:calls,utc:new Date().toISOString(),input,error:message,ms:Math.round(performance.now()-started)})
    r.writeHead(409,{'Content-Type':'application/json'}).end(json({status:'error',message}))
   }
  }).catch(()=>r.writeHead(400).end('{"status":"error","message":"bad request"}')).finally(()=>{busy=false})
 })
 let active=false
 try{
  srv.listen(0,'127.0.0.1');await once(srv,'listening');active=true
  writeFileSync(join(c.admin,'ready.json'),json({schema:'traceglint.aevia-repair-child.v1',url:'http://127.0.0.1:'+(srv.address() as AddressInfo).port,key,chromePort:c.port,targets:c.targets,ready:true}),{flag:'wx'})
  const deadline=Date.now()+16*60*1000
  while(Date.now()<deadline&&!existsSync(join(c.admin,'stop-request.json')))await delay(250)
  closing=true;const until=Date.now()+25000
  while(busy&&Date.now()<until)await delay(50)
  assert.equal(busy,false,'driver still busy during stop')
 }finally{
  closing=true;if(active)await new Promise<void>(r=>{srv.close(()=>r());srv.closeAllConnections()})
  writeFileSync(join(c.admin,'driver-log.json'),JSON.stringify({utc:new Date().toISOString(),calls,joined,actions:logs,finalTruth:joined?c.privateTruth():null},null,2),{flag:'wx'})
  const r=join(c.admin,'ready.json');if(existsSync(r)&&dirname(realpathSync.native(r))===c.admin)unlinkSync(r)
 }
}
