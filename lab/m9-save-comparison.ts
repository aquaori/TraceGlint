// T07: independent persisted-state oracle with old-request and same-endpoint peer interference.
// Compare real tools under the same Chromium/version/app/actions, not a model benchmark.
// Chrome DevTools MCP is an optional local, pinned, script-free installation.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {fixture,target} from './browser.ts'
import {bin,cli} from './client.ts'
import {openEvidenceReader} from '../sdk/evidence.mjs'
const sdkPrefix=resolve(process.env.TRACEGLINT_MCP_PREFIX??'output/m6-official-mcp-oracle'),req=createRequire(join(sdkPrefix,'package.json'))
const {Client}=req('@modelcontextprotocol/client'),{StdioClientTransport}=req('@modelcontextprotocol/client/stdio')
const prefix=resolve(process.env.TRACEGLINT_DEVTOOLS_MCP_PREFIX??'output/m9-official-devtools-mcp'),pkgdir=join(prefix,'node_modules','chrome-devtools-mcp')
const packageJson=JSON.parse(readFileSync(join(pkgdir,'package.json'),'utf8')),packageLock=JSON.parse(readFileSync(join(prefix,'package-lock.json'),'utf8'))
const integrity='sha512-ak40ip3Q5hp9U45Dta4nKM1rmG1PhKO66JoQvR1jCdfqK8m/HWPxEhXC9LZT4VVenAUkNjkfnYCjrisX53rHPg=='
assert.equal(packageJson.version,'1.17.0');assert.equal(packageLock.packages['node_modules/chrome-devtools-mcp'].integrity,integrity)
const server=join(pkgdir,packageJson.bin['chrome-devtools-mcp']),sha=createHash('sha256').update(readFileSync(bin)).digest('hex')
const seed=Number(process.env.TRACEGLINT_TASK_SEED??'83174');assert.ok(Number.isSafeInteger(seed)&&seed>=0&&seed<0x100000000)
let rng=seed>>>0;function random(){rng=(Math.imul(rng,1664525)+1013904223)>>>0;return rng}
const variants=['persisted','conflict','no-operation','observation-missing'] as const
type Mode=typeof variants[number]
const variantOrder=[...variants];for(let j=variantOrder.length-1;j>0;j--){const k=random()%(j+1);[variantOrder[j],variantOrder[k]]=[variantOrder[k],variantOrder[j]]}
const bytes=(v:unknown)=>Buffer.byteLength(JSON.stringify(v))
type Row={method:string;path:string;status:number}
type Verdict='pass'|'fail'|'unknown'
type Measurement={name:string;input:number;output:number;wallMs:number;calls:number}
const summary=(rows:Row[],observedPostcondition:boolean|null,captureIncludedAction:boolean):Verdict=>{
 if(observedPostcondition===false)return 'fail'
 if(observedPostcondition===true&&captureIncludedAction&&rows.length===1&&rows[0].status>=200&&rows[0].status<300)return 'pass'
 if(captureIncludedAction&&rows.some(r=>r.status>=400))return 'fail'
 return 'unknown'
}
const reports:any[]=[]
for(const mode of variantOrder){
 const route='/save-'+random().toString(36),old='initial-'+random().toString(36),next='candidate-'+random().toString(36)
 for(const arm of (random()%2?['traceglint','devtools-mcp']:['devtools-mcp','traceglint'])){
  let persisted=old,rootGets=0;const all:{side:string;status:number}[]=[]
  const lab=await fixture((q,r)=>{
   const u=new URL(q.url??'/','http://localhost');r.setHeader('Cache-Control','no-store')
   if(u.pathname===route&&q.method==='PUT'){const side=String(q.headers['x-fixture-side']);const status=side==='old'?409:side==='peer'?500:mode==='conflict'?409:200
    const chunks:Buffer[]=[];q.on('data',b=>chunks.push(b));q.on('end',()=>{all.push({side,status});if(side==='target'&&status===200)persisted=Buffer.concat(chunks).toString();r.writeHead(status).end('synthetic')});return}
   if(u.pathname==='/'&&q.method==='GET'){
    rootGets++;r.writeHead(200,{'Content-Type':'text/html'}).end(`<link rel="icon" href="data:,"><title>Save fixture</title><p id="stored">${persisted}</p><input id="new"><button>Save</button><output>idle</output><script>
    window.warm=async(side)=>{const r=await fetch('${route}',{method:'PUT',headers:{'x-fixture-side':side},body:'not saved'});await r.text();return r.status}
    document.querySelector('button').onclick=async()=>{const out=document.querySelector('output');out.dataset.clicked='yes';if(window.noop){out.textContent='done';return}
      const r=await fetch('${route}',{method:'PUT',headers:{'x-fixture-side':'target'},body:document.querySelector('input').value});await r.text();out.textContent='done'}</script>`);return}
   r.writeHead(404).end()
  })
  let mcp:any,session='',run='',pageId=0,preIds=new Set<number>(),included=false
  const measurements:Measurement[]=[],setupStats:Measurement[]=[]
  const timedCLI=(phase:Measurement[],args:string[],code=0,token=session)=>{
   const z=cli(token,args,code);phase.push({name:args[0],input:args.reduce((n,v)=>n+Buffer.byteLength(v),0),output:z.bytes,wallMs:z.ms,calls:1});return z.result
  }
  const measureMCP=async(name:string,args:object,phase:Measurement[]):Promise<string>=>{
   const start=performance.now(),r=await mcp.callTool({name,arguments:args});assert.ok(!r.isError,JSON.stringify(r));phase.push({name,input:bytes({name,arguments:args}),output:bytes(r),wallMs:performance.now()-start,calls:1});return r.content.map((x:any)=>x.text??'').join('\n')
  }
  const list=async(phase:Measurement[])=>{
   const text=await measureMCP('list_network_requests',{pageId,pageSize:20,resourceTypes:['fetch']},phase)
   if(text.includes('No requests found.'))return []
   const total=/Showing (\d+)-(\d+) of (\d+) \(Page (\d+) of (\d+)\)/.exec(text);assert.ok(total,text);assert.equal(total[5],'1','bounded fixture must not paginate')
   const rows=[...text.matchAll(/^reqid=(\d+) (\w+) (\S+) \[(\d+)\]$/gm)].map(m=>({id:Number(m[1]),method:m[2],path:new URL(m[3]).pathname,status:Number(m[4])}));assert.equal(rows.length,Number(total[3]),text);return rows
  }
  const attachMcp=async()=>{
   const transport=new StdioClientTransport({command:process.execPath,args:[server,'--browserUrl','http://127.0.0.1:'+lab.port,'--no-usage-statistics','--no-performance-crux','--no-javascript-evaluation','--no-file-navigations','--redact-network-headers'],env:{CI:'1',SystemRoot:process.env.SystemRoot??'',WINDIR:process.env.WINDIR??''},stderr:'pipe'})
   mcp=new Client({name:'traceglint-t07-workflow',version:'0.1.0'},{versionNegotiation:{mode:'legacy'}})
   const t=performance.now();await mcp.connect(transport);setupStats.push({name:'initialize',input:0,output:0,wallMs:performance.now()-t,calls:1})
   const text=await measureMCP('list_pages',{},setupStats);const expected=lab.origin+'/?role=target';const line=text.split('\n').find(s=>s.includes(expected));assert.ok(line);pageId=Number(/^\s*(\d+):/.exec(line)?.[1]);assert.ok(Number.isSafeInteger(pageId)&&pageId>0)
   await list(setupStats)
  }
  try{
   await lab.page.goto(lab.origin+'/?role=target');await lab.sibling.goto(lab.origin+'/?role=peer')
   assert.equal(await lab.page.locator('#stored').textContent(),old);await lab.page.locator('#new').fill(next)
   await lab.page.evaluate(isNoop=>{(window as any).noop=isNoop},mode==='no-operation')
   if(arm==='traceglint'){const a=timedCLI(setupStats,['attach','--port',String(lab.port)],0,'');session=a.session;await target(lab.page).then(info=>timedCLI(setupStats,['bind',info.targetId]))}
   if(arm==='devtools-mcp'&&mode!=='observation-missing')await attachMcp()
   // A pre-action old request uses the exact same method and path, but is not a save.
   assert.equal(await lab.page.evaluate(()=>(window as any).warm('old')),409)
   if(mode!=='observation-missing'){
    if(arm==='traceglint'){run=String(timedCLI(setupStats,['start','30']).run)}
    else{preIds=new Set((await list(setupStats)).map(r=>r.id));assert.ok(preIds.size>=1,'must actually distinguish the older 409')}
    included=true
   }
   assert.equal(await lab.sibling.evaluate(()=>(window as any).warm('peer')),500)
   await lab.page.getByRole('button').click();await lab.page.waitForFunction(()=>document.querySelector('output')?.textContent==='done');assert.equal(await lab.page.locator('output').getAttribute('data-clicked'),'yes')
   if(mode==='observation-missing'){
    if(arm==='traceglint')run=String(timedCLI(setupStats,['start','30']).run)
    else await attachMcp()
   }
   let rows:Row[]=[],oldExcluded=true
   if(arm==='traceglint'){
    timedCLI(setupStats,['stop',run]);let text='network.requests | where method == "PUT" | where path == '+JSON.stringify(route)+' | select method,path,status | take 4'
    const typed={source:'network.requests',steps:[{where:['method','==','PUT']},{where:['path','==',route]},{select:['method','path','status']},{take:4}]}
    const glint=timedCLI(measurements,['query',run,text]),plan=timedCLI(measurements,['plan',run,JSON.stringify(typed)]);assert.equal(glint.status,'ok');assert.equal(plan.status,'ok');assert.deepEqual(glint.rows,plan.rows);assert.equal(glint.matched,plan.matched)
    const program= {let:[{name:'save',query:typed}],return:{from:'save',columns:['method','path','status'],take:4}}
    for(const transport of (random()%2===0?['ipc','cli']:['cli','ipc']) as ('ipc'|'cli')[]){
     const t=performance.now(),reader=await openEvidenceReader({executable:bin,sha256:sha,session,runs:[Number(run)],programs:{Save:program} as any,transport});const sdkStart=performance.now()
     try{const fromSDK=await reader.runProgram(Number(run),'Save');assert.equal(fromSDK.status,'ok');assert.deepEqual((fromSDK.result as any).rows,glint.rows);measurements.push({name:'SDK '+transport+' actual named program',input:bytes({run:Number(run),program:'Save'}),output:bytes(fromSDK),wallMs:performance.now()-sdkStart,calls:1},{name:'SDK '+transport+' setup (hash/registration only)',input:bytes(program),output:0,wallMs:sdkStart-t,calls:1})}finally{reader.close()}
    }
    rows=glint.rows
   }else{
    const observed=await list(measurements)
    rows=observed.filter(x=>!preIds.has(x.id)&&x.method==='PUT'&&x.path===route).map(({method,path,status})=>({method,path,status}))
    oldExcluded=observed.some(x=>preIds.has(x.id)&&x.status===409)||mode==='observation-missing';assert.equal(oldExcluded,true)
   }
   // Reload only in the three scenarios where that independent postcondition is in scope.
   const beforeRootGets=rootGets;let visibleAfterReload:string|null=null
   if(mode!=='observation-missing'){await lab.page.reload();visibleAfterReload=await lab.page.locator('#stored').textContent();assert.equal(rootGets,beforeRootGets+1)}
   const visibleMatch=visibleAfterReload===null?null:visibleAfterReload===next
   const expectedRows=all.filter(x=>x.side==='target'),actualExpected=included?expectedRows.map(x=>({method:'PUT',path:route,status:x.status})):[];assert.deepEqual(rows,actualExpected)
   const expected:Verdict=mode==='persisted'?'pass':mode==='observation-missing'?'unknown':'fail';assert.equal(summary(rows,visibleMatch,included),expected)
   assert.equal(persisted,mode==='persisted'||mode==='observation-missing'?next:old);assert.equal(visibleAfterReload,mode==='observation-missing'?null:persisted)
   assert.equal(all.filter(x=>x.side==='old').length,1);assert.equal(all.filter(x=>x.side==='peer').length,1);assert.equal(expectedRows.length,mode==='no-operation'?0:1)
   reports.push({seed,mode,arm,route,chrome:lab.browser.version(),oldRequestExcluded:oldExcluded,actionObserved:included,networkRows:rows,clickAcknowledged:true,independentServer:{oldRequests:1,peerRequests:1,targetWrites:expectedRows.length,status:expectedRows[0]?.status??null,actuallyPersisted:persisted===next},postReloadObserved:visibleAfterReload!==null,visibleMatch,expected,verdict:summary(rows,visibleMatch,included),setupStats,measurements})
  }finally{try{if(mcp!==undefined)await mcp.close();if(session)cli(session,['detach']);assert.equal(await lab.page.locator('button').textContent(),'Save')}finally{await lab.close()}}
 }
}
const f='output/m9-save-comparison-'+Date.now()+'.json';writeFileSync(f,JSON.stringify({schema:'traceglint.t07-persistence-paired.v1',utc:new Date().toISOString(),sha256:sha,seed,officialDevToolsMCP:{version:packageJson.version,integrity,entrySHA256:createHash('sha256').update(readFileSync(server)).digest('hex')},limits:'No models. Each observer gets a fresh owned Chromium, equal Playwright actions and narrow same endpoint data. CLI argv/stdout bytes and SDK/MCP serialized API payload bytes differ; no tokens or product-wide performance claims. Browser launch/action/reload time excluded from query latency; setup separately reported. Independent backend never queried by the observer to infer a result.',reports},null,2)+'\n',{flag:'wx'})
console.log(f,JSON.stringify(reports.map(r=>({mode:r.mode,arm:r.arm,verdict:r.verdict,network:r.networkRows.length,postcondition:r.visibleMatch}))))
