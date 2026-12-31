// Independent compare contract: a wider worker scope, a ledger vs transport,
// or a different selected application operation cannot silently compare equal.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {fixture,target} from './browser.ts'
import {attach,bin} from './client.ts'
const lab=await fixture((q,r)=>r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><p>scope fixture</p>')),cases:any[]=[]
try{const client=attach(lab.port);try{await client.asyncCmd(['bind',(await target(lab.page)).targetId])
 const run=async(flags:string[])=>{const start=await client.asyncCmd(['start','60',...flags]);const id=String(start.run);await client.asyncCmd(['stop',id],[0,5]);return id}
 const pair=async(name:string,before:string,after:string,needReject:boolean)=>{const got=await client.asyncCmd(['compare',before,after],[0,2,5]);const rejected=got.error?.code==='INCOMPARABLE_SCOPE';cases.push({name,expectedRejected:needReject,actuallyRejected:rejected,result:got.error?.code??got.status});return got}
 const base=await run(['--targets']),nested=await run(['--targets','--nested']);await pair('direct workers vs two-level workers',base,nested,true)
 await pair('same explicit two-level scope with separate run IDs',nested,await run(['--targets','--nested']),false)
 const stream=await run(['--stream','/operation','--json-id','op']),corr=await run(['--correlate','/operation','7']);await pair('transport-only vs application ledger',stream,corr,true)
 const other=await run(['--correlate','/operation','8']);await pair('ledger op 7 vs ledger op 8',corr,other,true);await pair('same ledger op, no business result invented',other,await run(['--correlate','/operation','8']),false)
 }finally{await client.asyncCmd(['detach'])}}finally{await lab.close()}
const mismatch=cases.filter(x=>x.expectedRejected!==x.actuallyRejected),f='output/m6-scope-'+Date.now()+'.json';writeFileSync(f,JSON.stringify({utc:new Date().toISOString(),sha256:createHash('sha256').update(readFileSync(bin)).digest('hex'),cases,mismatches:mismatch.length},null,2)+'\n',{flag:'wx'});console.log(f,JSON.stringify(cases));if(!process.argv.includes('--observe'))assert.equal(mismatch.length,0)
