// Independent CDP counterexample: pause breakpoints are session-local. Do not use
// this to exercise or take over a live user's debugger. Both sessions are ours.
import assert from 'node:assert/strict'
import {writeFileSync,unlinkSync} from 'node:fs'
import {debugFixture} from './m3-fixture.ts'
import {oracle} from './m3-oracle.ts'
import {target} from './browser.ts'
const f=await debugFixture(),report:any[]=[]
try{
 const bs=await f.lab.browser.newBrowserCDPSession(),id=(await target(f.lab.page)).targetId,a=await oracle(bs,id),b=await oracle(bs,id)
 try{
  await a.send('Debugger.enable');await b.send('Debugger.enable')
  const args={url:f.lab.origin+'/bundle.js',lineNumber:1,columnNumber:0}
  const pa=await a.send('Debugger.setBreakpointByUrl',args),pb=await b.send('Debugger.setBreakpointByUrl',args)
  await a.send('Debugger.removeBreakpoint',{breakpointId:pa.breakpointId});await b.send('Debugger.removeBreakpoint',{breakpointId:pb.breakpointId})
  for(const byUrl of [false,true]){
   const av=await a.send('Debugger.setBreakpoint',{location:pa.locations[0]})
   const bv=byUrl?await b.send('Debugger.setBreakpointByUrl',args):await b.send('Debugger.setBreakpoint',{location:pb.locations[0]})
   const ea=a.event('Debugger.paused'),eb=b.event('Debugger.paused'),pending=a.run('window.runSample(7)');pending.catch(()=>{})
   const [x,y]=await Promise.all([ea,eb])
   assert.deepEqual(x.hitBreakpoints,[av.breakpointId]);assert.deepEqual(y.hitBreakpoints,[bv.breakpointId]);assert.equal(x.reason,'other');assert.equal(y.reason,'other')
   assert.equal(av.breakpointId===bv.breakpointId,!byUrl)
   assert.equal(x.callFrames[0].location.lineNumber,y.callFrames[0].location.lineNumber)
   assert.equal(x.callFrames[0].location.columnNumber,y.callFrames[0].location.columnNumber)
   await a.send('Debugger.removeBreakpoint',{breakpointId:av.breakpointId});await b.send('Debugger.removeBreakpoint',{breakpointId:bv.breakpointId})
   await b.send('Debugger.resume');assert.equal(await pending,5)
   report.push({secondBreakpoint:byUrl?'by-url':'script-location',singleObservedIdPerSession:true,identicalId:!byUrl,otherIdVisible:!byUrl?'indistinguishable':false,independentBothOwned:true,reportedReason:'other'})
  }
 }finally{await a.close();await b.close();await bs.detach()}
 const path='output/m14-debug-ownership-'+Date.now()+'.json';writeFileSync(path,JSON.stringify({utc:new Date().toISOString(),chrome:f.lab.browser.version(),report,limitation:'An exact sole breakpoint ID in one session cannot certify exclusivity from a co-located breakpoint in another session. This test did not run TraceGlint or resume someone else’s browser.'},null,2)+'\n',{flag:'wx'});console.log(path,report)
}finally{await f.lab.close();unlinkSync(f.path);unlinkSync(f.bad)}
