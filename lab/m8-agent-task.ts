// Equal-core, no-model comparison: a data-dependent investigation over one sealed run.
// An independent server records exact actions; the page records response/application and delivered events.
// The JS baseline uses batch (not artificially serial one-pipeline calls) and the same Rust queries.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {fixture,target} from './browser.ts'
import {attach,bin} from './client.ts'
import {setTimeout as delay} from 'node:timers/promises'
const seed=Number(process.env.TRACEGLINT_TASK_SEED??'90210')
assert.ok(Number.isSafeInteger(seed)&&seed>=0&&seed<0x100000000)
let rng=seed>>>0
function random(){rng=(Math.imul(1664525,rng)+1013904223)>>>0;return rng}
const order=['healthy','failed','noop','duplicate']
for(let j=order.length-1;j>0;j--){const k=random()%(j+1);[order[j],order[k]]=[order[k],order[j]]}
const actual:{side:string;path:string;status:number}[]=[],sse:number[]=[]
let route='',mode='',http=0
const lab=await fixture((q,r)=>{
 const url=new URL(q.url??'/','http://localhost')
 if(q.method==='PUT'&&url.pathname===route){
  const code=q.headers['x-fixture-side']==='other'?503:http
  actual.push({path:route,side:String(q.headers['x-fixture-side']),status:code})
  r.writeHead(code,{'Cache-Control':'no-store'}).end(code===204?'':'synthetic outcome');return
 }
 if(url.pathname==='/events'){sse.push(sse.length+1);r.writeHead(200,{'Cache-Control':'no-store','Content-Type':'text/event-stream'}).end('data: {"op":123,"private":"FAKE_SECRET"}\n\n');return}
 r.writeHead(200,{'Content-Type':'text/html'}).end(`<link rel="icon" href="data:,"><button>Save</button><output></output><script>
 window.receive=async(side,phase)=>new Promise((resolve,reject)=>{const s=new EventSource('/events');s.onmessage=()=>{window.received=(window.received||0)+1;s.close();resolve(true)};s.onerror=()=>{s.close();reject(Error('fixture receive failed'))}})
 window.run=async(side,route,mode)=>{if(mode==='noop')return;let response=await fetch(route,{method:'PUT',headers:{'x-fixture-side':side}});if(mode==='duplicate')response=await fetch(route,{method:'PUT',headers:{'x-fixture-side':side}});await response.text();if(!response.ok)console.warn('save denied');await window.receive(side,'action');document.querySelector('output').textContent=String(response.status)}
 document.querySelector('button').onclick=()=>window.run('target',window.route,window.mode)</script>`)
})
const c=attach(lab.port),ref=(from:string,field:string)=>({from,row:0,field}),report:any[]=[]
const w=(field:string,op:string,value:any)=>({where:[field,op,value]})
const q=(name:string,source:string,steps:any[])=>({name,query:{source,steps}})
const a=(name:string,from:string,field:string,op:string,literal:any)=>({name,left:ref(from,field),op,right:{literal}})
type Sample={arm:string;ms:number;requestBytes:number;stdoutBytes:number;calls:number;result:any;verdict:string}
try{
 await c.asyncCmd(['bind',(await target(lab.page)).targetId])
 for(mode of order){
  route='/resource-'+random().toString(36);http=mode==='failed'?503:204;const p=lab.page,s=lab.sibling
  await p.evaluate(({route,mode})=>{(window as any).route=route;(window as any).mode=mode;(window as any).received=0;document.querySelector('output')!.textContent=''}, {route,mode})
  const run=String((await c.asyncCmd(['start','60','--stream','/events','--json-id','op'])).run)
  await p.evaluate(async()=>{console.warn('prior unrelated warning');await (window as any).receive('target','warm')})
  await s.evaluate(async path=>{await (window as any).run('other',path,'failed')},route)
  await delay(25);await p.getByRole('button').click()
  if(mode!=='noop')await p.waitForFunction(expected=>document.querySelector('output')?.textContent===expected,String(http))
  await delay(35)
  await c.asyncCmd(['stop',run])
  const wanted=actual.filter(x=>x.path===route&&x.side==='target'),visible=await p.locator('output').textContent(),received=await p.evaluate(()=>(window as any).received)
  assert.equal(visible,mode==='noop'?'':String(http));assert.equal(received,mode==='noop'?1:2);assert.equal(sse.length,mode==='noop'?2:3)
  assert.equal(wanted.length,mode==='noop'?0:mode==='duplicate'?2:1)
  assert.ok(actual.some(x=>x.path===route&&x.side==='other'&&x.status===503))
  const oracle=mode==='noop'?{status:null,count:null,warnings:null,deliveries:null}:{
   status:wanted[0].status,count:wanted.length,warnings:mode==='failed'?1:0,deliveries:1}
  const expected=mode==='noop'?'unknown':mode==='healthy'?'pass':'fail'
  const request=q('request','network.requests',[w('method','==','PUT'),w('path','==',route),{sort:['atMs','asc']},{select:['status','path','atMs']},{take:1}])
  const calls=q('requests','network.requests',[w('method','==','PUT'),w('path','==',ref('request','path')),'count'])
  const warn=q('warnings','console.events',[w('level','==','warning'),w('atMs','>=',ref('request','atMs')),'count'])
  const stream=q('deliveries','transport.messages',[w('direction','==','received'),w('format','==','text'),w('atMs','>=',ref('request','atMs')),'count'])
  const recipe={let:[request,calls,warn,stream],return:{status:ref('request','status'),count:ref('requests','count'),warnings:ref('warnings','count'),deliveries:ref('deliveries','count')},assert:[a('admitted','request','status','==',204),a('singleSend','requests','count','==',1),a('noNewWarning','warnings','count','==',0),a('oneDelivery','deliveries','count','==',1)]}
  function runArm(arm:string):Sample {let callsMade=0,requestBytes=0,stdoutBytes=0,ms=0
   const invoke=(args:string[],code:number)=>{const v=c.call(args,code);callsMade++;requestBytes+=args.reduce((n,s)=>n+Buffer.byteLength(s),0);stdoutBytes+=v.bytes;ms+=v.ms;return v.result}
   let result:any,verdict:string
   if(arm==='program'){
    const r=invoke(['program',run,JSON.stringify(recipe)],expected==='pass'?0:expected==='fail'?1:5)
    result=r.result;verdict=r.verdict
   }else{
    // First select the dependency. Batch two independent phases, strongest applicable baseline.
    const head=invoke(['plan',run,JSON.stringify(request.query)],0)
    if(head.rows.length===0||head.status!=='ok'){result={status:null,count:null,warnings:null,deliveries:null};verdict='unknown'}
    else{
     const one=head.rows[0]
     const bindings=[calls,warn,stream].map(d=>({source:d.query.source,steps:d.query.steps.map(step=>step.where&&typeof step.where[2]==='object'?w(step.where[0],step.where[1],one[step.where[2].field]):step)}))
     const tail=invoke(['batch',run,JSON.stringify(bindings)],0);assert.equal(tail.status,'ok')
     const [count,warnings,deliveries]=tail.results.map((r:any)=>r.first.count)
     result={status:one.status,count,warnings,deliveries};verdict=one.status===204&&count===1&&warnings===0&&deliveries===1?'pass':'fail'
    }
   }
   assert.deepEqual(result,oracle);assert.equal(verdict,expected)
   return {arm,ms,requestBytes,stdoutBytes,calls:callsMade,result,verdict}
  }
  const samples:Sample[]=[]
  for(let i=0;i<3;i++)for(const arm of (i%2===0?['program','native-batch+JS']:['native-batch+JS','program']))samples.push(runArm(arm))
  report.push({mode,route,independentServer:wanted,independentPage:visible,otherTabFailed:true,deliveredEvents:received-1,independentServerSseCount:sse.length,scope:'same run, temporal association only, independent app postcondition',expected,oracle,samples})
  sse.length=0
 }
 const receipt='output/m8-agent-task-'+Date.now()+'.json'
 writeFileSync(receipt,JSON.stringify({schema:'traceglint.same-core-task-comparison.v1',utc:new Date().toISOString(),seed,sha256:createHash('sha256').update(readFileSync(bin)).digest('hex'),chrome:lab.browser.version(),baseline:'same native engine, two-phase plan+batch and JS checks',metrics:'tool CLI argument/stdout bytes and wall time (including spawn); not model tokens, Agent correctness or competing product',report},null,2)+'\n',{flag:'wx'})
 console.log(receipt,report.map(r=>({mode:r.mode,verdict:r.expected,program:r.samples[0].stdoutBytes,batch:r.samples[1].stdoutBytes})))
}finally{try{await c.asyncCmd(['detach'])}finally{await lab.close()}}
