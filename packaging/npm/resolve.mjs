import {createReadStream} from 'node:fs'
import {lstat,realpath} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {dirname,basename,join} from 'node:path'
// This preview pins the released alpha, not a mutable dev build. No environment or registry fallback.
const target=Object.freeze({platform:'win32',arch:'x64',name:'traceglint-native-win32-x64',sha256:'7410619def5003b09d08c861d96713cf792b8754192e6c9ae56a98258e9b0206',bytes:2272768})
export const nativeRelease=Object.freeze({release:'v0.1.0-alpha',platform:target.platform,arch:target.arch,sha256:target.sha256,bytes:target.bytes})
const refuse=code=>{const e=new Error(code);e.code=code;throw e}
export async function nativeBinaryPath(){
 if(process.platform!==target.platform||process.arch!==target.arch)refuse('UNSUPPORTED_PLATFORM')
 let path;try{const candidate=fileURLToPath(import.meta.resolve(target.name+'/binary'));if(basename(candidate)!=='traceglint.exe')refuse('INVALID_NATIVE');const st=await lstat(candidate)
  if(!st.isFile()||st.size!==target.bytes)refuse('INVALID_NATIVE');path=await realpath(candidate)
 }catch(e){if(e.code==='INVALID_NATIVE')throw e;refuse('NATIVE_PACKAGE_MISSING')}
 const sha=createHash('sha256');try{for await(const b of createReadStream(path,{highWaterMark:65536}))sha.update(b)}catch{refuse('INVALID_NATIVE')}
 if(sha.digest('hex')!==target.sha256)refuse('NATIVE_HASH_MISMATCH')
 return path
}
