import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync,mkdtempSync,realpathSync,unlinkSync,rmdirSync,existsSync} from 'node:fs'
import {join,dirname} from 'node:path'
import {spawnSync} from 'node:child_process'
import {bin} from './client.ts'
const out=realpathSync.native('output'),dir=mkdtempSync(join(out,'m45-heap-growth-')),hash=(b:Buffer)=>createHash('sha256').update(b).digest('hex'),native=hash(readFileSync(bin)),paths:string[]=[],cases:string[]=[]
type Item={name:string,bytes:number,type?:'object'|'string',duplicateName?:boolean}
const meta={node_fields:['type','name','id','self_size','edge_count'],node_types:[['synthetic','object','string'],'string','number','number','number'],edge_fields:['type','name_or_index','to_node'],edge_types:[['property'],'string_or_number','node']}
function fixture(items:Item[],stringsFirst=false){
 const strings=['ROOT','edge'],nodes=[0,0,1,0,items.length],edges:number[]=[]
 for(const [i,o]of items.entries()){
  let index=strings.indexOf(o.name);if(index<0||o.duplicateName){index=strings.length;strings.push(o.name)}
  nodes.push(o.type==='string'?2:1,index,2*i+3,o.bytes,0);edges.push(0,1,(i+1)*5)
 }
 const snapshot={meta,node_count:items.length+1,edge_count:items.length}
 return stringsFirst?{strings,edges,snapshot,nodes}:{snapshot,nodes,edges,strings}
}
function save(name:string,o:unknown){const p=join(dir,name+'.heapsnapshot');paths.push(p);writeFileSync(p,typeof o==='string'?o:JSON.stringify(o),{flag:'wx'});return p}
function run(args:string[],code=5){const r=spawnSync(bin,args,{encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:16384});assert.ok(!r.error,r.error?.message);assert.equal(r.status,code,r.stdout+r.stderr);assert.ok(Buffer.byteLength(r.stdout)<8192);return {value:JSON.parse(r.stdout),stdout:r.stdout,bytes:Buffer.byteLength(r.stdout)}}
const row=(x:any,name:string)=>x.find((r:any)=>r.constructor===name)
const sensitive='ghp_'+'x'.repeat(30),long='Q'.repeat(80),pathValue='https://private.invalid/path',sensitiveLabel='SecretTokenHolder'
const beforeItems=[{name:'WidgetRow',bytes:16},{name:'StableCache',bytes:20},{name:'GoneRow',bytes:15},{name:'GoneRow',bytes:15},{name:sensitiveLabel,bytes:12},{name:sensitive,bytes:11},{name:long,bytes:9},{name:pathValue,bytes:10},{name:'WidgetRow',bytes:999,type:'string'}] satisfies Item[]
const afterItems=[{name:'WidgetRow',bytes:16},{name:'WidgetRow',bytes:16,duplicateName:true},{name:'WidgetRow',bytes:16},{name:'StableCache',bytes:120},{name:'NewRow',bytes:32},{name:sensitiveLabel,bytes:12},{name:sensitiveLabel,bytes:12},{name:sensitive,bytes:11},{name:long,bytes:9},{name:pathValue,bytes:10},{name:'WidgetRow',bytes:999,type:'string'}] satisfies Item[]
const report:any={nativeSHA256:native,scope:'actual CLI structural controls and optional raw synthetic V8 snapshot pair, no automatic leak verdict'}
try{
 const a=save('baseline',fixture(beforeItems)),b=save('candidate',fixture(afterItems,true))
 const anon=run(['heap-growth',a,b])
 const v=anon.value
 assert.equal(v.schema,'traceglint.heap-growth.v1');assert.equal(v.status,'partial');assert.equal(v.verdict,'unknown');assert.equal(v.nameDisclosureRequested,false)
 assert.equal(v.before.objectCount,8);assert.equal(v.after.objectCount,10);assert.equal(v.objectDelta,2);assert.equal(v.before.objectShallowBytes,108);assert.equal(v.after.objectShallowBytes,254)
 assert.equal(v.before.withheldObjectCount,4);assert.equal(v.after.withheldObjectCount,5);assert.equal(v.before.withheldNameIndexes,4);assert.equal(v.after.withheldNameIndexes,4)
 assert.equal(v.eligibleClassLabels,4);assert.equal(v.growingByCount,2);assert.equal(v.growingByShallowBytes,3);assert.equal(v.shrinkingByCount,1)
 assert.equal(v.retainedBytes,null);assert.equal(v.passesPerFile,3)
 for(const r of [...v.topByCount,...v.topByShallowBytes])assert.equal(r.constructor,null)
 for(const name of ['WidgetRow','StableCache','GoneRow','NewRow',sensitiveLabel,sensitive,long,pathValue])assert.ok(!anon.stdout.includes(name))
 const names=run(['heap-growth',a,b,'--names','--limit','2']);assert.equal(names.value.nameDisclosureRequested,true)
 for(const name of [sensitiveLabel,sensitive,long,pathValue])assert.ok(!names.stdout.includes(name))
 const widget=row(names.value.topByCount,'WidgetRow'),stable=row(names.value.topByShallowBytes,'StableCache'),newRow=row(names.value.topByCount,'NewRow')
 assert.deepEqual(widget,{constructor:'WidgetRow',beforeObjects:1,afterObjects:3,objectDelta:2,beforeShallowBytes:16,afterShallowBytes:48,shallowDeltaBytes:32})
 assert.equal(stable.objectDelta,0);assert.equal(stable.shallowDeltaBytes,100);assert.equal(newRow.beforeObjects,0);assert.equal(newRow.objectDelta,1)
 assert.equal(names.value.countListTruncated,false);assert.equal(names.value.shallowListTruncated,true)
 const one=run(['heap-growth',a,b,'--limit','1','--names']);assert.equal(one.value.countListTruncated,true);assert.equal(one.value.shallowListTruncated,true);assert.equal(one.value.topByCount.length,1);assert.equal(one.value.topByShallowBytes.length,1)
 assert.equal(run(['heap-census',b,'--class','WidgetRow'],0).value.selected.objectCount,widget.afterObjects)
 const safe=save('only-safe',fixture([{name:'SafeClass',bytes:1}]))
 const same=run(['heap-growth',safe,safe,'--names']);assert.equal(same.value.status,'ok');assert.equal(same.value.verdict,'unknown');assert.equal(same.value.objectDelta,0);assert.deepEqual(same.value.topByCount,[])
 cases.push('anonymous defaults; sensitive/nonidentifier withheld; same labels across reordered string tables, duplicate indexes merged; object-only counts; count vs shallow ranking; truncation flags; no retained/leak verdict; exact census parity')
 for(const args of [['heap-growth',a,b,'--limit','0'],['heap-growth',a,b,'--limit','11'],['heap-growth',a,b,'--names','--names'],['heap-growth',a,b,'--unexpected']]){
  assert.ok(run(args,2).value.error)
 }
 const malformed:any[]=[]
 const dup=fixture(beforeItems);dup.nodes[7]=dup.nodes[2];malformed.push(['duplicate-id',dup])
 const edge=fixture(beforeItems);edge.edges[2]=999999;malformed.push(['edge-target',edge])
 const idx=fixture(beforeItems);idx.nodes[6]=999999;malformed.push(['name-index',idx])
 const width=fixture(beforeItems);width.nodes.pop();malformed.push(['truncated-row',width])
 malformed.push(['truncated-json',JSON.stringify(fixture(beforeItems)).slice(0,-10)])
 const tooMany=fixture(Array.from({length:4097},(_,i)=>({name:'C'+i,bytes:1})));malformed.push(['name-index-budget',tooMany])
 const precision=fixture(Array.from({length:33},()=>({name:'LargeClass',bytes:2**48})));malformed.push(['json-integer-budget',precision])
 for(const [name,data]of malformed){const result=run(['heap-growth',a,save(name,data),'--names'],2);assert.ok(result.value.error);assert.ok(!result.stdout.includes('WidgetRow'));if(name.endsWith('budget'))assert.equal(result.value.error.code,'ARTIFACT_LIMIT')}
 cases.push('strict option range; duplicate IDs, invalid edge/name index, truncated row/JSON, 4097 class-index and unsafe integer limits refuse with no partial labels')
 const help=run(['help','memory'],0);assert.ok(help.value.help.includes('heap-growth'));const cap=run(['capabilities'],0);assert.ok(cap.value.offlineArtifacts['heap-growth']);assert.ok(cap.bytes<8192)
 report.structural={anonymous:v,names:names.value,byteCount:cap.bytes,controls:cases}
 const realBefore=process.env.TRACEGLINT_M45_REAL_BEFORE,realAfter=process.env.TRACEGLINT_M45_REAL_AFTER
 if(realBefore||realAfter){
  assert.ok(realBefore&&realAfter)
  const raw=[realBefore,realAfter].map(p=>{assert.ok(realpathSync.native(p).startsWith(out+'\\m45-real-input-')||realpathSync.native(p).startsWith(out+'/m45-real-input-'));const b=readFileSync(p);assert.ok(b.length<=16*1048576);return {json:JSON.parse(b.toString('utf8')),sha256:hash(b),bytes:b.length}})
  const census=(r:any,name:string)=>{
   const h=r.json,m=h.snapshot.meta,f=m.node_fields,w=f.length,t=m.node_types[f.indexOf('type')],x={objects:0,shallow:0}
   for(let i=0;i<h.nodes.length;i+=w){if(t[h.nodes[i+f.indexOf('type')]]==='object'&&h.strings[h.nodes[i+f.indexOf('name')]]===name){x.objects++;x.shallow+=h.nodes[i+f.indexOf('self_size')]}}
   return x
  }
  const result=run(['heap-growth',realBefore,realAfter,'--names','--limit','10'])
  const rows=[...result.value.topByCount,...result.value.topByShallowBytes]
  for(const r of rows){
   const a=census(raw[0],r.constructor),b=census(raw[1],r.constructor)
   assert.deepEqual([r.beforeObjects,r.afterObjects,r.objectDelta,r.beforeShallowBytes,r.afterShallowBytes,r.shallowDeltaBytes],[a.objects,b.objects,b.objects-a.objects,a.shallow,b.shallow,b.shallow-a.shallow])
  }
  // Actual previously qualified synthetic lifecycle leak, not a new blind task.
  const responsive=row(rows,'ResponsiveHint');assert.ok(responsive,'candidate missing in actual top lists');assert.deepEqual([responsive.beforeObjects,responsive.afterObjects,responsive.objectDelta],[21,93,72])
  const exact=run(['heap-census',realAfter,'--class','ResponsiveHint'],0);assert.equal(exact.value.selected.objectCount,93)
  const anonymous=run(['heap-growth',realBefore,realAfter]);assert.ok(!anonymous.stdout.includes('ResponsiveHint'));assert.equal(anonymous.value.growingByCount,result.value.growingByCount)
  report.actual={raw:raw.map(({json,...r})=>r),result:result.value,responseBytes:result.bytes,independentMatchedRows:rows.length,exactFollowup:exact.value.selected,anonymousNamesAbsent:true}
 }
 const output=join(out,'m45-heap-growth-'+Date.now()+'.json');writeFileSync(output,JSON.stringify(report,null,2)+'\n',{flag:'wx'});console.log(output,JSON.stringify({cases,actual:report.actual?true:false,capBytes:cap.bytes,realCandidates:report.actual?.result.topByCount.map((r:any)=>r.constructor)}))
}finally{for(const p of paths)if(existsSync(p)){assert.equal(dirname(realpathSync.native(p)),dir);unlinkSync(p)}rmdirSync(dir)}
