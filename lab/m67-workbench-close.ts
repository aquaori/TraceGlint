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
assert.equal(createHash('sha256').update(readFileSync(path)).digest('hex'),fileSHA)
const receipt='output/m67-workbench-close-'+Date.now()+'.json'
writeFileSync(receipt,JSON.stringify({schema:'traceglint.m67-workbench-close.v1',nativeSHA,sourceUnchanged:true,forbiddenPathNotCreated:true,nonInteractive:reps},null,2)+'\n',{flag:'wx'})
console.log(JSON.stringify({receipt,cases:reps.length}))
