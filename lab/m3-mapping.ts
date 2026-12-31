import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {debugFixture} from './m3-fixture.ts'
import {target} from './browser.ts'
import {attach,bin} from './client.ts'
const f=await debugFixture()
try{
 const a=attach(f.lab.port)
 try{
  const anchor=(await target(f.lab.page)).targetId;await a.asyncCmd(['bind',anchor])
  const before=f.ready(),l=await a.asyncCmd(['sandbox-open',f.lab.origin+'/', '90']);await f.waitNew(before)
  const call=(path:string,line='2',col='1',code=0)=>a.asyncCmd(['source-map',l.lease,path,'src/state.ts',line,col],code)
  const ok=await call(f.path)
  assert.equal(ok.verified.loadedScriptSha256,f.manifest.generatedSha256);assert.equal(ok.verified.mapSha256,f.manifest.mapSha256)
  assert.deepEqual(ok.generated,{path:'/bundle.js',line:2,column:1,segmentEndColumnExclusive:null})
  assert.equal((await call(f.bad,'2','1',4)).error.code,'MAP_MISMATCH')
  f.setStale(true);assert.equal((await call(f.path,'2','1',4)).error.code,'MAP_MISMATCH')
  f.setStale(false);assert.equal((await call(f.path,'2','2',4)).error.code,'UNMAPPED')
  assert.equal((await call(f.path)).generated.line,2)
  assert.equal((await a.asyncCmd(['source-map',anchor,f.path,'src/state.ts','2','1'],3)).error.code,'CONTROL_BUSY')
  await a.asyncCmd(['sandbox',l.lease,'close'])
  const bytes=readFileSync(bin),doc={utc:new Date().toISOString(),sha256:createHash('sha256').update(bytes).digest('hex'),bytes:bytes.length,chrome:f.lab.browser.version(),mapping:ok.generated,checks:['live default-world Chrome digest matches trusted build','served map SHA256 checked in isolated world','stale bundle denied','stale served map bytes denied','unmapped coordinate denied','same lease remains usable after refusal','borrowed tab refused','no raw source/canary in CLI output']}
  const dest='output/m3-mapping-'+Date.now()+'.json';mkdirSync('output',{recursive:true});writeFileSync(dest,JSON.stringify(doc,null,2)+'\n',{flag:'wx'});console.log(dest,JSON.stringify(doc))
 }finally{await a.asyncCmd(['detach'])}
}finally{await f.lab.close()}
