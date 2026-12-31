// Re-run all withheld cases on one exact release, not older passing JSON.
import {spawnSync} from 'node:child_process'
import {resolve} from 'node:path'
import {readFileSync,readdirSync,writeFileSync,existsSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
const bin=resolve(process.env.TRACEGLINT_BIN??('target/release/traceglint'+(process.platform==='win32'?'.exe':''))),hash=()=>createHash('sha256').update(readFileSync(bin)).digest('hex'),sha=hash(),cards=[]
const ownerFixture=!!process.env.TRACEGLINT_AEVIA_ROOT&&existsSync('lab/m5-aevia.ts');if(process.env.TRACEGLINT_AEVIA_ROOT&&!ownerFixture)throw Error('Optional owner Aevia harness is not included in this source distribution. Unset TRACEGLINT_AEVIA_ROOT to run the public suite.')
for(const name of [...(ownerFixture?['aevia']:[]),...(process.env.TRACEGLINT_TODOMVC_GIT?['todomvc']:[]),'accessibility','compiler','control','lifecycle','errors','import',...(process.platform==='win32'?['scale']:[]),'record-cancel']){
 const old=new Set(readdirSync('output'));const r=spawnSync(process.execPath,['lab/m5-'+name+'.ts',...(name==='lifecycle'?['--nested']:[])],{windowsHide:true,env:{...process.env,TRACEGLINT_BIN:bin},timeout:105000,maxBuffer:1<<19,encoding:'utf8'})
 assert.ok(!r.error);assert.equal(r.status,0,name+' '+r.stderr+' '+r.stdout.slice(-1500))
 const fresh=readdirSync('output').filter(s=>!old.has(s)&&s.startsWith('m5-'+name+'-')&&s.endsWith('.json'));assert.equal(fresh.length,1,JSON.stringify(fresh));const doc=JSON.parse(readFileSync('output/'+fresh[0],'utf8'));assert.equal(doc.sha256,sha);cards.push({case:name,file:fresh[0]});console.log('pass',name,fresh[0])
}
assert.equal(hash(),sha);const bytes=readFileSync(bin).length;assert.ok(bytes<10_000_000);const fp='output/m5-suite-'+Date.now()+'.json';writeFileSync(fp,JSON.stringify({utc:new Date().toISOString(),sha256:sha,bytes,decimalMB:bytes/1e6,MiB:bytes/(1<<20),cards,publicUpstreamApp:process.env.TRACEGLINT_TODOMVC_GIT?'pinned TodoMVC exercised':'not exercised; pinned external fixture not configured',externalApp:ownerFixture?"Aevia exercised":"not exercised; external fixture not configured",sameImplementer:true,blindedHumanAudit:false},null,2)+'\n',{flag:'wx'});console.log(fp,sha,bytes)