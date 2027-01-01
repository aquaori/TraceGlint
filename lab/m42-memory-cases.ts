import assert from 'node:assert/strict'
import type {Page} from 'playwright-core'
import {readFileSync,openSync,writeSync,closeSync} from 'node:fs'
import {cache,sha} from './todomvc-resources.ts'
import {readModel,exactView} from './m40-performance-cases.ts'
export const orig=cache.get('view.js')!.toString('utf8')
function replaceOnce(source:string,from:string,to:string){assert.equal(source.split(from).length,2);return source.replace(from,to)}
function variant(fixed:boolean){
 let v=replaceOnce(orig,'    View.prototype._removeItem = function (id) {',`    function ResponsiveHint(row) {
        this.row = row;
        this.label = qs("label", row);
        this.onResize = this.update.bind(this);
        window.addEventListener("resize", this.onResize);
        this.update();
    }

    ResponsiveHint.prototype.update = function () {
        this.label.title = window.innerWidth < 700 ? this.label.textContent : "";
    };

    View.prototype._removeItem = function (id) {`)
 if(fixed)v=replaceOnce(v,'        if (elem)\n            this.$todoList.removeChild(elem);',`        if (elem) {
            if (elem.responsiveHint) {
                window.removeEventListener("resize", elem.responsiveHint.onResize);
                delete elem.responsiveHint;
            }
            this.$todoList.removeChild(elem);
        }`)
 v=replaceOnce(v,'            label.textContent = title;',`            label.textContent = title;
            if (listItem.responsiveHint) listItem.responsiveHint.update();`)
 v=replaceOnce(v,'        element.replaceChildren(...parsedDocument.body.childNodes);',`${fixed?`        if (element === this.$todoList) {
            Array.prototype.forEach.call(element.children, function (row) {
                if (row.responsiveHint) {
                    window.removeEventListener("resize", row.responsiveHint.onResize);
                    delete row.responsiveHint;
                }
            });
        }
`:''}        element.replaceChildren(...parsedDocument.body.childNodes);
        if (element === this.$todoList) {
            Array.prototype.forEach.call(element.children, function (row) {
                row.responsiveHint = new ResponsiveHint(row);
            });
        }`)
 return Buffer.from(v)
}
export const faulty=variant(false),reference=variant(true)
export function serving(source:()=>Buffer){return (q:any,r:any)=>{
 const name=(q.url??'/').slice(1)||'index.html'
 r.setHeader('Cache-Control','no-store')
 r.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'")
 if(name==='base.js')return r.writeHead(200,{'Content-Type':'text/javascript'}).end('/* unrelated website script omitted */')
 if(name==='favicon.ico')return r.writeHead(204).end()
 const file=name==='view.js'?source():cache.get(name);if(!file)return r.writeHead(404).end()
 r.writeHead(200,{'Content-Type':name.endsWith('.html')?'text/html':name.endsWith('.css')?'text/css':'text/javascript'}).end(file)
}}
export function parseHeap(p:string){
 const b=readFileSync(p);assert.ok(b.length<=16*1048576)
 const h=JSON.parse(b.toString('utf8')),m=h.snapshot.meta,nf=m.node_fields,nt=m.node_types[nf.indexOf('type')],width=nf.length
 const counts:Record<string,number>={},detached:Record<string,number>={},size:Record<string,number>={}
 for(let i=0;i<h.nodes.length;i+=width){
  const t=nt[h.nodes[i+nf.indexOf('type')]],name=h.strings[h.nodes[i+nf.indexOf('name')]]
  if((t==='object'||t==='native')&&['ResponsiveHint','HTMLLIElement','HTMLLabelElement','Window','Controller'].includes(name)){
   const key=t+':'+name;counts[key]=(counts[key]??0)+1;size[key]=(size[key]??0)+h.nodes[i+nf.indexOf('self_size')]
   if(nf.includes('detachedness')&&h.nodes[i+nf.indexOf('detachedness')]===2)detached[key]=(detached[key]??0)+1
  }
 }
 return {sha256:sha(b),bytes:b.length,nodes:h.snapshot.node_count,edges:h.snapshot.edge_count,counts,detached,size}
}
export async function windowListeners(page:Page){
 const cd=await page.context().newCDPSession(page);let id:string|undefined
 try{
  const v=await cd.send('Runtime.evaluate',{expression:'window',objectGroup:'tg-memory-qualify'});id=v.result.objectId;assert.ok(id)
  const {listeners}=await cd.send('DOMDebugger.getEventListeners',{objectId:id});return listeners.filter(l=>l.type==='resize').length
 }finally{if(id)await cd.send('Runtime.releaseObjectGroup',{objectGroup:'tg-memory-qualify'}).catch(()=>{});await cd.detach()}
}
export async function hints(page:Page,small:boolean){
 await page.setViewportSize({width:small?640:960,height:720})
 await page.waitForFunction(s=>[...document.querySelectorAll<HTMLLabelElement>('.todo-list li label')].every(e=>e.title===(s?e.textContent:'')),small)
 return page.locator('.todo-list li label').evaluateAll(x=>x.map(e=>[e.textContent,(e as HTMLLabelElement).title]))
}
export async function cycle(page:Page,expected:Awaited<ReturnType<typeof readModel>>){
 for(const route of ['Active','Completed','All'] as const){
  await page.getByRole('link',{name:route,exact:true}).click()
  const ids=expected.filter(x=>route==='All'||x.completed===(route==='Completed')).map(x=>x.id)
  await page.waitForFunction(ids=>JSON.stringify([...document.querySelectorAll('.todo-list li')].map(e=>Number(e.getAttribute('data-id'))))===JSON.stringify(ids),ids)
  await exactView(page,expected,route.toLowerCase() as 'all'|'active'|'completed')
 }
}
export async function explicitGC(page:Page){
 const cd=await page.context().newCDPSession(page)
 try{await cd.send('HeapProfiler.enable');await cd.send('HeapProfiler.collectGarbage');await cd.send('HeapProfiler.disable')}
 finally{await cd.detach()}
}

