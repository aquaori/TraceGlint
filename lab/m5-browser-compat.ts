// Optional second installed Chromium-family browser; small compatibility smoke only.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,readdirSync,writeFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {basename} from 'node:path'
import {bin} from './client.ts'
if(!process.env.CHROME_PATH)throw Error('Set CHROME_PATH to the alternate local Chromium-family executable.')
const cards=[];for(const id of ['e2e','m2-storage','m5-accessibility']){
 const old=new Set(readdirSync('output')),r=spawnSync(process.execPath,['lab/'+id+'.ts'],{windowsHide:true,encoding:'utf8',timeout:60000,env:{...process.env,TRACEGLINT_BIN:bin}});assert.equal(r.status,0,id+': '+String(r.error??r.stderr).slice(-900))
 const next=readdirSync('output').filter(s=>!old.has(s)&&s.startsWith(id+'-')&&s.endsWith('.json'));cards.push({id,ok:true,data:next})
}
const card=cards.find(x=>x.id==='m5-accessibility')!;assert.equal(card.data.length,1);const info=JSON.parse(readFileSync('output/'+card.data[0],'utf8'))
const file='output/m5-browser-compat-'+Date.now()+'.json';writeFileSync(file,JSON.stringify({utc:new Date().toISOString(),sha256:createHash('sha256').update(readFileSync(bin)).digest('hex'),executableName:basename(process.env.CHROME_PATH),browserReportedVersion:info.chrome,cards,scope:'Borrowed-mode E2E plus scoped storage/semantics only; no alternate browser certification for recorder, Chrome Trace Engine, profiler, or all M1-M5.'},null,2)+'\n',{flag:'wx'});console.log(file,info.chrome)
