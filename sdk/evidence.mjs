// Local, dependency-free evidence reader and separately granted one-use investigation.
// The Rust runtime owns semantics. No shell, attach, navigation, generic command, raw CDP or mutation API.
import {execFile,spawn} from 'node:child_process'
import {promisify} from 'node:util'
import {createHash,randomUUID} from 'node:crypto'
import {createReadStream} from 'node:fs'
import {lstat,realpath,mkdtemp,writeFile,readFile,unlink,rmdir} from 'node:fs/promises'
import {isAbsolute,join,dirname} from 'node:path'
import {tmpdir} from 'node:os'
import {createConnection} from 'node:net'
const fileExec=promisify(execFile),counts=['requests','console','httpErrors','finished','redirects','cancelled','failed'],cov=['dropped','gaps','pending','excluded'],scope2=['targets','nestedTargets','stream','scalarStreamProjection','correlationLedger']
const frozen=Object.freeze,states=new Set(['done','cancelled','expired','target_closed','scope_changed','disconnected'])
export class EvidenceError extends Error{constructor(code,location){super('TraceGlint evidence: '+code);this.name='EvidenceError';this.code=code;if(location)this.location=frozen(location)}}
const stop=(c,location)=>{throw new EvidenceError(c,location)}
const obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)
const int=(v,positive=false)=>{if(!Number.isSafeInteger(v)||v<(positive?1:0))stop('INVALID_EVIDENCE');return v}
const flag=v=>{if(typeof v!=='boolean')stop('INVALID_EVIDENCE');return v}
const map=(v,keys,fn)=>{if(!obj(v))stop('INVALID_EVIDENCE');return frozen(Object.fromEntries(keys.map(k=>[k,fn(v[k])])))}
const json=raw=>{if(typeof raw!=='string'||Buffer.byteLength(raw)>8192)stop('INVALID_EVIDENCE');try{return JSON.parse(raw)}catch{stop('INVALID_EVIDENCE')}}
function summary(x){
 if(!obj(x)||x.schema!=='traceglint.summary.v1'||!['ok','partial'].includes(x.status)||!states.has(x.state)||!obj(x.scope))stop('INVALID_EVIDENCE')
 const run=int(x.run,true),epochs=int(x.epochs),cleanup=flag(x.cleanup),selective=x.scope.contract===7,queryMetadataAllowed=x.scope.contract===8
 const covered=map(x.coverage,cov,int),urlExcluded=x.coverage.transportUrlExcluded===undefined?undefined:int(x.coverage.transportUrlExcluded)
 if(urlExcluded!==undefined&&(x.scope.stream!==true||urlExcluded>0&&x.status==='ok'))stop('INCONSISTENT_EVIDENCE')
 const coverage=frozen({...covered,...(urlExcluded===undefined?{}:{transportUrlExcluded:urlExcluded})})
 if(queryMetadataAllowed?(x.scope.queryMetadataAllowed!==true||urlExcluded===undefined):Object.hasOwn(x.scope,'queryMetadataAllowed'))stop('INCONSISTENT_EVIDENCE')
 const networkEnabled=selective?flag(x.scope.networkEnabled):true,consoleEnabled=selective?flag(x.scope.consoleEnabled):true
 if(selective?networkEnabled===consoleEnabled:Object.hasOwn(x.scope,'networkEnabled')||Object.hasOwn(x.scope,'consoleEnabled'))stop('INCONSISTENT_EVIDENCE')
 if(!obj(x.counts))stop('INVALID_EVIDENCE')
 const c=frozen(Object.fromEntries(counts.map(k=>{const enabled=k==='console'?consoleEnabled:networkEnabled,v=x.counts[k];if(enabled)return[k,int(v)];if(v!==null)stop('INCONSISTENT_EVIDENCE');return[k,null]})))
 if(x.scope.mainFrame!==true||(networkEnabled?(c.httpErrors>c.requests||c.finished+c.redirects+c.cancelled+c.failed>c.requests):coverage.pending!==0))stop('INVALID_EVIDENCE')
 if(x.status==='ok'&&(!cleanup||x.state!=='done'||coverage.dropped||coverage.gaps||coverage.pending))stop('INCONSISTENT_EVIDENCE')
 let extended=null;if([2,3,4,5,6,7,8].includes(x.scope.contract)){
  const contract=x.scope.contract,hasMatch=contract===3,byHttp=x.scope.responseValueRequested??false,byConsole=x.scope.consoleValueRequested??false,byStream=x.scope.streamValueRequested??false
  const values=Number(byHttp)+Number(byConsole)+Number(byStream)
  if(typeof byHttp!=='boolean'||typeof byConsole!=='boolean'||typeof byStream!=='boolean'||(x.scope.responseMatchRequested??false)!==hasMatch
    ||(contract===6?values<2:contract===5?values!==1||!byStream:contract===4?values!==1||byStream:values!==0)
    ||((hasMatch||values>0)&&x.scope.integerCodeRequested!==false))stop('INCONSISTENT_EVIDENCE')
  extended=frozen({...map(x.scope,scope2,flag),responseMatchRequested:hasMatch,responseValueRequested:byHttp,consoleValueRequested:byConsole,streamValueRequested:byStream})
  if((extended.nestedTargets&&!extended.targets)||((extended.scalarStreamProjection||extended.correlationLedger)&&!extended.stream)||(byStream&&(!extended.stream||extended.scalarStreamProjection||extended.correlationLedger))
    ||contract===6&&(extended.stream!==byStream||extended.targets||extended.scalarStreamProjection||extended.correlationLedger||x.scope.additionalOrigin!==false||!['responseValueRequested','consoleValueRequested','streamValueRequested'].every(k=>typeof x.scope[k]==='boolean'))
    ||contract===7&&(Object.values(extended).some(Boolean)||x.scope.additionalOrigin!==false||x.scope.integerCodeRequested!==false||!['responseMatchRequested','responseValueRequested','consoleValueRequested','streamValueRequested'].every(k=>x.scope[k]===false))
    ||contract===8&&(!extended.stream||Object.entries(extended).some(([k,v])=>k!=='stream'&&v)||x.scope.additionalOrigin!==false||x.scope.integerCodeRequested!==false||!['responseMatchRequested','responseValueRequested','consoleValueRequested','streamValueRequested'].every(k=>x.scope[k]===false)))stop('INCONSISTENT_EVIDENCE')
 }
 else if(x.scope.contract!==undefined)stop('UNSUPPORTED_CONTRACT')
 return frozen({schema:x.schema,run,epochs,state:x.state,status:x.status,cleanup,counts:c,coverage,scope:frozen({mainFrame:true,additionalOrigin:flag(x.scope.additionalOrigin),integerCodeRequested:flag(x.scope.integerCodeRequested),networkEnabled,consoleEnabled,queryMetadataAllowed,extended}),businessVerdict:'unknown'})
}
/** Pure scalar projection. Unknown keys are never copied; no file reads. */
export const parseSealedSummary=raw=>summary(json(raw))
const deepFreeze=v=>{if(v!==null&&typeof v==='object'){for(const z of Object.values(v))deepFreeze(z);frozen(v)}return v}
function diagnostic(v,depth=0){if(depth>5)stop('INVALID_EVIDENCE');if(v===null||typeof v==='boolean')return;if(typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<=1e9)return;if(typeof v==='string'&&Buffer.byteLength(v)<=128)return;if(Array.isArray(v)&&v.length<=8){for(const e of v)diagnostic(e,depth+1);return}if(obj(v)&&Object.keys(v).length<=8){for(const [key,val] of Object.entries(v)){if(!/^[A-Za-z][A-Za-z0-9_]{0,23}$/.test(key)||['constructor','prototype'].includes(key.toLowerCase()))stop('INVALID_EVIDENCE');diagnostic(val,depth+1)}return}stop('INVALID_EVIDENCE')}
function valueProjection(v){if(!obj(v)||Object.keys(v).sort().join(',')!=='complete,issueCount,issues,value'||typeof v.complete!=='boolean'||!Array.isArray(v.issues)||v.issues.length>10||int(v.issueCount)<v.issues.length||v.complete!==(v.issueCount===0)||Buffer.byteLength(JSON.stringify(v))>2048)stop('INVALID_EVIDENCE');for(const i of v.issues)if(!obj(i)||Object.keys(i).sort().join(',')!=='path,reason'||typeof i.path!=='string'||!/^\$(?:\.[A-Za-z][A-Za-z0-9_]{0,23}|\[[0-7]\]){0,8}$/.test(i.path)||!['missing','type-mismatch','item-limit','not-by-value','text-limit','output-limit','redacted','node-limit','number-limit'].includes(i.reason))stop('INVALID_EVIDENCE');diagnostic(v.value);return deepFreeze(v)}
const numbers=new Set(['status','wireStatus','durationMs','bytes','hop','epoch','atMs','seq'])
const perSource={'network.requests':{fields:[...numbers,'outcome','method','failureKind','responseMatches']},'console.events':{fields:['atMs','seq','epoch','level']}}
const labels={outcome:['finished','failed','cancelled','redirect','pending'],method:['GET','POST','PUT','PATCH','DELETE','HEAD','OPTIONS'],failureKind:['cancelled','browser-policy','offline','connection-refused','name-resolution','network-changed','connection-interrupted','timeout','unknown'],level:['log','info','warning','error','debug','exception']}
function countPlan(q){
 if(!obj(q)||typeof q.source!=='string'||!Object.hasOwn(perSource,q.source)||Object.keys(q).some(k=>!['source','where'].includes(k)))stop('INVALID_PLAN')
 const steps=[];if(q.where!==undefined){const w=q.where;if(!obj(w)||Object.keys(w).sort().join(',')!=='field,op,value'||!perSource[q.source].fields.includes(w.field))stop('INVALID_PLAN')
  if(numbers.has(w.field)){if(!['==','!=','>=','<=','>','<'].includes(w.op)||!Number.isFinite(w.value)||w.value<0||w.value>Number.MAX_SAFE_INTEGER)stop('INVALID_PLAN')}
  else if(w.field==='responseMatches'){if(!['==','!='].includes(w.op)||typeof w.value!=='boolean')stop('INVALID_PLAN')}
  else if(!['==','!='].includes(w.op)||!labels[w.field]?.includes(w.value))stop('INVALID_PLAN')
  steps.push({where:[w.field,w.op,w.value]})
 }steps.push('count');return {source:q.source,steps}
}
function aggregatePlan(q){
 if(!obj(q)||Object.keys(q).some(k=>!['source','where','window','group','summarize'].includes(k))||Number(Object.hasOwn(q,'group'))+Number(Object.hasOwn(q,'summarize'))!==1)stop('INVALID_PLAN')
 const checked=countPlan({source:q.source,...(q.where===undefined?{}:{where:q.where})});checked.steps.pop()
 if(q.window!==undefined){const w=q.window;if(!Array.isArray(w)||w.length!==2||w.some(v=>!Number.isSafeInteger(v)||v<0||v>300000)||w[0]>=w[1])stop('INVALID_PLAN');checked.steps.push({window:[...w]})}
 if(q.group!==undefined){const permitted=q.source==='network.requests'?['statusClass','outcome','method']:['level'];if(!permitted.includes(q.group))stop('INVALID_PLAN');checked.steps.push({group:q.group})}
 else if(q.source==='network.requests'&&['bytes','durationMs'].includes(q.summarize))checked.steps.push({summarize:q.summarize})
 else stop('INVALID_PLAN')
 return checked
}
const bases=['whole-run','isolated-pending-http','incomplete','not-captured']
function sourceProof(x,s){
 const present=['sourceStatus','sourceComplete','completenessBasis','runStatus'].filter(k=>Object.hasOwn(x,k)).length
 if(!present){const ok=s.status==='ok'&&x.status==='ok'&&!int(x.unknown);return {runStatus:s.status,sourceStatus:ok?'ok':'partial',sourceComplete:ok,completenessBasis:ok?'whole-run':'incomplete'}}
 if(present!==4||x.runStatus!==s.status||!['ok','partial'].includes(x.sourceStatus)||typeof x.sourceComplete!=='boolean'||!bases.slice(0,3).includes(x.completenessBasis))stop('INVALID_EVIDENCE')
 if(x.sourceComplete!==(x.completenessBasis!=='incomplete')||x.sourceStatus==='ok'&&(!x.sourceComplete||int(x.unknown)!==0))stop('INCONSISTENT_EVIDENCE')
 if(x.completenessBasis==='whole-run'&&s.status!=='ok')stop('INCONSISTENT_EVIDENCE')
 if(x.completenessBasis==='isolated-pending-http'){
  const e=s.scope.extended
  if(s.status!=='partial'||s.state!=='done'||!s.cleanup||s.epochs!==1||!s.coverage.pending||s.coverage.gaps||s.coverage.dropped||s.scope.additionalOrigin||s.scope.integerCodeRequested||!e||e.targets||e.correlationLedger||e.scalarStreamProjection||e.responseMatchRequested||e.responseValueRequested||e.consoleValueRequested||e.streamValueRequested||x.source!=='console.events'||x.coverage?.defaultContextStable!==true)stop('INCONSISTENT_EVIDENCE')
 }
 return {runStatus:x.runStatus,sourceStatus:x.sourceStatus,sourceComplete:x.sourceComplete,completenessBasis:x.completenessBasis}
}
function aggregateResult(q,x,s){
 if(x.run!==s.run||x.source!==q.source||x.state!==s.state||!Array.isArray(x.rows)||x.truncated!==false||x.offset!==0||x.returned!==x.rows.length||x.viewRows!==x.rows.length)stop('INVALID_EVIDENCE')
 const unknown=int(x.unknown),matched=int(x.matched),base={run:s.run,source:q.source,matched,unknown,status:s.status==='ok'&&x.status==='ok'&&!unknown?'ok':'partial',...sourceProof(x,s),coverage:s.coverage,businessVerdict:'unknown'}
 if(q.group!==undefined){const labelsFor=q.group==='statusClass'?['1xx','2xx','3xx','4xx','5xx']:labels[q.group],allowed=new Set([...labelsFor,'unknown','other']);let total=0,last=''
  const buckets=x.rows.map(r=>{if(!obj(r)||!allowed.has(r.bucket)||r.bucket<=last)stop('INVALID_EVIDENCE');last=r.bucket;const count=int(r.count,true);total+=count;return frozen({bucket:r.bucket,count})})
  if(total!==matched)stop('INVALID_EVIDENCE');return frozen({...base,kind:'group',field:q.group,buckets:frozen(buckets)})
 }
 const r=x.rows[0];if(x.rows.length!==1||!obj(r)||r.field!==q.summarize)stop('INVALID_EVIDENCE')
 const observed=int(r.observed),missing=int(r.missing);if(observed+missing!==matched||unknown<missing)stop('INVALID_EVIDENCE')
 if(observed===0?!(r.min===null&&r.max===null&&r.mean===null):![r.min,r.mean,r.max].every(n=>Number.isFinite(n)&&n>=0)||r.min>r.mean||r.mean>r.max)stop('INVALID_EVIDENCE')
 return frozen({...base,kind:'statistics',field:r.field,observed,missing,min:r.min,max:r.max,mean:r.mean})
}
const errors=new Set(['CONTROL_BUSY','NOT_CAPTURED','STALE_REF','EVICTED','INCOMPARABLE_SCOPE','DISCONNECTED','IPC_ERROR','TIMEOUT','CAPTURE_GAP','PERMISSION_DENIED','INPUT_ERROR','TYPE_ERROR','EVIDENCE_GAP','OUTPUT_LIMIT','INVALID_INPUT','SEAL_FIRST','PROGRAM_REF','PROGRAM_BUDGET','SCOPE_MISMATCH','VALUES_NOT_GRANTED','PROJECTION_LIMIT','GLINT_FORM','GLINT_SYNTAX','GLINT_LIMIT','GLINT_DURATION','GLINT_SOURCE','VIEW_NOT_GRANTED','UNKNOWN_SOURCE','INVESTIGATION_USED','INVESTIGATION_BUDGET','CLEANUP_INCOMPLETE','AMBIGUOUS_TARGET','WATCH_BUDGET'])
function immutableResult(v,level=0){if(level>9)stop('INVALID_EVIDENCE');if(v===null||typeof v==='boolean')return v;if(typeof v==='number'&&Number.isFinite(v)&&(!Number.isInteger(v)||Number.isSafeInteger(v)))return v;if(typeof v==='string'&&Buffer.byteLength(v)<=2048)return v;if(Array.isArray(v)&&v.length<=64)return frozen(v.map(x=>immutableResult(x,level+1)));if(obj(v)){const keys=Object.keys(v);if(keys.length<=32&&keys.every(k=>/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(k)&&!['constructor','prototype'].includes(k)))return frozen(Object.fromEntries(keys.map(k=>[k,immutableResult(v[k],level+1)])))}stop('INVALID_EVIDENCE')}
const recipeName=s=>typeof s==='string'&&/^[A-Za-z][A-Za-z0-9_]{0,31}$/.test(s)&&!['constructor','prototype'].includes(s)
function frozenResult(v,id,name,scope){
 if(v.schema!=='traceglint.frozen-program.v1'||v.run!==id||!Array.isArray(v.assertions)||v.assertions.length>4||![null,'pass','fail','unknown'].includes(v.verdict)||!Object.hasOwn(v,'result')||!Number.isSafeInteger(v.unavailableReturnedFields)||v.unavailableReturnedFields<0)stop('INVALID_EVIDENCE');
 if(v.assertions.some(c=>!obj(c)||!recipeName(c.name)||!['pass','fail','unknown'].includes(c.verdict)))stop('INVALID_EVIDENCE');
 const runStatus=v.runStatus??null
 if(runStatus!==null&&!['ok','partial'].includes(runStatus)||runStatus==='partial'&&v.status!=='partial')stop('INVALID_EVIDENCE')
 let metadataSourceBasis=null
 if(v.metadataSourceBasis!==undefined){
  const keys=['network.requests','console.events','transport.messages'];if(!obj(v.metadataSourceBasis))stop('INVALID_EVIDENCE');if(Object.hasOwn(v.metadataSourceBasis,'transport.channels'))keys.push('transport.channels');if(Object.keys(v.metadataSourceBasis).length!==keys.length||runStatus===null||!keys.every(k=>bases.includes(v.metadataSourceBasis[k])||v.metadataSourceBasis[k]==='isolated-source-stack'&&['network.requests','console.events'].includes(k)))stop('INVALID_EVIDENCE')
  if(keys.some(k=>runStatus==='partial'&&v.metadataSourceBasis[k]==='whole-run'||runStatus==='ok'&&['isolated-pending-http','isolated-source-stack'].includes(v.metadataSourceBasis[k])||k==='network.requests'&&v.metadataSourceBasis[k]==='isolated-pending-http'))stop('INCONSISTENT_EVIDENCE')
  metadataSourceBasis=frozen(Object.fromEntries(keys.map(k=>[k,v.metadataSourceBasis[k]])))
 }
 const result={run:id,program:name,status:v.status,runStatus,metadataSourceBasis,verdict:v.verdict,assertions:immutableResult(v.assertions),result:immutableResult(v.result),unavailableReturnedFields:v.unavailableReturnedFields}
 if(scope){
  if(v.businessVerdict!=='unknown'||v.metadataSourceBasis!==undefined||JSON.stringify(v.scopedSources)!==JSON.stringify(scope)||!Array.isArray(v.bindings)||v.bindings.length<1||v.bindings.length>4)stop('INVALID_EVIDENCE')
  const seen=new Set();result.bindings=frozen(v.bindings.map(b=>{const basis=b?.completenessBasis,state=b?.state,source=b?.source,complete=['whole-run','isolated-pending-http','isolated-source-stack','selected-worker'].includes(basis),missing=['not-captured','dependency-unknown'].includes(state);
   if(!recipeName(b?.name)||seen.has(b.name)||!scope.includes(source)||!['observed','partial','not-captured','dependency-unknown'].includes(state)||!['whole-run','isolated-pending-http','isolated-source-stack','selected-worker','incomplete','not-captured','dependency-unknown'].includes(basis)||basis==='selected-worker'&&source!=='worker.requests'||basis==='isolated-source-stack'&&!['network.requests','console.events'].includes(source)||basis==='isolated-pending-http'&&!['console.events','transport.messages','transport.channels'].includes(source)||basis==='whole-run'&&runStatus!=='ok'||['isolated-source-stack','isolated-pending-http'].includes(basis)&&runStatus!=='partial'||state==='observed'&&!complete||state!=='observed'&&v.status!=='partial'||(missing?(b.rows!==null||state!==basis):(!Number.isSafeInteger(b.rows)||b.rows<0||b.rows>32||['not-captured','dependency-unknown'].includes(basis))))stop('INVALID_EVIDENCE');
   seen.add(b.name);return frozen({name:b.name,source,state,completenessBasis:basis,rows:b.rows})}));result.scopedSources=frozen([...scope]);result.businessVerdict='unknown'
 }else if(v.scopedSources!==undefined)stop('INVALID_EVIDENCE')
 return frozen(result)
}
function glintSchema(x,id,allowValues,scope){
 if(x.schema!=='traceglint.glint-catalog.v1'||x.allowProjectedValues!==allowValues||x.viewImports!==false||!obj(x.sources)||typeof x.example!=='string'||Buffer.byteLength(x.example)>1024||typeof x.syntax!=='string'||Buffer.byteLength(x.syntax)>1024)stop('INVALID_EVIDENCE')
 const allowed=scope??['network.requests','console.events','targets.events','transport.messages','run.coverage',...(allowValues?['diagnostics.projected']:[])];if(!scope&&Object.hasOwn(x.sources,'transport.channels'))allowed.push('transport.channels')
 if(Object.keys(x.sources).length!==allowed.length||!allowed.every(s=>Object.hasOwn(x.sources,s))||(scope?JSON.stringify(x.scopedSources)!==JSON.stringify(scope):x.scopedSources!==undefined))stop('INVALID_EVIDENCE')
 const sources={};for(const s of allowed){const f=x.sources[s];if(!obj(f)||Object.keys(f).length>64)stop('INVALID_EVIDENCE');for(const [k,v]of Object.entries(f)){if(!recipeName(k)||!['number','boolean','string'].includes(v)||!allowValues&&s==='network.requests'&&k==='code')stop('INVALID_EVIDENCE')}sources[s]=frozen({...f})}
 if(x.limits?.lets!==4||x.limits?.assertions!==4||x.limits?.rowsPerBinding!==32||x.limits?.columns!==8||x.limits?.textBytes!==4096||Object.hasOwn(x.limits,'returnedRowsPerList')&&x.limits.returnedRowsPerList!==16)stop('INVALID_EVIDENCE')
 return frozen({run:id,schema:x.schema,status:'ok',allowProjectedValues:allowValues,viewImports:false,...(scope?{scopedSources:frozen([...scope])}:{}),sources:frozen(sources),limits:frozen({lets:4,assertions:4,rowsPerBinding:32,...(Object.hasOwn(x.limits,'returnedRowsPerList')?{returnedRowsPerList:16}:{}),columns:8,textBytes:4096}),example:x.example,syntax:x.syntax})
}
// A one-request authenticated loopback socket reuses the existing Rust daemon.
// No additional listening process, child, arbitrary endpoint or browser domain.
function localRequest(session,args){
 const i=session.indexOf('.');if(i<1)stop('IPC_ERROR')
 const port=Number(session.slice(0,i)),payload=Buffer.from(JSON.stringify([session.slice(i+1),args])+'\n')
 if(payload.length>16384)stop('INVALID_INPUT')
 return new Promise((resolve,reject)=>{
  const socket=createConnection({host:'127.0.0.1',port}),parts=[];let total=0,settled=false
  const finish=(code,value)=>{if(settled)return;settled=true;clearTimeout(timer);socket.destroy();if(code)reject(new EvidenceError(code));else resolve(value)}
  const timer=setTimeout(()=>finish('TIMEOUT'),6500)
  socket.once('connect',()=>socket.write(payload))
  socket.on('data',b=>{if(settled)return;total+=b.length;if(total>8192){finish('INVALID_EVIDENCE');return}parts.push(b)})
  socket.once('error',()=>finish('IPC_ERROR'))
  socket.once('end',()=>{if(total===0){finish('TIMEOUT');return}const raw=Buffer.concat(parts,total);if(raw.at(-1)!==10||raw.indexOf(10)!==raw.length-1){finish('INVALID_EVIDENCE');return}
    try{finish(null,new TextDecoder('utf-8',{fatal:true}).decode(raw))}catch{finish('INVALID_EVIDENCE')}
  })
  socket.once('close',()=>{if(!settled)finish('IPC_ERROR')})
 })
}
async function verifyExe(input,expectedSha){
 if(typeof input!=='string'||!isAbsolute(input)||input.startsWith('\\\\')||input.startsWith('//')||typeof expectedSha!=='string'||!/^[a-f0-9]{64}$/.test(expectedSha))stop('INVALID_CONFIG')
 try{const st=await lstat(input);if(!st.isFile()||st.size>64*1024*1024||st.size===0)stop('INVALID_BINARY');const exe=await realpath(input);const hash=createHash('sha256');for await(const chunk of createReadStream(exe))hash.update(chunk);if(hash.digest('hex')!==expectedSha)stop('BINARY_MISMATCH');return exe}catch(e){if(e instanceof EvidenceError)throw e;stop('INVALID_BINARY')}
}
async function verifyNative(options){
 const token=options.session;if(typeof token!=='string'||!/^\d{1,5}\.[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(token)||Number(token.split('.')[0])<1||Number(token.split('.')[0])>65535)stop('INVALID_CONFIG')
 return {exe:await verifyExe(options.executable,options.sha256),token}
}
function response(raw){
 const out=json(raw);if(out?.error){const e=out.error,loc=Number.isSafeInteger(e.line)&&e.line>0&&e.line<=8193&&Number.isSafeInteger(e.column)&&e.column>0&&e.column<=8193?{line:e.line,column:e.column}:undefined;stop(errors.has(e.code)?e.code:'CLI_ERROR',loc)}
 if(!['ok','partial'].includes(out?.status))stop('INVALID_EVIDENCE')
 return out
}
export async function openEvidenceReader(options){
 if(!obj(options)||!Array.isArray(options.runs)||options.runs.length<1||options.runs.length>4||!options.runs.every(x=>Number.isSafeInteger(x)&&x>0)||new Set(options.runs).size!==options.runs.length)stop('INVALID_CONFIG')
 if(options.allowProjectedValues!==undefined&&typeof options.allowProjectedValues!=='boolean')stop('INVALID_CONFIG');const allowValues=options.allowProjectedValues===true
 const transport=options.transport??'ipc';if(!['ipc','cli'].includes(transport))stop('INVALID_CONFIG')
 const programs=new Map();if(options.programs!==undefined){if(!obj(options.programs)||Object.keys(options.programs).length>8)stop('INVALID_CONFIG');for(const [name,recipe] of Object.entries(options.programs)){if(!recipeName(name)||!obj(recipe)||!Array.isArray(recipe.let)||!Object.hasOwn(recipe,'return'))stop('INVALID_CONFIG');if(recipe.allowProjectedValues!==undefined&&typeof recipe.allowProjectedValues!=='boolean')stop('INVALID_CONFIG');if(recipe.allowProjectedValues===true&&!allowValues)stop('VALUES_NOT_GRANTED');const text=JSON.stringify(recipe);if(Buffer.byteLength(text)>8192)stop('INVALID_CONFIG');programs.set(name,text)}}
 const adHoc=options.adHocRuns===undefined?[]:options.adHocRuns;if(!Array.isArray(adHoc)||adHoc.length>4||new Set(adHoc).size!==adHoc.length||!adHoc.every(v=>options.runs.includes(v)))stop('INVALID_CONFIG')
 const scoped=new Map();if(options.sourceGrants!==undefined){if(!Array.isArray(options.sourceGrants)||options.sourceGrants.length>4)stop('INVALID_CONFIG');for(const g of options.sourceGrants){if(!obj(g)||Object.keys(g).sort().join(',')!=='run,sources'||!options.runs.includes(g.run)||scoped.has(g.run)||!Array.isArray(g.sources)||g.sources.length<1||g.sources.length>7||new Set(g.sources).size!==g.sources.length||!g.sources.every(n=>typeof n==='string'&&/^[a-z][a-z_]{0,31}\.[a-z][a-z_]{0,31}$/.test(n)&&!['diagnostics.projected','run.coverage'].includes(n)))stop('INVALID_CONFIG');scoped.set(g.run,frozen([...g.sources]))}}
 const policy=id=>scoped.has(id)?JSON.stringify(scoped.get(id)):allowValues?'projected':'metadata'
 const dynamic=new Set([...adHoc,...scoped.keys()])
 const granted=new Set(options.runs);let {exe,token}=await verifyNative(options)
 let closed=false,inFlight=0
 async function call(args,assertReport=false){
  let code=0,raw=''
  if(transport==='ipc')raw=await localRequest(token,args)
  else{try{const r=await fileExec(exe,args,{encoding:'utf8',windowsHide:true,timeout:6500,maxBuffer:8192,env:{SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR,TRACEGLINT_SESSION:token}});raw=r.stdout}
    catch(e){if(typeof e.code!=='number'||e.killed)stop('EXECUTION_FAILED');code=e.code;raw=e.stdout??''}}
  const out=response(raw)
  if(transport==='cli'&&!(assertReport&&code===1&&out.verdict==='fail')&&(![0,5].includes(code)||(code===5)!==(out.status==='partial')))stop('INVALID_EVIDENCE')
  if(!assertReport&&out.verdict==='fail'||out.verdict==='unknown'&&out.status!=='partial')stop('INVALID_EVIDENCE')
  return out
 }
 const guard=async(ids,fn,scopedQuery=false)=>{if(closed)stop('CLOSED');if(ids.some(id=>!granted.has(id)))stop('RUN_NOT_GRANTED');if(!scopedQuery&&ids.some(id=>scoped.has(id)))stop('PERMISSION_DENIED');if(inFlight>=4)stop('READER_BUSY');inFlight++;try{return await fn()}finally{inFlight--}}
 const snapshot=async id=>{const r=summary(await call(['export',String(id)]));if(r.run!==id)stop('INVALID_EVIDENCE');return r}
 const programCall=async(args,id,name,scope)=>{
  let v;try{v=await call(args,true)}catch(e){if(e instanceof EvidenceError&&e.code==='SEAL_FIRST')stop('CONTROL_BUSY');throw e}
  return frozenResult(v,id,name,scope)
 }
 return frozen({
  glintCatalog:id=>guard([id],async()=>{if(!dynamic.has(id))stop('AD_HOC_NOT_GRANTED');const scope=scoped.get(id);return glintSchema(await call(['glint-catalog',policy(id)]),id,allowValues&&!scope,scope)},true),
  runGlint:(id,source)=>guard([id],async()=>{if(!dynamic.has(id))stop('AD_HOC_NOT_GRANTED');if(typeof source!=='string'||source.length===0||Buffer.byteLength(source)>4096||source.includes('\0'))stop('INVALID_INPUT');return programCall(['glint-program',String(id),policy(id),source],id,'adHoc',scoped.get(id))},true),
  summary:id=>guard([id],()=>snapshot(id)),
  runProgram:(id,name)=>guard([id],async()=>{if(!programs.has(name))stop('PROGRAM_NOT_GRANTED');
    // Unlike generic plan, the native program endpoint atomically requires this run to be sealed.
    // A separate export would create a redundant round-trip and a possible intervening eviction.
    return programCall(['program',String(id),programs.get(name)],id,name)}),
  projectedResponse:id=>guard([id],async()=>{if(!allowValues)stop('VALUES_NOT_GRANTED');const s=await snapshot(id);if(!s.scope.extended?.responseValueRequested)stop('NOT_CAPTURED');const x=await call(['projected-response',String(id)]);if(x.schema!=='traceglint.projected-response.v1'||x.run!==id||typeof x.observed!=='boolean'||(!x.observed&&x.projection!==null)||x.status==='ok'&&(!x.observed||x.projection?.complete!==true||s.status!=='ok'))stop('INVALID_EVIDENCE');return frozen({run:id,status:x.status,observed:x.observed,projection:x.observed?valueProjection(x.projection):null,coverage:s.coverage,businessVerdict:'unknown'})}),
  projectedConsole:id=>guard([id],async()=>{if(!allowValues)stop('VALUES_NOT_GRANTED');const s=await snapshot(id);if(!s.scope.extended?.consoleValueRequested)stop('NOT_CAPTURED');const x=await call(['projected-console',String(id)]);if(x.schema!=='traceglint.projected-console.v1'||x.run!==id||!Array.isArray(x.entries)||x.entries.length>3||int(x.matched)<x.entries.length||x.status==='ok'&&(s.status!=='ok'||!x.entries.length||x.matched!==x.entries.length))stop('INVALID_EVIDENCE');const entries=x.entries.map(e=>{if(!obj(e)||x.status==='ok'&&e.projection?.complete!==true||!['log','info','warning','error','debug'].includes(e.level))stop('INVALID_EVIDENCE');return frozen({seq:int(e.seq,true),level:e.level,projection:valueProjection(e.projection)})});return frozen({run:id,status:x.status,matched:x.matched,entries:frozen(entries),coverage:s.coverage,businessVerdict:'unknown'})}),
  count:(id,q)=>guard([id],async()=>{const plan=countPlan(q),sealed=await snapshot(id);const data=await call(['plan',String(id),JSON.stringify(plan)]);if(data.run!==id||data.source!==plan.source||data.state!==sealed.state||!Array.isArray(data.rows)||data.rows.length!==1)stop('INVALID_EVIDENCE')
   const observed=int(data.rows[0].count),unknown=int(data.unknown);return frozen({run:id,source:plan.source,observed,unknownPredicateRows:unknown,status:sealed.status==='ok'&&data.status==='ok'&&!unknown?'ok':'partial',...sourceProof(data,sealed),coverage:sealed.coverage,businessVerdict:'unknown'})}),
  aggregate:(id,q)=>guard([id],async()=>{const plan=aggregatePlan(q),sealed=await snapshot(id);if(!sealed.scope.extended)stop('UNSUPPORTED_AGGREGATES');return aggregateResult({source:plan.source,...plan.steps.at(-1)},await call(['plan',String(id),JSON.stringify(plan)]),sealed)}),
  compare:(before,after)=>guard([before,after],async()=>{const x=await call(['compare',String(before),String(after)]);if(!['traceglint.bound-scope.v2','traceglint.bound-scope.v3','traceglint.bound-scope.v4','traceglint.bound-scope.v5','traceglint.bound-scope.v6','traceglint.bound-scope.v7','traceglint.bound-scope.v8'].includes(x.comparisonContract))stop('UNSUPPORTED_COMPARISON_CONTRACT')
   if(x.schema!=='traceglint.compare.v1')stop('INVALID_EVIDENCE');const a=summary(x.before),b=summary(x.after);if(a.run!==before||b.run!==after||!a.scope.extended||!b.scope.extended||x.status!==(a.status==='ok'&&b.status==='ok'?'ok':'partial'))stop('INVALID_EVIDENCE')
   const sa=a.scope.extended,sb=b.scope.extended,grants=Number(sa.responseValueRequested)+Number(sa.consoleValueRequested)+Number(sa.streamValueRequested),version=a.scope.queryMetadataAllowed?8:!(a.scope.networkEnabled&&a.scope.consoleEnabled)?7:grants>=2?6:sa.streamValueRequested?5:grants===1?4:sa.responseMatchRequested?3:2
   if(a.scope.queryMetadataAllowed!==b.scope.queryMetadataAllowed||a.scope.networkEnabled!==b.scope.networkEnabled||a.scope.consoleEnabled!==b.scope.consoleEnabled||sa.responseMatchRequested!==sb.responseMatchRequested||sa.responseValueRequested!==sb.responseValueRequested||sa.consoleValueRequested!==sb.consoleValueRequested||sa.streamValueRequested!==sb.streamValueRequested||x.comparisonContract!==('traceglint.bound-scope.v'+version))stop('INVALID_EVIDENCE')
   const delta=Object.fromEntries(counts.map(k=>{const d=a.counts[k]===null&&b.counts[k]===null?null:b.counts[k]-a.counts[k];if(x.delta?.[k]!==d)stop('INVALID_EVIDENCE');return[k,d]}));return frozen({before:a,after:b,delta:frozen(delta),status:x.status,businessVerdict:'unknown'})}),
  close:()=>{closed=true;token=''}
 })
}

// Separate operator-granted, one-use metadata capture on an existing,
// explicitly designated isolated page. No bind mutation or page action.
export async function openInvestigation(options){
 const allowed=['executable','sha256','session','targetId','origin','sources','maxSeconds','allowAdHocProgram']
 if(!obj(options)||Object.keys(options).some(k=>!allowed.includes(k))||typeof options.targetId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(options.targetId)||typeof options.origin!=='string'||!['both','network','console'].includes(options.sources)||!Number.isSafeInteger(options.maxSeconds)||options.maxSeconds<1||options.maxSeconds>60||options.allowAdHocProgram!==undefined&&typeof options.allowAdHocProgram!=='boolean')stop('INVALID_CONFIG')
 let url;try{url=new URL(options.origin)}catch{stop('INVALID_CONFIG')}
 if(url.origin!==options.origin||!['http:','https:'].includes(url.protocol)||!['localhost','127.0.0.1','[::1]'].includes(url.hostname))stop('INVALID_CONFIG')
 const {targetId,origin,sources,maxSeconds}=options,allowProgram=options.allowAdHocProgram===true
 let {token}=await verifyNative(options)
 const ticket=randomUUID()
 let network=sources!=='console',consoleEnabled=sources!=='network',enabled=frozen({network,console:consoleEnabled})
 let attempted=false,closed=false,inFlight=false,run=null,requested=null,last=null,planned=null
 const localIdle=()=>frozen({schema:'traceglint.investigation-state.v1',run:null,state:'not-started',status:'ok',cleanup:true,epoch:null,sources:enabled,counts:frozen({requests:null,console:null}),coverage:null})
 const guard=async fn=>{if(closed)stop('CLOSED');if(inFlight)stop('INVESTIGATION_BUSY');inFlight=true;try{return await fn()}finally{inFlight=false}}
 const call=async(args,assertReport=false)=>{
  const v=response(await localRequest(token,args))
  if(!assertReport&&v.verdict==='fail'||v.verdict==='unknown'&&v.status!=='partial')stop('INVALID_EVIDENCE')
  return v
 }
 const count=(v,on)=>{if(!on){if(v!==null)stop('INVALID_EVIDENCE');return null}const n=int(v);if(n>4096)stop('INVALID_EVIDENCE');return n}
 function state(v){
  if(v.state==='not-started'){if(v.status!=='ok'||v.run!==null||v.cleanup!==true||run!==null)stop('INVALID_EVIDENCE');return last=localIdle()}
  const id=int(v.run,true),cv=v.coverage
  if(requested===null||(run!==null&&id!==run)||v.target!==targetId||!obj(cv)||cv.origin!==origin||cv.ttlMs!==requested*1000||cv.sourceEnabled?.network!==network||cv.sourceEnabled?.console!==consoleEnabled||cv.additionalOrigin!==null||cv.transport!==null||cv.generations!==null||cv.codePath!==null||cv.valueGrantCount!==0||cv.responseMatchRequested!==false||cv.responseValueRequested!==false||cv.consoleValueRequested!==false||!(v.state==='armed'||states.has(v.state)))stop('INVALID_EVIDENCE')
  const active=v.state==='armed',clean=active?v.cleanup===null?null:stop('INVALID_EVIDENCE'):flag(v.cleanup)
  if(v.status==='ok'&&!active&&(v.state!=='done'||clean!==true||cv.gaps||cv.dropped||cv.pending))stop('INCONSISTENT_EVIDENCE')
  const coverage=map(cv,['elapsedMs','ttlMs','dropped','pending','gaps','excluded'],int),counts=frozen({requests:count(cv.requests,network),console:count(cv.console,consoleEnabled)})
  if(!network&&coverage.pending!==0)stop('INVALID_EVIDENCE')
  run=id
  return last=frozen({schema:'traceglint.investigation-state.v1',run:id,state:v.state,status:v.status,cleanup:clean,epoch:int(v.epoch,true),sources:enabled,counts,coverage})
 }
 const readState=async()=>attempted?state(await call(['capture-status',ticket])):localIdle()
 const sealed=async()=>{const s=await readState();if(s.state==='armed')stop('CONTROL_BUSY');if(s.run===null)stop('NOT_CAPTURED');return s.run}
 function validatePlan(v){
  if(!obj(v)||v.kind!=='investigation'||!['network','console','both'].includes(v.sources)||!Number.isSafeInteger(v.ttlSeconds)||v.ttlSeconds<1||v.ttlSeconds>60||typeof v.hasWatch!=='boolean')stop('INVALID_EVIDENCE')
  if(v.ttlSeconds>maxSeconds||sources!=='both'&&v.sources!==sources)stop('PERMISSION_DENIED')
  return frozen({sources:v.sources,ttlSeconds:v.ttlSeconds,hasWatch:v.hasWatch})
 }
 const declared=v=>obj(v)&&v.sources===planned.sources&&v.ttlSeconds===planned.ttlSeconds&&v.hasWatch===planned.hasWatch
 async function witness(){
  const v=await call(['capture-plan-watch',ticket])
  if(v.run!==run||!['ok','partial'].includes(v.status)||Object.hasOwn(v,'watch'))stop('INVALID_EVIDENCE')
  if(v.state==='not-requested'){if(planned.hasWatch||v.status!=='ok')stop('INVALID_EVIDENCE');return frozen({status:'ok',state:'not-requested'})}
  if(!planned.hasWatch||!(v.source==='network.requests'&&network||v.source==='console.events'&&consoleEnabled))stop('INVALID_EVIDENCE')
  if(v.state==='unavailable'){if(v.status!=='partial')stop('INVALID_EVIDENCE');return frozen({status:'partial',state:'unavailable',source:v.source})}
  if(v.schema!=='traceglint.metadata-watch.v1'||!['armed','matched','deadline','sealed-before-match','lost-run','cancelled'].includes(v.state)||!Array.isArray(v.witnesses)||v.witnesses.length>4)stop('INVALID_EVIDENCE')
  const matched=int(v.matched),minimum=int(v.min,true),unknown=int(v.unknownRows),fromRunMs=int(v.fromRunMs),beforeRunMs=int(v.beforeRunMs)
  if(beforeRunMs<=fromRunMs||beforeRunMs-fromRunMs>15000||v.witnesses.length>matched||v.state==='matched'&&matched<minimum)stop('INVALID_EVIDENCE')
  const status=v.status==='partial'||['deadline','sealed-before-match','lost-run','cancelled'].includes(v.state)?'partial':'ok'
  return frozen({status,state:v.state,source:v.source,matched,minimum,unknown,fromRunMs,beforeRunMs,firstSeq:v.firstSeq===null?null:int(v.firstSeq,true),lastSeq:v.lastSeq===null?null:int(v.lastSeq,true),witnesses:immutableResult(v.witnesses)})
 }
 async function readPlanned(waitMs=0){
  if(!planned)stop('NOT_CAPTURED')
  if(!Number.isSafeInteger(waitMs)||waitMs<0||waitMs>5000)stop('INVALID_INPUT')
  const until=performance.now()+waitMs
  let s,observed
  do{
   const v=await call(['capture-plan-status',ticket]);s=state(v)
   if(s.run===null||v.plan===null)return frozen({capture:s,plan:planned,ready:false,witness:null,wait:'not-ready'})
   if(!declared(v.plan))stop('INVALID_EVIDENCE')
   observed=await witness()
   if(observed.state!=='armed'||s.state!=='armed'||performance.now()>=until||waitMs===0)break
   await new Promise(resolve=>setTimeout(resolve,Math.min(80,Math.max(0,until-performance.now()))))
  }while(true)
  return frozen({capture:s,plan:planned,ready:true,witness:observed,wait:waitMs>0&&observed.state==='armed'?'caller-timeout':'observed'})
 }
 return frozen({
  get hasPlan(){return planned!==null},
  beginPlan:text=>guard(async()=>{
   if(attempted)stop('INVESTIGATION_USED')
   if(!allowProgram)stop('AD_HOC_NOT_GRANTED')
   if(typeof text!=='string'||!text.length||Buffer.byteLength(text)>4096||text.includes('\0'))stop('INVALID_INPUT')
   // Validate and choose only a subset of the host-granted domains first.
   // A syntactically invalid plan has not armed anything.
   planned=validatePlan(await call(['glint-investigation-plan',text]))
   requested=planned.ttlSeconds;network=planned.sources!=='console';consoleEnabled=planned.sources!=='network';enabled=frozen({network,console:consoleEnabled})
   attempted=true
   const v=await call(['capture-plan-arm',ticket,targetId,origin,String(maxSeconds),sources,text])
   const s=state(v);if(s.state!=='armed'||!declared(v.plan))stop('INVALID_EVIDENCE')
   return frozen({capture:s,plan:planned,ready:true,witness:await witness(),wait:'observed'})
  }),
  planStatus:(waitMs=0)=>guard(()=>readPlanned(waitMs)),
  finishPlan:()=>guard(async()=>{
   if(!planned||!attempted)stop('NOT_CAPTURED')
   const s=state(await call(['capture-stop',ticket]));if(s.run===null||s.state==='armed')stop('NOT_CAPTURED')
   const observed=await readPlanned();if(!observed.ready)stop('NOT_CAPTURED')
   const analysis=frozenResult(await call(['capture-plan-program',ticket],true),s.run,'investigation-plan')
   return frozen({status:s.status==='partial'||observed.witness?.status==='partial'||analysis.status==='partial'?'partial':'ok',capture:observed.capture,plan:planned,witness:observed.witness,analysis})
  }),
  arm:(seconds=maxSeconds)=>guard(async()=>{
   if(attempted)stop('INVESTIGATION_USED')
   if(!Number.isSafeInteger(seconds)||seconds<1||seconds>maxSeconds)stop('INVALID_INPUT')
   attempted=true;requested=seconds
   // No retry, even if the result is lost. Inspect this same ticket or cancel it.
   return state(await call(['capture-arm',ticket,targetId,origin,String(seconds),sources]))
  }),
  status:()=>guard(readState),
  stop:()=>guard(async()=>{if(!attempted)stop('NOT_CAPTURED');return state(await call(['capture-stop',ticket]))}),
  cancel:()=>guard(async()=>{attempted=true;return state(await call(['capture-cancel',ticket]))}),
  summary:()=>guard(async()=>{const id=await sealed(),s=summary(await call(['export',String(id)]));if(s.run!==id||s.scope.networkEnabled!==network||s.scope.consoleEnabled!==consoleEnabled||s.scope.integerCodeRequested||s.scope.additionalOrigin||!s.scope.extended||Object.values(s.scope.extended).some(Boolean))stop('INVALID_EVIDENCE');return s}),
  glintCatalog:()=>guard(async()=>{if(!allowProgram)stop('AD_HOC_NOT_GRANTED');const id=await sealed();return glintSchema(await call(['glint-catalog','metadata']),id,false)}),
  runGlint:source=>guard(async()=>{
   if(!allowProgram)stop('AD_HOC_NOT_GRANTED')
   if(typeof source!=='string'||!source.length||Buffer.byteLength(source)>4096||source.includes('\0'))stop('INVALID_INPUT')
   const id=await sealed(),v=await call(['glint-program',String(id),'metadata',source],true);return frozenResult(v,id,'investigation')
  }),
  close:async()=>{
   if(closed)return last??localIdle()
   return guard(async()=>{
    // Fences an in-flight/lost arm (if attempted); never detaches the host daemon.
    const out=attempted?state(await call(['capture-cancel',ticket])):localIdle()
    closed=true;token='';return out
   })
  }
 })
}

// Offline typed timeline session. The host chooses one artifact and verified
// executable once. The agent gets only a bounded window operation, not a path
// selector, live browser session, arbitrary process command or retained daemon.
const timelineRoles=new Set(['','other','renderer-main','browser-main','dedicated-worker','compositor','gpu-main'])
const timelineKinds=new Set(['other','RunTask','FunctionCall','EvaluateScript','EventDispatch','UpdateLayoutTree','Layout','Paint','PrePaint','RasterTask','V8.Execute','TimerFire'])
const timelineErrors=new Set(['ARTIFACT_IO','ARTIFACT_LIMIT','ARTIFACT_SESSION_IO','ARTIFACT_FORMAT','TRACE_FORMAT','INVALID_INPUT'])
const localPath=p=>typeof p==='string'&&isAbsolute(p)&&!p.startsWith('\\\\')&&!p.startsWith('//')
const boundedInt=(n,max)=>Number.isSafeInteger(n)&&n>=0&&n<=max
const exactKeys=(v,keys)=>obj(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k))
function windowGrant(q){
 if(!exactKeys(q,['pid','tid','fromUs','toUs'])||!boundedInt(q.pid,0xffffffff)||!boundedInt(q.tid,0xffffffff)||!boundedInt(q.fromUs,Number.MAX_SAFE_INTEGER)||!boundedInt(q.toUs,Number.MAX_SAFE_INTEGER)||q.toUs<=q.fromUs||q.toUs-q.fromUs>120_000_000)stop('INVALID_INPUT')
 return {pid:q.pid,tid:q.tid,fromUs:q.fromUs,toUs:q.toUs}
}
function timelineReady(v,budget,maxQueries){
 if(!obj(v)||v.schema!=='traceglint.timeline-workbench.v1'||v.state!=='ready'||!['ok','partial'].includes(v.status)||!boundedInt(v.fileBytes,512*1048576)||!boundedInt(v.recordCount,8_000_000)||!boundedInt(v.threadCount,512)||!boundedInt(v.unusableOrUnpaired,16_000_000)||v.status!==(v.unusableOrUnpaired?'partial':'ok'))stop('INVALID_EVIDENCE')
 const i=v.index
 if(!exactKeys(i,['sourceReads','spans','blocks','payloadBytes','budgetBytes','maxQueries','immutableSnapshot','blockOrder'])||i.sourceReads!==1||i.immutableSnapshot!==true||i.blockOrder!=='original'||i.maxQueries!==64||i.budgetBytes!==budget*1048576||!boundedInt(i.payloadBytes,i.budgetBytes)||!boundedInt(i.spans,v.recordCount)||!boundedInt(i.blocks,i.spans)||i.blocks!==Math.ceil(i.spans/256))stop('INVALID_EVIDENCE')
 if(!Array.isArray(v.threads)||v.threads.length!==Math.min(24,v.threadCount)||v.threadsTruncated!==(v.threadCount>24)||!Array.isArray(v.optInMarks)||!boundedInt(v.optInMarkCount,v.recordCount)||v.optInMarks.length!==Math.min(32,v.optInMarkCount)||v.marksTruncated!==(v.optInMarkCount>32))stop('INVALID_EVIDENCE')
 const threads=v.threads.map(t=>{if(!exactKeys(t,['pid','tid','role','instrumentedSpans','optInMarks'])||!boundedInt(t.pid,0xffffffff)||!boundedInt(t.tid,0xffffffff)||!timelineRoles.has(t.role)||!boundedInt(t.instrumentedSpans,v.recordCount)||!boundedInt(t.optInMarks,v.recordCount))stop('INVALID_EVIDENCE');return {...t}})
 const marks=v.optInMarks.map(m=>{if(!exactKeys(m,['pid','tid','name','us'])||!boundedInt(m.pid,0xffffffff)||!boundedInt(m.tid,0xffffffff)||typeof m.name!=='string'||!/^tg\.[A-Za-z0-9._$-]{0,45}$/.test(m.name)||!Number.isInteger(m.us)||m.us<0||m.us>2**53)stop('INVALID_EVIDENCE');return {...m}})
 return deepFreeze({status:v.status,fileBytes:v.fileBytes,recordCount:v.recordCount,unusableOrUnpaired:v.unusableOrUnpaired,threadCount:v.threadCount,threads,threadsTruncated:v.threadsTruncated,optInMarks:marks,marksTruncated:v.marksTruncated,index:{...i,maxQueries}})
}
function timelineWindow(v,summary,q,seq){
 const w=v?.window,p=v?.workbench
 if(!obj(v)||v.schema!=='traceglint.streaming-timeline.v1'||v.fileBytes!==summary.fileBytes||v.recordCount!==summary.recordCount||v.unusableOrUnpaired!==summary.unusableOrUnpaired||v.threadCount!==summary.threadCount||!obj(w)||!exactKeys(p,['sequence','sourceReads','candidateBlocks','candidateSpans'])||p.sequence!==seq||p.sourceReads!==1||!boundedInt(p.candidateBlocks,summary.index.blocks)||!boundedInt(p.candidateSpans,summary.index.spans)||p.candidateSpans>p.candidateBlocks*256||Object.entries(q).some(([k,x])=>w[k]!==x)||!boundedInt(w.matchedSpans,p.candidateSpans)||!(w.role===null||timelineRoles.has(w.role))||!boundedInt(w.peakDisjointIntervals,65536)||!Array.isArray(w.inclusiveUsMayOverlap)||w.inclusiveUsMayOverlap.length>timelineKinds.size)stop('INVALID_EVIDENCE')
 const span=q.toUs-q.fromUs,n=w.matchedSpans,union=w.observedInstrumentedWallUnionUs,max=w.largestClippedRunTaskUs
 if(v.status!==(summary.status==='partial'||!n?'partial':'ok')||(n===0?(union!==null||max!==null||w.peakDisjointIntervals!==0||w.inclusiveUsMayOverlap.length!==0):(!boundedInt(union,span)||union===0||w.role===null||w.peakDisjointIntervals===0||w.peakDisjointIntervals>n))||max!==null&&(!boundedInt(max,union)||max===0))stop('INCONSISTENT_EVIDENCE')
 const seen=new Set(),cost=w.inclusiveUsMayOverlap.map(c=>{if(!exactKeys(c,['kind','us'])||!timelineKinds.has(c.kind)||seen.has(c.kind)||!boundedInt(c.us,span*n)||c.us===0)stop('INVALID_EVIDENCE');seen.add(c.kind);return {...c}})
 if((max===null)===seen.has('RunTask'))stop('INCONSISTENT_EVIDENCE')
 return deepFreeze({status:v.status,window:{...q,role:w.role,matchedSpans:n,observedInstrumentedWallUnionUs:union,largestClippedRunTaskUs:max,inclusiveUsMayOverlap:cost,peakDisjointIntervals:w.peakDisjointIntervals},workbench:{...p}})
}
function timelineBatch(v,summary,windows,first){
 if(!exactKeys(v,['schema','status','fileBytes','recordCount','unusableOrUnpaired','threadCount','sourceReads','windows','scope'])||v.schema!=='traceglint.timeline-batch.v1'||v.fileBytes!==summary.fileBytes||v.recordCount!==summary.recordCount||v.unusableOrUnpaired!==summary.unusableOrUnpaired||v.threadCount!==summary.threadCount||v.sourceReads!==1||!Array.isArray(v.windows)||v.windows.length!==windows.length||typeof v.scope!=='string'||Buffer.byteLength(v.scope)>256)stop('INVALID_EVIDENCE')
 const r=v.windows.map((item,i)=>{
  if(!exactKeys(item,['status','window','workbench']))stop('INVALID_EVIDENCE')
  return timelineWindow({schema:'traceglint.streaming-timeline.v1',fileBytes:v.fileBytes,recordCount:v.recordCount,unusableOrUnpaired:v.unusableOrUnpaired,threadCount:v.threadCount,...item},summary,windows[i],first+i)
 })
 if(v.status!==(r.some(w=>w.status==='partial')?'partial':'ok'))stop('INCONSISTENT_EVIDENCE')
 return deepFreeze({status:v.status,sourceReads:1,windows:r})
}
function traceChild(exe,trace,budget){
 const env={...process.env};delete env.TRACEGLINT_SESSION
 const child=spawn(exe,['trace-workbench',trace,'--memory-mib',String(budget)],{env,windowsHide:true,stdio:['pipe','pipe','ignore']})
 let buf=Buffer.alloc(0),ready=[],waiting=null,failure=null,exited=false
 let ended
 const exit=new Promise(resolve=>{ended=resolve})
 const reject=code=>{
  if(!failure)failure=new EvidenceError(code)
  if(waiting){const w=waiting;waiting=null;clearTimeout(w.timer);w.reject(failure)}
  if(!exited)child.kill()
 }
 function deliver(v){if(waiting){const w=waiting;waiting=null;clearTimeout(w.timer);w.resolve(v)}else{ready.push(v);if(ready.length>2)reject('INVALID_EVIDENCE')}}
 child.stdout.on('data',chunk=>{
  if(failure)return
  let offset=0
  while(offset<chunk.length){
   const end=chunk.indexOf(10,offset),part=chunk.subarray(offset,end<0?chunk.length:end)
   if(buf.length+part.length>=8192){reject('INVALID_EVIDENCE');return}
   buf=Buffer.concat([buf,part])
   if(end<0)break
   try{const text=new TextDecoder('utf-8',{fatal:true}).decode(buf);const v=JSON.parse(text);buf=Buffer.alloc(0);deliver(v);if(failure)return}
   catch{reject('INVALID_EVIDENCE');return}
   offset=end+1
  }
 })
 child.once('error',()=>reject('ARTIFACT_SESSION_IO'))
 child.stdin.on('error',()=>reject('ARTIFACT_SESSION_IO'))
 child.once('close',(code,signal)=>{exited=true;ended({code,signal});if(buf.length||waiting&&ready.length===0)reject('ARTIFACT_SESSION_IO')})
 const take=(ms)=>{
  if(failure)return Promise.reject(failure)
  if(ready.length)return Promise.resolve(ready.shift())
  if(exited)return Promise.reject(new EvidenceError('ARTIFACT_SESSION_IO'))
  return new Promise((resolve,rejectFrame)=>{waiting={resolve,reject:rejectFrame,timer:setTimeout(()=>reject('TIMEOUT'),ms)}})
 }
 async function finish(){let timer;try{return await Promise.race([exit,new Promise((_,rejectExit)=>timer=setTimeout(()=>{reject('TIMEOUT');rejectExit(new EvidenceError('TIMEOUT'))},10000))])}finally{clearTimeout(timer)}}
 const next=async(ms)=>{const v=await take(ms);if(v?.error)stop(timelineErrors.has(v.error.code)?v.error.code:'CLI_ERROR');return v}
 return {next,send:q=>child.stdin.write(JSON.stringify(q)+'\n'),end:()=>{if(!exited)child.stdin.end()},finish,abort:()=>{if(!exited)child.kill()}}
}
export async function openTimelineWorkbench(options){
 if(!obj(options)||Object.keys(options).some(k=>!['executable','sha256','trace','memoryMiB','maxQueries'].includes(k))||!localPath(options.trace))stop('INVALID_CONFIG')
 const budget=options.memoryMiB??32,maxQueries=options.maxQueries??64
 if(!boundedInt(budget,128)||budget<16||!boundedInt(maxQueries,64)||maxQueries<1)stop('INVALID_CONFIG')
 const exe=await verifyExe(options.executable,options.sha256)
 let trace
 try{const st=await lstat(options.trace);if(!st.isFile()||st.size===0||st.size>512*1048576)stop('ARTIFACT_LIMIT');trace=await realpath(options.trace);if(!localPath(trace))stop('INVALID_CONFIG')}
 catch(e){if(e instanceof EvidenceError)throw e;stop('ARTIFACT_IO')}
 const pipe=traceChild(exe,trace,budget)
 let summary
 try{summary=timelineReady(await pipe.next(120000),budget,maxQueries)}catch(e){pipe.abort();await pipe.finish().catch(()=>{});throw e}
 let count=0,busy=false,closed=null,failed=false,partial=summary.status==='partial'
 const active=()=>{if(failed||closed)stop('TIMELINE_CLOSED');if(busy)stop('CONTROL_BUSY')}
 return frozen({
  summary,
  query:async q=>{
   active();if(count>=maxQueries)stop('TIMELINE_QUERY_LIMIT');const checked=windowGrant(q);busy=true
   try{pipe.send(checked);const r=timelineWindow(await pipe.next(10000),summary,checked,count+1);count++;partial||=r.status==='partial';return r}
   catch(e){failed=true;pipe.abort();await pipe.finish().catch(()=>{});throw e}
   finally{busy=false}
  },
  queryMany:async windows=>{
   active()
   if(!Array.isArray(windows)||windows.length<1||windows.length>6)stop('INVALID_INPUT')
   if(count+windows.length>maxQueries)stop('TIMELINE_QUERY_LIMIT')
   const checked=Array.from(windows,windowGrant);busy=true
   try{
    pipe.send({op:'batch',windows:checked})
    const r=timelineBatch(await pipe.next(10000),summary,checked,count+1)
    count+=checked.length;partial||=r.status==='partial';return r
   }catch(e){failed=true;pipe.abort();await pipe.finish().catch(()=>{});throw e}
   finally{busy=false}
  },
  close:async()=>{
   if(closed)return closed
   if(failed)stop('TIMELINE_CLOSED')
   active();busy=true
   try{if(count!==64)pipe.end();const r=await pipe.next(10000),exit=await pipe.finish()
    if(r?.schema!=='traceglint.timeline-workbench.v1'||r.state!=='closed'||r.queries!==count||r.reason!==(count===64?'query-limit':'eof')||r.status!==(partial?'partial':'ok')||exit.signal!==null||exit.code!==(partial?5:0))stop('INVALID_EVIDENCE')
    closed=frozen({status:r.status,queries:count,reason:r.reason});return closed
   }catch(e){failed=true;pipe.abort();await pipe.finish().catch(()=>{});throw e}
   finally{busy=false}
  }
 })
}

