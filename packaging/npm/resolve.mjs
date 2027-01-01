import {createReadStream,constants} from 'node:fs'
import {lstat,realpath,access} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {basename} from 'node:path'
import identity from './native-target.json' with {type:'json'}

// The wrapper owns the pins; never trust native dependency metadata, PATH,
// an environment override, arbitrary manifest package names or executable paths.
const known=Object.freeze({
 'win32-x64':Object.freeze({platform:'win32',arch:'x64',name:'traceglint-native-win32-x64',binary:'traceglint.exe'}),
 'linux-x64':Object.freeze({platform:'linux',arch:'x64',name:'traceglint-native-linux-x64',binary:'traceglint'}),
 'darwin-arm64':Object.freeze({platform:'darwin',arch:'arm64',name:'traceglint-native-darwin-arm64',binary:'traceglint'})
})
const obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)
const fields=(v,keys)=>obj(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k))
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)
const size=v=>Number.isSafeInteger(v)&&v>0&&v<10_000_000
const release=v=>typeof v==='string'&&/^[A-Za-z0-9._-]{1,100}$/.test(v)
const version=v=>typeof v==='string'&&/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(v)&&v.length<=100
const commit=v=>typeof v==='string'&&/^[a-f0-9]{40}$/.test(v)
const refuse=code=>{const e=new Error(code);e.code=code;throw e}
function validated(v){
 if(fields(v,['release','platform','arch','name','sha256','bytes'])&&release(v.release)&&v.platform==='win32'&&v.arch==='x64'&&v.name===known['win32-x64'].name&&digest(v.sha256)&&size(v.bytes)){
  return {release:v.release,targets:{'win32-x64':{...known['win32-x64'],sha256:v.sha256,bytes:v.bytes}}}
 }
 if(!fields(v,['schema','release','version','commit','targets'])||v.schema!=='traceglint.native-targets.v2'||!release(v.release)||!version(v.version)||!commit(v.commit)||!obj(v.targets)||Object.keys(v.targets).length<1||Object.keys(v.targets).length>3)return null
 const targets={}
 for(const [key,value] of Object.entries(v.targets)){
  const expected=Object.hasOwn(known,key)?known[key]:null
  if(!expected||!fields(value,['name','binary','sha256','bytes'])||value.name!==expected.name||value.binary!==expected.binary||!digest(value.sha256)||!size(value.bytes))return null
  targets[key]={...expected,sha256:value.sha256,bytes:value.bytes}
 }
 return {release:v.release,version:v.version,commit:v.commit,targets}
}
const parsed=validated(identity),key=process.platform+'-'+process.arch
const target=parsed&&Object.hasOwn(parsed.targets,key)?Object.freeze(parsed.targets[key]):null
// On unsupported platforms, the release metadata explicitly lacks a selected
// digest. Legacy Windows alpha retains the same identity on Windows.
export const nativeRelease=Object.freeze({
 release:parsed?.release??null,...(parsed?.version?{version:parsed.version,commit:parsed.commit}:{}),
 platform:process.platform,arch:process.arch,available:target!==null,
 sha256:target?.sha256??null,bytes:target?.bytes??null
})
export async function nativeBinaryPath(){
 if(!parsed)refuse('INVALID_NATIVE')
 if(!target)refuse('UNSUPPORTED_PLATFORM')
 let path
 try{
  const candidate=fileURLToPath(import.meta.resolve(target.name+'/binary'))
  if(basename(candidate)!==target.binary)refuse('INVALID_NATIVE')
  const st=await lstat(candidate)
  if(!st.isFile()||st.size!==target.bytes)refuse('INVALID_NATIVE')
  path=await realpath(candidate)
 }catch(e){if(e.code==='INVALID_NATIVE')throw e;refuse('NATIVE_PACKAGE_MISSING')}
 if(target.platform!=='win32'){
  try{await access(path,constants.X_OK)}catch{refuse('NATIVE_NOT_EXECUTABLE')}
 }
 const sha=createHash('sha256');try{for await(const b of createReadStream(path,{highWaterMark:65536}))sha.update(b)}catch{refuse('INVALID_NATIVE')}
 if(sha.digest('hex')!==target.sha256)refuse('NATIVE_HASH_MISMATCH')
 return path
}
