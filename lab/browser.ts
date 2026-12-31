import { chromium, type Page } from 'playwright-core'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer, type RequestListener,type IncomingMessage } from 'node:http'
import type { Duplex } from 'node:stream'
import { once } from 'node:events'
import type { AddressInfo } from 'node:net'

export async function fixture(handler: RequestListener, upgrade?: (request:IncomingMessage,socket:Duplex,head:Buffer)=>void, nativeDevtools=false, singlePage=false) {
  const profile = await mkdtemp(join(tmpdir(), 'traceglint-'))
  const server = createServer(handler)
  const owned=new Set<Duplex>()
  if(upgrade)server.on('upgrade',(req,socket,head)=>{owned.add(socket);socket.once('close',()=>owned.delete(socket));upgrade(req,socket,head)})
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
  const cleanup = async () => {
    server.close()
    for(const s of owned)s.destroy()
    server.closeAllConnections()
    await rm(profile, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 })
  }
  const context = await chromium.launchPersistentContext(profile, {
    env: { ...process.env, TRACEGLINT_SESSION: undefined },
    channel: process.env.CHROME_PATH ? undefined : 'chrome',
    executablePath: process.env.CHROME_PATH,
    headless: true, chromiumSandbox: true,
    args: [...(nativeDevtools?['--auto-open-devtools-for-tabs']:[]), '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1']
  }).catch(async error => { await cleanup(); throw error })
  const close = async () => {
    try { await context.close() } finally { await cleanup() }
  }
  try {
    const port = Number((await readFile(join(profile, 'DevToolsActivePort'), 'utf8')).split('\n')[0])
    const page = context.pages()[0] ?? await context.newPage()
    const browser = context.browser()!
    const sibling = singlePage ? page : await (await browser.newContext()).newPage()
    for (const p of new Set([page, sibling])) {
      p.setDefaultTimeout(5000)
      await p.goto(origin)
    }
    return { browser, port, origin, page, sibling, close }
  } catch (error) {
    await close()
    throw error
  }
}

export async function target(page: Page) {
  const cdp = await page.context().newCDPSession(page)
  try { return (await cdp.send('Target.getTargetInfo')).targetInfo }
  finally { await cdp.detach() }
}
