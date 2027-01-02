// Invoke the exact public example as an external developer would. This is
// reproducible deterministic qualification, not an independent agent trial.
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {readFileSync,writeFileSync,realpathSync} from 'node:fs'
import {resolve} from 'node:path'
import {createHash} from 'node:crypto'
import {bin} from './client.ts'
const exe=realpathSync.native(bin),sha=createHash('sha256').update(readFileSync(exe)).digest('hex'),prefix=resolve(process.env.TRACEGLINT_MCP_PREFIX??'output/m6-official-mcp-oracle')
const results=[]
for(const mode of ['cli','sdk','mcp','glint']){
 const run=spawnSync(process.execPath,['examples/save-investigation.mjs','--exe',exe,'--sha256',sha,'--mode',mode,...(mode==='mcp'?['--mcp-root',prefix]:[])],{encoding:'utf8',windowsHide:true,timeout:120000,maxBuffer:32000,env:{...process.env,TRACEGLINT_SESSION:undefined}})
 assert.ifError(run.error);assert.equal(run.status,0,run.stderr);assert.equal(run.stderr,'')
 const value=JSON.parse(run.stdout)
 assert.equal(value.mode,mode);assert.doesNotMatch(run.stdout,/TRACEGLINT_SESSION|browserEndpoint|targetId|session":/);assert.equal(value.before.evidence.requests,1);assert.equal(value.after.evidence.requests,1);assert.equal(value.before.evidence.httpErrors,1);assert.equal(value.after.evidence.httpErrors,0)
 assert.equal(value.before.httpStatusFromDriver,409);assert.equal(value.after.httpStatusFromDriver,204)
 assert.deepEqual(value.before.independentDisk.before,{version:2,text:'Other editor update'})
 assert.deepEqual(value.before.independentDisk.after,value.before.independentDisk.before)
 assert.equal(value.before.reload,'Other editor update');assert.deepEqual(value.after.independentDisk.after,{version:3,text:'My revised note'});assert.equal(value.after.reload,'My revised note')
 assert.equal(value.before.cleanupConfirmed,true);assert.equal(value.after.cleanupConfirmed,true)
 assert.equal(value.before.evidence.httpStatus,mode==='cli'||mode==='glint'?409:null);assert.equal(value.after.evidence.httpStatus,mode==='cli'||mode==='glint'?204:null)
 assert.deepEqual(value.serverAttempts.map((a:any)=>a.status),[204,409,204])
 results.push(value)
}
const receipt='output/m64-save-example-'+Date.now()+'.json'
writeFileSync(receipt,JSON.stringify({schema:'traceglint.m64-save-example.v1',nativeSHA256:sha,results,scope:'Deterministic exact example invocation; top-level operation counts and first sealed evidence wall, not Agent success, tokens or comparison.'},null,2)+'\n',{flag:'wx'})
console.log(JSON.stringify({receipt,results:results.map(r=>({mode:r.mode,before:r.before.observerOperationsBeforeResult.length,after:r.after.observerOperationsBeforeResult.length,beforeMs:r.before.firstTraceGlintEvidenceMs,afterMs:r.after.firstTraceGlintEvidenceMs,actual:[r.before.httpStatusFromDriver,r.after.httpStatusFromDriver],final:r.finalPersisted,cleanup:r.before.cleanupConfirmed&&r.after.cleanupConfirmed}))}))
