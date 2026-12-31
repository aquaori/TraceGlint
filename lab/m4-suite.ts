// Fixed release across functional and resource cards. The official comparator
// is local-only, test-only; never implicitly install it or access the network.
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {readFileSync,readdirSync,writeFileSync} from 'node:fs'
import {bin} from './client.ts'
const sha=()=>createHash('sha256').update(readFileSync(bin)).digest('hex'),start=sha(),evidence=[]
for(const id of ['trace','heap','capture-resource','memory']){
 const old=new Set(readdirSync('output'));const ps=id==='memory'
 const p=spawnSync(ps?'pwsh':process.execPath,ps?['-NoProfile','-NonInteractive','-File','lab/m4-memory.ps1']:['lab/m4-'+id+'.ts'],{env:{...process.env,TRACEGLINT_BIN:bin},windowsHide:true,encoding:'utf8',timeout:140000})
 if(p.error)throw p.error;if(p.status!==0){console.error('M4 card failed',id,p.stderr,p.stdout.slice(-250));process.exit(p.status??1)}
 const names=readdirSync('output').filter(s=>!old.has(s)&&new RegExp('^m4-'+id+'-[0-9]+\\.json$').test(s));assert.equal(names.length,1);const raw=JSON.parse(readFileSync('output/'+names[0],'utf8'));assert.equal(raw.sha256,start);evidence.push({card:id,file:names[0]});console.log('pass',id,names[0])
}
assert.equal(sha(),start);const bytes=readFileSync(bin).length;assert.ok(bytes<10000000);const path='output/m4-suite-'+Date.now()+'.json';writeFileSync(path,JSON.stringify({utc:new Date().toISOString(),sha256:start,bytes,MB:bytes/1e6,MiB:bytes/1048576,evidence,scope:'T19/T20 local acceptance against real Chrome recordings with resource screens, not full DevTools parity or general performance proof.'},null,2)+'\n',{flag:'wx'});console.log(path,bytes)