// Direct capture uses the actual selected CDP session; same GC policy as
// the official page's pre-snapshot collection. Raw budget enforced on chunks.
export async function directHeap(page:Page,path:string){
 const cd=await page.context().newCDPSession(page);let fd:number|undefined,n=0,chunks=0,carry='',problem:Error|undefined,active=false
 try{
  await cd.send('HeapProfiler.enable');active=true
  await cd.send('HeapProfiler.collectGarbage')
  fd=openSync(path,'wx')
  const chunk=(v:{chunk:string})=>{
   if(problem)return
   try{
    let s=carry+v.chunk;carry=''
    if(s.length&&/[\uD800-\uDBFF]/.test(s.at(-1)!)){carry=s.at(-1)!;s=s.slice(0,-1)}
    const b=Buffer.from(s);n+=b.length;chunks++;assert.ok(n<=16*1048576)
    let i=0;while(i<b.length){const w=writeSync(fd!,b,i,b.length-i);assert.ok(w>0);i+=w}
   }catch(e){problem=e as Error}
  }
  cd.on('HeapProfiler.addHeapSnapshotChunk',chunk)
  try{await cd.send('HeapProfiler.takeHeapSnapshot',{reportProgress:false,captureNumericValue:false,exposeInternals:false})}finally{cd.off('HeapProfiler.addHeapSnapshotChunk',chunk)}
  if(problem)throw problem
  assert.ok(!carry&&n>0&&chunks>0);await cd.send('HeapProfiler.disable');active=false
  return {bytes:n,chunks,explicitGC:true}
 }finally{
  if(fd!==undefined)closeSync(fd)
  if(active)await cd.send('HeapProfiler.disable').catch(()=>{})
  await cd.detach()
 }
}
