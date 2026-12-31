// Re-run each preview case against the same optimized local executable. No downloading or publication.
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {readFileSync,readdirSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import assert from 'node:assert/strict'
const bin=resolve(process.env.TRACEGLINT_BIN??('target/release/traceglint'+(process.platform==='win32'?'.exe':'')))
const digest=()=>createHash('sha256').update(readFileSync(bin)).digest('hex'),hash=digest(),cases=[]
for(const name of ['scope','glint','batch','case','response','actual-values','console-values','debug-values']){
 const pattern=new RegExp('^m6-'+name+'-[0-9]+\\.json$'),before=new Set(readdirSync('output').filter(s=>pattern.test(s)))
 const out=spawnSync(process.execPath,['lab/m6-'+name+'.ts'],{env:{...process.env,TRACEGLINT_BIN:bin},windowsHide:true,timeout:100000,maxBuffer:1<<18,encoding:'utf8'})
 if(out.error)throw out.error;assert.equal(out.status,0,name+' '+out.stderr+' '+out.stdout.slice(-500))
 const added=readdirSync('output').filter(s=>pattern.test(s)&&!before.has(s));assert.equal(added.length,1)
 const raw=readFileSync('output/'+added[0]),card=JSON.parse(raw.toString('utf8'));assert.equal(card.binarySHA256??card.sha256,hash)
 assert.equal(digest(),hash,'binary changed during qualification');cases.push({case:name,file:added[0],reportSHA256:createHash('sha256').update(raw).digest('hex')});console.log('pass',name,added[0])
}
const p='output/m6-suite-'+Date.now()+'.json';writeFileSync(p,JSON.stringify({utc:new Date().toISOString(),binarySHA256:hash,bytes:readFileSync(bin).length,cases,scope:'Fresh synthetic loopback cases only. SDK npm/MCP packing, M1–M5, real app and resource qualifications run separately.'},null,2)+'\n',{flag:'wx'});console.log(p,hash)
