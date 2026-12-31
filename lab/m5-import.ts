// Independent import checks: hand-counted intervals and a separate vertex-removal oracle.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdtempSync,readFileSync,writeFileSync,openSync,ftruncateSync,closeSync,unlinkSync} from 'node:fs'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {bin} from './client.ts'
const dir=mkdtempSync('output/m5-import-'),checks:{name:string,ok:boolean,actual:unknown}[]=[]
const save=(name:string,data:unknown)=>{const p=join(dir,name);writeFileSync(p,JSON.stringify(data),{flag:'wx'});return p}
const run=(args:string[])=>{const r=spawnSync(bin,args,{encoding:'utf8',windowsHide:true,timeout:35000});assert.ok(!r.error);assert.ok(Buffer.byteLength(r.stdout)<8193);assert.ok(!r.stdout.includes('PRIVATE_MARKER_X'));return {r:r.status,v:JSON.parse(r.stdout)}}
const ok=(name:string,expect:boolean,actual:unknown)=>checks.push({name,ok:expect,actual})
const ev=(ph:string,ts:number,name:string,extra={})=>({pid:7,tid:9,cat:'devtools.timeline',ph,ts,name,...extra})
const m=ev('M',0,'thread_name',{args:{name:'CrRendererMain'}})
const file=save('known.trace.json',{traceEvents:[m,ev('B',10,'RunTask'),ev('X',12,'Layout',{dur:5}),ev('E',20,'RunTask'),ev('X',30,'Paint',{dur:10}),ev('X',36,'Layout',{dur:12}),ev('X',56,'Paint',{dur:4}),ev('B',57,'RunTask')]})
const win=(a:number,b:number)=>run(['trace-window',file,'7','9',String(a),String(b)])
const nested=win(11,19);const rt=nested.v.instrumentedCost?.find((x:any)=>x.type==='RunTask')
ok('clipped B/E inclusive=8, self=3, no missing boundary in prior range',nested.r===0&&nested.v.observedInstrumentedWallUnionUs===8&&rt?.instrumentedSelfUs===3,rt)
const crossed=win(31,48);ok('two crossing slices union=17, partial, no exclusive-time attribution',crossed.r===5&&crossed.v.observedInstrumentedWallUnionUs===17&&crossed.v.instrumentedCost.every((x:any)=>x.instrumentedSelfUs===null),{union:crossed.v.observedInstrumentedWallUnionUs,code:crossed.r})
const broken=win(54,65);ok('open begin inside chosen window is partial rather than false complete',broken.r===5,{code:broken.r,gaps:broken.v.trackBoundaryGaps})
ok('empty observed interval is unknown',win(1,2).r===5,null)
const invalid=run(['trace-index',save('empty.trace.json',{traceEvents:[{}]})]);ok('no usable records is not a successful empty index',invalid.r!==0,{code:invalid.r,status:invalid.v.status})
const identityOnly=run(['trace-index',save('identity-only.trace.json',{traceEvents:[{pid:7,tid:9}]})]);ok('thread IDs alone do not establish an event',identityOnly.v.error?.code==='ARTIFACT_FORMAT',identityOnly.r)
const fractional=save('fractional.trace.json',{traceEvents:[ev('X',1.4,'Paint',{dur:1.4}),ev('X',4.65,'Layout',{dur:0.7})]})
const fwin=run(['trace-window',fractional,'7','9','0','8']);ok('fractional interval endpoints rounded individually (1 to 3 and 5 to 5)',fwin.r===0&&fwin.v.observedInstrumentedWallUnionUs===2,fwin.v.observedInstrumentedWallUnionUs)
const anonymous=run(['trace-index',save('anonymous.trace.json',{traceEvents:[ev('X',5,'Paint',{dur:2})]})]);ok('unlabelled but instrumented thread is discoverable',anonymous.v.listedThreads?.some((x:any)=>x.pid===7&&x.tid===9)===true,anonymous.v.listedThreads)
const short=join(dir,'short.trace.json');writeFileSync(short,'{"traceEvents":[',{flag:'wx'});ok('interrupted export refused',run(['trace-index',short]).r!==0,null)
const big=join(dir,'outside-limit.json'),fd=openSync(big,'wx');try{ftruncateSync(fd,32*1024*1024+1)}finally{closeSync(fd)}ok('size limit before decode',run(['trace-index',big]).v.error?.code==='ARTIFACT_LIMIT',null);unlinkSync(big) // our own generated size sentinel, never a source artifact
const NF=['type','name','id','self_size','edge_count'],EF=['type','name_or_index','to_node']
const verts=[0,1,2,3,4,5,6,7,8],weight=[0,13,17,19,23,29,31,37,41],chosen=new Set([1,4,5,7])
const adj:number[][]=[[1,2],[3,4],[3],[5],[3],[6],[3],[],[]];const weak=[[0,7],[1,8]]
const edges:number[]=[],nodes:number[]=[]
for(const i of verts){const ends=weak.filter(w=>w[0]===i);nodes.push(i===0?0:1,chosen.has(i)?1:0,100+2*i,weight[i],adj[i].length+ends.length);for(const j of adj[i])edges.push(0,2,j*5);for(const [,j]of ends)edges.push(1,2,j*5)}
const heap={snapshot:{meta:{node_fields:NF,node_types:[['synthetic','object']],edge_fields:EF,edge_types:[['property','weak']]},node_count:verts.length,edge_count:edges.length/3},nodes,edges,strings:['PRIVATE_MARKER_X','Selected','PRIVATE_MARKER_X']}
const reachable=(removed:number|null)=>{const reached=new Set<number>(),queue=[0];while(queue.length){const v=queue.pop()!;if(v===removed||reached.has(v))continue;reached.add(v);queue.push(...adj[v])}return reached}
const live=reachable(null),retained=new Map<number,number>(),dominated=new Set<number>()
for(const v of chosen){if(!live.has(v))continue;const after=reachable(v),d=[...live].filter(k=>!after.has(k));retained.set(v,d.reduce((a,k)=>a+weight[k],0));d.forEach(k=>dominated.add(k))}
const expectedUnion=[...dominated].reduce((s,k)=>s+weight[k],0),hp=run(['heap-inspect',save('known.heapsnapshot',heap),'--class','Selected'])
ok('independent vertex-removal dominator union, cycle, diamond, unreachable, weak-only',hp.r===0&&hp.v.selected.unionRetainedBytesOnProjectedGraph===expectedUnion&&hp.v.selected.objectCount===4&&hp.v.selected.strongReachable===3&&hp.v.selected.examplePaths.every((p:any)=>retained.get((p.snapshotObjectId-100)/2)===p.retainedBytesOnProjectedGraph),{union:hp.v.selected?.unionRetainedBytesOnProjectedGraph,expectedUnion,perSelected:[...retained],count:hp.v.selected?.objectCount,reachable:hp.v.selected?.strongReachable})
const bad=structuredClone(heap);bad.edges[2]=3;ok('invalid node index refused',run(['heap-inspect',save('incomplete.heapsnapshot',bad),'--class','Selected']).r!==0,null)
const dup=structuredClone(heap);dup.nodes[7]=dup.nodes[12];const dr=run(['heap-inspect',save('dup.heapsnapshot',dup),'--class','Selected']);ok('ambiguous duplicate snapshot object identity refused',dr.r!==0,{code:dr.r})
const f='output/m5-import-'+Date.now()+'.json',bytes=readFileSync(bin);writeFileSync(f,JSON.stringify({utc:new Date().toISOString(),sha256:createHash('sha256').update(bytes).digest('hex'),checks},null,2)+'\n',{flag:'wx'});console.log(f,JSON.stringify(checks));if(checks.some(x=>!x.ok))process.exitCode=1