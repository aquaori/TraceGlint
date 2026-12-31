import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {setTimeout as delay} from 'node:timers/promises'
import {target} from './browser.ts'
import {debugFixture} from './m3-fixture.ts'
import {oracle} from './m3-oracle.ts'
import {attach,bin} from './client.ts'
const f=await debugFixture()
try{
 const a=attach(f.lab.port);let killed=false
 const bs=await f.lab.browser.newBrowserCDPSession()
 try{
  const borrowed=(await target(f.lab.page)).targetId;await a.asyncCmd(['bind',borrowed])
  const before=f.ready(),l=await a.asyncCmd(['sandbox-open',f.lab.origin+'/','90']);await f.waitNew(before)
  const arm=()=>a.asyncCmd(['debug-arm',l.lease,f.path,'src/state.ts','2','1','maybe','15'])
  const foreign=await oracle(bs,l.target)
  await foreign.send('Debugger.enable')
  assert.equal((await arm()).phase,'armed')
  const paused=foreign.event('Debugger.paused'),go=foreign.run('(()=>{const n=23;debugger;return n})()');go.catch(()=>{})
  const frame=(await paused).callFrames[0].callFrameId
  try{
   await delay(150);assert.equal((await a.asyncCmd(['sandbox',l.lease,'debug-status'],3)).error.code,'CONTROL_BUSY')
   assert.equal((await foreign.send('Debugger.evaluateOnCallFrame',{callFrameId:frame,expression:'n',returnByValue:true})).result.value,23)
  }finally{await foreign.send('Debugger.resume')}
  assert.equal(await go,23);await foreign.send('Debugger.disable');await foreign.close()
  assert.equal((await arm()).phase,'armed')
  // Kill only the fresh daemon PID returned by this harness's own attach.
  assert.ok(Number.isInteger(a.pid)&&a.pid>0);process.kill(a.pid,'SIGKILL');killed=true
  let retired=false
  for(let i=0;i<90;i++){const ids=(await bs.send('Target.getTargets')).targetInfos.map(v=>v.targetId);if(!ids.includes(l.target)&&ids.includes(borrowed)){retired=true;break}await delay(25)}
  assert.ok(retired);assert.equal(await f.lab.page.evaluate(()=>(window as any).runSample(null)),3)
  const exe=readFileSync(bin),out={utc:new Date().toISOString(),sha256:createHash('sha256').update(exe).digest('hex'),bytes:exe.length,chrome:f.lab.browser.version(),checks:['short-lived client exited immediately after arming; separate client observed state','second debugger paused during watch; retained its live frame and resumed independently','abrupt death of the harness-owned daemon while armed disposed its entire temporary context','unrelated borrowed page and its business action remained responsive']};const path='output/m3-recovery-'+Date.now()+'.json';writeFileSync(path,JSON.stringify(out,null,2)+'\n',{flag:'wx'});console.log(path)
 }finally{await bs.detach();if(!killed)await a.asyncCmd(['detach'])}
}finally{await f.lab.close()}
