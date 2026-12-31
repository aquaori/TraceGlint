import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {setTimeout as delay} from 'node:timers/promises'
import {debugFixture} from './m3-fixture.ts'
import {oracle} from './m3-oracle.ts'
import {target} from './browser.ts'
import {attach,bin} from './client.ts'
const f=await debugFixture()
try{
 const a=attach(f.lab.port),observer=await f.lab.browser.newBrowserCDPSession()
 try{
  const anchor=(await target(f.lab.page)).targetId;await a.asyncCmd(['bind',anchor])
  const before=f.ready(),l=await a.asyncCmd(['sandbox-open',f.lab.origin+'/', '110']);await f.waitNew(before)
  const s=await oracle(observer,l.target)
  const arm=(name='maybe',secs='8',code=0,token=l.lease,path=f.path)=>a.asyncCmd(['debug-arm',token,path,'src/state.ts','2','1',name,secs],code)
  const status=(code=0)=>a.asyncCmd(['sandbox',l.lease,'debug-status'],code)
  const test=async(arg:string,expected:any,output:number,name='maybe')=>{
   assert.equal((await arm(name)).phase,'armed')
   assert.equal(await s.run('window.runSample('+arg+')'),output)
   assert.equal(await s.run('document.querySelector("output").textContent'),String(output))
   let v=await status();for(let i=0;v.phase==='armed'&&i<20;i++){await delay(20);v=await status()}
   assert.equal(v.phase,'sampled');assert.deepEqual(v.sample,expected);assert.equal(v.resumed,true);assert.equal(v.breakpointRemoved,true);assert.equal(v.liveFrameExported,false);return v
  }
  const first=await test('null',{kind:'null'},3)
  await test('2',{kind:'number',value:2},5)
  await test('"non-exported-string"',{kind:'unavailable'},5)
  await s.run('window.onlyGlobalA=78')
  await test('3',{kind:'unavailable'},5,'onlyGlobalA')
  assert.equal((await arm('maybe','8',4,l.lease,f.bad)).error.code,'MAP_MISMATCH')
  assert.equal((await arm('maybe','8',3,anchor)).error.code,'CONTROL_BUSY')
  assert.equal((await arm('maybe.x','8',2)).error.code,'INVALID_INPUT')
  assert.equal((await arm()).phase,'armed')
  assert.equal((await arm('maybe','8',3)).error.code,'CONTROL_BUSY')
  assert.equal((await a.asyncCmd(['sandbox',l.lease,'debug-cancel'])).phase,'cancelled')
  assert.equal(await s.run('window.runSample(null)'),3)
  assert.equal((await arm('maybe','2')).phase,'armed');await delay(2200);assert.equal((await status()).phase,'expired')
  await s.send('Debugger.enable');const wait=s.event('Debugger.paused')
  const ongoing=s.run('(()=>{const fixtureValue=47;debugger;return fixtureValue})()');ongoing.catch(()=>{})
  const paused=await wait
  try{
   assert.equal((await arm('maybe','8',3)).error.code,'CONTROL_BUSY')
   const frame=paused.callFrames[0].callFrameId
   assert.equal((await s.send('Debugger.evaluateOnCallFrame',{callFrameId:frame,expression:'fixtureValue',returnByValue:true})).result.value,47)
  }finally{await s.send('Debugger.resume')}
  assert.equal(await ongoing,47);await s.send('Debugger.disable')
  assert.equal(await f.lab.page.locator('output').innerText(),'ready')
  await s.close();await a.asyncCmd(['sandbox',l.lease,'close'])
  const binary=readFileSync(bin),doc={utc:new Date().toISOString(),sha256:createHash('sha256').update(binary).digest('hex'),bytes:binary.length,chrome:f.lab.browser.version(),source:first.source,generated:first.generated,checks:['local null and number inspected; text withheld','same-named global is not a local','fixture business action completed after owned resume','mapping mismatch/borrowed/invalid identifier denied','one probe ceiling, cancellation and timeout','foreign call frame alive after refusal; only its owner resumed','borrowed original unchanged']}
  const path='output/m3-probe-'+Date.now()+'.json';writeFileSync(path,JSON.stringify(doc,null,2)+'\n',{flag:'wx'});console.log(path,JSON.stringify(doc))
 }finally{await observer.detach();await a.asyncCmd(['detach'])}
}finally{await f.lab.close()}
