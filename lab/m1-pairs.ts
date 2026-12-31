// Paired deterministic M1 end-to-end evidence. Randomize routes, target and
// caller position; the scripted drivers are NOT a blind agent comparison.
import assert from 'node:assert/strict'
import { randomBytes,randomInt,createHash } from 'node:crypto'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {fixture,target} from './browser.ts'
import {attach,bin,plan} from './client.ts'
const results:Record<string,unknown>[]=[]
for(let round=0;round<3;round++){
  const token=randomBytes(5).toString('hex'),path='/doc-'+token,slow=randomInt(20,30),padding=randomInt(1,9)
  const store=new Map<string,string>()
  let mode: 'conflict'|'fixed'|'noop'='conflict',business=0
  let serverActions=0
  const sampleError=randomInt(2,15), failureStatus=[409,412,422][round]
  const truth:number[]=[]
  const lab=await fixture((req,res)=>{
    const url=new URL(req.url!,'http://localhost')
    res.setHeader('Cache-Control','no-store')
    if(url.pathname==='/')return res.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><button id="b">Save</button><output id="o"></output><script src="/ui.js"></script>')
    if(url.pathname==='/ui.js')return res.writeHead(200,{'Content-Type':'text/javascript'}).end('\n'.repeat(padding)+
      'document.getElementById("b").onclick=async function saveAction(){const x=await fetch("'+path+'",{method:"PUT",body:"FAKE_SECRET_'+token+'"});await x.text();document.getElementById("o").textContent=String(x.status)}')
    if(url.pathname===path&&req.method==='PUT'){serverActions++;const pieces:Buffer[]=[];req.on('data',b=>pieces.push(b));return req.on('end',()=>{
      const data=Buffer.concat(pieces).toString(),status=mode==='conflict'?failureStatus:200
      if(status===200)store.set('saved',data);res.writeHead(status).end()
    })}
    if(url.pathname==='/list')return res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({code:business,extra:'FAKE_SECRET'}))
    if(url.pathname.startsWith('/sample/')){
      const i=Number(url.pathname.split('/').at(-1)),st=i===sampleError && mode==='conflict'?500:200
      truth.push(st);return setTimeout(()=>res.writeHead(st).end('ok'),i===slow?120:0)
    }
    return res.writeHead(500).end()
  })
  try{
    const [p,decoy]=round%2===0?[lab.page,lab.sibling]:[lab.sibling,lab.page]
    const original=await target(p),a=attach(lab.port),b=attach(lab.port)
    try{
      a.cmd(['bind',original.targetId]);b.cmd(['bind',(await target(decoy)).targetId])
      const raw=await p.context().newCDPSession(p)
      const response=new Map<string,{path:string,status:number}>()
      raw.on('Network.responseReceived',x=>response.set(x.requestId,{path:new URL(x.response.url).pathname,status:x.response.status}))
      await raw.send('Network.enable')
      for(const variant of ['conflict','fixed','noop'] as const){
        mode=variant;business=variant==='conflict'?3000+round:0
        const writes=serverActions;const run=String(a.cmd(['start','60','--read-code','/list']).run)
        const before=a.cmd(['query',run,'network.requests | count']);assert.equal(before.rows[0].count,0)
        await decoy.evaluate(async()=>{await (await fetch('/other-page')).text();console.error('FAKE_SECRET unrelated')})
        if(variant==='noop')await p.locator('#b').evaluate(el=>{(el as HTMLButtonElement).onclick=null})
        await p.locator('#b').click()
        if(variant!=='noop')await p.getByText(String(variant==='conflict'?failureStatus:200),{exact:true}).waitFor()
        const code=await p.evaluate(async()=>Number((await (await fetch('/list')).json()).code));assert.equal(code,business)
        truth.length=0;response.clear()
        await p.evaluate(async()=>{
          for(let i=0;i<31;i++)await (await fetch('/sample/'+i)).text()
        })
        const end=a.cmd(['stop',run]);assert.equal(end.target,original.targetId)
        assert.equal(end.coverage.dropped+end.coverage.pending+end.coverage.gaps,0)
        const put=a.cmd(['query',run,'network.requests | where method == "PUT" | expect status == 200'],variant==='conflict'?1:variant==='noop'?5:0)
        assert.equal(put.verdict,variant==='conflict'?'fail':variant==='noop'?'unknown':'pass')
        assert.equal(put.matched,variant==='noop'?0:1);assert.equal(serverActions-writes,variant==='noop'?0:1)
        if(variant!=='noop')assert.deepEqual([put.rows[0].path,put.rows[0].initiator.path,put.rows[0].initiator.line],[path,'/ui.js',padding+1])
        if(variant==='fixed')assert.equal(store.get('saved'),'FAKE_SECRET_'+token)
        const codeOut=a.cmd(['query',run,'network.requests | where path == "/list" | expect code == 0'],variant==='conflict'?1:0)
        assert.equal(codeOut.rows[0].code,business)
        const qt='network.requests | where status >= 400 | count'
        const gl=a.cmd(['query',run,qt]).rows[0].count
        const sdk=a.cmd(plan(run,{source:'network.requests',steps:[{where:['status','>=',400]},'count']})).rows[0].count
        await raw.send('Page.getFrameTree') // Round trip only; do not read cookies.
        const rawErrors=[...response.values()].filter(x=>x.path.startsWith('/sample/') && x.status>=400).length
        assert.equal(truth.length,31);assert.equal(rawErrors,truth.filter(x=>x>=400).length)
        const expected=rawErrors+(variant==='conflict'?1:0)
        assert.equal(gl,expected);assert.equal(sdk,expected)
        const longest=a.cmd(['query',run,'network.requests | sort durationMs desc | take 1']).rows[0].path
        assert.equal(longest,'/sample/'+slow)
        assert.deepEqual(a.cmd(['inspect',before.ref]).rows,before.rows);b.cmd(['inspect',before.ref],4)
        results.push({round,variant,callerLine:padding+1,slowIndex:slow,writes:serverActions-writes,httpErrors:gl,expectedErrors:expected,rawSampleErrors:rawErrors,verdict:put.verdict,businessCode:business})
      }
      await raw.detach()
    }finally{try{a.cmd(['detach'])}finally{b.cmd(['detach'])}}
  }finally{await lab.close()}
}
const report={utc:new Date().toISOString(),sha256:createHash('sha256').update(readFileSync(bin)).digest('hex'),results}
mkdirSync('output',{recursive:true});const output='output/m1-pairs-'+Date.now()+'.json'
writeFileSync(output,JSON.stringify(report,null,2)+'\n',{flag:'wx'});console.log(output,JSON.stringify(results))
