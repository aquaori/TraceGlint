// Private-operator helpers for a real isolated Aevia source-fault test.
// No source write in the user's checkout, no external module download.
import assert from 'node:assert/strict'
import {createHash,randomUUID} from 'node:crypto'
import {copyFileSync,existsSync,lstatSync,mkdirSync,readFileSync,readdirSync,realpathSync,writeFileSync,rmdirSync} from 'node:fs'
import {basename,dirname,join,resolve,sep} from 'node:path'
import {execFileSync,spawnSync} from 'node:child_process'
import {pathToFileURL} from 'node:url'
type FileRow={path:string,bytes:number,sha256:string}
export const digest=(data:Buffer|string)=>createHash('sha256').update(data).digest('hex')
export function inventory(root:string):FileRow[]{
 const canonical=realpathSync.native(root);assert.equal(canonical,root);assert.ok(!lstatSync(root).isSymbolicLink()&&lstatSync(root).isDirectory())
 const rows:FileRow[]=[];let total=0
 function walk(dir:string){
  for(const e of readdirSync(dir,{withFileTypes:true})){
   assert.match(e.name,/^[A-Za-z0-9_.-]+$/);assert.ok(e.name!=='.'&&e.name!=='..'&&e.name!=='.git'&&!e.name.startsWith('.env'))
   const p=join(dir,e.name),s=lstatSync(p);assert.ok(!s.isSymbolicLink()&&realpathSync.native(p)===p&&p.startsWith(root+sep))
   if(s.isDirectory()){walk(p);continue}
   assert.ok(s.isFile()&&!/\.(?:db|sqlite|key|pem|pfx|exe|dll|har|heapsnapshot)$/i.test(e.name))
   assert.ok(s.size<2*1024*1024&&rows.length<1000)
   total+=s.size;assert.ok(total<32*1024*1024)
   rows.push({path:p.slice(root.length+1).replaceAll('\\','/'),bytes:s.size,sha256:digest(readFileSync(p))})
  }
 }
 walk(root);return rows.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0)
}
export const sourceTreeHash=(rows:FileRow[])=>digest(JSON.stringify(rows))
const invHash=sourceTreeHash
export function changedFiles(base:FileRow[],actual:FileRow[]){
 const x=new Map(base.map(r=>[r.path,r])),y=new Map(actual.map(r=>[r.path,r]))
 return [...new Set([...x.keys(),...y.keys()])].filter(k=>x.get(k)?.sha256!==y.get(k)?.sha256||x.get(k)?.bytes!==y.get(k)?.bytes).sort()
}
export function baseFixture(scratch:string){
 const canonical=realpathSync.native(scratch),out=realpathSync.native('output')
 assert.equal(canonical,scratch);assert.equal(dirname(scratch),out);assert.match(basename(scratch),/^m23-aevia-backend-\d{13}$/)
 const receiptPath=join(scratch,'fixture-provenance.json'),base=JSON.parse(readFileSync(receiptPath,'utf8'))
 assert.equal(base.schema,'traceglint.aevia-fixture.v1');assert.match(base.head,/^[a-f0-9]{40}$/);assert.equal(base.offlineBuild,true);assert.equal(base.testTrustOnly,true)
 assert.equal(digest(readFileSync(join(scratch,'backend-source.tar'))),base.sourceArchiveSHA256)
 assert.equal(digest(readFileSync(join(scratch,'aevia-backend.exe'))),base.backendSHA256)
 assert.ok(!existsSync(join(scratch,'ephemeral-apg-test.key')))
 const source=realpathSync.native(join(scratch,'apps','backend'));assert.ok(source.startsWith(scratch+sep))
 const rows=inventory(source);assert.ok(rows.length>40&&rows.some(r=>r.path==='internal/room/sequencing.go'))
 return {base,source,rows,treeSHA256:invHash(rows),baseReceiptSHA256:digest(readFileSync(receiptPath))}
}
export function copySource(source:string,destination:string){
 const rows=inventory(source);assert.ok(!existsSync(destination));mkdirSync(destination)
 for(const r of rows){
  const from=join(source,r.path),to=join(destination,r.path);assert.ok(to.startsWith(destination+sep));mkdirSync(dirname(to),{recursive:true})
  copyFileSync(from,to);assert.equal(digest(readFileSync(to)),r.sha256)
 }
 assert.equal(invHash(inventory(destination)),invHash(rows));return rows
}
function variantParent(scratch:string){
 const p=join(scratch,'repair-variants');if(!existsSync(p))mkdirSync(p)
 assert.equal(realpathSync.native(p),p);assert.ok(!lstatSync(p).isSymbolicLink()&&lstatSync(p).isDirectory());return p
}
function goEnv(temp:string,cwd:string){
 const env:NodeJS.ProcessEnv={}
 for(const [k,v] of Object.entries(process.env))if(['systemroot','windir','systemdrive','path','userprofile','home','localappdata','appdata','comspec','pathext','programfiles','programfiles(x86)'].includes(k.toLowerCase())&&v!==undefined)env[k]=v
 const fixed={...env,TEMP:temp,TMP:temp,GOPROXY:'off',GOSUMDB:'off',GOTOOLCHAIN:'local',GOMAXPROCS:'2',CGO_ENABLED:'0',GOWORK:'off',GOFLAGS:''}
 const paths=JSON.parse(execFileSync('go',['env','-json','GOCACHE','GOMODCACHE','GOPATH'],{env:fixed,cwd,encoding:'utf8',timeout:8000,windowsHide:true}))
 assert.ok(typeof paths.GOCACHE==='string'&&typeof paths.GOMODCACHE==='string'&&existsSync(paths.GOCACHE)&&existsSync(paths.GOMODCACHE),'local Go cache required')
 return {...fixed,GOCACHE:paths.GOCACHE,GOMODCACHE:paths.GOMODCACHE,GOPATH:paths.GOPATH}
}
export function compileVariant(scratch:string,sourceInput:string,role:'fault'|'repaired',expectedInputHash?:string){
 const healthy=baseFixture(scratch),input=realpathSync.native(sourceInput),rows=inventory(input)
 if(expectedInputHash)assert.equal(invHash(rows),expectedInputHash)
 const parent=variantParent(scratch),root=join(parent,role+'-'+Date.now()+'-'+randomUUID().slice(0,8))
 mkdirSync(root);const source=join(root,'backend');copySource(input,source)
 const sourceBefore=inventory(source),temp=join(root,'temp');mkdirSync(temp)
 const exe=join(root,'aevia-backend.exe'),env=goEnv(temp,source),start=performance.now()
 // No inherited credential/config or module download.
 const build=spawnSync('go',['build','-mod=readonly','-p','2','-trimpath','-o',exe,'./cmd/aevia-backend'],{cwd:source,env,encoding:'utf8',windowsHide:true,timeout:90000,maxBuffer:262144})
 assert.ok(!build.error,build.error?.message);assert.equal(build.status,0,(build.stdout+build.stderr).slice(-1800))
 assert.equal(invHash(inventory(source)),invHash(sourceBefore),'build wrote source or lockfile')
 const stat=lstatSync(exe);assert.ok(stat.isFile()&&!stat.isSymbolicLink()&&stat.size<=40*1024*1024)
 const t=realpathSync.native(temp);assert.equal(t,temp);assert.equal(dirname(t),root);assert.ok(!lstatSync(t).isSymbolicLink())
 // Go cleans its own temporary files. Refuse to remove unexpected outputs.
 assert.equal(readdirSync(t).length,0,'unexpected Go temporary files; preserve')
 rmdirSync(t)
 const receipt={schema:'traceglint.aevia-repair-variant.v1',role,baseHead:healthy.base.head,baseSourceArchiveSHA256:healthy.base.sourceArchiveSHA256,baseBackendSHA256:healthy.base.backendSHA256,baseReceiptSHA256:healthy.baseReceiptSHA256,baseTreeSHA256:healthy.treeSHA256,sourceTreeSHA256:invHash(sourceBefore),sourceFiles:sourceBefore.length,changedFromHealthy:changedFiles(healthy.rows,sourceBefore),backendSHA256:digest(readFileSync(exe)),backendBytes:stat.size,offlineBuild:true,buildMs:Math.round(performance.now()-start),created:new Date().toISOString()}
 const file=join(root,'receipt.json');writeFileSync(file,JSON.stringify(receipt,null,2)+'\n',{flag:'wx'})
 return {root,file,source,exe,receipt}
}
export function makeFault(scratch:string){
 const healthy=baseFixture(scratch),temp=join(variantParent(scratch),'fault-source-'+Date.now()+'-'+randomUUID().slice(0,8));mkdirSync(temp)
 const source=join(temp,'backend');copySource(healthy.source,source)
 const path=join(source,'internal','room','sequencing.go'),s=readFileSync(path,'utf8')
 const line='\ta.broadcastExcept(exclude, json, binary)';assert.equal(s.indexOf(line),s.lastIndexOf(line));assert.ok(s.includes(line))
 const nl=s.includes('\r\n')?'\r\n':'\n'
 const next=s.replace(line,['\tif typ != "push-cmd" {','\t\t'+line.trim(),'\t}'].join(nl))
 assert.notEqual(next,s);writeFileSync(path,next)
 const faulty=inventory(source);assert.deepEqual(changedFiles(healthy.rows,faulty),['internal/room/sequencing.go'])
 const result=compileVariant(scratch,source,'fault',invHash(faulty))
 // Preserve this source until qualification/kit cloning; all outputs ignored.
 return result
}
export function validateVariant(scratch:string,receiptPath:string){
 const healthy=baseFixture(scratch),file=realpathSync.native(receiptPath);assert.equal(file,receiptPath);assert.equal(basename(file),'receipt.json')
 const root=dirname(file),parent=dirname(root);assert.equal(parent,join(scratch,'repair-variants'));assert.match(basename(root),/^(fault|repaired)-\d{13}-[a-f0-9]{8}$/)
 const receipt=JSON.parse(readFileSync(file,'utf8'));assert.equal(receipt.schema,'traceglint.aevia-repair-variant.v1');assert.ok(['fault','repaired'].includes(receipt.role));assert.ok(basename(root).startsWith(receipt.role+'-'))
 assert.equal(receipt.baseHead,healthy.base.head);assert.equal(receipt.baseSourceArchiveSHA256,healthy.base.sourceArchiveSHA256);assert.equal(receipt.baseBackendSHA256,healthy.base.backendSHA256);assert.equal(receipt.baseReceiptSHA256,healthy.baseReceiptSHA256);assert.equal(receipt.baseTreeSHA256,healthy.treeSHA256);assert.equal(receipt.offlineBuild,true)
 const source=join(root,'backend'),rows=inventory(source);assert.equal(receipt.sourceTreeSHA256,invHash(rows));assert.equal(receipt.sourceFiles,rows.length);assert.deepEqual(receipt.changedFromHealthy,changedFiles(healthy.rows,rows))
 if(receipt.role==='fault')assert.deepEqual(receipt.changedFromHealthy,['internal/room/sequencing.go'])
 const exe=join(root,'aevia-backend.exe');assert.equal(realpathSync.native(exe),exe);assert.ok(!lstatSync(exe).isSymbolicLink());assert.equal(lstatSync(exe).size,receipt.backendBytes);assert.equal(digest(readFileSync(exe)),receipt.backendSHA256)
 return {root,file,source,exe,receipt}
}
export function roomTests(scratch:string,receiptPath:string){
 const v=validateVariant(scratch,receiptPath),temp=join(v.root,'room-test-temp')
 assert.ok(!existsSync(temp));mkdirSync(temp);const env=goEnv(temp,v.source),started=performance.now()
 const r=spawnSync('go',['test','-mod=readonly','-p','2','-count=1','./internal/room'],{cwd:v.source,env,encoding:'utf8',windowsHide:true,timeout:90000,maxBuffer:262144})
 assert.equal(sourceTreeHash(inventory(v.source)),v.receipt.sourceTreeSHA256,'tests wrote source')
 assert.equal(realpathSync.native(temp),temp);assert.equal(dirname(temp),v.root);assert.ok(!lstatSync(temp).isSymbolicLink())
 if(readdirSync(temp).length===0)rmdirSync(temp)
 const output=(r.stdout??'')+(r.stderr??'')
 const report={pass:!r.error&&r.status===0,exit:r.status,error:r.error?.message??null,output:output.slice(-6000),elapsedMs:Math.round(performance.now()-started),sourceTreeSHA256:v.receipt.sourceTreeSHA256,backendSHA256:v.receipt.backendSHA256}
 writeFileSync(join(v.root,'room-test-receipt.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'})
 return report
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 assert.equal(process.argv[2],'--make-fault');assert.equal(process.argv.length,4)
 const v=makeFault(realpathSync.native(process.argv[3]));console.log(JSON.stringify({root:v.root,receipt:v.file,role:v.receipt.role,sourceTreeSHA256:v.receipt.sourceTreeSHA256,backendSHA256:v.receipt.backendSHA256,backendBytes:v.receipt.backendBytes,buildMs:v.receipt.buildMs}))
}
