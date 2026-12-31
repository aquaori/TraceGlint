// Runtime-owned, fresh, source-map-pinned fixture only. No production or existing browser state.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync,mkdtempSync,unlinkSync,rmdirSync,realpathSync} from 'node:fs'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {debugFixture} from './m3-fixture.ts'
import {oracle} from './m3-oracle.ts'
import {target} from './browser.ts'
import {attach,bin} from './client.ts'
const f=await debugFixture(),dir=mkdtempSync(join(realpathSync.native('output'),'m6-debug-shape-')),schema=join(dir,'shape.json')
const spec={fields:{status:{text:20},revision:'number',done:'boolean',comment:'null',jobs:{items:{fields:{kind:{text:20},finished:'boolean'}},maxItems:2}}}
writeFileSync(schema,JSON.stringify(spec),{flag:'wx'})
const checks:any[]=[]
try{const a=attach(f.lab.port),observer=await f.lab.browser.newBrowserCDPSession()
 try{const borrowed=(await target(f.lab.page)).targetId;await a.asyncCmd(['bind',borrowed]);const before=f.ready(),lease=await a.asyncCmd(['sandbox-open',f.lab.origin+'/','100']);await f.waitNew(before);const owned=await oracle(observer,lease.target)
  const arm=(name='maybe',manifest=f.path,id=lease.lease,code=0)=>a.asyncCmd(['debug-project',id,manifest,'src/state.ts','2','1',name,'7',schema],code)
  try{assert.equal((await arm('maybe',f.bad,lease.lease,4)).error.code,'MAP_MISMATCH');assert.equal((await arm('maybe',f.path,borrowed,3)).error.code,'CONTROL_BUSY');assert.equal((await arm('accessToken',f.path,lease.lease,2)).error.code,'INVALID_INPUT')
   await owned.run('globalThis.reads=0;globalThis.traps=0')
   for(const kind of ['known','omitted','too-many','null']){
    const value=kind==='known'?'({status:"queued",revision:7,done:false,comment:null,jobs:[{kind:"tile",finished:true}],unselected:"NEVER_PRINT"})':kind==='omitted'?'({get status(){globalThis.reads++;return "NEVER_PRINT"},revision:8,done:false,jobs:new Proxy([],{getOwnPropertyDescriptor(){globalThis.traps++;throw Error("not data")}})})':kind==='too-many'?'({status:"qa@example.test",revision:9,done:true,comment:null,jobs:[{kind:"one",finished:true},{kind:"two",finished:true},{get kind(){globalThis.reads++;return "NEVER_PRINT"}}]})':'null'
    const start=await arm();assert.equal(start.phase,'armed');const expectedOutput=kind==='null'?3:5;assert.equal(await owned.run('window.runSample('+value+')'),expectedOutput);let result:any
    for(let n=0;n<35;n++){result=await a.asyncCmd(['sandbox',lease.lease,'debug-status'],[0,5]);if(result.phase==='sampled')break;await delay(20)}
    assert.equal(result.phase,'sampled');assert.equal(result.breakpointRemoved,true);assert.equal(result.resumed,true);assert.equal(result.liveFrameExported,false);assert.equal(await owned.run('document.querySelector("output").textContent'),String(expectedOutput));assert.deepEqual(await owned.run('[globalThis.reads,globalThis.traps]'),[0,0]);assert.doesNotMatch(JSON.stringify(result),/NEVER_PRINT|qa@example.test|objectId/)
    const p=result.sample.projection;assert.equal(result.sample.kind,'projected');assert.ok(result.sample.descriptorReads>0&&result.sample.descriptorReads<=24)
    if(kind==='known'){assert.equal(result.status,'ok',JSON.stringify(p));assert.equal(p.complete,true);assert.deepEqual(p.value,{status:'queued',revision:7,done:false,comment:null,jobs:[{kind:'tile',finished:true}]})}
    else if(kind==='omitted'){assert.equal(result.status,'partial');assert.deepEqual(p.value,{status:null,revision:8,done:false,comment:null,jobs:null});assert.deepEqual(p.issues.map((x:any)=>[x.path,x.reason]).sort(),[['$.comment','unavailable'],['$.jobs','unsupported-value'],['$.status','unavailable']].sort())}
    else if(kind==='too-many'){assert.equal(result.status,'partial');assert.equal(p.value.status,null);assert.equal(p.value.jobs.length,2);assert.deepEqual(p.issues.map((x:any)=>x.reason).sort(),['redacted','item-limit'].sort())}
    else{assert.equal(result.status,'partial');assert.equal(p.value,null);assert.equal(p.issues[0].reason,'type-mismatch')}
    checks.push({kind,projection:p,resumed:result.resumed,reads:result.sample.descriptorReads,postcondition:expectedOutput})
   }
   assert.equal(await f.lab.page.locator('output').textContent(),'ready');const file='output/m6-debug-values-'+Date.now()+'.json';writeFileSync(file,JSON.stringify({utc:new Date().toISOString(),binarySHA256:createHash('sha256').update(readFileSync(bin)).digest('hex'),getterCalls:0,proxyTraps:0,borrowedAndStaleRefused:true,noHandlesReturned:true,checks},null,2)+'\n',{flag:'wx'});console.log(file,JSON.stringify(checks))
  }finally{await owned.close();await a.asyncCmd(['sandbox',lease.lease,'close'])}
 }finally{await observer.detach();await a.asyncCmd(['detach'])}
}finally{await f.lab.close();unlinkSync(schema);rmdirSync(dir);unlinkSync(f.path);unlinkSync(f.bad)}