// Thin operator-owned launch wrapper. Native foreground launch is the only
// browser creator/authorization authority. This consumes its private ready
// receipt, never attaches to a guessed CDP/Playwright endpoint or provides
// browser actions. Only the explicit MCP mode can hand a trusted host a
// private session-bearing stdio configuration.
const launchErrors=new Set(['LAUNCH_URL','LAUNCH_TTL','LAUNCH_NAVIGATION','BROWSER_STARTUP','LAUNCH_SCOPE','CLEANUP_INCOMPLETE','ARTIFACT_IO'])
function launchOptions(value){
 const keys=['executable','sha256','url','sources','maxSeconds','ttlSeconds','allowAdHocProgram','mode']
 if(!obj(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))stop('INVALID_CONFIG')
 const descriptors=Object.getOwnPropertyDescriptors(value)
 if(Reflect.ownKeys(descriptors).some(k=>typeof k!=='string'||!keys.includes(k)||!Object.hasOwn(descriptors[k],'value')))stop('INVALID_CONFIG')
 const v=Object.fromEntries(Object.entries(descriptors).map(([k,d])=>[k,d.value]))
 const ttl=v.ttlSeconds??120,mode=v.mode??'sdk'
 if(typeof v.url!=='string'||v.url.length>2048||!v.url.startsWith('http://127.0.0.1:')||!['network','console','both'].includes(v.sources)||!Number.isSafeInteger(v.maxSeconds)||v.maxSeconds<1||v.maxSeconds>60||!Number.isSafeInteger(ttl)||ttl<2||ttl>600||v.maxSeconds>=ttl||!['sdk','mcp'].includes(mode)||v.allowAdHocProgram!==undefined&&typeof v.allowAdHocProgram!=='boolean')stop('INVALID_CONFIG')
 let u;try{u=new URL(v.url)}catch{stop('INVALID_CONFIG')}
 if(u.protocol!=='http:'||u.hostname!=='127.0.0.1'||!u.port||Number(u.port)<1||u.username||u.password)stop('INVALID_CONFIG')
 return {...v,origin:u.origin,ttlSeconds:ttl,mode,allowAdHocProgram:v.allowAdHocProgram===true}
}
function ownerChild(exe,url,ttl){
 const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>k.toUpperCase()!=='TRACEGLINT_SESSION'))
 let child;try{child=spawn(exe,['launch',url,'--ttl',String(ttl)],{env,windowsHide:true,stdio:['ignore','pipe','ignore']})}catch{stop('LAUNCH_START_FAILED')}
 let buf=Buffer.alloc(0),frames=[],failed=false,ended=false,exitValue=null,signalWait=null
 const notify=()=>{if(signalWait){const f=signalWait;signalWait=null;f()}}
 const failure=()=>{failed=true;notify()}
 child.once('error',failure)
 child.stdout.on('error',failure)
 child.stdout.on('data',data=>{
  if(failed)return
  buf=Buffer.concat([buf,data])
  for(;;){
   const i=buf.indexOf(10)
   if(i<0){if(buf.length>8192)failure();break}
   if(i>8192||frames.length>=2){failure();break}
   try{const v=json(new TextDecoder('utf-8',{fatal:true}).decode(buf.subarray(0,i)));frames.push(v)}catch{failure();break}
   buf=buf.subarray(i+1);notify()
  }
 })
 let exitDone
 const exit=new Promise(r=>exitDone=r)
 child.once('close',(code,signal)=>{ended=true;exitValue={code,signal};if(buf.length)failed=true;notify();exitDone(exitValue)})
 const read=async(index,ms)=>{
  const until=Date.now()+ms
  for(;;){
   if(failed)stop('LAUNCH_PROTOCOL')
   if(frames.length>index)return frames[index]
   if(ended)stop('LAUNCH_START_FAILED')
   const remaining=until-Date.now();if(remaining<=0)stop('TIMEOUT')
   await new Promise(resolve=>{const t=setTimeout(()=>{signalWait=null;resolve()},remaining);signalWait=()=>{clearTimeout(t);resolve()}})
  }
 }
 const finish=async(ms)=>{
  let timer
  try{return await Promise.race([exit,new Promise((_,reject)=>timer=setTimeout(()=>reject(new EvidenceError('TIMEOUT')),ms))])}
  finally{clearTimeout(timer)}
 }
 return {pid:child.pid,read,finish,exit,forgetReady:()=>{if(frames.length)frames[0]=null},ended:()=>ended,frameCount:()=>frames.length,protocolFailed:()=>failed,kill:()=>{if(!ended&&child.pid)child.kill()}}
}
async function privateManifest(exe,sha,targetId,origin,options){
 let dir,file,raw
 try{
  const base=await realpath(tmpdir())
  dir=await realpath(await mkdtemp(join(base,'traceglint-grant-')))
  if(dirname(dir)!==base)stop('MANIFEST_IO')
  file=join(dir,'investigation.json')
  raw=JSON.stringify({schema:'traceglint.mcp.investigation.v1',executable:exe,sha256:sha,targetId,origin,sources:options.sources,maxSeconds:options.maxSeconds,allowAdHocProgram:options.allowAdHocProgram})+'\n'
  await writeFile(file,raw,{flag:'wx',mode:0o600})
  return {path:await realpath(file),dir,raw}
 }catch(e){
  // Remove only an unchanged, owned file; never follow replacement links.
  if(file&&raw)try{const st=await lstat(file);if(st.isFile()&&!st.isSymbolicLink()&&await readFile(file,'utf8')===raw)await unlink(file)}catch{}
  if(dir)await rmdir(dir).catch(()=>{})
  if(e instanceof EvidenceError)throw e
  stop('MANIFEST_IO')
 }
}
async function cleanManifest(m){
 if(!m)return true
 try{
  if(await realpath(m.dir)!==m.dir)return false
  const st=await lstat(m.path).catch(e=>{if(e.code==='ENOENT')return null;throw e})
  if(st){if(!st.isFile()||st.isSymbolicLink()||await realpath(m.path)!==m.path||await readFile(m.path,'utf8')!==m.raw)return false;await unlink(m.path)}
  await rmdir(m.dir);return true
 }catch{return false}
}
function launchReady(v,child,o){
 if(v?.error)stop(launchErrors.has(v.error.code)?v.error.code:'LAUNCH_START_FAILED')
 if(!obj(v)||v.status!=='ok'||v.state!=='ready'||v.pid!==child.pid||v.origin!==o.origin||v.ttlSeconds!==o.ttlSeconds||v.headless!==true||v.scope!=='exact-owned-test-page-metadata'||typeof v.targetId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(v.targetId)||!Number.isInteger(v.browserPort)||v.browserPort<1||v.browserPort>65535||typeof v.session!=='string'||!/^\d{1,5}\.[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(v.session)||Number(v.session.split('.')[0])<1||Number(v.session.split('.')[0])>65535)stop('LAUNCH_PROTOCOL')
 return {targetId:v.targetId,port:v.browserPort,token:v.session}
}
function launchClosed(v,exit,child){
 if(child.protocolFailed()||child.frameCount()!==2||!obj(v)||Object.hasOwn(v,'session')||!['ok','partial'].includes(v.status)||v.state!=='closed'||!['detached','ttl'].includes(v.reason)||v.browserClosed!==true||typeof v.captureCleanupConfirmed!=='boolean'||(v.status==='ok')!==v.captureCleanupConfirmed||exit.signal!==null||exit.code!==(v.status==='ok'?0:5))stop('LAUNCH_PROTOCOL')
 return frozen({status:v.status,state:'closed',reason:v.reason,captureCleanupConfirmed:v.captureCleanupConfirmed,browserClosed:true})
}
export async function launchTestPage(options){
 const o=launchOptions(options),exe=await verifyExe(o.executable,o.sha256),child=ownerChild(exe,o.url,o.ttlSeconds)
 let token='',manifest=null,investigation=null,configurationIssued=false,closing=null,manifestCleanup=null
 const cleanup=()=>manifestCleanup??(manifestCleanup=cleanManifest(manifest))
 try{
  const ready=launchReady(await child.read(0,20000),child,o);token=ready.token;child.forgetReady()
  if(o.mode==='sdk')investigation=await openInvestigation({executable:exe,sha256:o.sha256,session:token,targetId:ready.targetId,origin:o.origin,sources:o.sources,maxSeconds:o.maxSeconds,allowAdHocProgram:o.allowAdHocProgram})
  else manifest=await privateManifest(exe,o.sha256,ready.targetId,o.origin,o)
  // Automatic owner exit also clears the ephemeral manifest. Explicit close
  // awaits the same cleanup receipt (not a second delete).
  child.exit.then(()=>{token='';return cleanup()}).catch(()=>{})
  const close=()=>{
   if(closing)return closing
   closing=(async()=>{
    let receipt
    try{
     // SDK close fences its own capture ticket. Native detach remains the
     // authority for cleanup, including if the in-flight SDK call failed.
     if(!child.ended()&&investigation)await investigation.close().catch(()=>{})
     if(!child.ended()&&token)await localRequest(token,['detach']).catch(()=>{})
     const v=await child.read(1,15000),exit=await child.finish(5000)
     receipt=launchClosed(v,exit,child)
    }catch{
     child.kill();await child.finish(3000).catch(()=>{})
     receipt=frozen({status:'partial',state:'unconfirmed',reason:'cleanup-unconfirmed',captureCleanupConfirmed:null,browserClosed:null})
    }finally{token=''}
    const manifestRemoved=await cleanup()
    return frozen({...receipt,...(manifest?{manifestRemoved}:{})})
   })()
   return closing
  }
  const page=frozen({origin:o.origin,targetId:ready.targetId,browserEndpoint:'http://127.0.0.1:'+ready.port,ttlSeconds:o.ttlSeconds,scope:'exact-owned-test-page-metadata'})
  if(o.mode==='sdk'){
   const publicInvestigation={get hasPlan(){return investigation.hasPlan}}
   // A closed owner must not make a new IPC call to an expired port. All
   // active investigation semantics stay in the existing native+SDK handle.
   for(const key of ['beginPlan','planStatus','finishPlan','arm','status','stop','cancel','summary','glintCatalog','runGlint','close'])publicInvestigation[key]=async(...args)=>{
    if(closing||child.ended())stop('CLOSED')
    return investigation[key](...args)
   }
   return frozen({mode:'sdk',page,investigation:frozen(publicInvestigation),close})
  }
  const takeMcpConfiguration=()=>{
   if(closing||child.ended())stop('CLOSED')
   if(configurationIssued)stop('INVESTIGATION_USED')
   configurationIssued=true
   const env=Object.fromEntries(['SystemRoot','WINDIR'].filter(k=>typeof process.env[k]==='string').map(k=>[k,process.env[k]]))
   env.TRACEGLINT_SESSION=token
   return frozen({command:exe,args:frozen(['mcp','--investigation-manifest',manifest.path]),env:frozen(env)})
  }
  return frozen({mode:'mcp',page,takeMcpConfiguration,close})
 }catch(e){
  if(token&&!child.ended())await localRequest(token,['detach']).catch(()=>{})
  try{await child.finish(5000)}catch{child.kill();await child.finish(3000).catch(()=>{})}
  await cleanManifest(manifest)
  if(e instanceof EvidenceError)throw e
  stop('LAUNCH_START_FAILED')
 }
}
