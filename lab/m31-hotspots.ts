// Explicit CPU hotspot name disclosure: profile-local identity, unknown
// damaged samples, no names/paths by default, bounded dictionary at cap.
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {readFileSync,writeFileSync,mkdtempSync,realpathSync,unlinkSync,rmdirSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {createHash} from 'node:crypto'
import {bin} from './client.ts'
const out=realpathSync.native('output'),dir=mkdtempSync(join(out,'m31-hotspots-')),files:string[]=[]
const sha=createHash('sha256').update(readFileSync(bin)).digest('hex')
const save=(s:string,v:any)=>{const p=join(dir,s+'.trace.json');writeFileSync(p,JSON.stringify({traceEvents:v}),{flag:'wx'});files.push(p);return p}
const mk=(name:string,ts:number,data:any,id='0xabc',tid=9)=>({pid:7,tid,ph:'P',name,id,ts,args:{data}})
const node=(id:number,parent:number,functionName:string)=>({id,parent,callFrame:{functionName,url:'http://test.invalid/PRIVATE_CANARY',lineNumber:8,columnNumber:1}})
const chunk=(ts:number,ns:any[],samples:number[],timeDeltas:number[],id='0xabc')=>mk('ProfileChunk',ts,{cpuProfile:{nodes:ns,samples},timeDeltas},id,99)
const q=(file:string,end='153',mode:string[]=['--hotspots'],tid='9')=>['trace-cpu',file,'7',tid,'0xabc','100',end,...mode]
const run=(a:string[])=>{const r=spawnSync(bin,a,{encoding:'utf8',windowsHide:true,timeout:30000,maxBuffer:16384});assert.ok(!r.error);assert.ok(r.status===0||r.status===5,r.stdout);assert.ok(!r.stdout.includes('PRIVATE_CANARY'));return JSON.parse(r.stdout)}
try{
 const p=save('mixed',[mk('Profile',99,{startTime:100}),chunk(105,[node(1,0,'(root)'),node(2,1,'Store.save'),node(3,2,'Store.save'),node(4,2,'FAKE_SECRET'),node(5,2,'https://test.invalid/PRIVATE_CANARY'),node(6,2,'ghp_PRIVATE_CANARYabcdef01234567890123456789')],[2,3,4,5,6],[5,7,11,13,17]),mk('Profile',99,{startTime:100},'other'),chunk(105,[node(1,0,'NeighborFunction')],[1],[53],'other')])
 const r=run(q(p));assert.equal(r.status,'ok');assert.equal(r.weightedIntervalUs,53);assert.equal(r.unlabeledLeafUs,41)
 assert.deepEqual(r.topSelf,[{node:3,functionName:'Store.save',selfEstimatedUs:7,inclusiveEstimatedUs:7},{node:2,functionName:'Store.save',selfEstimatedUs:5,inclusiveEstimatedUs:53}])
 assert.deepEqual(r.topInclusive,[r.topSelf[1],r.topSelf[0]]);assert.equal(r.eligibleNamedNodes,2);assert.equal(r.sampledNamedNodes,2)
 assert.ok(!JSON.stringify(r).match(/FAKE_SECRET|NeighborFunction|ghp_|test.invalid/))
 const exact=run(q(p,'153',['--symbol','Store.save']));assert.equal(exact.symbolSelfEstimatedUs,12);assert.equal(exact.symbolInclusiveEstimatedUs,53);assert.equal(Object.hasOwn(exact,'topSelf'),false)
 const noSafe=run(q(save('redacted',[mk('Profile',99,{startTime:100}),chunk(105,[node(1,0,'FAKE_SECRET')],[1],[53])])));assert.equal(noSafe.status,'partial');assert.equal(noSafe.topSelf,null);assert.equal(noSafe.unlabeledLeafUs,53)
 const broken=run(q(save('broken',[mk('Profile',99,{startTime:100}),chunk(105,[node(1,999,'Store.save')],[1],[53])])));assert.equal(broken.status,'partial');assert.equal(broken.topInclusive,null);assert.equal(broken.weightedIntervalUs,null)
 const wrong=run(q(p,'153',['--hotspots'],'8'));assert.equal(wrong.status,'partial');assert.equal(wrong.topSelf,null)
 // Near the dictionary ceiling, no unbounded raw name store or output; each
 // sample uses one of 131071 independent profile nodes. No actual app load.
 const es:any[]=[mk('Profile',0,{startTime:0})];let serial=1
 while(serial<=131072){const ns:any[]=[],samples:number[]=[],deltas:number[]=[],t=serial
  for(let j=0;j<1000&&serial<=131072;j++,serial++){const id=serial,name=id===1?'(root)':'Scope.module.renderStage.function'+String(id).padStart(6,'0');ns.push(node(id,id===1?0:1,name));if(id!==1){samples.push(id);deltas.push(1)}}
  es.push(chunk(t,ns,samples,deltas))
 }
 const scale=save('cap',es),measure=(kind:string)=>{const p=spawnSync('pwsh',['-NoProfile','-File',resolve('lab/measure-import.ps1'),'-Binary',bin,'-InputFile',scale,'-Kind',kind,'-EndUs','131071'],{encoding:'utf8',windowsHide:true,timeout:60000,maxBuffer:32768});assert.equal(p.status,0,p.stdout+p.stderr);return JSON.parse(p.stdout)}
 const ordinary=measure('stream-cpu'),hot=measure('stream-hotspots')
 assert.equal(hot.data.weightedIntervalUs,131071);assert.equal(hot.data.eligibleNamedNodes,131071);assert.equal(hot.data.sampledNamedNodes,131071);assert.equal(hot.data.unlabeledLeafUs,0);assert.ok(hot.data.nameBytes<=131072*64);assert.equal(hot.data.topSelf.length,8);assert.equal(hot.data.topInclusive.length,8);assert.equal(hot.data.topSelf[0].node,2);assert.equal(hot.data.topSelf[0].selfEstimatedUs,1);assert.equal(ordinary.data.weightedIntervalUs,hot.data.weightedIntervalUs)
 assert.ok(!JSON.stringify(hot.data).includes('PRIVATE_CANARY'))
 const file=join(out,'m31-hotspots-'+Date.now()+'.json');writeFileSync(file,JSON.stringify({utc:new Date().toISOString(),sha256:sha,privacyAndDuplicateNames:r,defaultExactNoNames:true,noEligibleUnknown:true,damagedUnknown:true,wrongOwnerUnknown:true,scale:{bytes:readFileSync(scale).length,ordinary,hot},notes:'Scale is structural synthetic 131072 profile nodes, not a browser benchmark; OS peak belongs to the separate transient native import process, not daemon.'},null,2)+'\n',{flag:'wx'});console.log(file,JSON.stringify({nodes:hot.data.eligibleNamedNodes,nameBytes:hot.data.nameBytes,ordinaryPeak:ordinary.observedOSPeakWorkingSetBytes,hotPeak:hot.observedOSPeakWorkingSetBytes,ordinaryMs:ordinary.ms,hotMs:hot.ms}))
}finally{for(const p of files){assert.equal(realpathSync.native(p),p);unlinkSync(p)}rmdirSync(dir)}
