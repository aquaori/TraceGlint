import { fixture, target } from './browser.ts'
import { attach, batch, bin, cli, plan } from './client.ts'
import assert from 'node:assert/strict'
import { statSync, writeFileSync, mkdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { cpus, release } from 'node:os'

function resources(pid: number) {
  if (process.platform !== 'win32') return null
  assert.ok(Number.isInteger(pid))
  const p=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
    `Get-Process -Id ${pid} | Select-Object WorkingSet64,PeakWorkingSet64,CPU | ConvertTo-Json -Compress`],
    {encoding:'utf8',windowsHide:true,timeout:10000})
  assert.equal(p.status,0)
  return JSON.parse(p.stdout)
}

const rows: object[]=[]
let hits=0, errors=0
const lab=await fixture((req,res)=>{
  res.setHeader('Cache-Control','no-store')
  if(req.url==='/') return res.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,">bench')
  const n=Number(req.url?.slice(1))
  const failed=n%11===0
  hits++
  if(failed)errors++
  res.writeHead(failed?409:200).end('ok')
})
const groups=['control','connected','raw','capture','analysis']
const {page,port}=lab
const machine={node:process.version,chrome:lab.browser.version(),os:process.platform,release:release(),
  cpu:cpus()[0].model,bytes:statSync(bin).size,sha256:createHash('sha256').update(readFileSync(bin)).digest('hex')}
async function workload(n:number) {
  hits=errors=0
  const ms=await page.evaluate(async count=>{
    const start=performance.now()
    for(let i=0;i<count;i+=5){
      await Promise.all(Array.from({length:5},async(_,j)=>{await (await fetch('/'+(i+j))).text()}))
      for(let j=0;j<20;j++)console.log('sample',i,j)
    }
    return performance.now()-start
  },n)
  assert.equal(hits,n)
  return ms
}

try {
  const id=(await target(page)).targetId
  await workload(10)
  for(let round=0;round<3;round++) {
    for(let j=0;j<groups.length;j++) {
      const group=groups[(j+round*2)%groups.length]
      const n=50
      if(group==='control'){
        rows.push({round,group,pageMs:await workload(n),hits,errors})
        continue
      }
      if(group==='raw'){
        const t=performance.now()
        const raw=await page.context().newCDPSession(page)
        let armed=false,logs=0
        const requests=new Map<string,number>()
        raw.on('Runtime.consoleAPICalled',()=>{if(armed)logs++})
        raw.on('Network.responseReceived',e=>{if(armed)requests.set(e.requestId,e.response.status)})
        await raw.send('Page.enable')
        await raw.send('Network.enable',{maxPostDataSize:0})
        await raw.send('Runtime.enable')
        armed=true
        const readyMs=performance.now()-t
        const pageMs=await workload(n)
        await raw.send('Page.getFrameTree')
        const start=performance.now()
        const result=[...requests.values()].filter(s=>s>=400).length
        const aggregateMs=performance.now()-start
        await raw.detach()
        assert.deepEqual([requests.size,result,logs],[n,errors,n*4])
        rows.push({round,group,pageMs,hits,errors,logs,readyMs,aggregateMs,totalMs:performance.now()-t})
        continue
      }
      const started=performance.now()
      const api=attach(port)
      try {
        api.cmd(['bind',id])
        const run=group==='connected'?null:String(api.cmd(['start']).run)
        const readyMs=performance.now()-started
        const pageMs=await workload(n)
        if(!run){rows.push({round,group,pageMs,hits,errors,attachMs:api.ms,readyMs});continue}
        const stop=api.cmd(['stop',run])
        assert.deepEqual([stop.coverage.requests,stop.coverage.console,stop.coverage.dropped],[n,n*4,0])
        const query=['query',run,'network.requests | where status >= 400 | count']
        const typed=plan(run,{source:'network.requests',steps:[{where:['status','>=',400]},'count']})
        const pairs=[]
        for(let k=0;k<(group==='analysis'?5:0);k++){
          for(const args of (round+k)%2===0?[query,typed]:[typed,query]){
            const {ms,bytes,result}=api.call(args)
            assert.equal(result.rows[0].count,errors)
            pairs.push({kind:args[0],ms,bytes,inputBytes:Buffer.byteLength(args[2])})
          }
        }
        const elapsedMs=performance.now()-started
        const triage=[]
        if(group==='analysis'){
          const script=['run',run,'examples/triage.glint']
          const bundle=batch(run,[{source:'network.requests',steps:[{where:['status','>=',400]},'count']},
            {source:'network.requests',steps:[{sort:['durationMs','desc']},{take:1}]},
            {source:'console.events',steps:['count']}])
          const serial=readFileSync('examples/triage.glint','utf8').trim().split(/\r?\n\r?\n/).map(q=>['query',run,q])
          let expected
          const sets=[serial,[script],[bundle]]
          for(let i=0;i<3;i++){
            const args=sets[(round+i)%3]
            const calls=args.map(a=>api.call(a))
            const result=calls.length===1?calls[0].result.results.map((r:any)=>r.first):calls.map(c=>c.result.rows[0])
            expected??=result
            assert.deepEqual(result,expected)
            assert.deepEqual([result[0].count,result[2].count],[errors,n*4])
            triage.push({kind:args[0][0],ms:calls.reduce((s,c)=>s+c.ms,0),bytes:calls.reduce((s,c)=>s+c.bytes,0)})
          }
        }
        rows.push({round,group,pageMs,hits,errors,attachMs:api.ms,readyMs,elapsedMs,
          coverage:stop.coverage,cdpCalls:api.cmd(['status']).cdpCalls,pairs,triage,
          resources:group==='analysis'?resources(api.pid):null})
      } finally {api.cmd(['detach'])}
    }
  }
  const extra=attach(port)
  let stress
  try{
    extra.cmd(['bind',id])
    const run=String(extra.cmd(['start','120']).run)
    const pageMs=await workload(1005)
    const stop=extra.cmd(['stop',run])
    const first=extra.cmd(['query',run,'network.requests | where path == "/0"'])
    assert.equal(first.rows[0].status,409)
    const count=extra.cmd(['query',run,'network.requests | where status >= 400 | count'])
    assert.deepEqual([stop.coverage.requests,count.rows[0].count,stop.coverage.console],[hits,errors,4020])
    stress={pageMs,hits,errors,first:first.rows[0].status,coverage:stop.coverage,resources:resources(extra.pid)}
  }finally{extra.cmd(['detach'])}
  await delay(150)
  assert.throws(()=>process.kill(extra.pid,0))
  const cold=Array.from({length:5},()=>cli('', ['--version']).ms)
  const output={machine,cold,rows,stress}
  mkdirSync('output',{recursive:true})
  writeFileSync('output/bench.json',JSON.stringify(output,null,2)+'\n')
  console.log({machine,cold,stress,groups:rows.length})
} finally {await lab.close()}
