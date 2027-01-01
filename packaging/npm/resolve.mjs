import {createReadStream} from 'node:fs'
import {lstat,realpath} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {basename} from 'node:path'
import identity from './native-target.json' with {type:'json'}
// This wrapper's own package pins one reviewed native binary. Never trust a
// digest supplied by the native dependency itself, PATH or the environment.
const target=Object.freeze({...identity})
export const nativeRelease=Object.freeze({release:target.release,platform:target.platform,arch:target.arch,sha256:target.sha256,bytes:target.bytes})
const refuse=code=>{const e=new Error(code);e.code=code;throw e}
export async function nativeBinaryPath(){
 if(target.platform!=='win32'||target.arch!=='x64'||target.name!=='traceglint-native-win32-x64'||typeof target.release!=='string'||!/^([a-f0-9]{64})$/.test(target.sha256)||!Number.isSafeInteger(target.bytes)||target.bytes<=0||target.bytes>=10_000_000)refuse('INVALID_NATIVE')
 if(process.platform!==target.platform||process.arch!==target.arch)refuse('UNSUPPORTED_PLATFORM')
 let path;try{const candidate=fileURLToPath(import.meta.resolve(target.name+'/binary'));if(basename(candidate)!=='traceglint.exe')refuse('INVALID_NATIVE');const st=await lstat(candidate)
  if(!st.isFile()||st.size!==target.bytes)refuse('INVALID_NATIVE');path=await realpath(candidate)
 }catch(e){if(e.code==='INVALID_NATIVE')throw e;refuse('NATIVE_PACKAGE_MISSING')}
 const sha=createHash('sha256');try{for await(const b of createReadStream(path,{highWaterMark:65536}))sha.update(b)}catch{refuse('INVALID_NATIVE')}
 if(sha.digest('hex')!==target.sha256)refuse('NATIVE_HASH_MISMATCH')
 return path
}
