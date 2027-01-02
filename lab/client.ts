import { promisify } from 'node:util'
import { execFile,spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { createConnection } from 'node:net'
import { once } from 'node:events'
import assert from 'node:assert/strict'

export const bin = resolve(process.env.TRACEGLINT_BIN ?? ('target/debug/traceglint' + (process.platform === 'win32' ? '.exe' : '')))
export function cli(session: string, args: string[], code = 0) {
  const start = performance.now()
  const p = spawnSync(bin, args, {
    env: { ...process.env, TRACEGLINT_SESSION: session }, encoding: 'utf8', timeout: 30000, windowsHide: true
  })
  const ms = performance.now() - start
  if (p.error) throw p.error
  assert.doesNotMatch(p.stdout + p.stderr, /FAKE_SECRET|EXECUTE_THIS/)
  assert.equal(p.status, code, args[0] + ' exit ' + p.status + ' ' + (args[0] === 'attach' && !p.status ? '' : p.stdout) + p.stderr)
  const bytes = Buffer.byteLength(p.stdout)
  assert.ok(bytes <= 8192)
  return { result: JSON.parse(p.stdout), ms, bytes }
}
export function attach(port: number) {
  const { result: { session, pid }, ms } = cli('', ['attach','--port',String(port)])
  const call = (args: string[], code = 0) => cli(session, args, code)
  // A delayed, legitimate status request on the fixture's own connection.
  // Never expose or log the bearer; tests only receive a completion callback.
  async function deferredStatus(){
    const [ipcPort,key]=session.split('.')
    const sock=createConnection({host:'127.0.0.1',port:Number(ipcPort)})
    let reply=''
    const done=new Promise<any>((resolve,reject)=>{
      sock.setTimeout(2000,()=>sock.destroy(new Error('Delayed IPC request timed out')))
      sock.on('error',reject)
      sock.on('data',b=>reply+=b.toString('utf8'))
      sock.on('close',()=>{try{resolve(JSON.parse(reply))}catch{reject(new Error('No delayed IPC reply'))}})
    })
    done.catch(()=>{})
    await once(sock,'connect')
    sock.write('[')
    return ()=>{sock.write(JSON.stringify([key,['status']]).slice(1)+'\n');return done}
  }
  // The origin server lives in this Node process. Some CSS inspection calls
  // ask Chromium to reload stylesheet data. Never block the fixture's event loop.
  const asyncCmd=async(args:string[],code:number|number[]=0)=>{
    let stdout='',stderr='',actual=0
    try{const result=await promisify(execFile)(bin,args,{env:{...process.env,TRACEGLINT_SESSION:session},windowsHide:true,timeout:30000,maxBuffer:16384});stdout=result.stdout;stderr=result.stderr}
    catch(e){const failure=e as {code?:number,stdout?:string,stderr?:string};if(typeof failure.code!=='number')throw e;actual=failure.code;stdout=failure.stdout??'';stderr=failure.stderr??''}
    assert.doesNotMatch(stdout+stderr,/FAKE_SECRET|EXECUTE_THIS/);assert.ok(Array.isArray(code)?code.includes(actual):actual===code,args[0]+' exit '+actual+' '+stdout+stderr);assert.ok(Buffer.byteLength(stdout)<=8192)
    return JSON.parse(stdout)
  }
  return { call, pid, ms, asyncCmd, deferredStatus, mcpEnv:()=>({TRACEGLINT_SESSION:session}), cmd: (args: string[], code = 0) => call(args, code).result }
}

export type Plan = {
  source: 'network.requests' | 'console.events',
  steps: ('count' | {where: [string, string, number | string]} | {sort: [string, 'asc' | 'desc']} |
    {select: string[]} | {take: number} | {expect: [string,string,number|string]})[]
}
export function plan(id: string, input: Plan) {
  return ['plan', id, JSON.stringify(input)]
}
export function batch(id: string, input: Plan[]) {
  return ['batch', id, JSON.stringify(input)]
}
