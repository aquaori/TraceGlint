// Narrow interactive close regression: exact same existing workbench session,
// no new path, browser, evaluation or action authority.
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {createHash,randomUUID} from 'node:crypto'
import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import {realpathSync} from 'node:fs'
import {join} from 'node:path'
import {bin} from './client.ts'
const path=realpathSync.native('examples/mini-timeline.json'),fileSHA=createHash('sha256').update(readFileSync(path)).digest('hex'),nativeSHA=createHash('sha256').update(readFileSync(bin)).digest('hex')
const q=JSON.stringify({pid:1,tid:7,fromUs:1000,toUs:1100}),empty=JSON.stringify({pid:1,tid:7,fromUs:3000,toUs:3100}),close='{"op":"close"}'
const forbidden=join(realpathSync.native('output'),'m67-must-not-create-'+randomUUID()+'.json')
const reps:any[]=[]
function run(lines:string[],exit:number){
 const r=spawnSync(bin,['trace-workbench',path,'--memory-mib','16'],{input:lines.join('\n')+(lines.length?'\n':''),encoding:'utf8',windowsHide:true,timeout:15000,maxBuffer:1024*1024})
 assert.ifError(r.error);assert.equal(r.status,exit,r.stdout.slice(0,200));assert.equal(r.stderr,'')
 const v=r.stdout.trim().split(/\r?\n/).map(s=>JSON.parse(s));assert.equal(v[0].state,'ready')
 return {v,end:v.at(-1),exit}
}
function check(r:ReturnType<typeof run>,reason:string,status:string,n:number){assert.deepEqual(r.end,{schema:'traceglint.timeline-workbench.v1',state:'closed',status,queries:n,reason});assert.equal(r.v.length,n+2);return r.end}
const complete=run([q,close,q],0);assert.equal(complete.v[1].window.observedInstrumentedWallUnionUs,80);assert.equal(complete.v[1].window.largestClippedRunTaskUs,80);assert.equal(complete.v[1].window.matchedSpans,3);reps.push({case:'requested after observed window; ignores trailing additional window',close:check(complete,'requested','ok',1)})
reps.push({case:'requested before queries',close:check(run([close],0),'requested','ok',0)})
const partial=run([empty,close],5);assert.equal(partial.v[1].status,'partial');assert.equal(partial.v[1].window.observedInstrumentedWallUnionUs,null);reps.push({case:'requested retains cumulative partial',close:check(partial,'requested','partial',1)})
reps.push({case:'old clean EOF',close:check(run([q],0),'eof','ok',1)})
reps.push({case:'old partial EOF',close:check(run([empty],5),'eof','partial',1)})
reps.push({case:'old automatic query limit',close:check(run(Array(64).fill(q).concat(close),0),'query-limit','ok',64)})
for(const bad of [
 JSON.stringify({op:'close',path:forbidden}),
 '{"op":"close","browserPort":9222}',
 '{"op":"close","pid":1}',
 '{"op":"close","op":"close"}',
 '{"op":"open"}',
 '{"op":"CLOSE"}',
 '{"op":"close","trace":{"path":"anything"}}'
]){
 const r=run([bad],2);assert.equal(r.end.error.code,'INVALID_INPUT');assert.equal(r.v.length,2);assert.equal(existsSync(forbidden),false)
 reps.push({case:'invalid frame refused',code:r.end.error.code})
}
// New compact known-window batches share the old 64-window quota and close semantics.
const batch=(lines:string[])=>JSON.stringify({op:'batch',windows:lines.map(x=>JSON.parse(x))})
const mixed=run([batch([q,empty]),close,q],5)
assert.equal(mixed.v.length,3);assert.equal(mixed.v[1].schema,'traceglint.timeline-batch.v1');assert.equal(mixed.v[1].status,'partial');assert.equal(mixed.v[1].windows[1].window.observedInstrumentedWallUnionUs,null)
assert.deepEqual(mixed.end,{schema:'traceglint.timeline-workbench.v1',state:'closed',status:'partial',queries:2,reason:'requested'});reps.push({case:'batch partial followed by explicit close',close:mixed.end})
const six=batch(Array(6).fill(q)),four=batch(Array(4).fill(q))
const quota=run([...Array(10).fill(six),four,q],0)
assert.equal(quota.v.length,13);assert.equal(quota.v[11].windows[3].workbench.sequence,64)
assert.equal(quota.end.queries,64);assert.equal(quota.end.reason,'query-limit');reps.push({case:'batch charges each window, automatically closes at64',close:quota.end})
const over=run([...Array(10).fill(six),six],2)
assert.equal(over.v.length,12);assert.equal(over.v[10].windows[5].workbench.sequence,60);assert.equal(over.end.error.code,'ARTIFACT_LIMIT');reps.push({case:'batch cannot partially consume beyond remaining quota',code:over.end.error.code})
for(const bad of [
 JSON.stringify({op:'batch',windows:[]}),batch(Array(7).fill(q)),
 JSON.stringify({op:'batch',windows:[JSON.parse(q),{...JSON.parse(q),path:forbidden}]}),
 JSON.stringify({op:'batch',windows:[JSON.parse(q)],file:forbidden}),
 JSON.stringify({op:'batch',windows:[JSON.parse(q),{...JSON.parse(q),toUs:1000}]}),
 '{"op":"batch","op":"batch","windows":[{"pid":1,"tid":7,"fromUs":0,"toUs":1}]}'
]){
 const r=run([bad],2);assert.equal(r.v.length,2);assert.equal(r.end.error.code,'INVALID_INPUT');assert.equal(existsSync(forbidden),false);reps.push({case:'invalid whole batch refused before any output',code:r.end.error.code})
}
assert.equal(createHash('sha256').update(readFileSync(path)).digest('hex'),fileSHA)
const receipt='output/m67-workbench-close-'+Date.now()+'.json'
writeFileSync(receipt,JSON.stringify({schema:'traceglint.m67-workbench-close.v1',nativeSHA,sourceUnchanged:true,forbiddenPathNotCreated:true,nonInteractive:reps},null,2)+'\n',{flag:'wx'})
console.log(JSON.stringify({receipt,cases:reps.length}))
