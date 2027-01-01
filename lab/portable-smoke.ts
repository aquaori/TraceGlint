// Fresh local extraction only; no PATH, registry, system install or publication.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {execFile,spawnSync} from 'node:child_process'
import {promisify} from 'node:util'
import {existsSync,mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync,writeFileSync} from 'node:fs'
import {basename,dirname,join,resolve,sep} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {fixture,target} from './browser.ts'
const sourceRoot=realpathSync('.'),releases=realpathSync('output/release'),stage=realpathSync(process.argv[2]??''),manifest=JSON.parse(readFileSync(join(stage,'SHA256SUMS.json'),'utf8'))
assert.equal(dirname(stage),releases);assert.deepEqual(manifest.archives.map((r:any)=>r.file),['traceglint-source.zip','traceglint-windows-x64.zip'])
const sha=(b:Buffer)=>createHash('sha256').update(b).digest('hex'),tmp=realpathSync(mkdtempSync(join(realpathSync('output'),'fresh portable '))),portable=join(tmp,'binary with spaces'),source=join(tmp,'source with spaces'),exe=join(portable,'traceglint.exe'),started=Date.now()
assert.equal(dirname(tmp),realpathSync('output'));const exec=promisify(execFile)
const shell=(cmd:string,cwd:string,timeout=180000)=>{const r=spawnSync('pwsh',['-NoLogo','-NoProfile','-NonInteractive','-Command',cmd],{cwd,encoding:'utf8',windowsHide:true,timeout,env:{...process.env,TRACEGLINT_BIN:undefined,TRACEGLINT_SESSION:undefined,TRACEGLINT_TODOMVC_GIT:undefined,TRACEGLINT_AEVIA_ROOT:undefined}});assert.equal(r.status,0,(r.error?.message??'')+r.stderr.slice(-600)+r.stdout.slice(-260))}
const quoted=(s:string)=>"'"+s.replaceAll("'","''")+"'"
const env:NodeJS.ProcessEnv={SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR,ComSpec:process.env.ComSpec,TEMP:process.env.TEMP,TMP:process.env.TMP,Path:join(process.env.SystemRoot!,'System32')}
const run=async(args:string[],session?:string)=>{const r=await exec(exe,args,{cwd:portable,env:{...env,...(session?{TRACEGLINT_SESSION:session}:{})},timeout:15000,maxBuffer:8192,windowsHide:true});assert.ok(!r.stderr);return JSON.parse(r.stdout)}
let report:any
try{
 for(const arch of manifest.archives){const path=join(stage,arch.file),bytes=readFileSync(path);assert.equal(bytes.length,arch.bytes);assert.equal(sha(bytes),arch.sha256)
  const destination=arch.file.includes('source')?source:portable;shell('[IO.Compression.ZipFile]::ExtractToDirectory('+quoted(path)+','+quoted(destination)+')',tmp)}
 const original=readFileSync(exe);assert.equal(sha(original),manifest.exe.sha256);const changed=Buffer.from(original);changed[changed.length-1]^=1;assert.notEqual(sha(changed),manifest.exe.sha256)
 const version=(await run(['--version'])).version,help=(await run(['--help'])).help;assert.equal(version,manifest.version);assert.match(help,/trace-window/);assert.equal((await run(['check','examples/triage.glint'])).status,'ok')
 let firstUse:any=null
 if(help.includes('doctor (read-only installation check)')){
  const doctor=await run(['doctor']);assert.equal(doctor.binary.sha256,manifest.exe.sha256);assert.equal(doctor.chrome.systemExecutableFound,true);assert.equal(doctor.sessionInspected,false)
  const demo=await run(['demo']);assert.equal(demo.result.before.observed.httpStatus,409);assert.equal(demo.result.before.independentApp.storedRecords,0)
  assert.equal(demo.result.after.observed.httpStatus,204);assert.deepEqual(demo.result.independentReload,{documentLoads:2,storedRecords:1,visibleState:'Saved'});assert.deepEqual(demo.cleanup,{fixtureStopped:true,privateBrowserClosed:true,temporaryProfileRemoved:true})
  firstUse={doctor:true,demo:demo.result,cleanup:demo.cleanup}
 }
 if(manifest.developmentCandidate){assert.equal(manifest.releaseTag,null);assert.equal(manifest.developmentCandidate.kind,'local-unpublished-development');assert.equal(manifest.developmentCandidate.commit,manifest.nativeBuild.nativeSourceCommit);assert.equal(manifest.developmentCandidate.baseVersion,version);assert.match(readFileSync(join(portable,'README.md'),'utf8'),/unpublished development candidate/i);assert.ok(firstUse,'Development candidate must exercise doctor/demo')}
 if(manifest.releaseTag){assert.equal(manifest.releaseTag,'v'+version);assert.ok(firstUse,'New release must actually exercise doctor/demo')}
 const offline=await run(['trace-window','examples/mini-timeline.json','1','7','1000','1100']);assert.equal(offline.observedInstrumentedWallUnionUs,80);assert.equal(offline.instrumentedCost.find((x:any)=>x.type==='RunTask').instrumentedSelfUs,45)
 let transactions=0;const lab=await fixture((q,r)=>{if(q.url==='/done'){transactions++;r.writeHead(204).end();return}r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><button>save</button><script>document.querySelector("button").onclick=async()=>{await fetch("/done");document.querySelector("button").textContent="saved"}</script>')})
 try{const opened=await run(['attach','--port',String(lab.port)]);try{const t=(await target(lab.page)).targetId;assert.ok((await run(['pages'],opened.session)).pages.some((x:any)=>x.targetId===t));await run(['bind',t],opened.session)
   const rec=await run(['start','45'],opened.session);assert.equal(rec.state,'armed');await lab.page.getByRole('button',{name:'save'}).click();await lab.page.getByRole('button',{name:'saved'}).waitFor();assert.equal(transactions,1);await run(['stop',String(rec.run)],opened.session)
   const observed=await run(['query',String(rec.run),'network.requests | where path == "/done" | select method,status,outcome'],opened.session);assert.equal(observed.rows.length,1);assert.equal(observed.rows[0].status,204)
  }finally{const det=await run(['detach'],opened.session);assert.equal(det.status,'ok')}
  let alive=true;for(let i=0;i<40&&alive;i++){try{process.kill(opened.pid,0);await delay(40)}catch{alive=false}}assert.equal(alive,false);assert.equal(await lab.page.getByRole('button',{name:'saved'}).count(),1)
 }finally{await lab.close()}
 // Build without the original target/, node_modules/ or development handoff.
 shell('cargo test --locked --offline -j 2; if($LASTEXITCODE){exit $LASTEXITCODE}; pwsh -NoProfile -NonInteractive -File ./lab/release-build.ps1 -Offline; exit $LASTEXITCODE',source)
 const second=readFileSync(join(source,'target/release/traceglint.exe'));const rebuilt=sha(second);assert.equal(rebuilt,manifest.exe.sha256,'Exact same-host locked rebuild must match candidate bytes.');const pe=(b:Buffer)=>b.readUInt32LE(0x3c),stamp=pe(original)+8;let outsideStamp=0,insideStamp=0;if(original.length===second.length)for(let i=0;i<original.length;i++){if(original[i]!==second[i]){if(i>=stamp&&i<stamp+4)insideStamp++;else outsideStamp++}}
 // Check Markdown links in the actual extracted source AND portable archives.
 // Portable links to omitted public source files must pin the matching tag.
 const linkChecks=(root:string,portableOnly=false)=>{
  const paths:string[]=[];const list=(p:string)=>{for(const e of readdirSync(p,{withFileTypes:true})){if(e.name==='target')continue;const f=join(p,e.name);if(e.isDirectory())list(f);else if(e.name.endsWith('.md'))paths.push(f)}};list(root)
  for(const path of paths){const txt=readFileSync(path,'utf8');for(const m of txt.matchAll(/\[[^\]]*\]\(([^)\s]+)\)/g)){
    const u=m[1];if(u.startsWith('#')||u.startsWith('mailto:'))continue
    if(u.includes('://')){
     if(portableOnly&&u.startsWith('https://github.com/aquaori/TraceGlint/blob/')&&manifest.releaseTag){
      const prefix='https://github.com/aquaori/TraceGlint/blob/'+manifest.releaseTag+'/'
      assert.ok(u.startsWith(prefix),'Unpinned portable source link')
      const f=resolve(source,u.slice(prefix.length).split('#')[0]);assert.ok(f.startsWith(source+sep)&&existsSync(f),'Portable source link unavailable in archive')
     }
     continue
    }
    const f=resolve(dirname(path),u.split('#')[0]);assert.ok(f.startsWith(root+sep)&&existsSync(f),'Broken public link in '+basename(path)+': '+u)
  }}
  return paths.length
 }
 const sourceMarkdown=linkChecks(source),portableMarkdown=manifest.releaseTag||manifest.developmentCandidate?linkChecks(portable,true):null
 report={utc:new Date().toISOString(),sha256:manifest.exe.sha256,bytes:original.length,sourceArchive:manifest.archives[0],portableArchive:manifest.archives[1],registryOrPathChanged:false,cleanEnvNoRustOrNode:true,versionHelpPlan:true,firstUse,offlineTutorial:{unionUs:80,parentSelfUs:45},realBrowser:{independentServerCount:1,visibleSaved:true,networkStatus:204,daemonExited:true,originalTestPageAlive:true},hashMismatchDetectedOnModifiedCopy:true,sourceBuild:{locked:true,offline:true,rustTestsPassed:true,rebuiltBytes:second.length,rebuiltSha256:rebuilt,byteIdentical:rebuilt===manifest.exe.sha256,sameLength:second.length===original.length,differentBytesOutsideLinkTimestamp:outsideStamp,differentBytesInsideLinkTimestamp:insideStamp},checkedMarkdownFiles:sourceMarkdown,checkedPortableMarkdownFiles:portableMarkdown,thirdPartyNoticePackages:manifest.noticePackages}
}finally{const actual=realpathSync(tmp);assert.equal(dirname(actual),join(sourceRoot,'output'));assert.ok(basename(actual).startsWith('fresh portable '));rmSync(actual,{recursive:true,force:false,maxRetries:4,retryDelay:200})}
assert.equal(existsSync(tmp),false);report.temporaryInstallRemoved=true;report.elapsedSeconds=(Date.now()-started)/1000
const f='output/portable-smoke-'+Date.now()+'.json';writeFileSync(f,JSON.stringify(report,null,2)+'\n',{flag:'wx'});console.log(f,JSON.stringify(report))
