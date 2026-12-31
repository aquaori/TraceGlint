import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {fixture,target} from './browser.ts'
import {attach,bin} from './client.ts'
const statuses:number[]=[]
const lab=await fixture((q,r)=>{if(q.url==='/error-chain.js'){r.writeHead(200,{'Content-Type':'text/javascript'}).end('function alpha(){bravo()}function bravo(){charlie()}function charlie(){delta()}function delta(){echo()}function echo(){throw Error("PRIVATE_MARKER_X")}document.querySelector("button").onclick=alpha;');return}
if(q.url==='/closed'){r.destroy();return}if(q.url==='/server-error'){statuses.push(503);r.writeHead(503).end('fixture unavailable');return}r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><button>demo</button><script src="/error-chain.js"></script>')})
try{const a=attach(lab.port),p=lab.page;try{await a.asyncCmd(['bind',(await target(p)).targetId]);const id=String((await a.asyncCmd(['start','40'])).run);const exception=p.waitForEvent('pageerror');await p.locator('button').click();const independent=await exception;assert.ok(independent.stack?.includes('echo')&&independent.stack?.includes('bravo'))
 const truth=await p.evaluate(async()=>{const response=await fetch('/server-error');const status=response.status;await response.text();const unavailable=await fetch('/closed').then(()=>false,()=>true);return{status,unavailable}});assert.deepEqual(truth,{status:503,unavailable:true});assert.deepEqual(statuses,[503])
 const end=await a.asyncCmd(['stop',id],[0,5]);const stack=(await a.asyncCmd(['query',id,'console.events | where level == "exception" | select stack,stackIncomplete'],[0,5])).rows
 assert.equal(stack.length,1);assert.deepEqual(stack[0].stack.map((f:any)=>f.function),['echo','delta','charlie','bravo']);assert.equal(stack[0].stackIncomplete,true);assert.ok(stack[0].stack.every((x:any)=>x.path==='/error-chain.js'&&x.line===1));assert.ok(!JSON.stringify(stack).includes('PRIVATE_MARKER_X'))
 const network=(await a.asyncCmd(['query',id,'network.requests | select path,outcome,status,failureKind'],[0,5])).rows;assert.ok(network.some((r:any)=>r.path==='/server-error'&&r.outcome==='finished'&&r.status===503),JSON.stringify({network,end}));assert.ok(network.some((r:any)=>r.path==='/closed'&&r.outcome==='failed'&&r.failureKind==='connection-interrupted'),JSON.stringify(network))
 const f='output/m5-errors-'+Date.now()+'.json';writeFileSync(f,JSON.stringify({utc:new Date().toISOString(),sha256:createHash('sha256').update(readFileSync(bin)).digest('hex'),chrome:lab.browser.version(),status:end.status,stack:stack[0],network},null,2)+'\n',{flag:'wx'});console.log(f,truth)
 }finally{await a.asyncCmd(['detach'])}}finally{await lab.close()}