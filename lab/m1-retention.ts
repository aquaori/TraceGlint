// Matched renderer retention experiment on new pages. The lab owner explicitly
// clears only its disposable page's console, never as part of Traceglint APIs.
import assert from 'node:assert/strict'
import { fixture,target } from './browser.ts'
import { attach,bin } from './client.ts'
import { readFileSync,writeFileSync,mkdirSync } from 'node:fs'
import {createHash} from 'node:crypto'
const lab=await fixture((_q,r)=>r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,">test'))
const results:Record<string,unknown>[]=[]
try{
  for(const mode of ['control','capture','capture','control']){
    const ctx=await lab.browser.newContext()
    try{
      const p=await ctx.newPage();await p.goto(lab.origin)
      const probe=await ctx.newCDPSession(p)
      const a=mode==='capture'?attach(lab.port):null
      try{
        if(a)a.cmd(['bind',(await target(p)).targetId])
        await probe.send('Runtime.enable')
        const gc=async()=>{
          await probe.send('HeapProfiler.collectGarbage')
          await probe.send('HeapProfiler.collectGarbage')
        }
        await gc()
        const before=await probe.send('Runtime.getHeapUsage')
        const rounds=12,each=80
        const history=[]
        for(let i=0;i<rounds;i++){
          const r=a?String(a.cmd(['start']).run):null
          await p.evaluate(n=>{
            const w=window as any
            w.traceglintFixtureRefs??=[]
            for(let j=0;j<n;j++){
              const obj={data:new Uint32Array(4096),i:j}
              w.traceglintFixtureRefs.push(new WeakRef(obj))
              console.log('synthetic retention sample',obj)
            }
          },each)
          if(a&&r){let end=a.cmd(['stop',r]);assert.equal(end.coverage.console,each);assert.equal(end.cleanup,true)}
          if(i===0||i===rounds-1)history.push(await probe.send('Runtime.getHeapUsage'))
        }
        const beforeClear=await p.evaluate(()=>(window as any).traceglintFixtureRefs.filter((r:any)=>r.deref()!==undefined).length)
        await probe.send('Runtime.discardConsoleEntries')
        await p.evaluate(()=>{console.clear()})
        await gc()
        const after=await probe.send('Runtime.getHeapUsage')
        const afterClear=await p.evaluate(()=>(window as any).traceglintFixtureRefs.filter((r:any)=>r.deref()!==undefined).length)
        results.push({mode,rounds,objects:rounds*each,before,history,after,beforeClear,afterClear})
      }finally{if(a)a.cmd(['detach']);await probe.detach()}
    }finally{await ctx.close()}
  }
  const report={utc:new Date().toISOString(),chrome:lab.browser.version(),sha256:createHash('sha256').update(readFileSync(bin)).digest('hex'),results}
  mkdirSync('output',{recursive:true});const path='output/m1-retention-'+Date.now()+'.json'
  writeFileSync(path,JSON.stringify(report,null,2)+'\n',{flag:'wx'})
  console.log(path,results.map(x=>({mode:x.mode,beforeClear:x.beforeClear,afterClear:x.afterClear})))
}finally{await lab.close()}
