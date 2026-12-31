// Score Traceglint and the official Chrome Trace Engine on the same exact file,
// source thread and absolute window. The page's own clock is a third check.
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {createHash} from 'node:crypto'
import {bin,cli} from './client.ts'
import {recordedTrace} from './m4-trace-fixture.ts'
const engine=resolve('output/m4-comparators/node_modules/trace-engine-cli/dist/bin/trace-engine-cli.js')
function official(args:string[]){const r=spawnSync(process.execPath,[engine,...args,'--format','json'],{encoding:'utf8',windowsHide:true,timeout:25000,maxBuffer:1<<20});assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout)}
const rows=[]
for(const slow of [false,true,true,false]){
 const f=await recordedTrace(slow),idx=cli('', ['trace-index',f.file]).result
 const mark=(s:string)=>{const a=idx.optInMarks.filter((m:any)=>m.name===s);assert.equal(a.length,1);return a[0]}
 const a=mark('tg.window.start'),b=mark('tg.window.end'),wa=mark('tg.worker.start'),wb=mark('tg.worker.end')
 assert.equal(a.pid,wa.pid);assert.notEqual(a.tid,wa.tid)
 const window=(x:any,y:any,s:string)=>cli('',['trace-window',f.file,String(x.pid),String(x.tid),String(x.us),String(y.us),'--symbol',s]).result
 const m=window(a,b,'mainHot'),worker=window(wa,wb,'workerHot'),wrong=window(a,b,'workerHot')
 assert.equal(m.thread.role,'renderer-main');assert.equal(worker.thread.role,'dedicated-worker')
 assert.equal(wrong.cpuProfiles[0].symbolSelfEstimatedUs,0)
 assert.ok(m.topDownEdges.length&&m.bottomUpEdges.length&&m.instrumentedCost.length)
 assert.equal(m.overlappingUnnestedSlices,0)
 const self=m.cpuProfiles[0].symbolSelfEstimatedUs/1000,wself=worker.cpuProfiles[0].symbolSelfEstimatedUs/1000
 assert.ok(Math.abs(self-f.truth.mainMs)<Math.max(20,0.4*f.truth.mainMs),'sample estimate vs independent main interval')
 assert.ok(Math.abs(wself-f.truth.workerMs)<60,'worker sample estimate vs independent worker window')
 assert.ok(m.frameTiming.presentationInterval.intervalUs>0);assert.ok(m.frameTiming.rAFCallbackStartInterval.intervalUs>0)
 const nativeThreads=official(['threads',f.file]).threads
 for(const o of [a,wa])assert.ok(nativeThreads.some((t:any)=>t.id===o.pid+':'+o.tid&&t.hasCpuSamples))
 const native=official(['tasks',f.file,'--thread',a.pid+':'+a.tid,'--time-range',a.us/1000+','+b.us/1000,'--absolute-timestamps','--min-duration','0','--limit','30']).tasks
 assert.ok(native.length>0);const full=native.filter((r:any)=>r.startTimeMs*1000>=a.us-15&&(r.startTimeMs+r.durationMs)*1000<=b.us+15).sort((x:any,y:any)=>y.durationMs-x.durationMs)
 const nativeMax=full[0]?.durationMs??0,ours=m.largestClippedRunTask.us/1000
 if(slow){assert.ok(Math.abs(ours-nativeMax)<2,'official same-file task mismatch: '+JSON.stringify({ours,nativeMax}));assert.ok(full[0].functionName.includes('mainHot'))}
 // Unknown instead of inventing time for a nonexistent interval.
 assert.equal(cli('',['trace-window',f.file,String(a.pid),String(a.tid),'1','2'],5).result.status,'partial')
 rows.push({artifact:f.file.split(/[\\/]/).at(-1),fileSha256:f.digest,rawBytes:f.report.bytes,slow,windowUs:[a.us,b.us],mainThread:[a.pid,a.tid],workerThread:[wa.pid,wa.tid],oracleMainMs:f.truth.mainMs,oracleWorkerMs:f.truth.workerMs,oracleRAfGapsMs:f.truth.gaps,ourClippedLongestTaskMs:ours,officialLongestFullyContainedTaskMs:nativeMax,mainSymbolSampleMs:self,workerSymbolSampleMs:wself,largestPresentationIntervalMs:m.frameTiming.presentationInterval.intervalUs/1000,largestCallbackIntervalMs:m.frameTiming.rAFCallbackStartInterval.intervalUs/1000,zeroWorkerSymbolOnMain:true})
}
const bytes=readFileSync(bin),doc={utc:new Date().toISOString(),sha256:createHash('sha256').update(bytes).digest('hex'),bytes:bytes.length,chromeComparator:'ChromeDevTools/trace-engine-cli 0.4.0',rows,note:'Longest fully contained task comparison asserted on the deliberately slow branch; clipped controls are descriptive. No comparable tool-speed claim.'};const file='output/m4-trace-'+Date.now()+'.json';writeFileSync(file,JSON.stringify(doc,null,2)+'\n',{flag:'wx'});console.log(file,rows.map(r=>[r.slow,r.ourClippedLongestTaskMs,r.officialLongestFullyContainedTaskMs,r.mainSymbolSampleMs,r.workerSymbolSampleMs]))
