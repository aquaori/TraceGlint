// Exercise the independent test runner's already-running, stateful Playwright page.
import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {createHash} from 'node:crypto'
import {mkdtempSync,readFileSync,writeFileSync,realpathSync,existsSync,readdirSync,unlinkSync,rmdirSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {bin,cli} from './client.ts'
const {captureOwnedPage}=await import(pathToFileURL(resolve('adapters/playwright/trace.mjs')).href)
const hash=createHash('sha256').update(readFileSync(bin)).digest('hex'),dir=mkdtempSync(join(realpathSync.native('output'),'m7-existing-'));let loads=0
const web=createServer((q,r)=>{if(q.url==='/test'){loads++;r.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; img-src data:; connect-src 'none'; frame-src 'none'; object-src 'none'; form-action 'none'"}).end('<link rel="icon" href="data:,"><button>edit</button><output>0</output><script>let count=0;document.querySelector("button").onclick=()=>{performance.mark("tg.edit.start");const start=performance.now();while(performance.now()-start<24){};document.querySelector("output").textContent=String(++count);performance.mark("tg.edit.end")}</script>')}else r.writeHead(404).end()})
web.listen(0,'127.0.0.1');await once(web,'listening');const addr=web.address();if(!addr||typeof addr==='string')throw Error('local server');const origin='http://127.0.0.1:'+addr.port
const srv=await chromium.launchServer({channel:'chrome',headless:true,chromiumSandbox:true,host:'127.0.0.1'})
try{const b=await chromium.connect(srv.wsEndpoint()),ctx=await b.newContext({serviceWorkers:'block'}),p=await ctx.newPage();await p.goto(origin+'/test')
 const pid=srv.process().pid;await p.getByRole('button').click();assert.equal(await p.locator('output').textContent(),'1')
 const base={server:srv,page:p,expectedOrigin:origin,syntheticLocalRaw:true,maxActionMs:4000,executable:bin,sha256:hash},file=(n:string)=>join(dir,n+'.trace.json'),marks:any[]=[]
 const denied=async(fn:()=>Promise<any>,pattern:RegExp,n:string)=>{await assert.rejects(fn,(e:any)=>{if(!pattern.test(e.code??''))throw e;return true});assert.equal(existsSync(file(n)),false)}
 await denied(()=>captureOwnedPage({...base,server:null,output:file('unowned')},()=>{}),/DEDICATED_OWNER_REQUIRED/,'unowned')
 const sibling=await ctx.newPage();try{await denied(()=>captureOwnedPage({...base,output:file('two')},()=>{}),/SCOPE_CHANGED/,'two')}finally{await sibling.close()}
 const external=await ctx.newCDPSession(p);try{await external.send('Tracing.start',{transferMode:'ReturnAsStream',categories:'blink.user_timing'})
  await denied(()=>captureOwnedPage({...base,output:file('conflict')},()=>{}),/TRACE_START_REFUSED/,'conflict')
  await p.evaluate(()=>performance.mark('tg.external.still.active'));const complete=new Promise<{stream?:string}>(resolve=>external.once('Tracing.tracingComplete',resolve));await external.send('Tracing.end');const info=await complete;if(!info.stream)throw Error('external fixture stream missing');let foreign='';for(;;){const q=await external.send('IO.read',{handle:info.stream,size:65536});foreign+=q.data;assert.ok(foreign.length<8*1048576);if(q.eof)break}await external.send('IO.close',{handle:info.stream});assert.ok(JSON.parse(foreign).traceEvents.some((e:any)=>e.name==='tg.external.still.active'))
 }finally{await external.detach()}
 const controller=new AbortController();await denied(()=>captureOwnedPage({...base,signal:controller.signal,output:file('cancel')},async()=>{controller.abort()}),/CAPTURE_CANCELLED/,'cancel')
 try{await denied(()=>captureOwnedPage({...base,output:file('drift')},async()=>{await ctx.newPage();await new Promise(r=>setTimeout(r,50))}),/SCOPE_CHANGED/,'drift')}finally{for(const tab of ctx.pages())if(tab!==p)await tab.close()}
 const out=file('stateful');const receipt=await captureOwnedPage({...base,output:out},async()=>{assert.equal(await p.locator('output').textContent(),'1');await p.getByRole('button').click();assert.equal(await p.locator('output').textContent(),'2')})
 assert.equal(receipt.status,'ok');assert.equal(receipt.startedNewBrowser,false);assert.equal(receipt.reloadedPage,false);assert.equal(loads,1);assert.equal(srv.process().pid,pid)
 const indexed=cli('',['trace-index',out]).result;for(const name of ['tg.edit.start','tg.edit.end']){const m=indexed.optInMarks.filter((x:any)=>x.name===name);assert.equal(m.length,1);marks.push(m[0])}
 assert.equal(marks[0].pid,marks[1].pid);assert.ok(marks[1].us-marks[0].us>=23000);const win=cli('',['trace-window',out,String(marks[0].pid),String(marks[0].tid),String(marks[0].us),String(marks[1].us)]).result;assert.equal(win.thread.role,'renderer-main')
 assert.deepEqual(readdirSync(dir),['stateful.trace.json']);const raw=readFileSync(out);assert.equal(raw.length,receipt.bytes)
 const name='output/m7-existing-page-'+Date.now()+'.json';writeFileSync(name,JSON.stringify({utc:new Date().toISOString(),nativeSHA256:hash,chrome:b.version(),runner:'Playwright-owned original BrowserServer process; single pre-existing nonpersistent context and page',existingDocumentLoadedOnce:loads,applicationStateBefore:1,applicationStateAfter:2,unchangedBrowserPid:true,marksCaptured:marks.map(x=>x.name),recordedApplicationIntervalUs:marks[1].us-marks[0].us,indexedThread:win.thread.role,rawSHA256:createHash('sha256').update(raw).digest('hex'),rawBytes:raw.length,rawKept:process.env.TRACEGLINT_KEEP_SYNTHETIC_RAW==="1",negativeControls:['no owner refused','concurrent page refused','external tracing preserved its own marker','async abort no artifact','new page during capture no artifact','successful fresh capture after rejection/cancellation'],receipt},null,2)+'\n',{flag:'wx'});console.log(name,JSON.stringify(receipt));if(process.env.TRACEGLINT_KEEP_SYNTHETIC_RAW!=="1"&&realpathSync.native(out)===out){unlinkSync(out);rmdirSync(dir)}await ctx.close();await b.close()
}finally{await srv.close();web.closeAllConnections();await new Promise<void>(r=>web.close(()=>r()))}
