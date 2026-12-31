// Independent official TS client + independently observed HTTP failure in a disposable browser.
import assert from 'node:assert/strict'
import {bin,attach} from './client.ts'
import {fixture,target} from './browser.ts'
import {createRequire} from 'node:module'
import {mkdtempSync,readFileSync,writeFileSync,unlinkSync,rmdirSync,realpathSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {createHash} from 'node:crypto'
import {spawnSync} from 'node:child_process'
const prefix=resolve(process.env.TRACEGLINT_MCP_PREFIX??'output/m6-official-mcp-oracle'),req=createRequire(join(prefix,'package.json'))
const {Client}=req('@modelcontextprotocol/client'),{StdioClientTransport}=req('@modelcontextprotocol/client/stdio')
const server=join(prefix,'node_modules','traceglint-evidence-mcp','server.mjs'),dir=mkdtempSync(join(realpathSync.native('output'),'m6-mcp-case-'))
const a=join(dir,'sensitive-marker-a.json'),b=join(dir,'b.json');let h=0
const lab=await fixture((q,res)=>{if(q.url==='/status'){h++;res.writeHead(503).end('LOCAL_PRIVATE_FIXTURE')}else res.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><output>idle</output>')})
let before:any,after:any
try{const x=attach(lab.port);try{x.call(['bind',(await target(lab.page)).targetId]);const first=x.call(['start','60']).result.run
 assert.equal(await lab.page.evaluate(async()=>{const r=await fetch('/status');await r.arrayBuffer();return r.status}),503);assert.equal(h,1)
 for(let i=0;i<30;i++){const state=x.call(['status']).result.runs.find((r:any)=>r.run===first)?.coverage;if(state?.requests===1&&state?.pending===0)break;await new Promise(r=>setTimeout(r,40))}
 x.call(['stop',String(first)]);before=x.call(['export',String(first)]).result
 const second=x.call(['start','60']).result.run;x.call(['cancel',String(second)],5);after=x.call(['export',String(second)],5).result
 }finally{x.call(['detach'])}}finally{await lab.close()}
assert.equal(before.counts.httpErrors,1);assert.equal(after.status,'partial')
const saved=JSON.stringify({...before,extra:'LOCAL_PRIVATE_FIXTURE',scope:{...before.scope,debug:'LOCAL_PRIVATE_FIXTURE'}})
writeFileSync(a,saved,{flag:'wx'});writeFileSync(b,JSON.stringify(after),{flag:'wx'})
const checks:any[]=[]
try{
 for(const [expected,mode]of [['2025-11-25','legacy'],['2026-07-28',{pin:'2026-07-28'}]] as const){
  writeFileSync(a,saved);const client=new Client({name:'traceglint-independent-oracle',version:'0.1.0'},{versionNegotiation:{mode}}),transport=new StdioClientTransport({command:process.execPath,args:[server,a,b],env:{},stderr:'pipe'})
  try{await client.connect(transport);assert.equal(client.getNegotiatedProtocolVersion(),expected)
   const listed=await client.listTools();assert.deepEqual(listed.tools.map((t:any)=>t.name),['traceglint_read_summary']);assert.deepEqual(listed.tools[0].inputSchema.properties.ref.enum,['r1','r2']);assert.ok(!JSON.stringify(listed).includes('sensitive-marker'))
   writeFileSync(a,'invalid replacement not observed');const one=await client.callTool({name:'traceglint_read_summary',arguments:{ref:'r1'}})
   assert.ok(!one.isError);assert.equal(one.structuredContent.counts.httpErrors,1);assert.equal(one.structuredContent.businessVerdict,'unknown');assert.ok(!JSON.stringify(one).includes('LOCAL_PRIVATE_FIXTURE'))
   const partial=await client.callTool({name:'traceglint_read_summary',arguments:{ref:'r2'}});assert.equal(partial.structuredContent.status,'partial')
   const rejected=async(name:string,args:object)=>{try{const o=await client.callTool({name,arguments:args});return o.isError===true}catch{return true}}
   assert.equal(await rejected('traceglint_read_summary',{ref:'r3'}),true);assert.equal(await rejected('traceglint_read_summary',{ref:'r1',path:b}),true);assert.equal(await rejected('other_tool',{}),true)
   checks.push({version:expected,tools:1,refs:2,serverHitCount:h,httpErrors:1,cancelled:'partial',businessVerdict:'unknown',immutableAfterLoad:true,deniedScope:true,noRawStrings:true})
  }finally{await client.close()}
 }
 writeFileSync(a,saved)
 const run=(args:string[],input:string)=>spawnSync(process.execPath,[server,...args],{input,encoding:'utf8',timeout:6000,windowsHide:true})
 for(const args of [[],[a,a],['relative.json']]){const out=run(args,'');assert.equal(out.status,2);assert.ok(!out.stderr.includes('sensitive-marker'))}
 const over=run([a], 'x'.repeat(8200));assert.equal(over.status,4);assert.equal(over.stdout,'')
 const f='output/m6-mcp-'+Date.now()+'.json';writeFileSync(f,JSON.stringify({utc:new Date().toISOString(),sha256:createHash('sha256').update(readFileSync(bin)).digest('hex'),officialClient:'@modelcontextprotocol/client@2.6.0',afterBrowserAndDaemonExit:true,transport:'local stdio',startupDenied:3,oversizedPipeDenied:true,checks},null,2)+'\n',{flag:'wx'});console.log(f,JSON.stringify(checks))
}finally{unlinkSync(a);unlinkSync(b);rmdirSync(dir)}
