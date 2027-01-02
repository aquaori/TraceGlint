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
 const expected=createHash('sha256').update(readFileSync(p)).digest('hex')
 const verified=command(p,['--mark','work','--expect-sha256',expected,'--hotspots'])
 assert.equal(verified.verifiedRawSha256,expected);assert.equal(verified.digestReads,2);assert.deepEqual(verified.window,marked.window);assert.deepEqual(verified.hotspots,marked.hotspots)
 assert.equal(command(p,['--expect-sha256','0'.repeat(64),'--hotspots'],2).error.code,'ARTIFACT_MISMATCH')
 assert.equal(command(p,['--expect-sha256',expected,'--expect-sha256',expected],2).error.code,'INVALID_INPUT')
 assert.equal(selected.verifiedRawSha256,undefined)
 // Genuine Chrome source-rundown records can exceed the retained string
 // limit without exceeding the existing bounded event size. Their contents
 // are not timeline evidence and must not prevent CPU or timeline reads.
 const opaque={pid:2,tid:20,ph:'I',name:'ScriptCatchup',cat:'disabled-by-default-devtools.v8-source-rundown-sources',ts:80,args:{data:{source:'FAKE_SECRET'+ 'x'.repeat(348874)}}}
 const compatible=save('large-opaque',[...base,opaque]);const c=command(compatible,['--mark','work','--hotspots'])
 assert.deepEqual(c.window,marked.window);assert.deepEqual(c.hotspots,{...marked.hotspots,fileBytes:readFileSync(compatible).length});assert.equal(c.sourceReads,4)
 const list=cli('', ['trace-profiles',compatible]).result;assert.ok(list.listed.some((x:any)=>x.profile==='p1'))
 const invalid=base.map(e=>e.name==='ProfileChunk'?{...e,args:{data:{cpuProfile:{nodes:[{id:'not-a-node'}],samples:[2]},timeDeltas:[10]}}}:e)
 const cpuOnly=save('invalid-cpu',[...invalid,opaque]);const retained=command(cpuOnly,['--mark','work','--hotspots'],5)
 assert.deepEqual(retained.window,marked.window);assert.equal(retained.hotspots.status,'partial');assert.equal(retained.hotspots.errorCode,'ARTIFACT_FORMAT');assert.equal(retained.hotspots.weightedIntervalUs,null);assert.equal(retained.hotspots.topSelf,null);assert.match(retained.next,/CPU|timeline/)
 assert.equal(cli('', ['trace-cpu',cpuOnly,'2','20','p1','100','130','--hotspots'],2).result.error.code,'ARTIFACT_FORMAT')
 const capped=command(save('catalog-overflow',[...base,...Array.from({length:129},(_,i)=>({pid:2,tid:20,ts:90,ph:'P',name:'Profile',id:'additional'+i,args:{data:{startTime:90}}}))]),['--mark','work','--hotspots'],5)
 assert.deepEqual(capped.window,marked.window);assert.equal(capped.profileSelection.reason,'profile-catalog-limit');assert.equal(capped.hotspots,null)
 for(const [label,event]of [['oversize',{...opaque,args:{data:{source:'x'.repeat(524288)}}}],['aggregate',{...opaque,args:{data:{source:'x'.repeat(348874),other:'x'.repeat(200000)}}}],['needed',{...opaque,name:'x'.repeat(262145)}]]as const){
  const invalidFile=save(label,[...base,event]);assert.equal(command(invalidFile,['--hotspots'],2).error.code,'ARTIFACT_LIMIT');assert.equal(cli('', ['trace-slice',invalidFile,'2','20','100','130'],2).result.error.code,'ARTIFACT_LIMIT');assert.equal(cli('', ['trace-profiles',invalidFile],2).result.error.code,'ARTIFACT_LIMIT')
 }
 rows.push({name:'bounded-opaque-projection',bytes:readFileSync(compatible).length,hotspots:c.hotspots,window:c.window,cpuOnly:retained,profileCatalog:capped.profileSelection,oversizeRejections:3})
 const wrongPrefix=command(p,['--mark','tg.work','--hotspots'],5)
 assert.equal(wrongPrefix.reason,'missing-or-ambiguous-mark-pair');assert.equal(wrongPrefix.suggestedMarkLabel,'work')
 assert.deepEqual(wrongPrefix.observedUniqueMarkLabels,['work']);assert.match(wrongPrefix.next,/--mark work/);assert.equal(wrongPrefix.window,null);assert.equal(wrongPrefix.hotspots,null)
 const absent=command(p,['--mark','wrong'],5);assert.deepEqual(absent.observedUniqueMarkLabels,['work']);assert.equal(absent.suggestedMarkLabel,undefined);assert.equal(absent.window,null)
 const exactPrefixed=command(save('exact-prefixed',[...base,mark(2,20,112,'tg.work.start'),mark(2,20,122,'tg.work.end')]),['--mark','tg.work'])
 assert.equal(exactPrefixed.window.fromUs,112);assert.equal(exactPrefixed.window.toUs,122);assert.equal(exactPrefixed.suggestedMarkLabel,undefined)
 for(const [topic,pattern] of [['trace-cpu','PROFILE_ID'],['trace-profiles','trace-profiles FILE'],['trace-index','trace-index FILE'],['trace-window','FROM_US'],['trace-workbench','--memory-mib 64'],['trace-focus','--mark clear']] as const)assert.ok(cli('',['help',topic]).result.help.includes(pattern))
 rows.push({selection:selected,hotspot:withHotspots.hotspots,marked:marked.selectionState,wrongPrefix,absent,exactPrefixed:exactPrefixed.window})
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
