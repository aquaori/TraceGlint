// M1 release acceptance, all verifications against an owned synthetic loopback fixture.
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { once } from 'node:events'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { createHash, randomBytes } from 'node:crypto'
import { attach, bin } from './client.ts'
import { fixture,target } from './browser.ts'

const n=randomBytes(4).toString('hex')
const readPath='/conditional-'+n, etag='"'+n+'"'
const truth:number[]=[]
const remote=createServer((_req,res)=>res.writeHead(200,{'Access-Control-Allow-Origin':'*','Cache-Control':'no-store'}).end('cross-origin'))
remote.listen(0,'127.0.0.1')
await once(remote,'listening')
const remoteOrigin='http://127.0.0.1:'+(remote.address() as AddressInfo).port
const lab=await fixture((req,res)=>{
  const path=req.url?.split('?')[0]
  if(path==='/')return res.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><main>Test</main>')
  if(path==='/child')return res.writeHead(200,{'Content-Type':'text/html'}).end('<main id="ready"></main><script>console.error("FAKE_SECRET");fetch("/child-only").then(r=>r.text()).then(text=>document.querySelector("main").textContent=text)</script>')
  if(path===readPath){
    const code=req.headers['if-none-match']===etag?304:200
    truth.push(code);return res.writeHead(code,{'Cache-Control':'no-cache',ETag:etag}).end(code===200?'persisted-value':undefined)
  }
  if(path==='/to-other')return res.writeHead(302,{Location:remoteOrigin+'/destination'}).end()
  if(path==='/stream'){
    res.writeHead(200,{'Content-Type':'text/plain','Cache-Control':'no-store'});res.write('headers-received')
    const t=setTimeout(()=>res.end('-finished'),3000);res.on('close',()=>clearTimeout(t));return
  }
  res.writeHead(200,{'Cache-Control':'no-store'}).end('ok')
})
const {page,port}=lab
const checks:Record<string,unknown>={}
const rss=(pid:number)=>{
  if(process.platform!=='win32')return null
  assert.ok(Number.isInteger(pid) && pid>0)
  const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command','(Get-Process -Id '+pid+').WorkingSet64'],{encoding:'utf8',windowsHide:true,timeout:5000})
  assert.equal(r.status,0);const bytes=Number(r.stdout.trim());assert.ok(bytes>0);return bytes
}
try{
  const tid=(await target(page)).targetId
  const a=attach(port)
  try{
    a.cmd(['bind',tid])
    const run=()=>String(a.cmd(['start']).run)
    const q=(r:string,src:string)=>a.cmd(['query',r,src])
    await page.evaluate(()=>console.error('FAKE_SECRET_A'))
    const r=run(), resume=await a.deferredStatus()
    await page.evaluate(()=>{console.error('FAKE_SECRET_A');console.error('FAKE_SECRET_B');console.error('FAKE_SECRET_A');console.error({a:'FAKE_SECRET_A'});console.warn('FAKE_SECRET_A')})
    await delay(350)
    assert.equal(q(r,'console.events | count').rows[0].count,5)
    assert.equal((await resume()).status,'ok')
    a.cmd(['stop',r])
    await page.evaluate(()=>console.error('FAKE_SECRET_A'))
    const grouped=q(r,'console.events').rows
    assert.equal(grouped.length,5)
    assert.deepEqual(grouped.map((x:any)=>x.repeatGroup),[1,2,1,null,3])
    assert.deepEqual(a.cmd(['query',r,'console.events | where repeatGroup == 1 | select seq'],5).rows.map((x:any)=>x.seq),[1,3])
    checks.intervalAndIPC={groups:grouped.map((x:any)=>x.repeatGroup),firstLast:[1,3],delayedPeerMs:350}
    const c=run()
    const fetchText=(p:string)=>page.evaluate(async path=>(await fetch(path)).text(),p)
    assert.equal(await fetchText(readPath),'persisted-value')
    assert.equal(await fetchText(readPath),'persisted-value')
    a.cmd(['stop',c]);assert.deepEqual(truth,[200,304])
    const raw=q(c,'network.requests | select path,status,wireStatus').rows
    assert.deepEqual(raw.map((x:any)=>[x.status,x.wireStatus]),[[200,200],[200,304]])
    checks.cache={originTruth:truth,effectiveAndWire:raw.map((x:any)=>[x.status,x.wireStatus])}
    const ab=run()
    const failed=page.waitForEvent('requestfailed',r=>r.url().endsWith('/stream'))
    const codes=await page.evaluate(async()=>{
      const ctrl=new AbortController(), resp=await fetch('/stream',{signal:ctrl.signal})
      const reader=resp.body!.getReader()
      const first=await reader.read()
      ctrl.abort();let rejected=false;try{await reader.read()}catch{rejected=true}
      return [resp.status,!first.done,rejected]
    })
    await failed;assert.deepEqual(codes,[200,true,true]);a.cmd(['stop',ab])
    assert.deepEqual(q(ab,'network.requests | select status,outcome').rows,[{status:200,outcome:'cancelled'}])
    checks.cancelAfterHeaders=codes
    for(const allow of [false,true]){
      const rr=allow ? String(a.cmd(['start','60','--include-origin',remoteOrigin]).run):run()
      assert.equal(await fetchText('/to-other'),'cross-origin')
      a.cmd(['stop',rr]);const rows=q(rr,'network.requests').rows
      assert.deepEqual(rows.map((x:any)=>x.path),allow?['/to-other','/destination']:['/to-other'])
      assert.ok(rows.every((x:any)=>x.wireStatus===null))
      checks[allow?'allowedRedirect':'excludedRedirect']=rows.map((x:any)=>[x.path,x.status,x.hop])
    }
    const fr=run()
    await page.evaluate(()=>new Promise<void>(resolve=>{const f=document.createElement('iframe');f.onload=()=>resolve();f.src='/child';document.body.append(f)}))
    await page.frameLocator('iframe').getByText('ok',{exact:true}).waitFor()
    await page.evaluate(()=>console.warn('main-frame'))
    const result=a.cmd(['stop',fr])
    assert.equal(q(fr,'console.events').matched,1)
    assert.ok(q(fr,'network.requests').rows.every((x:any)=>x.path!=='/child-only'))
    assert.ok(result.coverage.excluded>0);checks.subframeExcluded=result.coverage.excluded
  }finally{a.cmd(['detach'])}
  const oldRun=process.env.TRACEGLINT_RUN_BYTES,oldView=process.env.TRACEGLINT_VIEW_BYTES
  process.env.TRACEGLINT_RUN_BYTES='65536';process.env.TRACEGLINT_VIEW_BYTES='8192'
  let limited:ReturnType<typeof attach>
  try{limited=attach(port)}finally{
    if(oldRun===undefined)delete process.env.TRACEGLINT_RUN_BYTES;else process.env.TRACEGLINT_RUN_BYTES=oldRun
    if(oldView===undefined)delete process.env.TRACEGLINT_VIEW_BYTES;else process.env.TRACEGLINT_VIEW_BYTES=oldView
  }
  try{
    limited.cmd(['bind',tid]);const mem:number[]=[],rounds=Number(process.env.TRACEGLINT_SOAK_ROUNDS??12)
    assert.ok(Number.isInteger(rounds)&&rounds>=2&&rounds<=150)
    const begin=performance.now()
    for(let i=0;i<rounds;i++){
      const r=String(limited.cmd(['start','120']).run)
      await page.evaluate(()=>{for(let k=0;k<500;k++)console.log({key:k,canary:'FAKE_SECRET'})})
      const stop=limited.cmd(['stop',r],5),c=stop.coverage
      assert.ok(c.chargedBytes<=65536 && c.byteDrops>0)
      assert.equal(c.console+c.sourceDrops.console,500);assert.equal(c.dropped,c.byteDrops);assert.equal(c.gaps,0)
      assert.equal(limited.cmd(['query',r,'console.events | expect level == "log"'],2).error.code,'VIEW_BUDGET')
      assert.equal(limited.cmd(['query',r,'console.events | count'],5).rows[0].count,c.console)
      const st=limited.cmd(['status']);assert.ok(st.runs.length<=4 && st.viewChargedBytes<=8192)
      if(i===0||i===rounds-1||i%4===0){const n=rss(limited.pid);if(n)mem.push(n)}
      if(i===0)checks.budget={charged:c.chargedBytes,limit:c.byteLimit,retained:c.console,byteDropped:c.byteDrops}
    }
    checks.soak={rounds,elapsedMs:Math.round(performance.now()-begin),workingSetSamples:mem}
  }finally{limited.cmd(['detach'])}
  const report={utc:new Date().toISOString(),chrome:lab.browser.version(),binarySHA256:createHash('sha256').update(readFileSync(bin)).digest('hex'),checks}
  mkdirSync('output',{recursive:true})
  const path='output/m1-stability-'+Date.now()+'.json'
  writeFileSync(path,JSON.stringify(report,null,2)+'\n',{flag:'wx'})
  console.log(path,JSON.stringify(report))
} finally{
  try{await lab.close()}finally{remote.close();remote.closeAllConnections()}
}
