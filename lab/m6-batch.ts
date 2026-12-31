// Functional ordinary pagination/atomicity at the documented minimum view budget.
// Bounded local workload only. The four-result user contract must never promise an already-evicted ref.
import assert from 'node:assert/strict'
import {execFileSync,spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {setTimeout as delay} from 'node:timers/promises'
import {fixture,target} from './browser.ts'
import {bin} from './client.ts'
const baseline=process.env.TRACEGLINT_EXPECT_OLD_BATCH==='1'
const f=await fixture((_,s)=>s.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,">ok'))
const env={...process.env,TRACEGLINT_VIEW_BYTES:'8192',TRACEGLINT_SESSION:''}
const go=(args:string[])=>{const p=spawnSync(bin,args,{encoding:'utf8',windowsHide:true,timeout:6000,env});if(p.error)throw p.error;return {code:p.status,v:JSON.parse(p.stdout)}}
try{const x=go(['attach','--port',String(f.port)]);assert.equal(x.code,0);env.TRACEGLINT_SESSION=x.v.session
 try{assert.equal(go(['bind',(await target(f.page)).targetId]).code,0);const id=String(go(['start','40']).v.run)
  await f.page.evaluate(()=>{for(let i=0;i<32;i++)console.info('local fixture')});for(let i=0;i<40;i++){if(go(['status']).v.runs.find((r:any)=>String(r.run)===id)?.coverage?.console===32)break;await delay(25)}assert.equal(go(['stop',id]).code,0)
  const ref=go(['query',id,'console.events | count']).v.ref;const inspect=(r:string)=>go(['inspect',r])
  const plan=(n:number)=>['seq','epoch','atMs','level'].map(k=>({source:'console.events',steps:[{select:[k]},{take:n}]}))
  const over=go(['batch',id,JSON.stringify(plan(28))]);let staleBeforeReply=0;let refused=false;let priorKept=false
  if(baseline){assert.equal(over.code,0);staleBeforeReply=over.v.results.filter((r:any)=>inspect(r.ref).v.error?.code==='EVICTED').length;assert.ok(staleBeforeReply>0)}
  else{assert.equal(over.v.error?.code,'VIEW_BUDGET');refused=true;assert.equal(inspect(ref).v.rows[0].count,32);priorKept=true
   const missing=go(['batch',id,JSON.stringify([{source:'console.events',steps:['count']},{source:'transport.messages',steps:['count']}])]);assert.equal(missing.v.error?.code,'NOT_CAPTURED');assert.equal(inspect(ref).v.rows[0].count,32)
  }
  const fit=go(['batch',id,JSON.stringify(plan(1))]);assert.equal(fit.code,0);const valid=fit.v.results.every((r:any)=>inspect(r.ref).v.returned===1);assert.ok(valid)
  const name='output/m6-batch-'+Date.now()+'.json';writeFileSync(name,JSON.stringify({utc:new Date().toISOString(),binarySHA256:createHash('sha256').update(readFileSync(bin)).digest('hex'),viewBudget:8192,events:32,returnedStaleBeforeAnyOtherQuery:staleBeforeReply,oversizedBatchRefused:refused,priorRefPreserved:priorKept,smallBatchReferencesImmediatelyUsable:valid,baseline},null,2)+'\n',{flag:'wx'});console.log(name,{baseline,staleBeforeReply,refused,priorKept,valid})
 }finally{go(['detach'])}
}finally{await f.close()}
