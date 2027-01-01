import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,realpathSync,mkdtempSync,unlinkSync,rmdirSync} from 'node:fs'
import {join,dirname,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {spawnSync} from 'node:child_process'
const out=realpathSync.native('output'),dir=mkdtempSync(join(out,'m44-manifest-test-')),source=readFileSync('packaging/npm/resolve.mjs'),legacy=JSON.parse(readFileSync('packaging/npm/native-target.json','utf8')),hash='a'.repeat(64),commit='b'.repeat(40)
const platforms={
 'win32-x64':{name:'traceglint-native-win32-x64',binary:'traceglint.exe',bytes:1234,sha256:hash},
 'linux-x64':{name:'traceglint-native-linux-x64',binary:'traceglint',bytes:1234,sha256:hash},
 'darwin-arm64':{name:'traceglint-native-darwin-arm64',binary:'traceglint',bytes:1234,sha256:hash}
}
const m={schema:'traceglint.native-targets.v2',release:'local-candidate-123',version:'0.1.0-dev.b123',commit,targets:platforms}
const paths=[join(dir,'resolve.mjs'),join(dir,'native-target.json')]
writeFileSync(paths[0],source)
const rows:any[]=[]
function run(name:string,manifest:any,platform:string,arch:string,code:string,available=false){
 writeFileSync(paths[1],JSON.stringify(manifest))
 const script=`Object.defineProperty(process,'platform',{value:${JSON.stringify(platform)}});Object.defineProperty(process,'arch',{value:${JSON.stringify(arch)}});const m=await import(${JSON.stringify(pathToFileURL(paths[0]).href)});try{await m.nativeBinaryPath();console.log(JSON.stringify({code:'unexpected-success'}))}catch(e){console.log(JSON.stringify({code:e.code,identity:m.nativeRelease}))}`
 const p=spawnSync(process.execPath,['--input-type=module','-e',script],{encoding:'utf8',timeout:10000,windowsHide:true,maxBuffer:8192});assert.equal(p.status,0,p.stderr)
 const actual=JSON.parse(p.stdout);assert.equal(actual.code,code,name);assert.equal(actual.identity.available,available,name)
 if(available){assert.equal(actual.identity.platform,platform);assert.equal(actual.identity.arch,arch);assert.equal(actual.identity.sha256,manifest===legacy?legacy.sha256:hash)}
 else{assert.equal(actual.identity.sha256,null);assert.equal(actual.identity.bytes,null)}
 rows.push({name,platform,arch,code,available})
}
try{
 // Only select metadata/missing-package refusals. No fake native binaries,
 // no execution under a simulated platform, no claim of live support.
 run('historical fixed alpha','release' in legacy?legacy:{},'win32','x64','NATIVE_PACKAGE_MISSING',true)
 run('legacy unsupported','release' in legacy?legacy:{},'linux','x64','UNSUPPORTED_PLATFORM')
 run('fixed Windows mapping',m,'win32','x64','NATIVE_PACKAGE_MISSING',true)
 run('fixed Linux mapping',m,'linux','x64','NATIVE_PACKAGE_MISSING',true)
 run('fixed macOS mapping',m,'darwin','arm64','NATIVE_PACKAGE_MISSING',true)
 run('unsupported arch',m,'linux','arm64','UNSUPPORTED_PLATFORM')
 run('missing qualified target',{...m,targets:{'win32-x64':platforms['win32-x64']}},'darwin','arm64','UNSUPPORTED_PLATFORM')
 run('invalid package name',{...m,targets:{...platforms,'win32-x64':{...platforms['win32-x64'],name:'some-untrusted-package'}}},'win32','x64','INVALID_NATIVE')
 run('invalid binary path',{...m,targets:{...platforms,'linux-x64':{...platforms['linux-x64'],binary:'../arbitrary'}}},'linux','x64','INVALID_NATIVE')
 run('unknown target key',{...m,targets:{'linux-arm64':platforms['linux-x64']}},'linux','arm64','INVALID_NATIVE')
 run('unverified source commit',{...m,commit:null},'win32','x64','INVALID_NATIVE')
 run('bad version',{...m,version:'latest'},'win32','x64','INVALID_NATIVE')
 run('bad native digest',{...m,targets:{...platforms,'darwin-arm64':{...platforms['darwin-arm64'],sha256:'bad'}}},'darwin','arm64','INVALID_NATIVE')
 run('over budget',{...m,targets:{...platforms,'win32-x64':{...platforms['win32-x64'],bytes:10_000_000}}},'win32','x64','INVALID_NATIVE')
 run('unexpected field',{...m,download:'https://example.invalid'},'win32','x64','INVALID_NATIVE')
 const result=join(out,'m44-native-targets-'+Date.now()+'.json');writeFileSync(result,JSON.stringify({utc:new Date().toISOString(),rows,scope:'isolated metadata selection and fail-closed missing package simulation only; actual Windows install separate; Linux/macOS live and executable permission not qualified'},null,2)+'\n',{flag:'wx'});console.log(result,rows.length)
}finally{for(const p of paths){assert.equal(dirname(realpathSync.native(p)),realpathSync.native(dir));unlinkSync(p)}rmdirSync(dir)}
