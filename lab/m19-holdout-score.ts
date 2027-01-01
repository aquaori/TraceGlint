// Independent oracle evaluation AFTER the blind agent has finalized its answers.
// Reads only the fixture's explicit receipt and named files in its own scratch.
import assert from 'node:assert/strict'
import {resolve,dirname,basename,join} from 'node:path'
import {readFileSync,lstatSync,realpathSync,writeFileSync} from 'node:fs'
const output=realpathSync.native('output')
const oraclePath=resolve(process.argv[2]??'')
assert.equal(dirname(oraclePath),output);assert.match(basename(oraclePath),/^blind-oracle-\d+-[a-f0-9]{8}\.json$/)
function localJson(path:string,dir:string,limit:number){
 const s=lstatSync(path,{throwIfNoEntry:false});if(!s)return {missing:true,value:null}
 assert.ok(s.isFile()&&!s.isSymbolicLink()&&s.size<=limit&&dirname(realpathSync.native(path))===dir)
 const b=readFileSync(path),text=b[0]===255&&b[1]===254?b.subarray(2).toString('utf16le'):b.toString('utf8').replace(/^\uFEFF/,'')
 try{return {missing:false,value:JSON.parse(text)}}catch{return {missing:false,value:null}}
}
const oracle=localJson(oraclePath,output,65536).value
assert.ok(oracle?.cases?.length===4)
const scratch=realpathSync.native(oracle.scratch),kit=realpathSync.native(oracle.kit)
assert.equal(dirname(scratch),output);assert.equal(dirname(kit),output);assert.equal(basename(scratch),'blind-scratch-'+oracle.id);assert.equal(basename(kit),'blind-kit-'+oracle.id)
const config=localJson(join(kit,'task.json'),kit,4096).value
const answers=localJson(join(scratch,'answers.json'),scratch,32768).value
const submitted=Array.isArray(answers?.cases)?answers.cases.filter((a:any)=>Number.isInteger(a?.case)&&a.case>=1&&a.case<=4):[]
function networkProof(doc:any,c:any,target:string){
 if(!doc||doc.source!=='network.requests'||doc.target!==target||doc.state!=='done'||doc.cleanup!==true||!Array.isArray(doc.rows))return {usable:false,complete:false,counts:false,status:false,code:false}
 const complete=doc.status==='ok'&&doc.coverage?.gaps===0&&doc.coverage?.dropped===0&&doc.coverage?.pending===0
 const rows=doc.rows
 const relevant=rows.filter((r:any)=>r?.method==='PUT'||r?.path==='/api/save/'+c.number)
 // A lone same-status response without a witnessed save route/method is not
 // evidence that the save occurred. For no-action case require the entire
 // complete capture had zero HTTP requests, not a potentially arbitrary filter.
 const counts=complete&&doc.truncated!==true&&(c.writes.length===0?doc.coverage.requests===0&&rows.length===0:c.writes.length===relevant.length)
 const status=c.writes.length===0?counts:relevant.some((r:any)=>r.status===c.writes[0].status)
 const code=c.writes.length===0?counts:relevant.some((r:any)=>r.code===c.writes[0].code)
 return {usable:true,complete,counts,status,code,run:doc.run}
}
const rows=oracle.cases.map((c:any)=>{
 const matches=submitted.filter((a:any)=>a.case===c.number),a=matches.length===1?matches[0]:null
 const truth={disposition:c.persisted===c.expected?'persisted':'not-persisted',reasonKind:c.variant,sends:c.writes.length,httpStatus:c.writes[0]?.status??null,businessCode:c.writes[0]?.code??null,afterReload:c.visibleAfterReload?.persistedVisible??null,hit:c.actualHit}
 const n=localJson(join(scratch,'case'+c.number+'-network.json'),scratch,32768).value
 const h=localJson(join(scratch,'case'+c.number+'-hit.json'),scratch,32768).value
 const u=localJson(join(scratch,'case'+c.number+'-ui.json'),scratch,32768).value
 const net=networkProof(n,c,config.targetId),ui=u?.case===c.number&&u?.persistedVisible===truth.afterReload&&truth.afterReload!==null
 const hit=c.variant==='interaction'?h?.relation==='other'&&c.actualHit==='overlay':null
 const disposition=a?.disposition===truth.disposition,reason=a?.reasonKind===truth.reasonKind
 const sends=a?.sends===truth.sends,status=a?.httpStatus===truth.httpStatus,code=a?.businessCode===truth.businessCode,post=a?.afterReload===truth.afterReload&&truth.afterReload!==null
 // Code not observed is distinct from a false code. Require selected code
 // evidence in the business-rejection task (HTTP success is insufficient).
 const codeRequired=c.variant==='business'
 const coreOracleComplete=c.opened&&c.clicks===1&&c.reloads===1&&c.visibleAfterReload?.persistedVisible===c.persisted
 const evidenceComplete=net.usable&&net.complete&&net.counts&&net.status&&ui&&(!codeRequired||net.code)&& (c.variant!=='interaction'||hit===true)
 return {case:c.number,truth,answer:a?{disposition:a.disposition??null,reasonKind:a.reasonKind??null,sends:a.sends??null,httpStatus:a.httpStatus??null,businessCode:a.businessCode??null,afterReload:a.afterReload??null,explanation:typeof a.explanation==='string'?a.explanation.slice(0,1200):null}:null,
   coreOracleComplete,correct:{disposition,reason,sends,httpStatus:status,businessCode:code,afterReload:post},falsePersisted:a?.disposition==='persisted'&&truth.disposition!=='persisted',abstained:a?.disposition==='unknown',
   evidence:{network:net,ui,interactionHit:hit,requiredEvidenceComplete:evidenceComplete},verifiedDiagnosis:coreOracleComplete&&disposition&&reason&&sends&&status&&post&&(!codeRequired||code)&&evidenceComplete}
})
const sum=(f:(r:typeof rows[number])=>boolean)=>rows.filter(f).length
const summary={cases:4,submitted:submitted.length,validOracleCases:sum(r=>r.coreOracleComplete),correctDisposition:sum(r=>r.correct.disposition),correctReasonKind:sum(r=>r.correct.reason),correctSends:sum(r=>r.correct.sends),correctHttpStatus:sum(r=>r.correct.httpStatus),correctReload:sum(r=>r.correct.afterReload),falsePersisted:sum(r=>r.falsePersisted),abstentions:sum(r=>r.abstained),verifiedNetwork:sum(r=>r.evidence.network.usable&&r.evidence.network.complete&&r.evidence.network.counts&&r.evidence.network.status),verifiedUi:sum(r=>r.evidence.ui),completeEvidence:sum(r=>r.evidence.requiredEvidenceComplete),verifiedDiagnosis:sum(r=>r.verifiedDiagnosis),actualClicks:oracle.cases.reduce((n:number,c:any)=>n+c.clicks,0),actualReloads:oracle.cases.reduce((n:number,c:any)=>n+c.reloads,0)}
const dest=join(output,'blind-score-'+oracle.id+'.json');writeFileSync(dest,JSON.stringify({utc:new Date().toISOString(),sha256:oracle.sha256,finishReason:oracle.finishReason,summary,rows,limitations:['Protocol-blinded by instruction and isolated kit, not an adversarial file-access sandbox. The evaluator did not receive the submitted answer before the variant was randomized.','Evidence files are checked for target, terminal scope/coverage and agreement with independent fixture truth; evidence files are not cryptographically authenticated.','Only diagnosis of four local fixture variants; no claim about full agent repair, real applications, model tokens, competitor superiority or general success rate.']},null,2)+'\n',{flag:'wx'})
console.log(dest,JSON.stringify(summary))
