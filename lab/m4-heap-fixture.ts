import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {fixture,target} from './browser.ts'
import {oracle} from './m3-oracle.ts'
import {attach,bin} from './client.ts'
export async function heapSeries(mode:'cache'|'listeners'){
 const pageScript=`class DiagnosticRow{constructor(n){this.number=n;this.cells=Array(32).fill(n)}};const records=new Map(),bus=new EventTarget();let touched=0;window.step=()=>{for(let i=0;i<12;i++){const obj=new DiagnosticRow(i);if(location.pathname==='/cache'){records.set(i,obj)}else bus.addEventListener('pulse',()=>{touched++;return obj.number})}return true};window.pulse=()=>{touched=0;bus.dispatchEvent(new Event('pulse'));return location.pathname==='/cache'?records.size:touched};window.tgDebugArray=()=>Array.from({length:7},(_,i)=>new DiagnosticRow(i));`
 const lab=await fixture((_q,r)=>r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><script>'+pageScript+'</script>'));const a=attach(lab.port);const b=await lab.browser.newBrowserCDPSession()
 const rows:any[]=[]
 try{
  const anchor=(await target(lab.page)).targetId;await a.asyncCmd(['bind',anchor]);const l=await a.asyncCmd(['sandbox-open',lab.origin+'/'+mode,'150']);const o=await oracle(b,l.target)
  const stamp=Date.now()
  const take=async(label:string)=>{
   const file=resolve('output/m4-heap-'+mode+'-'+stamp+'-'+label+'.heapsnapshot');const rep=await a.asyncCmd(['heap-record',l.lease,file,'--local-raw','--gc']);assert.equal(rep.explicitGC,true)
   const raw=readFileSync(file),v=JSON.parse(raw.toString('utf8')),fields=v.snapshot.meta.node_fields,width=fields.length,nameOff=fields.indexOf('name'),typeOff=fields.indexOf('type'),obj=v.snapshot.meta.node_types[typeOff].indexOf('object'),nameId=v.strings.indexOf('DiagnosticRow');let count=0;for(let i=0;i<v.nodes.length;i+=width){if(v.nodes[i+typeOff]===obj&&v.nodes[i+nameOff]===nameId)count++}
   rows.push({file,label,sha256:createHash('sha256').update(raw).digest('hex'),bytes:raw.length,chromiumNodes:v.snapshot.node_count,chromiumEdges:v.snapshot.edge_count,count,business:await o.run('window.pulse()')})
  }
  for(let i=1;i<=3;i++){await o.run('window.step()');await take('r'+i);assert.equal(rows.at(-1).business,mode==='cache'?12:i*12);assert.equal(rows.at(-1).count,rows.at(-1).business)}
  if(mode==='listeners'){
   const group='traceglint-fixture-m4';const ref=await o.send('Runtime.evaluate',{expression:'window.tgDebugArray()',objectGroup:group,returnByValue:false})
   assert.ok(ref.result.objectId);await take('debugHeld');await o.send('Runtime.releaseObjectGroup',{objectGroup:group});await take('released');assert.equal(rows.at(-2).count,43);assert.equal(rows.at(-1).count,36)
  }
  const existing=rows[0].file
  assert.equal((await a.asyncCmd(['heap-record',l.lease,existing,'--local-raw'],2)).error.code,'ARTIFACT_IO')
  assert.equal((await a.asyncCmd(['heap-record',anchor,existing+'.borrowed.heapsnapshot','--local-raw'],3)).error.code,'CONTROL_BUSY')
  await o.close();await a.asyncCmd(['sandbox',l.lease,'close']);return rows
 }finally{await b.detach();await a.asyncCmd(['detach']);await lab.close()}
}
if(process.argv.includes('--smoke')){const rows=await heapSeries('listeners');let fn='output/m4-heap-oracle-'+Date.now()+'.json';writeFileSync(fn,JSON.stringify({rows},null,2)+'\n',{flag:'wx'});console.log(fn,rows.map(v=>[v.label,v.count,v.business,v.bytes]))}
