import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {createConnection,type AddressInfo} from 'node:net'
import {once} from 'node:events'
import {createRequire} from 'node:module'
import {copyFileSync,existsSync,mkdtempSync,readFileSync,realpathSync,readdirSync,unlinkSync,rmdirSync,writeFileSync} from 'node:fs'
import {join,resolve,dirname} from 'node:path'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'
import {setTimeout as delay} from 'node:timers/promises'
import {chromium,type Browser} from 'playwright-core'
import {bin} from './client.ts'
import {target} from './browser.ts'
import {launchTestPage,EvidenceError,type LaunchTestPageOptions} from '../sdk/evidence.mjs'
import {createHash} from 'node:crypto'
const hash=createHash('sha256').update(readFileSync(bin)).digest('hex'),out=realpathSync.native('output'),dir=mkdtempSync(join(out,'m43-sdk-launch ')),exe=join(dir,process.platform==='win32'?'traceglint.exe':'traceglint');copyFileSync(bin,exe)
const tmp=realpathSync.native(tmpdir()),profiles=()=>readdirSync(tmp).filter(x=>/^traceglint-profile-[a-f0-9]{32}$/.test(x)).sort(),baseline=profiles()
const reports:any[]=[],browsers=new Set<Browser>(),owners=new Set<Awaited<ReturnType<typeof launchTestPage>>>()
let stored=0,attempts=0,loads=0,status=409,decoys=0
const server=createServer((q,r)=>{
 r.setHeader('Cache-Control','no-store')
 if(q.url==='/save'&&q.method==='POST'){attempts++;if(status===204)stored++;r.writeHead(status).end();return}
 if(q.url==='/decoy'){decoys++;r.writeHead(503).end();return}
 loads++;r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><button>Save</button><output>'+stored+'</output><script>document.querySelector("button").onclick=async()=>{const r=await fetch("/save",{method:"POST"});await r.text();if(r.status===409)console.warn("independent conflict");document.querySelector("output").textContent=r.status===204?"Saved":"Rejected"}</script>')
})
server.listen(0,'127.0.0.1');await once(server,'listening');const origin='http://127.0.0.1:'+(server.address() as AddressInfo).port
const other=createServer((q,r)=>r.writeHead(200,{'Content-Type':'text/html'}).end('different test origin'));other.listen(0,'127.0.0.1');await once(other,'listening');const otherOrigin='http://127.0.0.1:'+(other.address() as AddressInfo).port
// Actual redirect controller on another explicit local test server; no external request.
const redirect=createServer((q,r)=>r.writeHead(302,{Location:otherOrigin+'/'}).end());redirect.listen(0,'127.0.0.1');await once(redirect,'listening')
const redirectUrl='http://127.0.0.1:'+(redirect.address() as AddressInfo).port+'/'
const options={executable:exe,sha256:hash,url:origin+'/',sources:'both' as const,maxSeconds:10,ttlSeconds:45,allowAdHocProgram:true}
const errorCode=(code:string)=>(e:any)=>e instanceof EvidenceError&&e.code===code
const unavailable=(endpoint:string)=>new Promise<boolean>(resolve=>{const s=createConnection({host:'127.0.0.1',port:Number(new URL(endpoint).port)},()=>{s.destroy();resolve(false)});s.setTimeout(1500,()=>{s.destroy();resolve(true)});s.once('error',()=>resolve(true))})
async function gone(endpoint:string){for(let i=0;i<100&&!await unavailable(endpoint);i++)await delay(50);assert.equal(await unavailable(endpoint),true);assert.deepEqual(profiles(),baseline)}
async function pageFor(o:Awaited<ReturnType<typeof launchTestPage>>){
 const b=await chromium.connectOverCDP(o.page.browserEndpoint);browsers.add(b)
 const ctx=b.contexts()[0],page=ctx.pages().find(p=>new URL(p.url()).origin===o.page.origin)!;assert.ok(page);assert.equal((await target(page)).targetId,o.page.targetId)
 return {b,ctx,page}
}
async function closeOwner(o:Awaited<ReturnType<typeof launchTestPage>>,b?:Browser){
 const result=await o.close();assert.equal(result.status,'ok');assert.equal(result.browserClosed,true);assert.equal(result.captureCleanupConfirmed,true);assert.deepEqual(await o.close(),result)
 if(b){await b.close().catch(()=>{});browsers.delete(b)}
 owners.delete(o);await gone(o.page.browserEndpoint);return result
}
const req=createRequire(resolve('output/m6-official-mcp-oracle/package.json')),{Client}=req('@modelcontextprotocol/client'),{StdioClientTransport}=req('@modelcontextprotocol/client/stdio')
let pendingMcp:any
try{
 let getter=0
 const bad=[{...options,url:'http://example.invalid:1234/'},{...options,url:origin.replace('http:','https:')},{...options,maxSeconds:45},{...options,mode:'unsupported'},{...options,get url(){getter++;return origin}}]
 for(const v of bad)await assert.rejects(launchTestPage(v as LaunchTestPageOptions),errorCode('INVALID_CONFIG'))
 assert.equal(getter,0)
 await assert.rejects(launchTestPage({...options,sha256:'0'.repeat(64)}),errorCode('BINARY_MISMATCH'))
 await assert.rejects(launchTestPage({...options,url:redirectUrl}),errorCode('LAUNCH_NAVIGATION'))
 assert.deepEqual(profiles(),baseline)
 // Operator never receives a bearer for default SDK mode. Independent driver
 // uses only the explicit disposable page endpoint and verifies its target.
 const a=await launchTestPage(options);owners.add(a)
 assert.equal(a.mode,'sdk');assert.ok(!Object.hasOwn(a,'takeMcpConfiguration')&&!JSON.stringify(a).includes('session'))
 const {b:ab,ctx,page}=await pageFor(a),sibling=await ctx.newPage();await sibling.goto(origin)
 await assert.rejects(a.investigation.arm(11),errorCode('INVALID_INPUT'))
 assert.equal((await a.investigation.arm()).state,'armed')
 assert.equal(await sibling.evaluate(async()=>{const r=await fetch('/decoy');return r.status}),503)
 await page.getByRole('button',{name:'Save'}).click();await page.getByText('Rejected',{exact:true}).waitFor()
 assert.equal((await a.investigation.stop()).state,'done')
 const s=await a.investigation.summary();assert.equal(s.counts.requests,1);assert.equal(s.counts.httpErrors,1)
 const g=await a.investigation.runGlint('let n = requests | where status == 409 | count\nlet c = console | where level == "warning" | count\nassert once: n.count == 1\nassert warning: c.count == 1\nreturn {requests:n.count,warnings:c.count}')
 assert.equal(g.verdict,'pass');assert.deepEqual(g.result,{requests:1,warnings:1});assert.equal(attempts,1);assert.equal(stored,0);assert.equal(decoys,1)
 await page.reload();assert.equal(await page.locator('output').innerText(),'0')
 const closed=await closeOwner(a,ab);await assert.rejects(a.investigation.status(),errorCode('CLOSED'))
 reports.push({mode:'sdk',independent:{attempts,stored,decoys},summary:s,result:g,closed})
 // Explicit MCP mode, manifest has no session. Only trusted MCP transport
 // sees the private env. It is never part of evidence/output.
 status=204
 const c=await launchTestPage({...options,mode:'mcp'});owners.add(c);assert.ok(!Object.hasOwn(c,'investigation')&&!JSON.stringify(c).includes('session'))
 const grant=c.takeMcpConfiguration(),manifest=grant.args[2],manifestDir=dirname(manifest)
 assert.throws(()=>c.takeMcpConfiguration(),errorCode('INVESTIGATION_USED'))
 const raw=readFileSync(manifest,'utf8'),v=JSON.parse(raw)
 assert.ok(!raw.includes(grant.env.TRACEGLINT_SESSION)&&!raw.includes('session'))
 assert.equal(v.targetId,c.page.targetId);assert.equal(v.origin,c.page.origin);assert.equal(v.sha256,hash)
 const {b:cb,page:cp}=await pageFor(c)
 const client=new Client({name:'sdk-launch-test',version:'0.1'});pendingMcp=client
 await client.connect(new StdioClientTransport({command:grant.command,args:[...grant.args],env:{...grant.env},stderr:'pipe'}))
 const names=(await client.listTools()).tools.map((t:any)=>t.name);assert.equal(names.length,6)
 const call=async(name:string,args:Record<string,unknown>={})=>{const actual='traceglint_'+name;assert.ok(names.includes(actual));const x=await client.callTool({name:actual,arguments:args});assert.ok(!x.isError,'native MCP call failed '+actual+' '+JSON.stringify(x.content).slice(0,300));const result=x.structuredContent;assert.ok(result&&!JSON.stringify(result).includes(grant.env.TRACEGLINT_SESSION));return result}
 assert.equal((await call('begin_investigation',{seconds:10})).state,'armed')
 await cp.getByRole('button',{name:'Save'}).click();await cp.getByText('Saved',{exact:true}).waitFor()
 assert.equal((await call('finish_investigation',{mode:'stop'})).state,'done')
 const sum=await call('investigation_summary');assert.equal(sum.counts.requests,1);assert.equal(sum.counts.httpErrors,0);assert.equal(attempts,2);assert.equal(stored,1)
 await cp.reload();assert.equal(await cp.locator('output').innerText(),'1')
 await client.close();pendingMcp=null
 const end=await closeOwner(c,cb);assert.equal(end.manifestRemoved,true);assert.equal(existsSync(manifest),false);assert.equal(existsSync(manifestDir),false)
 assert.throws(()=>c.takeMcpConfiguration(),errorCode('CLOSED'));reports.push({mode:'mcp',names,independent:{attempts,stored},summary:sum,closed:end})
 // Active own capture cancellation; no need to detach another session.
 const x=await launchTestPage({...options,sources:'network',allowAdHocProgram:false});owners.add(x);assert.equal((await x.investigation.arm()).state,'armed')
 const cancelled=await closeOwner(x);assert.equal(cancelled.reason,'detached')
 // Let native TTL expire, no explicit action or MCP client. Temporary grant
 // must disappear even if owner.close() was not called before TTL.
 const t=await launchTestPage({...options,mode:'mcp',ttlSeconds:3,maxSeconds:1});owners.add(t);const tg=t.takeMcpConfiguration(),mp=tg.args[2],md=dirname(mp)
 const start=performance.now();for(let i=0;i<160&&(existsSync(mp)||!await unavailable(t.page.browserEndpoint));i++)await delay(50)
 assert.equal(existsSync(mp),false);assert.equal(existsSync(md),false)
 const expired=await closeOwner(t);assert.equal(expired.reason,'ttl');assert.equal(expired.manifestRemoved,true);reports.push({mode:'ttl',elapsedMs:performance.now()-start,expired})
 assert.deepEqual(profiles(),baseline)
 const result=join(out,'m43-sdk-launch-'+Date.now()+'.json');writeFileSync(result,JSON.stringify({utc:new Date().toISOString(),nativeHash:hash,reports,negatives:['unsafe URL/ttl/mode/getter rejected before launch','SHA mismatch','actual cross-origin redirect refused','one-use MCP config','closed SDK denied','own active capture cleanup'],scope:'actual disposable local HTTP app, independent browser driver, no raw/new projection grants'},null,2)+'\n',{flag:'wx'})
 console.log(result,JSON.stringify({reports:reports.map(x=>x.mode),attempts,stored,decoys,ownedProfilesRemaining:0}))
}finally{
 await pendingMcp?.close().catch(()=>{})
 for(const o of owners)await o.close().catch(()=>{})
 for(const b of browsers)await b.close().catch(()=>{})
 for(const s of [server,other,redirect]){s.closeAllConnections();await new Promise<void>(r=>s.close(()=>r()))}
 if(existsSync(exe)){assert.equal(dirname(realpathSync.native(exe)),dir);unlinkSync(exe)}
 assert.equal(readdirSync(dir).length,0);rmdirSync(dir)
}
