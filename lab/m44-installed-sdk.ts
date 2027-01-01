import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync,readdirSync,lstatSync,realpathSync,mkdtempSync,rmSync} from 'node:fs'
import {join,dirname,resolve,basename,sep} from 'node:path'
import {spawnSync} from 'node:child_process'
import {pathToFileURL} from 'node:url'
import {createServer} from 'node:http'
import {createConnection,type AddressInfo} from 'node:net'
import {once} from 'node:events'
import {chromium,type Browser} from 'playwright-core'
import {target} from './browser.ts'
import type {launchTestPage} from '../sdk/evidence.mjs'

const out=realpathSync.native('output'),pack=realpathSync.native(process.env.TRACEGLINT_PACK_DIR??'')
assert.equal(dirname(pack),out);const match=/^m6-native-pack-(\d{13})$/.exec(basename(pack));assert.ok(match)
const receipt=JSON.parse(readFileSync(join(out,'m6-native-npm-'+match[1]+'.json'),'utf8'));assert.equal(receipt.nativeManifestSchema,'traceglint.native-targets.v2');assert.equal(receipt.published,false);assert.ok(receipt.offlineInstalled&&receipt.liveBrowserAndSDK)
const names=readdirSync(pack).filter(x=>x.endsWith('.tgz'));assert.equal(names.length,3)
const tar=names.map(n=>join(pack,n))
for(const [prefix,integrity] of [['traceglint-native',receipt.nativeIntegrity],['traceglint-local-cli',receipt.wrapperIntegrity],['traceglint-evidence-sdk',receipt.sdkIntegrity]]){
 const p=tar.find(x=>basename(x).startsWith(prefix))!;assert.equal('sha512-'+createHash('sha512').update(readFileSync(p)).digest('base64'),integrity)
}
const dir=mkdtempSync(join(out,'m44 installed launch ')),pkg=join(dir,'node_modules')
const run=(script:string,env:Record<string,string>)=>{const v=spawnSync('pwsh',['-NoProfile','-NonInteractive','-Command',script],{env:{...process.env,...env},encoding:'utf8',timeout:35000,windowsHide:true});assert.equal(v.status,0,v.stdout+v.stderr);return v.stdout}
let owner:Awaited<ReturnType<typeof launchTestPage>>|undefined,browser:Browser|undefined,attempts=0,stored=0
const web=createServer((q,r)=>{r.setHeader('Cache-Control','no-store');if(q.method==='POST'&&q.url==='/save'){attempts++;stored++;r.writeHead(204).end();return}
 r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><button>Save</button><output>'+stored+'</output><script>document.querySelector("button").onclick=async()=>{const r=await fetch("/save",{method:"POST"});await r.text();document.querySelector("output").textContent=r.status===204?"Saved":"Failed"}</script>')
})
web.listen(0,'127.0.0.1');await once(web,'listening');const origin='http://127.0.0.1:'+(web.address() as AddressInfo).port
try{
 writeFileSync(join(dir,'package.json'),JSON.stringify({name:'traceglint-local-launch-smoke',version:'0.0.0',private:true,type:'module'}))
 run('$a=ConvertFrom-Json $env:TG_LOCAL_TARS -NoEnumerate; & npm.cmd install --prefix $env:TG_LOCAL_CONSUMER --offline --ignore-scripts --no-audit --no-fund --package-lock=false --no-save @a; exit $LASTEXITCODE',{TG_LOCAL_TARS:JSON.stringify(tar),TG_LOCAL_CONSUMER:dir})
 const native=await import(pathToFileURL(join(pkg,'traceglint-local-cli','resolve.mjs')).href)
 const sdk=await import(pathToFileURL(join(pkg,'traceglint-evidence-sdk','evidence.mjs')).href) as typeof import('../sdk/evidence.mjs')
 const pin=JSON.parse(readFileSync(join(pkg,'traceglint-local-cli','native-target.json'),'utf8')),meta=JSON.parse(readFileSync(join(pkg,'traceglint-local-cli','package.json'),'utf8'))
 assert.equal(pin.schema,'traceglint.native-targets.v2');assert.equal(pin.version,meta.version);assert.equal(pin.commit,receipt.nativeSourceCommit);assert.deepEqual(Object.keys(pin.targets),['win32-x64'])
 assert.deepEqual(meta.optionalDependencies,{'traceglint-native-win32-x64':pin.version})
 const executable=await native.nativeBinaryPath();assert.equal(native.nativeRelease.available,true);assert.equal(native.nativeRelease.sha256,receipt.nativeSHA256);assert.equal(native.nativeRelease.commit,receipt.nativeSourceCommit)
 const consumer=join(dir,'consumer.mts')
 writeFileSync(consumer,'import {nativeRelease,nativeBinaryPath} from "traceglint-local-cli";import{launchTestPage}from"traceglint-evidence-sdk";async function owned(){if(!nativeRelease.available)throw Error("target");const executable=await nativeBinaryPath();const owner=await launchTestPage({executable,sha256:nativeRelease.sha256,url:"http://127.0.0.1:3000",sources:"network",maxSeconds:10});await owner.investigation.arm();await owner.close()}\n')
 run('& $env:TG_TSC --noEmit --module nodenext --moduleResolution nodenext --target es2023 --skipLibCheck --strict $env:TG_CONSUMER_FILE; exit $LASTEXITCODE',{TG_TSC:resolve('node_modules/.bin/tsc.cmd'),TG_CONSUMER_FILE:consumer})
 owner=await sdk.launchTestPage({executable,sha256:native.nativeRelease.sha256,url:origin+'/',sources:'network',maxSeconds:10,ttlSeconds:45})
 assert.equal(owner.mode,'sdk');assert.ok(!JSON.stringify(owner).includes('session'))
 browser=await chromium.connectOverCDP(owner.page.browserEndpoint)
 const page=browser.contexts()[0].pages().find(p=>new URL(p.url()).origin===origin)!;assert.ok(page);assert.equal((await target(page)).targetId,owner.page.targetId)
 await owner.investigation.arm();await page.getByRole('button',{name:'Save'}).click();await page.getByText('Saved',{exact:true}).waitFor();await owner.investigation.stop()
 const s=await owner.investigation.summary();assert.equal(s.counts.requests,1);assert.equal(s.counts.httpErrors,0);assert.equal(s.counts.console,null);assert.equal(attempts,1);assert.equal(stored,1)
 await page.reload();assert.equal(await page.locator('output').innerText(),'1')
 const closed=await owner.close();assert.equal(closed.browserClosed,true);assert.equal(closed.captureCleanupConfirmed,true)
 const endpoint=owner.page.browserEndpoint
 await browser.close().catch(()=>{});browser=undefined;owner=undefined
 const gone=await new Promise<boolean>(resolve=>{const socket=createConnection({host:'127.0.0.1',port:Number(new URL(endpoint).port)},()=>{socket.destroy();resolve(false)});socket.on('error',()=>resolve(true));socket.setTimeout(1000,()=>{socket.destroy();resolve(true)})});assert.equal(gone,true)
 const report={utc:new Date().toISOString(),nativeRelease:native.nativeRelease,offlineInstall:true,exactOptionalDependencies:meta.optionalDependencies,installedPublicTypecheck:true,actualInstalledSDKOwnedLaunch:true,actualIndependent:{attempts,stored,reload:1},summary:s,closed,ownedEndpointClosingConfirmed:true,published:false}
 writeFileSync(join(out,'m44-installed-launch-'+Date.now()+'.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'})
 console.log(JSON.stringify({actualInstalledSDKOwnedLaunch:true,native:receipt.nativeSHA256,attempts,stored,closed,publicTypes:true}))
}finally{
 await owner?.close().catch(()=>{});await browser?.close().catch(()=>{})
 web.closeAllConnections();await new Promise<void>(r=>web.close(()=>r()))
 let cleanup=0
 function verify(p:string){const st=lstatSync(p);assert.ok(!st.isSymbolicLink());if(st.isDirectory()){for(const n of readdirSync(p))verify(join(p,n))}else cleanup+=st.size}
 assert.equal(dirname(realpathSync.native(dir)),out);assert.ok(basename(dir).startsWith('m44 installed launch '));verify(dir);rmSync(dir,{recursive:true});console.log('removed owned consumer bytes',cleanup)
}
