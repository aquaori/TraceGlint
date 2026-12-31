// One optimized executable, real Chromium, both deterministic workflow arms.
// Optional owner Aevia integration is deliberately not included in the public gate.
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {readFileSync,readdirSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
const bin=resolve(process.env.TRACEGLINT_BIN??('target/release/traceglint'+(process.platform==='win32'?'.exe':'')))
const digest=(bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex'),sha=()=>digest(readFileSync(bin)),fixed=sha(),reports=[]
for(const [name,seed] of [['program-watch','90210'],['agent-task','90210'],['agent-task','17629']]){
 const existing=new Set(readdirSync('output')),r=spawnSync(process.execPath,['lab/m8-'+name+'.ts'],{env:{...process.env,TRACEGLINT_BIN:bin,TRACEGLINT_TASK_SEED:seed},encoding:'utf8',timeout:120000,windowsHide:true,maxBuffer:1<<20})
 if(r.error)throw r.error;assert.equal(r.status,0,r.stderr+' '+r.stdout)
 const added=readdirSync('output').filter(f=>!existing.has(f)&&f.startsWith('m8-'+name+'-')&&f.endsWith('.json'));assert.equal(added.length,1)
 const raw=readFileSync('output/'+added[0]),doc=JSON.parse(raw.toString('utf8'));assert.equal(doc.sha256,fixed);assert.equal(sha(),fixed)
 reports.push({card:name,seed,file:added[0],reportSHA256:digest(raw)});console.log('pass',name,seed,added[0])
}
const p='output/m8-suite-'+Date.now()+'.json',bytes=readFileSync(bin).length;assert.ok(bytes<10000000)
writeFileSync(p,JSON.stringify({utc:new Date().toISOString(),sha256:fixed,bytes,reports,scope:'native frozen recipe, metadata watch, same-core deterministic task comparison; not model tokens, production app coverage or agent score'},null,2)+'\n',{flag:'wx'});console.log(p,fixed,bytes)
