// Bounded offline inputs only. Independent closed-form oracles at larger scale.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdtempSync,readFileSync,statSync,unlinkSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {bin} from './client.ts'
const dir=mkdtempSync('output/m5-scale-'),trace=join(dir,'large.trace.json'),heap=join(dir,'large.heapsnapshot')
const N=22000,groups=600,per=80,rows:any[]=[]
const t=(name:string,ts:number,dur:number)=>({pid:7,tid:9,cat:'devtools.timeline',ph:'X',name,ts,dur})
for(let i=0;i<N;i++)rows.push(t('RunTask',10*i,6),t('Layout',10*i+1,3),t('Paint',10*i+4,2));writeFileSync(trace,JSON.stringify({traceEvents:rows}),{flag:'wx'})
const nodes:number[]=[],edges:number[]=[];const firstLeaf=(g:number)=>1+groups+g*per
nodes.push(0,0,1,0,groups);for(let g=0;g<groups;g++)edges.push(0,0,(1+g)*5)
for(let g=0;g<groups;g++){nodes.push(1,g%5===0?1:0,3+2*g,16,per+1);for(let j=0;j<per;j++)edges.push(0,0,(firstLeaf(g)+j)*5);edges.push(0,0,firstLeaf((g+1)%groups)*5)}
for(let i=1+groups;i<1+groups+groups*per;i++)nodes.push(1,0,1+i*2,32,0)
writeFileSync(heap,JSON.stringify({snapshot:{meta:{node_fields:['type','name','id','self_size','edge_count'],node_types:[['synthetic','object']],edge_fields:['type','name_or_index','to_node'],edge_types:[['property']]},node_count:nodes.length/5,edge_count:edges.length/3},nodes,edges,strings:['ordinary','Selected']}),{flag:'wx'})
const samples=[];for(const kind of ['trace','heap','heap','trace']){
 const r=spawnSync('pwsh',['-NoLogo','-NoProfile','-NonInteractive','-File','lab/measure-import.ps1','-Binary',bin,'-InputFile',kind==='trace'?trace:heap,'-Kind',kind,'-EndUs',String(N*10)],{encoding:'utf8',windowsHide:true,timeout:75000});assert.equal(r.status,0,String(r.error??r.stderr));const {data,...sample}=JSON.parse(r.stdout)
 if(kind==='trace'){assert.equal(data.observedInstrumentedWallUnionUs,6*N);assert.equal(data.instrumentedCost.find((x:any)=>x.type==='RunTask').instrumentedSelfUs,N)}
 else{assert.equal(data.selected.objectCount,groups/5);assert.equal(data.selected.unionRetainedBytesOnProjectedGraph,(groups/5)*(16+32*(per-1)))}samples.push({kind,...sample})
}
const doc={utc:new Date().toISOString(),sha256:createHash('sha256').update(readFileSync(bin)).digest('hex'),trace:{bytes:statSync(trace).size,events:3*N,observedAndExpectedUnionUs:6*N,observedAndExpectedParentSelfUs:N},heap:{bytes:statSync(heap).size,nodes:nodes.length/5,edges:edges.length/3,expectedAndObservedSelectedRetainedBytes:(groups/5)*(16+32*(per-1))},samples,scope:'Windows importer alone; direct native process counters including OS peak working set and commit; live private-byte samples need not equal their peak. Not a browser or GUI comparison; synthetic graphs, not a general worst-case bound.'}
const f='output/m5-scale-'+Date.now()+'.json';writeFileSync(f,JSON.stringify(doc,null,2)+'\n',{flag:'wx'});console.log(f,doc.trace,doc.heap);unlinkSync(trace);unlinkSync(heap)
