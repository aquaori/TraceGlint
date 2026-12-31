import assert from 'node:assert/strict'
import {writeFileSync,readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {fixture,target} from './browser.ts'
import {attach,bin} from './client.ts'
import {setTimeout as delay} from 'node:timers/promises'
const defs=[['/a',201,'POST'],['/b',404,'GET'],['/c',503,'POST'],['/d',204,'GET']] as const
const requests:string[]=[]
const lab=await fixture((q,s)=>{const d=defs.find(d=>d[0]===q.url);if(d){requests.push(q.method+' '+q.url);s.writeHead(d[1],{'Cache-Control':'no-store'}).end(d[1]===204?'':'abc')}else{s.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><output>idle</output>')}})
const totals:number[]=[],ids=new Set<string>();const cdp=await lab.page.context().newCDPSession(lab.page)
cdp.on('Network.requestWillBeSent',e=>{if(defs.some(d=>e.request.url===lab.origin+d[0]))ids.add(e.requestId)})
cdp.on('Network.loadingFinished',e=>{if(ids.has(e.requestId))totals.push(e.encodedDataLength)})
try{await cdp.send('Network.enable');const cli=attach(lab.port)
 try{cli.call(['bind',(await target(lab.page)).targetId]);const first=cli.call(['start','45']).result.run;const observed=[]
  for(let i=0;i<defs.length;i++){if(i===2)await delay(140);const [path,status,method]=defs[i];let st=await lab.page.evaluate(async({path,method})=>{const res=await fetch(path,{method});await res.arrayBuffer();return res.status},{path,method});assert.equal(st,status);observed.push(st)}
  for(let i=0;i<30;i++){const c=cli.call(['status']).result.runs.find((r:any)=>r.run===first)?.coverage;if(totals.length===4&&c?.requests===4&&c?.pending===0)break;await delay(35)}cli.call(['stop',String(first)])
  const q=(txt:string,id=first,code=0)=>cli.call(['query',String(id),'network.requests | '+txt],code).result
  const gs=q('group statusClass'),gm=q('group method');assert.deepEqual(gs.rows,[{bucket:'2xx',count:2},{bucket:'4xx',count:1},{bucket:'5xx',count:1}]);assert.deepEqual(gm.rows,[{bucket:'GET',count:2},{bucket:'POST',count:2}])
  const x=q('summarize bytes').rows[0],expected=totals.reduce((a,b)=>a+b,0)/totals.length;assert.equal(totals.length,4);assert.equal(x.observed,4);assert.equal(x.missing,0);assert.equal(x.min,Math.min(...totals));assert.equal(x.max,Math.max(...totals));assert.ok(Math.abs(x.mean-expected)<1e-6)
  const raw=q('sort atMs asc | select atMs,status').rows;const cut=Math.ceil((raw[1].atMs+raw[2].atMs)/2);assert.ok(cut>raw[1].atMs&&cut<=raw[2].atMs);assert.deepEqual(q('window 0 '+cut+' | group statusClass').rows,[{bucket:'2xx',count:1},{bucket:'4xx',count:1}]);assert.deepEqual(q('window '+cut+' 300000 | group statusClass').rows,[{bucket:'2xx',count:1},{bucket:'5xx',count:1}])
  const empty=q('where status == 418 | summarize durationMs').rows[0];assert.equal(empty.observed,0);assert.equal(empty.mean,null)
  const second=cli.call(['start','30']).result.run;cli.call(['cancel',String(second)],5);const partial=q('group method',second,5);assert.equal(partial.status,'partial')
  assert.deepEqual(requests,['POST /a','GET /b','POST /c','GET /d']);const f='output/m6-glint-'+Date.now()+'.json';writeFileSync(f,JSON.stringify({utc:new Date().toISOString(),sha256:createHash('sha256').update(readFileSync(bin)).digest('hex'),serverRequests:requests.length,clientStatuses:observed,statusBuckets:gs.rows,methodBuckets:gm.rows,independentCdpEncodedBytes:totals,recordedSummary:x,halfOpenSlicesVerified:true,emptySummaryNull:true,cancelRemainsPartial:true},null,2)+'\n',{flag:'wx'});console.log(f,JSON.stringify(x),JSON.stringify(gs.rows))
 }finally{cli.call(['detach'])}
}finally{await cdp.detach().catch(()=>{});await lab.close()}
