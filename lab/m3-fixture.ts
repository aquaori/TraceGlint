import {createHash} from 'node:crypto'
import {writeFileSync,mkdirSync} from 'node:fs'
import {setTimeout as delay} from 'node:timers/promises'
import {fixture} from './browser.ts'
const sha=(s:string)=>createHash('sha256').update(s).digest('hex')
export async function debugFixture(){
 const generated=['window.runSample=function handleValue(maybe){','const result=maybe===null?3:5;','document.querySelector("output").textContent=String(result);','return result;','};','void fetch("/ready");','//# sourceMappingURL=/bundle.js.map'].join('\n')
 const map=JSON.stringify({version:3,file:'bundle.js',sources:['src/state.ts'],sourcesContent:['FAKE_SECRET fixture-only source material'],names:[],mappings:'AAAA;AACA;AACA;AACA;AACA'})
 let stale=false,ready=0
 const lab=await fixture((q,r)=>{r.setHeader('Cache-Control','no-store')
  if(q.url==='/bundle.js')return r.writeHead(200,{'Content-Type':'text/javascript'}).end(generated)
  if(q.url==='/bundle.js.map')return r.writeHead(200,{'Content-Type':'application/json'}).end(stale?map+' ':map)
  if(q.url==='/ready'){ready++;return r.writeHead(204).end()}
  r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><output>ready</output><script src="/bundle.js"></script>')
 })
 mkdirSync('output',{recursive:true})
 const manifest={generated:'/bundle.js',generatedSha256:sha(generated),map:'/bundle.js.map',mapSha256:sha(map)}
 const path='output/m3-build-manifest-'+Date.now()+'.json',bad=path.replace('.json','-stale.json')
 writeFileSync(path,JSON.stringify(manifest),{flag:'wx'});writeFileSync(bad,JSON.stringify({...manifest,generatedSha256:'0'.repeat(64)}),{flag:'wx'})
 return {lab,path,bad,manifest,setStale:(v:boolean)=>{stale=v},ready:()=>ready,waitNew:async(before:number)=>{for(let i=0;i<100&&ready<=before;i++)await delay(25);if(ready<=before)throw Error('fixture script never ran')}}
}
