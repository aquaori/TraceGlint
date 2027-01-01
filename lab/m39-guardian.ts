// Exercise the launch guardian's independent maximum idle deadline, while
// deliberately keeping the private parent's pipe open. No other Chrome is
// manipulated; its exact new profile and loopback endpoint are inspected.
import assert from 'node:assert/strict'
import {copyFileSync,existsSync,mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync,writeFileSync} from 'node:fs'
import {basename,dirname,join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawn,execFile} from 'node:child_process'
import {createConnection} from 'node:net'
import {once} from 'node:events'
import {promisify} from 'node:util'
import {setTimeout as delay} from 'node:timers/promises'
import {createHash} from 'node:crypto'
import {bin} from './client.ts'

const out=realpathSync.native('output'),dir=mkdtempSync(join(out,'m39-guardian ')),exe=join(dir,'traceglint.exe')
const temp=realpathSync.native(tmpdir()),profiles=()=>readdirSync(temp).filter(x=>/^traceglint-profile-[a-f0-9]{32}$/.test(x)).sort(),before=profiles()
copyFileSync(bin,exe)
const env={...Object.fromEntries(Object.entries(process.env).filter(([k])=>!['path','traceglint_session'].includes(k.toLowerCase()))),Path:join(process.env.SystemRoot??'C:\\Windows','System32')+';'+(process.env.SystemRoot??'C:\\Windows')}
const exec=promisify(execFile),q=(v:string)=>"'"+v.replaceAll("'","''")+"'"
const count=async(command:string)=>Number((await exec('powershell.exe',['-NoProfile','-NonInteractive','-Command',command],{windowsHide:true,timeout:6000})).stdout.trim())
const child=spawn(exe,['__profile_guard'],{env,windowsHide:true,stdio:['pipe','pipe','ignore']})
const ended=once(child,'close');ended.catch(()=>{})
let wire=Buffer.alloc(0);child.stdout!.on('data',buf=>{wire=Buffer.concat([wire,buf])});child.stdin!.on('error',()=>{})
let receipt:any,profile=''
try{
 // TGguard1, mode5, length 1, explicit minimum 2 seconds. There is no file or
 // arbitrary browser command in this internal handoff.
 child.stdin!.write(Buffer.concat([Buffer.from('TGguard1'),Buffer.from([5,1,0,0,0]),Buffer.from('2')]))
 const due=Date.now()+12000
 while(Date.now()<due&&(wire.indexOf(10)<0||wire.length<wire.indexOf(10)+17))await delay(25)
 const line=wire.indexOf(10);assert.ok(line>0&&wire.length>=line+17)
 const port=Number(wire.subarray(0,line).toString('ascii'));assert.ok(Number.isInteger(port)&&port>0)
 const found=profiles().filter(x=>!before.includes(x));assert.equal(found.length,1);profile=found[0]
 assert.equal(dirname(realpathSync.native(join(temp,profile))),temp)
 const t=performance.now()
 console.log('isolated guardian ready; owner deliberately retains its pipe')
 const limit=Date.now()+31000
 while(Date.now()<limit&&child.exitCode===null&&child.signalCode===null)await delay(75)
 if(child.exitCode===null&&child.signalCode===null)throw Error('guardian failed to enforce independent duration')
 const [code]=await ended;assert.equal(code,0)
 const elapsedMs=performance.now()-t;assert.ok(elapsedMs>=20500&&elapsedMs<31000)
 const tail=wire.subarray(line+17).toString('utf8').trim().split('\n').map(s=>s.trim())
 assert.deepEqual(tail,['0']);wire.fill(0)
 assert.equal(existsSync(join(temp,profile)),false)
 assert.equal(await count('@(Get-Process -Name traceglint -ErrorAction SilentlyContinue | Where-Object Path -eq '+q(exe)+').Count'),0)
 assert.equal(await count('@(Get-CimInstance Win32_Process -Filter '+q("Name='chrome.exe' AND CommandLine LIKE '%"+profile+"%'")+').Count'),0)
 assert.equal(await new Promise<boolean>(resolve=>{const s=createConnection({host:'127.0.0.1',port},()=>{s.destroy();resolve(false)});s.setTimeout(1000,()=>{s.destroy();resolve(true)});s.once('error',()=>resolve(true))}),true)
 assert.deepEqual(profiles(),before)
 receipt={utc:new Date().toISOString(),sha256:createHash('sha256').update(readFileSync(bin)).digest('hex'),ttlSeconds:2,independentGraceSeconds:20,elapsedMs,ownerKeptPipeOpen:true,ownerDidNotSignalExit:true,guardExit:0,ownProfileRemoved:true,ownBrowserProcesses:0,ownEndpointClosed:true,previousProfileInventoryUnchanged:true}
}finally{
 child.stdin!.destroy()
 if(child.exitCode===null&&child.signalCode===null){await Promise.race([ended,delay(4000)]);if(child.exitCode===null&&child.signalCode===null){child.kill('SIGKILL');await ended.catch(()=>{})}}
 if(existsSync(dir)&&await count('@(Get-Process -Name traceglint -ErrorAction SilentlyContinue | Where-Object Path -eq '+q(exe)+').Count')===0){const exact=realpathSync.native(dir);assert.equal(dirname(exact),out);assert.ok(basename(exact).startsWith('m39-guardian '));rmSync(exact,{recursive:true,force:false,maxRetries:3,retryDelay:100})}
}
const file='output/m39-guardian-'+Date.now()+'.json';writeFileSync(file,JSON.stringify(receipt,null,2)+'\n',{flag:'wx'});console.log(file,JSON.stringify(receipt))
