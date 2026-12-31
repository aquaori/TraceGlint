// Run every local M2 card against one explicit executable; fail on old evidence.
import {spawnSync} from 'node:child_process'
import {resolve} from 'node:path'
import {readFileSync,readdirSync,writeFileSync,mkdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const bin=resolve(process.env.TRACEGLINT_BIN??('target/release/traceglint'+(process.platform==='win32'?'.exe':'')))
const digest=()=>createHash('sha256').update(readFileSync(bin)).digest('hex'),sha=digest()
const scripts=['dom','storage','streams','targets','control','records','layout']
mkdirSync('output',{recursive:true});const evidence=[]
for(const id of scripts){
 const old=new Set(readdirSync('output'));const p=spawnSync(process.execPath,['lab/m2-'+id+'.ts'],{env:{...process.env,TRACEGLINT_BIN:bin},windowsHide:true,encoding:'utf8',timeout:70000})
 if(p.error)throw p.error
 if(p.status!==0){console.error('Failed card',id,p.stderr);process.exit(p.status??1)}
 const added=readdirSync('output').filter(f=>!old.has(f)&&f.startsWith('m2-'+id+'-')&&f.endsWith('.json'))
 assert.equal(added.length,1);const doc=JSON.parse(readFileSync('output/'+added[0],'utf8'));assert.equal(doc.sha256,sha)
 evidence.push({card:id,raw:added[0],chrome:doc.chrome});console.log('pass',id,added[0])
}
assert.equal(digest(),sha);const bytes=readFileSync(bin).length;assert.ok(bytes<10_000_000)
const file='output/m2-suite-'+Date.now()+'.json';writeFileSync(file,JSON.stringify({utc:new Date().toISOString(),sha256:sha,bytes,MB:bytes/1e6,MiB:bytes/1048576,scope:'local functional capability gate T09–T14; not product-wide parity or competitive proof',evidence},null,2)+'\n',{flag:'wx'});console.log(file,sha,bytes)
