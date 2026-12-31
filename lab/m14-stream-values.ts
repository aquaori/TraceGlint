// Actual Chromium WS/SSE APIs, independent server frame handling and actual UI apply.
// No route interception, arbitrary browser controls in TraceGlint or real user state.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {createRequire} from 'node:module'
import {readFileSync,writeFileSync,mkdtempSync,realpathSync,lstatSync,unlinkSync,rmdirSync} from 'node:fs'
import {resolve,join,dirname} from 'node:path'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {setTimeout as delay} from 'node:timers/promises'
import type {Duplex} from 'node:stream'
import {bin,cli} from './client.ts'
import {fixture,target} from './browser.ts'
import {oracle} from './m3-oracle.ts'
import {openEvidenceReader,parseSealedSummary,type FrozenProgram} from '../sdk/evidence.mjs'
const sha=createHash('sha256').update(readFileSync(bin)).digest('hex')
const make=(state:string,revision:number)=>({message:{state,revision,ready:false,reason:null},private:'FAKE_SECRET'})
const js=`
window.got=[];window.sockets=[];
window.openSocket=async path=>{const s=new WebSocket(location.origin.replace('http:','ws:')+path);s.binaryType='arraybuffer';window.sockets.push(s);s.onmessage=e=>{const text=typeof e.data==='string'?e.data:new TextDecoder().decode(e.data);try{const x=JSON.parse(text);window.got.push(x.message?.state??'ignored');if(x.message&&x.message.state!=='decoy')document.querySelector("output").textContent=x.message.state}catch{window.got.push('opaque')}};await new Promise((resolve,reject)=>{s.onopen=resolve;s.onerror=reject});return true}
window.closeSockets=async()=>{await Promise.all(window.sockets.map(s=>s.readyState<2?new Promise(r=>{s.onclose=r;s.close()}):Promise.resolve()));window.sockets=[];return true}
window.sse=()=>new Promise((res,rej)=>{const s=new EventSource('/events');s.onmessage=e=>{const x=JSON.parse(e.data);window.got.push(x.message.state);document.querySelector("output").textContent=x.message.state;s.close();res(true)};s.onerror=()=>{s.close();rej(Error('event source'))}})
`
const sockets:{path:string,s:Duplex}[]=[], received:{path:string,value:any}[]=[], sseTruth:string[]=[]
const frame=(s:Duplex,opcode:number,b:Buffer)=>{
 const h=b.length<126?Buffer.from([128|opcode,b.length]):Buffer.from([128|opcode,126,b.length>>8,b.length&255])
 s.write(Buffer.concat([h,b]))
}
const lab=await fixture((q,r)=>{
 r.setHeader('Cache-Control','no-store')
 if(q.url==='/events'){const v=make('persisted',11);sseTruth.push(v.message.state);r.writeHead(200,{'Content-Type':'text/event-stream'}).end('data: '+JSON.stringify(v)+'\n\n');return}
 r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><output>idle</output><script>'+js+'</script>')
},(q,s)=>{
 const key=q.headers['sec-websocket-key'];if(typeof key!=='string'){s.destroy();return}
 s.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+createHash('sha1').update(key+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64')+'\r\n\r\n')
 sockets.push({path:q.url!,s});let pending=Buffer.alloc(0)
 s.on('data',(b:Buffer)=>{pending=Buffer.concat([pending,b]);while(pending.length>=6){
  let n=pending[1]&127;let offset=2;if(n===126){n=pending.readUInt16BE(2);offset=4}if(n===127||!(pending[1]&128)){s.destroy();return}
  if(pending.length<offset+4+n)return
  const opcode=pending[0]&15,chunk=Buffer.from(pending.subarray(offset+4,offset+4+n));for(let i=0;i<n;i++)chunk[i]^=pending[offset+i%4]
  pending=pending.subarray(offset+4+n);if(opcode===8){s.end(Buffer.from([0x88,0]));return}
  if(opcode===1)received.push({path:q.url!,value:JSON.parse(chunk.toString())})
 }})
})
const dir=mkdtempSync(join(realpathSync.native('output'),'m14-shape-')),paths:string[]=[]
const file=(n:string,v:any)=>{const p=join(dir,n);writeFileSync(p,JSON.stringify(v),{flag:'wx'});paths.push(p);return p}
const shape=file('shape.json',{fields:{message:{fields:{state:{text:16},revision:'number',ready:'boolean',reason:'null'}}}})
const bad=file('bad.json',{fields:{token:{text:4}}})
const arrayShape=file('array.json',{items:{fields:{state:{text:24},revision:'number'}},maxItems:2})
const criteria=file('checks.json',[{metric:'httpErrors',op:'eq',value:0}])
const ref=(from:string,field:string)=>({from,row:0,field})
const source='diagnostics.projected'
const recipe={allowProjectedValues:true,let:[{name:'state',query:{source,steps:[{where:['valuePath','==','$.message.state']},{sort:['eventSeq','asc']},{select:['eventSeq','textValue']},{take:1}]}},{name:'wire',query:{source:'transport.messages',steps:[{where:['seq','==',ref('state','eventSeq')]},{select:['transport','direction','format']},{take:1}]}}],return:{state:ref('state','textValue'),direction:ref('wire','direction'),format:ref('wire','format'),transport:ref('wire','transport')},assert:[{name:'state',left:ref('state','textValue'),op:'==',right:{literal:'queued'}}]}
let session='', first=0, report:any[]=[]
try{
 session=cli('',['attach','--port',String(lab.port)]).result.session
 const call=async(args:string[],codes:number[]=[0])=>{let code=0,raw='';try{raw=(await promisify(execFile)(bin,args,{encoding:'utf8',timeout:10000,windowsHide:true,env:{...process.env,TRACEGLINT_SESSION:session}})).stdout}catch(e:any){code=e.code;raw=e.stdout??''}assert.ok(codes.includes(code),args[0]+' exit '+code+' '+raw.slice(0,300));assert.doesNotMatch(raw,/FAKE_SECRET|operator@example.test/);return JSON.parse(raw)}
 const borrowed=(await target(lab.page)).targetId
 await call(['bind',borrowed])
 const bs=await lab.browser.newBrowserCDPSession(),lease=await call(['sandbox-open',lab.origin+'/','150']),owned=await oracle(bs,lease.target)
 const runJS=async(expression:string)=>{const v=await owned.send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});assert.ok(!v.exceptionDetails);return v.result.value}
 const open=async(path:string)=>{const n=sockets.length;assert.equal(await runJS('window.openSocket('+JSON.stringify(path)+')'),true);assert.equal(sockets.length,n+1);return sockets[n].s}
 const close=()=>runJS('window.closeSockets()')
 const waitGot=async(n:number)=>{for(let i=0;i<40;i++){if((await runJS('window.got.length'))>=n)return;await delay(25)}throw Error('fixture did not receive messages')}
 const start=(dir:string,p=shape,id=lease.lease,codes=[0])=>call(['stream-project',id,'20','/events',dir,p],codes)
 const send=(s:Duplex,opcode:number,object:any)=>frame(s,opcode,Buffer.from(JSON.stringify(object)))
 try{
  assert.equal((await start('both',shape,lease.lease,[2])).error.code,'INVALID_INPUT')
  assert.equal((await start('received',bad,lease.lease,[2])).error.code,'INVALID_INPUT')
  assert.equal((await start('received',shape,borrowed,[3])).error.code,'CONTROL_BUSY')
  first=(await start('received')).run
  const id=String(first)
  assert.equal((await call(['query',id,source+' | count'],[2])).error.code,'SEAL_FIRST')
  // Different target, and different route in the same target. These are not authorized payloads.
  await lab.page.evaluate(()=>new Promise(r=>{const s=new WebSocket(location.origin.replace('http:','ws:')+'/events');(window as any).other=s;s.onopen=()=>r(true)}))
  const side=sockets.at(-1)!.s, wrong=await open('/other'), good=await open('/events')
  send(side,1,make('decoy',991));send(wrong,1,make('decoy',992))
  send(good,1,make('queued',0));send(good,2,make('applying',10))
  await waitGot(3)
  await runJS('window.sockets[1].send('+JSON.stringify(JSON.stringify(make('ack',10)))+');true')
  assert.equal(await runJS('window.sse()'),true);await close()
  await lab.page.evaluate(()=> (window as any).other.close())
  const sealed=await call(['stop',id]);assert.equal(sealed.coverage.transport.projectionMatches,3);assert.equal(sealed.coverage.transport.projectionDrops,0);assert.equal(sealed.coverage.transport.gaps,0)
  assert.equal(await runJS('document.querySelector("output").textContent'),'persisted')
  const actualPage=await runJS('window.got');assert.deepEqual(actualPage.filter((s:string)=>s!=='decoy'),['queued','applying','persisted']);assert.equal(actualPage.filter((s:string)=>s==='decoy').length,1)
  assert.equal(sseTruth.length,1);assert.equal(received.at(-1)!.value.message.state,'ack')
  const meta=(await call(['query',id,'transport.messages | take 16'])).rows;assert.equal(meta.length,4);assert.doesNotMatch(JSON.stringify(meta),/streamProjection|queued|persisted|decoy/)
  assert.equal((await call(['query',id,'transport.messages | select streamProjection'],[2])).status,'error')
  const hidden=(await call(['query',id,source+' | take 16'])).rows;assert.doesNotMatch(JSON.stringify(hidden),/queued|textValue|numberValue|booleanValue/)
  const values=(await call(['query',id,source+' | select eventSeq,valuePath,valueKind,textValue,numberValue,booleanValue | take 32'])).rows
  const states=values.filter((x:any)=>x.valuePath==='$.message.state')
  assert.deepEqual(states.map((x:any)=>[x.textValue,meta.find((m:any)=>m.seq===x.eventSeq).transport,meta.find((m:any)=>m.seq===x.eventSeq).format]),[['queued','websocket','text'],['applying','websocket','binary'],['persisted','sse','text']])
  assert.deepEqual(values.filter((x:any)=>x.valuePath==='$.message.revision').map((x:any)=>x.numberValue),[0,10,11])
  assert.ok(values.filter((x:any)=>x.valuePath==='$.message.ready').every((x:any)=>x.booleanValue===false))
  assert.ok(values.filter((x:any)=>x.valuePath==='$.message.reason').every((x:any)=>x.valueKind==='null'))
  const valid=await call(['program',id,JSON.stringify(recipe)])
  assert.equal(valid.verdict,'pass');assert.deepEqual(valid.result,{state:'queued',direction:'received',format:'text',transport:'websocket'})
  assert.equal((await call(['program',id,JSON.stringify({...recipe,allowProjectedValues:false})],[3])).error.code,'VALUES_NOT_GRANTED')
  const exp=await call(['export',id]);assert.equal(exp.scope.contract,5);assert.equal(parseSealedSummary(JSON.stringify(exp)).scope.extended?.streamValueRequested,true);assert.doesNotMatch(JSON.stringify(exp),/queued|message|revision|\/events/)
  const bundle=await call(['case-bundle',id,criteria]);assert.equal(bundle.summary.scope.contract,5)
  assert.equal((cli('', ['case-replay',file('case.json',bundle)]).result).verdict,'pass')
  await assert.rejects(openEvidenceReader({executable:bin,sha256:sha,session,runs:[first],programs:{Receipt:recipe as FrozenProgram}}),(e:any)=>e.code==='VALUES_NOT_GRANTED')
  report.push({mode:'received',states:states.map((x:any)=>x.textValue),independentPage:await runJS('window.got'),serverAck:received.at(-1)!.value.message.state,verdict:valid.verdict,result:valid.result})
  // Malformed and oversized inputs are preserved as unavailable; the fourth projection is not retained.
  await runJS('window.got=[];true')
  const bound=Number((await start('received')).run),r=String(bound),w=await open('/events')
  send(w,2,make('queued',0));frame(w,2,Buffer.from([255,0,1]));frame(w,1,Buffer.from('x'.repeat(4097)));send(w,1,make('not-retained',14))
  await waitGot(4);await close()
  const limited=await call(['stop',r],[5]);assert.equal(limited.coverage.transport.projectionMatches,4);assert.equal(limited.coverage.transport.projectionIncomplete,2);assert.equal(limited.coverage.transport.projectionDrops,1)
  const partial=await call(['program',r,JSON.stringify(recipe)],[5]);assert.equal(partial.verdict,'unknown');assert.equal(partial.result.state,'queued')
  const reasons=(await call(['query',r,source+' | where valueKind == "unavailable" | select unavailableReason,eventSeq | take 8'],[5])).rows
  assert.deepEqual(reasons.map((q:any)=>q.unavailableReason),['not-json','input-limit'])
  assert.doesNotMatch(JSON.stringify((await call(['query',r,source+' | select textValue | take 32'],[5])).rows),/not-retained/)
  report.push({mode:'bounded',verdict:partial.verdict,projectionMatches:4,retainedProjections:3,unavailable:reasons})
  // Direction is part of comparison identity, and only actual sent messages are projected.
  const sent=Number((await start('sent')).run),sentId=String(sent),n=received.length
  const tx=await open('/events');send(tx,1,make('ignored inbound',41))
  await runJS('window.sockets[0].send('+JSON.stringify(JSON.stringify(make('queued',15)))+');true')
  for(let i=0;i<40&&received.length===n;i++)await delay(25)
  assert.equal(received.length,n+1);assert.equal(received.at(-1)!.value.message.revision,15)
  await close();const done=await call(['stop',sentId]);assert.equal(done.coverage.transport.projectionMatches,1)
  const sp=await call(['program',sentId,JSON.stringify(recipe)]);assert.equal(sp.result.direction,'sent')
  assert.equal((await call(['compare',id,sentId],[2])).error.code,'INCOMPARABLE_SCOPE')
  const read=await openEvidenceReader({executable:bin,sha256:sha,session,runs:[first,bound,sent],allowProjectedValues:true,programs:{Receipt:recipe as FrozenProgram}})
  try{assert.deepEqual((await read.runProgram(first,'Receipt')).result,valid.result);assert.equal((await read.runProgram(bound,'Receipt')).verdict,'unknown');assert.deepEqual((await read.runProgram(sent,'Receipt')).result,sp.result);assert.equal((await read.compare(first,bound)).status,'partial')}finally{read.close()}
  report.push({mode:'sent',actualServer:received.at(-1)!.value.message.revision,result:sp.result,directionScopeRejected:true})
  // Real packed Node MCP, not a mocked reader, with separate host grants.
  if(process.env.TRACEGLINT_TEST_MCP==='1'){
   const prefix=resolve(process.env.TRACEGLINT_MCP_PREFIX??'output/m6-official-mcp-oracle'),req=createRequire(join(prefix,'package.json')),{Client}=req('@modelcontextprotocol/client'),{StdioClientTransport}=req('@modelcontextprotocol/client/stdio')
   const grant=file('grant.json',{schema:'traceglint.mcp.sealed-session.v1',executable:bin,sha256:sha,runs:[{id:first,programs:['Receipt']},{id:bound,programs:['Receipt']}],programs:{Receipt:recipe},allowProjectedValues:true})
   const client=new Client({name:'traceglint-stream-oracle',version:'0.1.0'},{versionNegotiation:{mode:'legacy'}}),t=new StdioClientTransport({command:process.execPath,args:[join(prefix,'node_modules','traceglint-evidence-mcp','server.mjs'),'--session-manifest',grant],env:{TRACEGLINT_SESSION:session},stderr:'pipe'})
   try{await client.connect(t);for(const [slot,wanted] of [['r1',valid],['r2',partial]]){const x=await client.callTool({name:'traceglint_run_program',arguments:{ref:slot,program:'Receipt'}});assert.ok(!x.isError,JSON.stringify(x));assert.equal(x.structuredContent.verdict,wanted.verdict);assert.deepEqual(x.structuredContent.result,wanted.result)}report.push({mcpParity:true})}finally{await client.close()}
  }
  const arrayId=String((await start('received',arrayShape)).run),arr=await open('/events')
  send(arr,1,[{state:'draft',revision:0},{state:'operator@example.test',revision:9},{state:'omitted-by-cap',revision:12}])
  await delay(100);await close();await call(['stop',arrayId],[5])
  const arrayRows=(await call(['query',arrayId,source+' | select valuePath,valueKind,textValue,numberValue,unavailableReason | take 16'],[5])).rows
  const leaf=(path:string)=>arrayRows.find((x:any)=>x.valuePath===path)
  assert.equal(leaf('$[0].state').textValue,'draft');assert.equal(leaf('$[0].revision').numberValue,0);assert.equal(leaf('$[1].state').unavailableReason,'redacted');assert.equal(leaf('$[1].revision').numberValue,9);assert.ok(!arrayRows.some((x:any)=>x.valuePath.startsWith('$[2]')))
  report.push({mode:'bounded JSON array',accepted:2,redacted:1,omitted:1})
  const noValue=String((await start('received')).run);await open('/events')
  await runJS('window.sockets[0].send('+JSON.stringify(JSON.stringify(make('queued',21)))+');true');await close()
  const no=await call(['stop',noValue],[5]);assert.equal(no.coverage.transport.projectionMatches,0)
  assert.equal((await call(['query',noValue,source+' | count'],[5])).rows[0].count,0);assert.equal((await call(['program',noValue,JSON.stringify(recipe)],[5])).verdict,'unknown')
  report.push({mode:'no selected messages',verdict:'unknown'})
  const fenced=String((await start('received')).run)
  await runJS('new Promise(r=>{const i=document.createElement("iframe");i.src="/";i.onload=()=>r(true);document.body.append(i)})')
  const fence=await call(['stop',fenced],[5]);assert.equal(fence.coverage.transport.fenced,true)
  assert.equal((await call(['program',fenced,JSON.stringify(recipe)],[5])).verdict,'unknown')
  assert.equal((await start('received',shape,lease.lease,[3])).error.code,'UNSUPPORTED')
  report.push({mode:'child frame scope boundary',verdict:'unknown',existingFrameRefused:true})
  assert.equal(await lab.page.locator('output').textContent(),'idle')
 }finally{try{await owned.close();await call(['sandbox',lease.lease,'close'])}finally{await bs.detach()}}
 const name='output/m14-stream-values-'+Date.now()+'.json';writeFileSync(name,JSON.stringify({utc:new Date().toISOString(),sha256:sha,chrome:lab.browser.version(),report},null,2)+'\n',{flag:'wx'});console.log(name,report)
}finally{try{if(session)cli(session,['detach'])}finally{await lab.close();for(const p of paths){assert.ok(lstatSync(p).isFile()&&!lstatSync(p).isSymbolicLink()&&dirname(realpathSync.native(p))===realpathSync.native(dir));unlinkSync(p)}rmdirSync(dir)}}
