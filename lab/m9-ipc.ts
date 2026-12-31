// Local transport parser guards, plus real browser parity in the SDK installation suite.
// This is a synthetic socket peer on an ephemeral loopback port, NOT a real capture oracle.
import assert from 'node:assert/strict'
import {createServer,type Socket} from 'node:net'
import {once} from 'node:events'
import {createHash,randomUUID} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {openEvidenceReader,EvidenceError} from '../sdk/evidence.mjs'
import {bin} from './client.ts'
const sha=createHash('sha256').update(readFileSync(bin)).digest('hex'),key=randomUUID(),calls:string[][]=[],sockets=new Set<Socket>()
let mode='split'
const summary={schema:'traceglint.summary.v1',run:1,epochs:1,state:'done',status:'ok',cleanup:true,counts:{requests:1,console:0,httpErrors:1,finished:1,redirects:0,cancelled:0,failed:0},coverage:{dropped:0,gaps:0,pending:0,excluded:0},scope:{mainFrame:true,additionalOrigin:false,integerCodeRequested:false},businessVerdict:'unknown'}
const server=createServer(sock=>{
 sockets.add(sock);sock.once('close',()=>sockets.delete(sock));let raw=''
 sock.on('data',b=>{raw+=b.toString('utf8');if(!raw.endsWith('\n'))return;const [auth,args]=JSON.parse(raw);if(auth!==key){sock.end();return}
  assert.deepEqual(args,['export','1']);calls.push(args)
  if(mode==='hang')return
  if(mode==='end'){sock.end();return}
  if(mode==='oversized'){sock.end('x'.repeat(8193)+'\n');return}
  if(mode==='multi'){sock.end(JSON.stringify(summary)+'\n{}\n');return}
  if(mode==='utf8'){sock.end(Buffer.from([0x7b,0xc3,0x0a]));return}
  if(mode==='partial-frame'){sock.end(JSON.stringify(summary));return}
  if(mode==='spoofed-run'){sock.end(JSON.stringify({...summary,run:2})+'\n');return}
  const msg=JSON.stringify(summary)+'\n';sock.write(msg.slice(0,19));setTimeout(()=>sock.end(msg.slice(19)),20)
 })
})
server.listen(0,'127.0.0.1');await once(server,'listening');const addr=server.address();assert.ok(addr&&typeof addr!=='string')
const session=addr.port+'.'+key,opts={executable:bin,sha256:sha,session,runs:[1]},reader=await openEvidenceReader(opts),report:any[]=[]
const reject=(code:string)=>(e:any)=>e instanceof EvidenceError&&e.code===code&&!String(e.message).includes(key)
try{
 assert.equal((await reader.summary(1)).counts.httpErrors,1);report.push({mode:'split',valid:true})
 let n=calls.length;await assert.rejects(reader.summary(2),reject('RUN_NOT_GRANTED'));assert.equal(calls.length,n)
 const invalid=await openEvidenceReader({...opts,session:addr.port+'.'+randomUUID()});try{await assert.rejects(invalid.summary(1),reject('TIMEOUT'))}finally{invalid.close()}assert.equal(calls.length,n)
 for(const [scenario,code]of [['oversized','INVALID_EVIDENCE'],['multi','INVALID_EVIDENCE'],['utf8','INVALID_EVIDENCE'],['partial-frame','INVALID_EVIDENCE'],['spoofed-run','INVALID_EVIDENCE'],['end','TIMEOUT'],['hang','TIMEOUT']]){
  mode=scenario;const start=performance.now();await assert.rejects(reader.summary(1),reject(code));report.push({mode,code,wallMs:performance.now()-start})
 }
 mode='split';const four=Array.from({length:4},()=>reader.summary(1));await assert.rejects(reader.summary(1),reject('READER_BUSY'));assert.equal((await Promise.all(four)).length,4)
 reader.close();await assert.rejects(reader.summary(1),reject('CLOSED'));await assert.rejects(openEvidenceReader({...opts,transport:'bad' as any}),reject('INVALID_CONFIG'));await assert.rejects(openEvidenceReader({...opts,sha256:'0'.repeat(64)}),reject('BINARY_MISMATCH'))
 const f='output/m9-ipc-'+Date.now()+'.json';writeFileSync(f,JSON.stringify({utc:new Date().toISOString(),sha256:sha,syntheticFramePeer:true,authenticationAndAllowlistRefused:true,concurrentReaderCap:true,closedRefused:true,wrongDigestRefused:true,delivery:report},null,2)+'\n',{flag:'wx'});console.log(f,report.map(x=>[x.mode,x.code??'ok']))
}finally{reader.close();for(const s of sockets)s.destroy();server.close();await once(server,'close')}
