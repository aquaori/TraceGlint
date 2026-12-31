// Independent real browser hit-test and actual mouse clicks, same-document sealed
// capture boundaries, no capture-time DOM inspection and no assumed causal inference.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync,mkdtempSync,realpathSync,lstatSync,unlinkSync,rmdirSync} from 'node:fs'
import {createRequire} from 'node:module'
import {resolve,join,dirname} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {bin,cli} from './client.ts'
import {fixture,target} from './browser.ts'
import {openEvidenceReader,type FrozenProgram} from '../sdk/evidence.mjs'
let hits=0
const html='<link rel="icon" href="data:,"><style>body{margin:0}#save{position:absolute;left:100px;top:120px;width:160px;height:60px}#shield{position:fixed;inset:0;opacity:0;pointer-events:auto}</style><button id="save">Save</button><output>idle</output><div id="shield" data-private="FAKE_SECRET"></div><script>document.addEventListener("click",e=>document.body.dataset.last=e.target.id);document.querySelector("#save").onclick=async()=>{const r=await fetch("/save",{method:"POST"});await r.text();document.querySelector("output").textContent=r.ok?"saved":"rejected"}</script>'
const lab=await fixture((q,r)=>{if(q.url==='/save'&&q.method==='POST'){hits++;r.writeHead(204).end();return}r.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store'}).end(html)})
let session=''
const sha=createHash('sha256').update(readFileSync(bin)).digest('hex'),report:any[]=[]
const ref=(from:string,field:string)=>({from,row:0,field}),bound=(name:string,v:any)=>({name,view:v.ref})
const check=(name:string,from:string,field:string,value:any)=>({name,left:ref(from,field),op:'==',right:{literal:value}})
const recipes:Record<string,FrozenProgram>={}
try{
 session=cli('',['attach','--port',String(lab.port)]).result.session
 const call=async(args:string[],codes:number[]=[0])=>{let code=0,raw='';try{raw=(await promisify(execFile)(bin,args,{encoding:'utf8',timeout:10000,windowsHide:true,env:{...process.env,TRACEGLINT_SESSION:session}})).stdout}catch(e:any){code=e.code;raw=e.stdout??''}assert.ok(codes.includes(code),args[0]+' exit '+code+' '+raw.slice(0,250));assert.doesNotMatch(raw,/FAKE_SECRET|privateFrame|privateLoader/);return JSON.parse(raw)}
 const p=lab.page,main=(await target(p)).targetId,other=(await target(lab.sibling)).targetId;await call(['bind',main])
 const snap=(label:string)=>call(['element-snapshot',label,'#save','--suspect','#shield'])
 const invoke=(id:string,recipe:any,code=0)=>call(['program',id,JSON.stringify(recipe)],[code])
 const single=(v:any)=>({let:[bound('sample',v)],return:ref('sample','relation')})
 const center=async()=>p.locator('#save').evaluate(e=>{const r=e.getBoundingClientRect(),x=Math.round(r.x+r.width/2),y=Math.round(r.y+r.height/2);return {x,y,hit:document.elementFromPoint(x,y)?.id}})
 const runs:number[]=[]
 for(const blocked of [true,false]){
  if(!blocked)await p.locator('#shield').evaluate(e=>(e as HTMLElement).style.pointerEvents='none')
  const before=await snap(blocked?'shielded':'open')
  const point=await center(),expected=blocked?'shield':'save';assert.equal(point.hit,expected);assert.equal(before.observation.relation,blocked?'other':'self');assert.deepEqual([before.observation.pointX,before.observation.pointY],[point.x,point.y]);assert.equal(before.observation.suspectIsHit,blocked)
  assert.ok(!Object.hasOwn(before,'privateLoader'));const old=hits,id=String((await call(['start','30'])).run);runs.push(Number(id))
  assert.equal((await call(['element-snapshot','busy','#save'],[3])).error.code,'CONTROL_BUSY')
  assert.equal((await call(['hit-test','#save'],[3])).error.code,'CONTROL_BUSY')
  await p.mouse.click(point.x,point.y);await p.waitForFunction(id=>document.body.dataset.last===id,expected)
  if(!blocked)await p.waitForFunction(()=>document.querySelector('output')?.textContent==='saved')
  else await delay(50)
  assert.equal(hits-old,blocked?0:1);const stop=await call(['stop',id]);assert.equal(stop.coverage.requests,blocked?0:1)
  const after=await snap(blocked?'stillShielded':'stillOpen')
  const count={name:'sends',query:{source:'network.requests',steps:[{where:['method','==','POST']},'count']}}
  const network={name:'first',query:{source:'network.requests',steps:[{where:['method','==','POST']},{select:['status']},{take:1}]}}
  const recipe={let:[bound('pre',before),bound('post',after),count,...(blocked?[]:[network])],return:{before:ref('pre','relation'),after:ref('post','relation'),phaseBefore:ref('pre','phase'),phaseAfter:ref('post','phase'),beforeGapMs:ref('pre','gapMs'),afterGapMs:ref('post','gapMs'),requests:ref('sends','count'),...(blocked?{}:{http:ref('first','status')})},assert:[check('beforeRelation','pre','relation',blocked?'other':'self'),check('count','sends','count',blocked?0:1),...(blocked?[]:[check('status','first','status',204)])]}
  const result=await invoke(id,recipe);assert.equal(result.verdict,'pass');assert.equal(result.result.before,blocked?'other':'self');assert.equal(result.result.requests,blocked?0:1);assert.equal(result.result.phaseBefore,'before');assert.equal(result.result.phaseAfter,'after');if(!blocked)assert.equal(result.result.http,204)
  assert.ok(result.result.beforeGapMs<=5000&&result.result.afterGapMs<=5000);assert.equal(result.bindings[0].origin,'boundary-snapshot')
  recipes[blocked?'Blocked':'Opened']=recipe as FrozenProgram
  report.push({blocked,independentHit:point.hit,actualClick:await p.locator('body').getAttribute('data-last'),backendDelta:hits-old,ui:await p.locator('output').textContent(),result:result.result,assertionVerdict:result.verdict})
 }
 const sdk=await openEvidenceReader({executable:bin,sha256:sha,session,runs,programs:recipes});try{const a=await sdk.runProgram(runs[0],'Blocked'),b=await sdk.runProgram(runs[1],'Opened');assert.equal((a.result as any).requests,0);assert.equal((b.result as any).http,204);assert.equal(a.verdict,'pass');assert.equal(b.verdict,'pass')}finally{sdk.close()}
 let mcpParity=false
 if(process.env.TRACEGLINT_TEST_MCP==='1'){
  const prefix=resolve(process.env.TRACEGLINT_MCP_PREFIX??'output/m6-official-mcp-oracle'),req=createRequire(join(prefix,'package.json')),{Client}=req('@modelcontextprotocol/client'),{StdioClientTransport}=req('@modelcontextprotocol/client/stdio')
  const dir=mkdtempSync(join(realpathSync.native('output'),'m12-mcp-')),manifest=join(dir,'grant.json')
  try{writeFileSync(manifest,JSON.stringify({schema:'traceglint.mcp.sealed-session.v1',executable:bin,sha256:sha,runs:[{id:runs[0],programs:['Blocked']},{id:runs[1],programs:['Opened']}],programs:recipes}),{flag:'wx'})
   const client=new Client({name:'traceglint-boundary-oracle',version:'0.1.0'},{versionNegotiation:{mode:'legacy'}}),t=new StdioClientTransport({command:process.execPath,args:[join(prefix,'node_modules','traceglint-evidence-mcp','server.mjs'),'--session-manifest',manifest],env:{TRACEGLINT_SESSION:session},stderr:'pipe'})
   try{await client.connect(t);assert.deepEqual((await client.listTools()).tools.map((x:any)=>x.name).sort(),['traceglint_read_summary','traceglint_run_program'])
    for(const [r,name,expected] of [['r1','Blocked',0],['r2','Opened',1]] as const){const answer=await client.callTool({name:'traceglint_run_program',arguments:{ref:r,program:name}});assert.ok(!answer.isError);assert.equal(answer.structuredContent.result.requests,expected);assert.equal(answer.structuredContent.verdict,'pass');assert.doesNotMatch(JSON.stringify(answer),/privateFrame|privateLoader|FAKE_SECRET/)}mcpParity=true
   }finally{await client.close()}
  }finally{if(lstatSync(manifest,{throwIfNoEntry:false})){assert.ok(lstatSync(manifest).isFile()&&!lstatSync(manifest).isSymbolicLink()&&dirname(realpathSync.native(manifest))===realpathSync.native(dir));unlinkSync(manifest)}rmdirSync(dir)}
 }
 // Do not cross same-URL sibling, even if selected immediately after the run.
 await call(['bind',other]);const sibling=await snap('sameUrlPeer');await call(['bind',main]);assert.equal((await invoke(String(runs[1]),single(sibling),2)).error.code,'SCOPE_MISMATCH')
 // Same target reload is a new document, and must not match a prior loader.
 await p.reload();const changed=await snap('reloaded');assert.equal((await invoke(String(runs[1]),single(changed),2)).error.code,'SCOPE_MISMATCH')
 const navPre=await snap('priorNav'),nav=String((await call(['start','30'])).run);await p.reload();await call(['stop',nav],[0,5]);assert.equal((await invoke(nav,single(navPre),2)).error.code,'SCOPE_MISMATCH')
 // Stale time window on the same document, without any CPU work during the delay.
 const early=await snap('tooOld');await delay(5200);const late=String((await call(['start','15'])).run);await call(['stop',late]);assert.equal((await invoke(late,single(early),2)).error.code,'SCOPE_MISMATCH')
 const cancelPre=await snap('beforeCancel'),aborted=String((await call(['start','15'])).run);await call(['cancel',aborted],[5]);assert.equal((await invoke(aborted,single(cancelPre),2)).error.code,'SCOPE_MISMATCH')
 assert.equal((await call(['element-snapshot','bad-label','#save'],[2])).error.code,'INVALID_INPUT')
 assert.equal((await call(['element-snapshot','Missing','#missing'],[2])).error.code,'NODE_NOT_FOUND')
 const evict=await snap('evictMe');for(let i=0;i<8;i++)await snap('cap'+i);assert.equal((await invoke(aborted,single(evict),4)).error.code,'EVICTED')
 assert.equal(await lab.sibling.locator('output').textContent(),'idle');assert.equal(hits,1)
 const receipt='output/m12-boundary-'+Date.now()+'.json';writeFileSync(receipt,JSON.stringify({utc:new Date().toISOString(),sha256:sha,scope:'real independent elementFromPoint and mouse clicks, no assertion of causal relation from timestamps alone',cases:report,officialMcpParity:mcpParity,guards:['active inspection refused','same URL peer refused','same target reload refused','navigation during capture refused','stale five-second window refused','cancelled run refused','invalid label/missing selector refused','bounded snapshot eviction','SDK registered recipe parity','sibling unchanged']},null,2)+'\n',{flag:'wx'});console.log(receipt,report)
}finally{try{if(session)cli(session,['detach'])}finally{await lab.close()}}
