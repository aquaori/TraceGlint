// Read a pinned independent distribution from an explicitly configured local checkout; no network.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import type {IncomingMessage,ServerResponse} from 'node:http'
const checkout=process.env.TRACEGLINT_TODOMVC_GIT;if(!checkout)throw Error('Optional official TodoMVC Git fixture not configured.')
const commit='ff43b02e59dfa604386bb382034b2cd07c2bcd8a',pins:Record<string,string>={"index.html":"0ca3f66d8bc9646cd5a565ef305875660270b53c","app.js":"c4bc5924db337b2cfe37f284c9892e2091206745","store.js":"2493c12aa2cf14ac5a8b6a8e1c89e07f34dc0259","controller.js":"229b19dde9700b91898ba1b23f1faad31e384f07","view.js":"b34323332f9f72c2719b64f0723d4dd70aa55e5b","model.js":"2268fe853901948354b96904dfb6e4b467ddffca","helpers.js":"de93a88f2dca3b777d9478e4750487f45aa20e3d","template.js":"fca160f3ba26ddcd5dcc8c6ff0574b6ed2bb5dbe","base.css":"da65968a7347fa325c9e59c125be2a2538a2e8ac","index.css":"fcc3da583a420a2c423e86ed1e512d4453e76af7"},cache=new Map<string,Buffer>(),env={...process.env,GIT_NO_LAZY_FETCH:'1',GIT_TERMINAL_PROMPT:'0'},sha=(b:Buffer)=>createHash('sha256').update(b).digest('hex')
const blob=(path:string,object:string)=>{const bytes=execFileSync('git',['--no-lazy-fetch','-C',checkout,'show',commit+':'+path],{env,windowsHide:true,timeout:8000,maxBuffer:65536});assert.equal(createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex'),object);return bytes}
const license=blob('license.md','9275d4371020294b6a107e454a0d1819f8b71c31');assert.ok(license.includes('MIT License'))
for(const [f,obj]of Object.entries(pins))cache.set(f,blob('examples/javascript-es5/dist/'+f,obj))
export {cache,commit,sha,license};
export function todoHandler(onRequest:(path:string)=>void){return (req:IncomingMessage,res:ServerResponse)=>{const path=(req.url??'/').slice(1)||'index.html';onRequest(path);res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'")
 if(path==='base.js'){res.writeHead(200,{'Content-Type':'text/javascript'}).end('/* unrelated upstream website analytics/sidebar intentionally not served */');return}
 if(path==='favicon.ico'){res.writeHead(204).end();return}if(!cache.has(path)){res.writeHead(404).end();return}res.writeHead(200,{'Content-Type':path.endsWith('.html')?'text/html':path.endsWith('.css')?'text/css':'text/javascript'}).end(cache.get(path))}}
