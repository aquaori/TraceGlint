// Small independent trace-format fixtures: automatic selection does not guess
// among equally costly renderer tasks, ambiguous owners or truncated marks.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync,mkdtempSync,realpathSync,unlinkSync,rmdirSync,lstatSync} from 'node:fs'
import {join,dirname} from 'node:path'
import {bin,cli} from './client.ts'
const dir=mkdtempSync(join(realpathSync.native('output'),'m34-focus-')),files:string[]=[],rows:any[]=[]
const meta=(pid:number,tid:number,name:string)=>({pid,tid,ph:'M',name:'thread_name',args:{name}})
const task=(pid:number,tid:number,ts:number,dur:number)=>({pid,tid,ts,dur,ph:'X',name:'RunTask',cat:'devtools.timeline'})
const mark=(pid:number,tid:number,ts:number,name:string)=>({pid,tid,ts,ph:'R',name:'tg.'+name,cat:'blink.user_timing'})
const profile=(pid:number,tid:number,id:string)=>[
 {pid,tid,ts:90,ph:'P',name:'Profile',id,args:{data:{startTime:90}}},
 {pid,tid:tid+100,ts:140,ph:'P',name:'ProfileChunk',id,args:{data:{cpuProfile:{nodes:[{id:1,callFrame:{functionName:'Root'}},{id:2,parent:1,callFrame:{functionName:'Render.test'}},{id:3,parent:1,callFrame:{functionName:'secretToken'}}],samples:[2,2,2,2,3]},timeDeltas:[10,10,10,10,10]}}}
]
const base=[meta(1,10,'CrRendererMain'),meta(2,20,'CrRendererMain'),meta(3,30,'DedicatedWorker thread'),meta(4,40,'CrBrowserMain'),task(1,10,100,10),task(2,20,100,30),task(3,30,100,120),task(4,40,100,140),mark(2,20,100,'work.start'),mark(2,20,130,'work.end'),...profile(2,20,'p1')]
const save=(name:string,events:any[])=>{const p=join(dir,name+'.json');writeFileSync(p,JSON.stringify({traceEvents:events}),{flag:'wx'});files.push(p);return p}
const command=(p:string,args:string[]=[],code=0)=>cli('', ['trace-focus',p,...args],code).result
try{
 const p=save('known',base),selected=command(p),withHotspots=command(p,['--hotspots']),marked=command(p,['--mark','work','--hotspots'])
 assert.equal(selected.selectionState,'selected-observed-window');assert.equal(selected.window.pid,2);assert.equal(selected.window.tid,20)
 assert.equal(selected.window.fromUs,100);assert.equal(selected.window.toUs,130);assert.equal(selected.window.largestClippedRunTaskUs,30)
 assert.equal(selected.profileSelection.profile,'p1');assert.equal(selected.hotspots,null);assert.equal(selected.sourceReads,2)
 assert.equal(withHotspots.sourceReads,4);assert.equal(withHotspots.hotspots.status,'ok');assert.equal(withHotspots.hotspots.weightedIntervalUs,30)
 assert.ok(withHotspots.hotspots.topSelf.some((x:any)=>x.functionName==='Render.test'&&x.selfEstimatedUs===30))
 assert.ok(!JSON.stringify(withHotspots).includes('secretToken'));assert.deepEqual(marked.hotspots,withHotspots.hotspots)
 assert.deepEqual(selected.window,cli('', ['trace-slice',p,'2','20','100','130']).result.window)
 assert.deepEqual(withHotspots.hotspots,cli('', ['trace-cpu',p,'2','20','p1','100','130','--hotspots']).result)
 rows.push({selection:selected,hotspot:withHotspots.hotspots,marked:marked.selectionState})
 for(const [name,events,args,reason]of [
  ['tie',[...base,task(1,10,200,30)],[],'equal-longest-observed-tasks'],
  ['role',[...base,meta(2,20,'Compositor')],[],'conflicting-renderer-role-metadata'],
  ['no-main',[meta(3,30,'DedicatedWorker thread'),task(3,30,100,100)],[],'no-observed-renderer-main-RunTask'],
  ['bad-mark',[...base,mark(2,20,140,'work.end')],['--mark','work'],'missing-or-ambiguous-mark-pair'],
  ['truncated-mark',[...base,...Array.from({length:33},(_,i)=>mark(2,20,150+i,'extra'+i))],['--mark','work'],'mark-list-truncated'],
  ['cross-thread',[...base,mark(1,10,110,'cross.start'),mark(2,20,125,'cross.end')],['--mark','cross'],'mark-pair-not-on-one-known-renderer-main'],
 ]as const){
  const result=command(save(name,[...events]),[...args],5);assert.equal(result.reason,reason);assert.equal(result.window,null);assert.equal(result.hotspots,null);assert.equal(result.sourceReads,1);rows.push({name,result})
 }
 for(const [name,events,reason]of [
  ['ambiguous-profile',[...base,...profile(2,20,'p2')],'multiple-profiles-for-recorded-thread'],
  ['other-profile',[...base.filter(e=>e.ph!=='P'),...profile(2,99,'p1')],'no-profile-for-recorded-thread'],
  ['bad-profile',[...base,...profile(2,20,'invalid id')],'unattributable-profile-evidence'],
 ]as const){
  const result=command(save(name,[...events]),['--hotspots'],5);assert.equal(result.window.pid,2);assert.equal(result.profileSelection.reason,reason);assert.equal(result.profileSelection.profile,null);assert.equal(result.hotspots,null);assert.equal(result.sourceReads,2);rows.push({name,result})
 }
 const bad=join(dir,'bad.json');writeFileSync(bad,'{"traceEvents":[', {flag:'wx'});files.push(bad)
 assert.equal(cli('', ['trace-focus',bad],2).result.error.code,'ARTIFACT_FORMAT')
 const receipt='output/m34-focus-'+Date.now()+'.json';writeFileSync(receipt,JSON.stringify({utc:new Date().toISOString(),sha256:createHash('sha256').update(readFileSync(bin)).digest('hex'),rows,limitations:'small synthetic structural holdouts; real browser acceptance is separate'},null,2)+'\n',{flag:'wx'});console.log(receipt)
}finally{for(const p of files){assert.ok(lstatSync(p).isFile()&&!lstatSync(p).isSymbolicLink()&&dirname(realpathSync.native(p))===realpathSync.native(dir));unlinkSync(p)}rmdirSync(dir)}
