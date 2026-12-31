import { chromium } from 'playwright-core'
import { fixture, target } from './browser.ts'
import assert from 'node:assert/strict'
import { attach } from './client.ts'
import {createServer} from 'node:http'
import {once} from 'node:events'
import type {AddressInfo} from 'node:net'

const lab = await fixture((req, res) => {
  if (req.url === '/start') return res.writeHead(302, { Location: '/end' }).end()
  if (req.url !== '/') return res.writeHead(204).end()
  res.setHeader('Content-Type', 'text/html')
  res.end(`<link rel="icon" href="data:,"><button onclick="save()">Test</button>
<script>console.error("old");async function save(){await fetch('/start');console.error('new')}</script>`)
})
try {
  const {page, sibling, port} = lab
  const [a,b] = await Promise.all([target(page), target(sibling)])
  assert.notEqual(a.browserContextId, b.browserContextId)
  const peer = await chromium.connectOverCDP('http://127.0.0.1:' + port)
  const pages = peer.contexts().flatMap(ctx => ctx.pages())
  const ids = await Promise.all(pages.map(target))
  const i = ids.findIndex(t => t.targetId === a.targetId)
  assert.ok(i >= 0 && ids.some(t => t.targetId === b.targetId))
  const session = await pages[i].context().newCDPSession(pages[i])
  const logs: string[] = []
  const requests: {id: string, path: string, previous?: number, caller?: string}[] = []
  let armed = false
  session.on('Runtime.consoleAPICalled', e => logs.push((armed ? 'after:' : 'before:') + e.args[0].value))
  session.on('Network.requestWillBeSent', e => requests.push({
    id:e.requestId, path:new URL(e.request.url).pathname, previous:e.redirectResponse?.status,
    caller:e.initiator.stack?.callFrames[0]?.functionName
  }))
  await session.send('Network.enable')
  await session.send('Runtime.enable')
  armed = true
  await sibling.getByRole('button').click()
  await page.getByRole('button').click()
  await page.waitForFunction(() => performance.getEntriesByType('resource').some(r => r.name.endsWith('/start')))
  await session.send('Page.getFrameTree')
  console.log({ version: peer.version(), pages: pages.length, logs, requests })
  assert.deepEqual(logs, ['before:old','after:new'])
  assert.equal(requests.length, 2)
  assert.equal(requests[0].id, requests[1].id)
  assert.equal(requests[1].previous, 302)
  await session.detach()
  const aux=createServer((req,res)=>{
    res.setHeader('Access-Control-Allow-Origin','*')
    res.setHeader('Access-Control-Allow-Headers','x-lab')
    res.setHeader('Access-Control-Allow-Methods','GET')
    if(req.method==='OPTIONS')return res.writeHead(204).end()
    if(req.url==='/start')return res.writeHead(302,{Location:'/end'}).end()
    res.end('ok')
  })
  aux.listen(0,'127.0.0.1')
  await once(aux,'listening')
  const observer=attach(port)
  try {
    const origin='http://127.0.0.1:'+(aux.address() as AddressInfo).port
    observer.cmd(['bind',a.targetId])
    observer.cmd(['start','60','--include-origin','https://example.org'],3)
    const run=String(observer.cmd(['start','60','--include-origin',origin]).run)
    const raw=await page.context().newCDPSession(page)
    raw.on('Network.requestWillBeSent',e=>console.log(e.request.method,e.requestId,e.documentURL,e.frameId,e.initiator.type,e.initiator.requestId))
    await raw.send('Network.enable')
    await page.evaluate(async url=>{await (await fetch(url,{headers:{'x-lab':'1'}})).text()},
      origin+'/start')
    await raw.detach()
    observer.cmd(['stop',run])
    const {rows}=observer.cmd(['query',run,'network.requests'])
    const gets=rows.filter((r:any)=>r.method==='GET')
    const pre=rows.filter((r:any)=>r.method==='OPTIONS')
    assert.deepEqual(gets.map((r:any)=>r.status),[302,200])
    assert.equal(gets[0].id,gets[1].id)
    assert.ok(pre.length>0 && pre.every((r:any)=>r.preflightFor===gets[0].id))
    console.log('T03',pre.length,'preflights linked to one GET chain')
  } finally {aux.close();aux.closeAllConnections();observer.cmd(['detach'])}
  await peer.close()
  assert.equal(await page.title(), '')
} finally {
  await lab.close()
}
