// Build a previously unseen, genuine two-module TS application with stock Preact.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync,existsSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {createHash} from 'node:crypto'
import {spawnSync} from 'node:child_process'
import {createRequire,SourceMap} from 'node:module'
import {setTimeout as delay} from 'node:timers/promises'
import {fixture,target} from './browser.ts'
import {attach,bin} from './client.ts'
import {oracle} from './m3-oracle.ts'
const require=createRequire(import.meta.url),dir=resolve(mkdtempSync('output/m5-compiled-')),sha=(x:Buffer|string)=>createHash('sha256').update(x).digest('hex')
const src=join(dir,'src'),dist=join(dir,'dist');mkdirSync(src);mkdirSync(dist)
const code=['export function advance(previous: number, increment: number): number {','  const next = previous + increment;','  if (next > 20) { return 0; }','  return next;','}'].join('\n')
writeFileSync(join(src,'engine.ts'),code);writeFileSync(join(src,'app.ts'),['import { advance } from "./engine.js";','let count: number = 12;','export function act(){ count = advance(count, 3); return count; }'].join('\n'))
const ts=require.resolve('typescript/bin/tsc'),build=spawnSync(process.execPath,[ts,'--target','ES2022','--module','ESNext','--sourceMap','--skipLibCheck','--rootDir',src,'--outDir',dist,join(src,'engine.ts'),join(src,'app.ts')],{encoding:'utf8',windowsHide:true});assert.equal(build.status,0,build.stdout+build.stderr)
const lib=readFileSync('output/m5-fixture-deps/node_modules/preact/dist/preact.mjs'),pkg=JSON.parse(readFileSync('output/m5-fixture-deps/node_modules/preact/package.json','utf8'))
const js=readFileSync(join(dist,'engine.js'),'utf8'),map=readFileSync(join(dist,'engine.js.map'),'utf8'),parsed=JSON.parse(map),lookup=new SourceMap(parsed),key=parsed.sources[0];assert.equal(key,'../src/engine.ts')
const line=3,col=3;const positions=[];for(const [i,s]of js.split('\n').entries())for(let c=0;c<s.length;c++){const e=lookup.findEntry(i,c) as {generatedLine?:number;generatedColumn?:number;originalLine?:number;originalColumn?:number};if(e.generatedLine===i&&e.generatedColumn===c&&e.originalLine===line-1&&e.originalColumn===col-1)positions.push({line:i+1,column:c+1})};assert.equal(positions.length,1,JSON.stringify(positions))
const manifest=join(dir,'manifest.json');writeFileSync(manifest,JSON.stringify({generated:'/dist/engine.js',map:'/dist/engine.js.map',generatedSha256:sha(js),mapSha256:sha(map)}))
let ready=0
const lab=await fixture((q,r)=>{const u=q.url??'/';r.setHeader('Cache-Control','no-store')
 if(u==='/ready'){ready++;r.writeHead(204).end();return}
 if(u==='/preact.mjs'){r.writeHead(200,{'Content-Type':'text/javascript'}).end(lib);return}
 if(/^\/dist\/(?:app|engine)\.js(?:\.map)?$/.test(u)){const file=join(dir,u.slice(1));assert.ok(existsSync(file));r.writeHead(200,{'Content-Type':u.endsWith('.map')?'application/json':'text/javascript'}).end(readFileSync(file));return}
 if(u==='/boot.js'){r.writeHead(200,{'Content-Type':'text/javascript'}).end('import {h,render} from "/preact.mjs";import {act} from "/dist/app.js";let v=12;const redraw=()=>render(h("button",{id:"increment",onClick:()=>{v=act();redraw()}},String(v)),document.querySelector("main"));redraw();void fetch("/ready");');return}
 if(u==='/'){r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><main></main><script type="module" src="/boot.js"></script>');return}r.writeHead(404).end()
})
try{const a=attach(lab.port),browser=await lab.browser.newBrowserCDPSession()
 try{const id=(await target(lab.page)).targetId;await a.asyncCmd(['bind',id]);const old=ready,l=await a.asyncCmd(['sandbox-open',lab.origin+'/','60']);for(let i=0;i<70&&old===ready;i++)await delay(30);assert.ok(ready>old)
  const s=await oracle(browser,l.target);const got=await a.asyncCmd(['source-map',l.lease,manifest,key,''+line,''+col],[0,2,3,4,5]);let observation=null
  try{if(got.status==='ok'){
   assert.equal(got.generated.line,positions[0].line);assert.equal(got.generated.column,positions[0].column)
   const arm=await a.asyncCmd(['debug-arm',l.lease,manifest,key,''+line,''+col,'next','8']);assert.equal(arm.phase,'armed')
   await s.run('document.querySelector("#increment").click()');assert.equal(await s.run('document.querySelector("#increment").textContent'),'15')
   let status=await a.asyncCmd(['sandbox',l.lease,'debug-status']);for(let i=0;i<20&&status.phase==='armed';i++){await delay(20);status=await a.asyncCmd(['sandbox',l.lease,'debug-status'])};assert.deepEqual(status.sample,{kind:'number',value:15});assert.equal(status.resumed,true)
   observation={value:status.sample.value,updatedButton:15,borrowedOriginal:Number(await lab.page.locator('button').textContent())};assert.equal(observation.borrowedOriginal,12)
  }}finally{await s.close();await a.asyncCmd(['sandbox',l.lease,'close'])}
  const f='output/m5-compiler-'+Date.now()+'.json';writeFileSync(f,JSON.stringify({utc:new Date().toISOString(),sha256:sha(readFileSync(bin)),ts:require('typescript/package.json').version,preact:pkg.version,preactModuleSHA256:sha(lib),inputFile:'../src/engine.ts',compilerMapSHA256:sha(map),generatedSHA256:sha(js),expected:positions[0],actual:got.generated??got.error,observation},null,2)+'\n',{flag:'wx'});console.log(f,got.generated??got.error,observation);assert.ok(observation,'real TS map did not work')
 }finally{await browser.detach();await a.asyncCmd(['detach'])}
}finally{await lab.close()}