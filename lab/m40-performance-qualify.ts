// Private qualification before any independent performance agents are started.
// Real pinned upstream distribution + one disposable reference change. A slow
// actual user action, not a synthetic busy-loop or preselected fake trace.
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {chromium,type Page} from 'playwright-core'
import {cache,commit,sha} from './todomvc-resources.ts'
import {setTimeout as delay} from 'node:timers/promises'
import {writeFileSync,mkdtempSync,realpathSync,readFileSync,existsSync,unlinkSync,rmdirSync} from 'node:fs'
import {join,dirname} from 'node:path'
import {spawnSync} from 'node:child_process'
import {bin} from './client.ts'
import {captureOwnedPage} from '../adapters/playwright/trace.mjs'

const original=new Map(cache),fixed=new Map(cache)
function replace(file:string,old:string,next:string){
 const text=original.get(file)!.toString('utf8');assert.equal(text.split(old).length,2,'unique private reference patch')
 fixed.set(file,Buffer.from(text.replace(old,next)))
}
// This is the untouched upstream app's actual repeated storage/refilter path.
// Reference is a plausible independent improvement, not required to be the
// agent's solution. Keep active DOM nodes and normal single-item actions.
replace('store.js','    Store.prototype.drop = function (callback) {',
'    Store.prototype.removeCompleted = function (callback) {\n        var data = JSON.parse(MemoryStorage[this._dbName]);\n        var removed = [];\n        data.todos = data.todos.filter(function (todo) {\n            if (todo.completed === true) { removed.push(todo.id); return false; }\n            return true;\n        });\n        MemoryStorage[this._dbName] = JSON.stringify(data);\n        callback.call(this, removed);\n    };\n\n    Store.prototype.drop = function (callback) {')
replace('model.js','    Model.prototype.removeAll = function (callback) {','    Model.prototype.removeCompleted = function (callback) {\n        this.storage.removeCompleted(callback);\n    };\n\n    Model.prototype.removeAll = function (callback) {')
const ctrl=original.get('controller.js')!.toString('utf8')
const start=ctrl.indexOf('    Controller.prototype.removeCompletedItems = function () {'),end=ctrl.indexOf('\n    };',start)
assert.ok(start>0&&end>start)
replace('controller.js',ctrl.slice(start,end+7),'    Controller.prototype.removeCompletedItems = function () {\n        var self = this;\n        self.model.removeCompleted(function (ids) {\n            ids.forEach(function (id) {\n                self.view.render("removeItem", id);\n            });\n            self._filter();\n        });\n    };')
const rdir=mkdtempSync(join(realpathSync.native('output'),'m40-qualification-')),tracePath=join(rdir,'original.trace.json')
let active=original
const web=createServer((q,r)=>{
 const path=(q.url??'/').slice(1)||'index.html';r.setHeader('Cache-Control','no-store')
 r.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'")
 if(path==='base.js'){r.writeHead(200,{'Content-Type':'text/javascript'}).end('/* unrelated upstream website sidebar not served */');return}
 if(path==='favicon.ico'){r.writeHead(204).end();return}
 if(!active.has(path)){r.writeHead(404).end();return}
 r.writeHead(200,{'Content-Type':path.endsWith('.html')?'text/html':path.endsWith('.css')?'text/css':'text/javascript'}).end(active.get(path))
})
web.listen(0,'127.0.0.1');await once(web,'listening')
const origin='http://127.0.0.1:'+(web.address() as any).port
const server=await chromium.launchServer({channel:'chrome',headless:true,chromiumSandbox:true,host:'127.0.0.1'})
const browser=await chromium.connect(server.wsEndpoint())
const hash=sha(readFileSync(bin)),rows:any[]=[]
type Todo={title:string,id:number,completed:boolean}
const model=(p:Page)=>p.evaluate(()=>{let items:any[]=[];const s=new (window as any).app.Store('javascript-es5');s.findAll((x:any[])=>{items=x});return items}) as Promise<Todo[]>
const dom=(p:Page)=>p.locator('.todo-list li').evaluateAll(items=>items.map(el=>({id:Number(el.getAttribute('data-id')),title:el.querySelector('label')!.textContent,completed:el.classList.contains('completed'),checked:(el.querySelector('input.toggle') as HTMLInputElement).checked})))
const mark=(p:Page)=>p.evaluate(()=>{const w=window as any;w.probeLong=[];if(PerformanceObserver.supportedEntryTypes.includes('longtask'))new PerformanceObserver(l=>w.probeLong.push(...l.getEntries().map(x=>({start:x.startTime,duration:x.duration})))).observe({type:'longtask'})
 const matches=(ev:Event)=>ev.target instanceof Element&&ev.target.matches('.clear-completed')
 window.addEventListener('click',e=>{if(matches(e))performance.mark('tg.clear.start')},true)
 window.addEventListener('click',e=>{if(matches(e))performance.mark('tg.clear.end')})
})
async function open(size:number,salt:number){
 const context=await browser.newContext({serviceWorkers:'block'}),page=await context.newPage()
 await page.goto(origin+'/')
 await page.evaluate(({size,salt})=>{const store=new (window as any).app.Store('javascript-es5');for(let i=0;i<size;i++)store.save({title:'Item '+salt+'-'+i,completed:(i+salt)%4!==0},()=>{});location.hash='#/completed'},{size,salt})
 const expected=await model(page);assert.equal(expected.length,size)
 const deleted=expected.filter(x=>x.completed),kept=expected.filter(x=>!x.completed)
 await page.waitForFunction(n=>document.querySelectorAll('.todo-list li').length===n,deleted.length)
 await page.evaluate(()=>{location.hash='#/'})
 await page.waitForFunction(n=>document.querySelectorAll('.todo-list li').length===n,size)
 assert.deepEqual((await dom(page)).map(({checked,...x})=>x),expected)
 await mark(page)
 await delay(60) // separate setup long task from the measured click
 return {context,page,expected,deleted,kept}
}
async function verify(p:Page,kept:Todo[]){
 assert.deepEqual(await model(p),kept)
 const visible=await dom(p);assert.deepEqual(visible.map(({checked,...x})=>x),kept);assert.ok(visible.every(x=>!x.checked))
 assert.equal(await p.locator('.clear-completed').isVisible(),false)
 assert.match(await p.locator('.todo-count').innerText(),new RegExp('^'+kept.length+' '))
}
async function checkOrdinary(p:Page,kept:Todo[]){
 const old=kept[0],row=p.locator('li[data-id="'+old.id+'"]')
 await row.locator('label').dblclick();await row.locator('input.edit').fill('Edited active entry');await row.locator('input.edit').press('Enter')
 assert.equal((await model(p))[0].title,'Edited active entry')
 await row.locator('.toggle').click();assert.equal((await model(p))[0].completed,true)
 await p.getByRole('link',{name:'Active',exact:true}).click()
 assert.equal(await p.locator('li[data-id="'+old.id+'"]').count(),0)
 await p.getByRole('link',{name:'All',exact:true}).click()
 await row.hover();await row.locator('button.destroy').click()
 assert.equal((await model(p)).some(x=>x.id===old.id),false)
 await p.locator('.new-todo').fill('Independent new item');await p.locator('.new-todo').press('Enter')
 assert.equal((await model(p)).at(-1)!.title,'Independent new item')
 assert.equal((await model(p)).length,kept.length)
 assert.deepEqual((await dom(p)).map(({checked,...x})=>x),await model(p))
}
async function trial(variant:'original'|'reference',size:number,salt:number,trace=false,exercise=false){
 active=variant==='original'?original:fixed
 const {context,page,kept,deleted}=await open(size,salt)
 try{
  const action=async()=>{await page.locator('button.clear-completed').click()}
  if(trace){assert.equal(variant,'original');await captureOwnedPage({server,page,expectedOrigin:origin,executable:bin,sha256:hash,output:tracePath,syntheticLocalRaw:true,maxActionMs:5000},action)}
  else await action()
  await verify(page,kept)
  const measured=await page.evaluate(()=>{const a=performance.getEntriesByName('tg.clear.start')[0],z=performance.getEntriesByName('tg.clear.end')[0];return {dispatchMs:z.startTime-a.startTime,longTasks:(window as any).probeLong.filter((l:any)=>l.start+l.duration>=a.startTime&&l.start<=z.startTime).map((l:any)=>l.duration)}})
  assert.ok(Number.isFinite(measured.dispatchMs)&&measured.dispatchMs>=0)
  if(exercise)await checkOrdinary(page,kept)
  const row={variant,size,salt,deleted:deleted.length,retained:kept.length,...measured,ordinaryFunctionCheck:exercise,recorded:trace}
  rows.push(row);console.log(JSON.stringify(row))
 }finally{await context.close()}
}
try{
 // Balanced order, independent short timings, same dataset state per pair.
 for(const [variant,salt] of [['original',7],['reference',7],['reference',9],['original',9]] as const)await trial(variant,640,salt)
 for(const variant of ['original','reference'] as const)await trial(variant,19,3,false,true)
 await trial('original',640,11,true)
 const focus=spawnSync(bin,['trace-focus',tracePath,'--mark','clear','--hotspots'],{encoding:'utf8',windowsHide:true,timeout:15000,maxBuffer:16384})
 assert.ok(focus.status===0||focus.status===5,focus.stdout+focus.stderr);const f=JSON.parse(focus.stdout);assert.ok(f.window&&f.selectionState==='selected-observed-window'&&f.profileSelection?.status==='ok'&&f.hotspots,'real marked window/profile unavailable')
 const raw=readFileSync(tracePath)
 const events=JSON.parse(raw.toString('utf8')).traceEvents,marks=events.filter((e:any)=>e.name==='tg.clear.start'||e.name==='tg.clear.end').filter((e:any)=>e.cat?.includes('blink.user_timing'))
 assert.equal(marks.length,2);const a=marks.find((e:any)=>e.name==='tg.clear.start'),z=marks.find((e:any)=>e.name==='tg.clear.end')
 assert.ok(a&&z&&a.pid===z.pid&&a.tid===z.tid&&z.ts>a.ts)
 assert.deepEqual({pid:f.window.pid,tid:f.window.tid,fromUs:f.window.fromUs,toUs:f.window.toUs},{pid:a.pid,tid:a.tid,fromUs:Math.round(a.ts),toUs:Math.round(z.ts)})
 const perf=rows.filter(r=>r.size===640&&!r.recorded),baseline=perf.filter(r=>r.variant==='original').map(r=>r.dispatchMs),candidate=perf.filter(r=>r.variant==='reference').map(r=>r.dispatchMs)
 const paired=[baseline[0]-candidate[0],baseline[1]-candidate[1]];assert.ok(paired.every(x=>x>0),'reference must show independent actual speed improvement in each pair')
 const summary={utc:new Date().toISOString(),commit,sha256:hash,chrome:browser.version(),originalSources:Object.fromEntries([...original].map(([k,v])=>[k,sha(v)])),referenceSources:Object.fromEntries([...fixed].map(([k,v])=>[k,sha(v)])),rows,pairedImprovementMs:paired,rawTrace:{bytes:raw.length,sha256:sha(raw),independentMarks:{pid:a.pid,tid:a.tid,fromUs:a.ts,toUs:z.ts}},focus:f,limitations:'Original upstream MemoryStorage, not reload persistence. Small paired qualification, no full-agent benchmark. Reference solution held privately; independent agents must not read qualifier/scorer. Raw local test trace not for redistribution.'}
 writeFileSync(join(rdir,'qualification.json'),JSON.stringify(summary,null,2)+'\n',{flag:'wx'});console.log('private qualification',rdir,JSON.stringify({baseline,candidate,paired,traceBytes:raw.length,focusWindow:f.window?.largestClippedRunTaskUs}))
 // Preserve compact receipt and exact hash, not sensitive raw generated trace.
 unlinkSync(tracePath)
}finally{await browser.close().catch(()=>{});await server.close();web.close();web.closeAllConnections()}
