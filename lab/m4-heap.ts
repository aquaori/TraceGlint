import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {basename} from 'node:path'
import {cli,bin} from './client.ts'
import {heapSeries} from './m4-heap-fixture.ts'
const cases=[]
for(const mode of ['cache','listeners'] as const){
 const runs=await heapSeries(mode),reports=[]
 for(const r of runs){const v=cli('',['heap-inspect',r.file,'--class','DiagnosticRow']).result
  assert.equal(v.selected.objectCount,r.count);assert.equal(v.selected.strongReachable,r.count);assert.equal(v.nodes,r.chromiumNodes);assert.equal(v.rawEdges,r.chromiumEdges)
  assert.ok(v.selected.unionRetainedBytesOnProjectedGraph>=v.selected.shallowBytes);assert.ok(v.dominators.passes>0)
  const roles=v.selected.examplePaths.flatMap((p:any)=>p.pathFromRootTail.map((z:any)=>[z.nodeKind,z.nodeRole]))
  if(mode==='listeners'&&r.label!=='debugHeld'){assert.ok(roles.some((x:string[])=>x.includes('event listener')));assert.ok(roles.some((x:string[])=>x.includes('closure')))}
  if(mode==='cache'){assert.ok(roles.some((x:string[])=>x.includes('map')));assert.ok(!roles.some((x:string[])=>x.includes('event listener')))}
  reports.push({artifact:basename(r.file),fileSha256:r.sha256,label:r.label,rawBytes:r.bytes,nodes:v.nodes,edges:v.rawEdges,objects:v.selected.objectCount,business:r.business,shallowBytes:v.selected.shallowBytes,projectedUnionBytes:v.selected.unionRetainedBytesOnProjectedGraph,uniqueExampleRoles:[...new Set(roles.flat())],firstPath:v.selected.examplePaths[0],projection:v.projection})
 }
 const c=cli('',['heap-compare','--class','DiagnosticRow',...runs.map(z=>z.file)],5).result
 assert.deepEqual(c.objectCountDeltas,mode==='cache'?[0,0]:[12,12,7,-7]);assert.equal(c.verdict,'unknown')
 cases.push({mode,deltas:c.objectCountDeltas,runs:reports})
}
const bytes=readFileSync(bin),doc={utc:new Date().toISOString(),sha256:createHash('sha256').update(bytes).digest('hex'),bytes:bytes.length,cases};const f='output/m4-heap-'+Date.now()+'.json';writeFileSync(f,JSON.stringify(doc,null,2)+'\n',{flag:'wx'});console.log(f,cases.map(v=>[v.mode,v.deltas]))
