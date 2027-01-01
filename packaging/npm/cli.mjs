#!/usr/bin/env node
import {spawn} from 'node:child_process'
import {nativeBinaryPath} from './resolve.mjs'
try{
 const path=await nativeBinaryPath(),child=spawn(path,process.argv.slice(2),{shell:false,windowsHide:true,stdio:'inherit'})
 child.once('error',()=>{process.stderr.write('TraceGlint: native process could not start.\n');process.exitCode=1})
 child.once('close',(code,signal)=>{process.exitCode=code??(signal?1:0)})
}catch(e){process.stderr.write('TraceGlint: '+(['UNSUPPORTED_PLATFORM','INVALID_NATIVE','NATIVE_PACKAGE_MISSING','NATIVE_HASH_MISMATCH','NATIVE_NOT_EXECUTABLE'].includes(e.code)?e.code:'NATIVE_UNAVAILABLE')+'; no network fallback.\n');process.exitCode=2}
