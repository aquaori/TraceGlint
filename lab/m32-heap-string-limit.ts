// Bounded heap-specific script string, structural validation and peak native
// importer memory. Synthetic graph, not a browser/daemon resource benchmark.
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {readFileSync,writeFileSync,mkdtempSync,unlinkSync,rmdirSync,realpathSync,readdirSync,existsSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {createHash} from 'node:crypto'
import {bin} from './client.ts'
const out=realpathSync.native('output'),dir=mkdtempSync(join(out,'m32-string-bound-')),files:string[]=[]
const hash=createHash('sha256').update(readFileSync(bin)).digest('hex')
const create=(n:string,string:string)=>{const file=join(dir,n+'.heapsnapshot');writeFileSync(file,JSON.stringify({snapshot:{meta:{node_fields:['type','name','id','self_size','edge_count'],node_types:[['synthetic','object']],edge_fields:['type','name_or_index','to_node'],edge_types:[['property']]},node_count:2,edge_count:1},nodes:[0,0,1,0,1,1,1,3,16,0],edges:[0,2,5],strings:['root','Selected','property',string]}),{flag:'wx'});files.push(file);return file}
const measure=(p:string)=>{const r=spawnSync('pwsh',['-NoProfile','-File',resolve('lab/measure-import.ps1'),'-Binary',bin,'-InputFile',p,'-Kind','heap-census','-EndUs','1'],{encoding:'utf8',timeout:30000,windowsHide:true,maxBuffer:32768});assert.equal(r.status,0,r.stdout+r.stderr);return JSON.parse(r.stdout)}
const cli=(a:string[],expect?:string)=>{const r=spawnSync(bin,a,{encoding:'utf8',timeout:15000,windowsHide:true,maxBuffer:8192});assert.ok(!r.error);const v=JSON.parse(r.stdout);if(expect){assert.notEqual(r.status,0);assert.equal(v.error.code,expect)}else assert.equal(r.status,0);return v}
const framed=(b:Buffer)=>{const parts:Buffer[]=[Buffer.from('TGHEAP01')];for(let i=0;i<b.length;i+=65536){const x=b.subarray(i,i+65536),h=Buffer.alloc(4);h.writeUInt32LE(x.length);parts.push(h,x)}parts.push(Buffer.alloc(4));return Buffer.concat(parts)}
try{
 const baseline=create('baseline','x'),bound=create('near-cap','PRIVATE_CANARY'+'x'.repeat(4*1024*1024-32)),over=create('above-cap','x'.repeat(4*1024*1024+1))
 const a=measure(baseline),b=measure(bound);assert.deepEqual(a.data.selected,b.data.selected);assert.equal(b.data.selected.objectCount,1);assert.equal(b.data.selected.shallowBytes,16);assert.ok(!JSON.stringify(b).includes('PRIVATE_CANARY'))
 const group=cli(['heap-class-cut',bound,'--class','Selected','--memory-mib','16']);assert.equal(group.objectCount,1);assert.equal(group.projection.classRemovalRetainedBytesOnProjectedGraph,16)
 cli(['heap-census',over,'--class','Selected'],'ARTIFACT_LIMIT')
 const trace=join(dir,'trace-token.trace.json');writeFileSync(trace,JSON.stringify({traceEvents:[{ph:'M',name:'thread_name',pid:1,tid:2,args:{name:'x'.repeat(265000)}}]}),{flag:'wx'});files.push(trace);cli(['trace-scan',trace],'ARTIFACT_LIMIT')
 const stored=join(dir,'stored.heapsnapshot'),raw=readFileSync(bound),r=spawnSync(bin,['heap-store-stdin',stored,'--local-raw','--max-mib','8'],{input:framed(raw),encoding:'utf8',windowsHide:true,timeout:15000});assert.equal(r.status,0,r.stdout);assert.equal(JSON.parse(r.stdout).parsedBeforePublish,true);assert.deepEqual(readFileSync(stored),raw);files.push(stored)
 const refused=join(dir,'refused.heapsnapshot'),bad=spawnSync(bin,['heap-store-stdin',refused,'--local-raw','--max-mib','8'],{input:framed(readFileSync(over)),encoding:'utf8',windowsHide:true,timeout:15000});assert.notEqual(bad.status,0);assert.ok(!existsSync(refused));assert.ok(!readdirSync(dir).some(n=>n.endsWith('.partial')))
 const path=join(out,'m32-heap-string-limit-'+Date.now()+'.json');writeFileSync(path,JSON.stringify({utc:new Date().toISOString(),sha256:hash,baseline:a,near4MiB:b,rawBytes:raw.length,heapGraphAgrees:true,oversizeHeapRefused:true,traceStill256KiB:true,validFramedByteExact:true,invalidFramedUnpublished:true,note:'Synthetic minimal 2-node graph with unused script string near lexical limit; actual native process OS peak, not browser capture or daemon.'},null,2)+'\n',{flag:'wx'});console.log(path,JSON.stringify({baselinePeak:a.observedOSPeakWorkingSetBytes,nearBoundPeak:b.observedOSPeakWorkingSetBytes,baselinePrivate:a.osReportedPeakCommitBytes,nearBoundPrivate:b.osReportedPeakCommitBytes,bytes:raw.length}))
}finally{for(const p of files){assert.equal(realpathSync.native(p),p);unlinkSync(p)}rmdirSync(dir)}
