// Rehearse the actual installed npm bin shim, then hand its verified native
// path to the separately installed SDK. Only fresh local browser/test data.
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {readFileSync,realpathSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {join,dirname} from 'node:path'
import {pathToFileURL} from 'node:url'
import {fixture,target} from './browser.ts'
const consumer=realpathSync.native(process.env.TRACEGLINT_NPM_CONSUMER??''),out=realpathSync.native('output'),parent=dirname(consumer)
assert.equal(dirname(parent),out);assert.match(parent,/m6-native-pack-\d{13}$/);assert.equal(consumer,join(parent,'consumer with spaces'))
const nativeHash=process.env.TRACEGLINT_NPM_NATIVE_SHA;assert.match(nativeHash??'',/^[a-f0-9]{64}$/)
const alpha=process.env.TRACEGLINT_NPM_ALPHA==='1',pkg=join(consumer,'node_modules'),shim=join(pkg,'.bin','traceglint.cmd')
const native=await import(pathToFileURL(join(pkg,'traceglint-local-cli','resolve.mjs')).href),sdk=await import(pathToFileURL(join(pkg,'traceglint-evidence-sdk','evidence.mjs')).href)
const path=await native.nativeBinaryPath(),bytes=readFileSync(path);assert.equal(dirname(path),join(pkg,'traceglint-native-win32-x64'));assert.equal(native.nativeRelease.sha256,nativeHash);assert.equal(native.nativeRelease.bytes,bytes.length);assert.equal(createHash('sha256').update(bytes).digest('hex'),nativeHash)
assert.equal(native.nativeRelease.release==='v0.1.0-alpha',alpha)
let writes=0
const lab=await fixture((q,r)=>{if(q.method==='POST'&&q.url==='/save'){writes++;r.writeHead(204).end();return}r.writeHead(200,{'Content-Type':'text/html','Cache-Control':'no-store'}).end('<link rel="icon" href="data:,"><button>Save</button><output>'+writes+'</output><script>document.querySelector("button").onclick=async()=>{const r=await fetch("/save",{method:"POST"});if(r.status===204)document.querySelector("output").textContent="saved"}</script>')})
let session=''
const calls:{command:string,ms:number,code:number}[]=[]
const call=(a:string[],code=0)=>{
 const start=performance.now()
 // The same installed .cmd shim that a user invokes in Windows PowerShell.
 // Pass arguments as data, never construct a command from user input.
 const p=spawnSync('pwsh',['-NoLogo','-NoProfile','-NonInteractive','-Command','$a=ConvertFrom-Json $env:TG_NPM_ARGS -NoEnumerate; & $env:TG_NPM_SHIM @a; exit $LASTEXITCODE'],{cwd:consumer,env:{...process.env,TG_NPM_SHIM:shim,TG_NPM_ARGS:JSON.stringify(a),TRACEGLINT_SESSION:session||undefined},encoding:'utf8',windowsHide:true,timeout:30000})
 if(p.error)throw p.error
 assert.equal(p.status,code,a[0]+' exit '+p.status+(a[0]==='attach'?'':p.stdout)+p.stderr)
 assert.ok(Buffer.byteLength(p.stdout)<=8192)
 calls.push({command:a[0],ms:performance.now()-start,code})
 return JSON.parse(p.stdout)
}
try{
 assert.equal(call(['--version']).status,'ok');assert.equal(call(['capabilities']).operators.includes('group'),!alpha)
 session=call(['attach','--port',String(lab.port)]).session
 call(['bind',(await target(lab.page)).targetId])
 const run=call(['start','20']).run
 await lab.page.getByRole('button',{name:'Save'}).click();await lab.page.waitForFunction(()=>document.querySelector('output')!.textContent==='saved');assert.equal(writes,1)
 call(['stop',String(run)]);const q=call(['query',String(run),'network.requests | where status == 204 | count']);assert.equal(q.rows[0].count,1)
 const reader=await sdk.openEvidenceReader({executable:path,sha256:nativeHash,session,runs:[run]})
 try{const s=await reader.summary(run);assert.equal(s.counts.requests,1);assert.equal(s.counts.httpErrors,0);assert.equal(s.businessVerdict,'unknown');assert.equal((await reader.count(run,{source:'network.requests',where:{field:'status',op:'==',value:204}})).observed,1)}finally{reader.close()}
 const bye=call(['detach']);session='';assert.equal(bye.browserClosed,false)
 await lab.page.reload();assert.equal(await lab.page.locator('output').textContent(),'1');assert.equal(writes,1)
 const report={utc:new Date().toISOString(),nativeSHA256:nativeHash,nativeRelease:native.nativeRelease,oldAlpha:alpha,cleanInstallDirectoryWithSpaces:true,installedShimCommand:true,installedSDKNativeResolver:true,serverWrites:writes,uiAfterReload:'1',callTimings:calls,notes:'Actual Windows PowerShell shim calls; includes PowerShell and Node process startup, not a native performance benchmark.'}
 const name=join(out,'m30-native-npm-live-'+Date.now()+'.json');writeFileSync(name,JSON.stringify(report,null,2)+'\n',{flag:'wx'});console.log(name,JSON.stringify({alpha,writes,actualInstalledWindowsCLI:true,actualInstalledSDK:true,commands:calls.length}))
}finally{try{if(session)call(['detach'])}finally{await lab.close()}}
