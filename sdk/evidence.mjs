// Local, dependency-free reader. The CLI owns query and comparison semantics.
// No shell, attach, capture, navigation, generic command, raw CDP or mutation API.
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {createHash} from 'node:crypto'
import {createReadStream} from 'node:fs'
import {lstat,realpath} from 'node:fs/promises'
import {isAbsolute} from 'node:path'
const fileExec=promisify(execFile),counts=['requests','console','httpErrors','finished','redirects','cancelled','failed'],cov=['dropped','gaps','pending','excluded'],scope2=['targets','nestedTargets','stream','scalarStreamProjection','correlationLedger']
const frozen=Object.freeze,states=new Set(['done','cancelled','expired','target_closed','scope_changed','disconnected'])
export class EvidenceError extends Error{constructor(code){super('TraceGlint evidence: '+code);this.name='EvidenceError';this.code=code}}
const stop=c=>{throw new EvidenceError(c)}
const obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)
const int=(v,positive=false)=>{if(!Number.isSafeInteger(v)||v<(positive?1:0))stop('INVALID_EVIDENCE');return v}
const flag=v=>{if(typeof v!=='boolean')stop('INVALID_EVIDENCE');return v}
const map=(v,keys,fn)=>{if(!obj(v))stop('INVALID_EVIDENCE');return frozen(Object.fromEntries(keys.map(k=>[k,fn(v[k])])))}
const json=raw=>{if(typeof raw!=='string'||Buffer.byteLength(raw)>8192)stop('INVALID_EVIDENCE');try{return JSON.parse(raw)}catch{stop('INVALID_EVIDENCE')}}
function summary(x){
 if(!obj(x)||x.schema!=='traceglint.summary.v1'||!['ok','partial'].includes(x.status)||!states.has(x.state)||!obj(x.scope))stop('INVALID_EVIDENCE')
 const run=int(x.run,true),epochs=int(x.epochs),cleanup=flag(x.cleanup),coverage=map(x.coverage,cov,int),c=map(x.counts,counts,int)
 if(x.scope.mainFrame!==true||c.httpErrors>c.requests||c.finished+c.redirects+c.cancelled+c.failed>c.requests)stop('INVALID_EVIDENCE')
 if(x.status==='ok'&&(!cleanup||x.state!=='done'||coverage.dropped||coverage.gaps||coverage.pending))stop('INCONSISTENT_EVIDENCE')
 let extended=null;if([2,3,4].includes(x.scope.contract)){const hasMatch=x.scope.contract===3,actual=x.scope.contract===4,byHttp=x.scope.responseValueRequested??false,byConsole=x.scope.consoleValueRequested??false;if(typeof byHttp!=='boolean'||typeof byConsole!=='boolean'||(x.scope.responseMatchRequested??false)!==hasMatch||(Number(byHttp)+Number(byConsole)!==(actual?1:0))||((hasMatch||actual)&&x.scope.integerCodeRequested!==false))stop('INCONSISTENT_EVIDENCE');extended=frozen({...map(x.scope,scope2,flag),responseMatchRequested:hasMatch,responseValueRequested:byHttp,consoleValueRequested:byConsole});if((extended.nestedTargets&&!extended.targets)||((extended.scalarStreamProjection||extended.correlationLedger)&&!extended.stream))stop('INCONSISTENT_EVIDENCE')}
 else if(x.scope.contract!==undefined)stop('UNSUPPORTED_CONTRACT')
 return frozen({schema:x.schema,run,epochs,state:x.state,status:x.status,cleanup,counts:c,coverage,scope:frozen({mainFrame:true,additionalOrigin:flag(x.scope.additionalOrigin),integerCodeRequested:flag(x.scope.integerCodeRequested),extended}),businessVerdict:'unknown'})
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
const errors=new Set(['CONTROL_BUSY','NOT_CAPTURED','STALE_REF','EVICTED','INCOMPARABLE_SCOPE','DISCONNECTED','IPC_ERROR','TIMEOUT','CAPTURE_GAP','PERMISSION_DENIED','INPUT_ERROR','TYPE_ERROR','EVIDENCE_GAP','OUTPUT_LIMIT'])
export async function openEvidenceReader(options){
 if(!obj(options)||!Array.isArray(options.runs)||options.runs.length<1||options.runs.length>4||!options.runs.every(x=>Number.isSafeInteger(x)&&x>0)||new Set(options.runs).size!==options.runs.length)stop('INVALID_CONFIG')
 if(options.allowProjectedValues!==undefined&&typeof options.allowProjectedValues!=='boolean')stop('INVALID_CONFIG');const allowValues=options.allowProjectedValues===true
 const granted=new Set(options.runs),input=options.executable;if(typeof input!=='string'||!isAbsolute(input)||input.startsWith('\\\\')||input.startsWith('//')||typeof options.sha256!=='string'||!/^[a-f0-9]{64}$/.test(options.sha256))stop('INVALID_CONFIG')
 let token=options.session;if(typeof token!=='string'||!/^\d{1,5}\.[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(token)||Number(token.split('.')[0])<1||Number(token.split('.')[0])>65535)stop('INVALID_CONFIG')
 let exe;try{const st=await lstat(input);if(!st.isFile()||st.size>64*1024*1024||st.size===0)stop('INVALID_BINARY');exe=await realpath(input);const hash=createHash('sha256');for await(const chunk of createReadStream(exe))hash.update(chunk);if(hash.digest('hex')!==options.sha256)stop('BINARY_MISMATCH')}catch(e){if(e instanceof EvidenceError)throw e;stop('INVALID_BINARY')}
 let closed=false,inFlight=0
 async function call(args){
  let code=0,raw='';try{const r=await fileExec(exe,args,{encoding:'utf8',windowsHide:true,timeout:6500,maxBuffer:8192,env:{SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR,TRACEGLINT_SESSION:token}});raw=r.stdout}
  catch(e){if(typeof e.code!=='number'||e.killed)stop('EXECUTION_FAILED');code=e.code;raw=e.stdout??''}
  const out=json(raw);if(out?.error)stop(errors.has(out.error.code)?out.error.code:'CLI_ERROR')
  if(![0,5].includes(code)||!['ok','partial'].includes(out?.status)||(code===5)!==(out.status==='partial'))stop('INVALID_EVIDENCE');return out
 }
 const guard=async(ids,fn)=>{if(closed)stop('CLOSED');if(ids.some(id=>!granted.has(id)))stop('RUN_NOT_GRANTED');if(inFlight>=4)stop('READER_BUSY');inFlight++;try{return await fn()}finally{inFlight--}}
 const snapshot=async id=>{const r=summary(await call(['export',String(id)]));if(r.run!==id)stop('INVALID_EVIDENCE');return r}
 return frozen({
  summary:id=>guard([id],()=>snapshot(id)),
  projectedResponse:id=>guard([id],async()=>{if(!allowValues)stop('VALUES_NOT_GRANTED');const s=await snapshot(id);if(!s.scope.extended?.responseValueRequested)stop('NOT_CAPTURED');const x=await call(['projected-response',String(id)]);if(x.schema!=='traceglint.projected-response.v1'||x.run!==id||typeof x.observed!=='boolean'||(!x.observed&&x.projection!==null)||x.status==='ok'&&(!x.observed||x.projection?.complete!==true||s.status!=='ok'))stop('INVALID_EVIDENCE');return frozen({run:id,status:x.status,observed:x.observed,projection:x.observed?valueProjection(x.projection):null,coverage:s.coverage,businessVerdict:'unknown'})}),
  projectedConsole:id=>guard([id],async()=>{if(!allowValues)stop('VALUES_NOT_GRANTED');const s=await snapshot(id);if(!s.scope.extended?.consoleValueRequested)stop('NOT_CAPTURED');const x=await call(['projected-console',String(id)]);if(x.schema!=='traceglint.projected-console.v1'||x.run!==id||!Array.isArray(x.entries)||x.entries.length>3||int(x.matched)<x.entries.length||x.status==='ok'&&(s.status!=='ok'||!x.entries.length||x.matched!==x.entries.length))stop('INVALID_EVIDENCE');const entries=x.entries.map(e=>{if(!obj(e)||x.status==='ok'&&e.projection?.complete!==true||!['log','info','warning','error','debug'].includes(e.level))stop('INVALID_EVIDENCE');return frozen({seq:int(e.seq,true),level:e.level,projection:valueProjection(e.projection)})});return frozen({run:id,status:x.status,matched:x.matched,entries:frozen(entries),coverage:s.coverage,businessVerdict:'unknown'})}),
  count:(id,q)=>guard([id],async()=>{const plan=countPlan(q),sealed=await snapshot(id);const data=await call(['plan',String(id),JSON.stringify(plan)]);if(data.run!==id||data.source!==plan.source||data.state!==sealed.state||!Array.isArray(data.rows)||data.rows.length!==1)stop('INVALID_EVIDENCE')
   const observed=int(data.rows[0].count),unknown=int(data.unknown);return frozen({run:id,source:plan.source,observed,unknownPredicateRows:unknown,status:sealed.status==='ok'&&data.status==='ok'&&!unknown?'ok':'partial',coverage:sealed.coverage,businessVerdict:'unknown'})}),
  compare:(before,after)=>guard([before,after],async()=>{const x=await call(['compare',String(before),String(after)]);if(!['traceglint.bound-scope.v2','traceglint.bound-scope.v3','traceglint.bound-scope.v4'].includes(x.comparisonContract))stop('UNSUPPORTED_COMPARISON_CONTRACT')
   if(x.schema!=='traceglint.compare.v1')stop('INVALID_EVIDENCE');const a=summary(x.before),b=summary(x.after);if(a.run!==before||b.run!==after||!a.scope.extended||!b.scope.extended||x.status!==(a.status==='ok'&&b.status==='ok'?'ok':'partial'))stop('INVALID_EVIDENCE')
   if(a.scope.extended.responseMatchRequested!==b.scope.extended.responseMatchRequested||a.scope.extended.responseValueRequested!==b.scope.extended.responseValueRequested||a.scope.extended.consoleValueRequested!==b.scope.extended.consoleValueRequested||a.scope.extended.responseMatchRequested!==(x.comparisonContract==='traceglint.bound-scope.v3')||(a.scope.extended.responseValueRequested||a.scope.extended.consoleValueRequested)!==(x.comparisonContract==='traceglint.bound-scope.v4'))stop('INVALID_EVIDENCE')
   const delta=Object.fromEntries(counts.map(k=>{const d=b.counts[k]-a.counts[k];if(x.delta?.[k]!==d)stop('INVALID_EVIDENCE');return[k,d]}));return frozen({before:a,after:b,delta:frozen(delta),status:x.status,businessVerdict:'unknown'})}),
  close:()=>{closed=true;token=''}
 })
}
