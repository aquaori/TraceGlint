// Common fixed local TodoMVC action/independent oracle for the performance
// pilot. Agent-visible driver returns only real UI and action measurements;
// full model checks are used by the private evaluator.
import assert from 'node:assert/strict'
import type {Page} from 'playwright-core'
import {setTimeout as delay} from 'node:timers/promises'
export type Todo={id:number,title:string,completed:boolean}
export type Route='all'|'active'|'completed'
export type Distribution='mixed'|'all'|'none'
export const readModel=(p:Page)=>p.evaluate(()=>{let items:any[]=[];const s=new (window as any).app.Store('javascript-es5');s.findAll((v:any[])=>{items=v});return items}) as Promise<Todo[]>
export const readRows=(p:Page)=>p.locator('.todo-list li').evaluateAll(items=>items.map(e=>({id:Number(e.getAttribute('data-id')),title:e.querySelector('label')!.textContent,completed:e.classList.contains('completed'),checked:(e.querySelector('input.toggle') as HTMLInputElement).checked})))
function shown(rows:Todo[],route:Route){return rows.filter(x=>route==='all'||x.completed===(route==='completed'))}
export async function exactView(p:Page,expected:Todo[],route:Route){
 assert.deepEqual(await readModel(p),expected)
 const rows=await readRows(p);assert.deepEqual(rows.map(({checked,...v})=>v),shown(expected,route));assert.ok(rows.every(v=>v.checked===v.completed))
 assert.equal(await p.locator('.clear-completed').isVisible(),expected.some(x=>x.completed))
 const number=await p.locator('.todo-count strong').textContent();assert.equal(Number(number),expected.filter(x=>!x.completed).length)
 return rows.length
}
export async function seedPage(p:Page,origin:string,size:number,salt:number,route:Route,distribution:Distribution){
 assert.ok(Number.isInteger(size)&&size>=1&&size<=640&&Number.isInteger(salt)&&salt>=0&&salt<=9999)
 assert.ok(['all','active','completed'].includes(route)&&['mixed','all','none'].includes(distribution))
 await p.goto(origin+'/')
 await p.evaluate(({size,salt,distribution,route})=>{
  const store=new (window as any).app.Store('javascript-es5')
  for(let i=0;i<size;i++)store.save({title:'Item '+salt+'-'+i,completed:distribution==='all'||distribution==='mixed'&&(i+salt)%4!==0},()=>{})
  location.hash=route==='completed'?'#/active':'#/completed'
 },{size,salt,distribution,route})
 const expected=await readModel(p);assert.equal(expected.length,size)
 assert.deepEqual(expected.map(x=>({title:x.title,completed:x.completed})),Array.from({length:size},(_,i)=>({title:'Item '+salt+'-'+i,completed:distribution==='all'||distribution==='mixed'&&(i+salt)%4!==0})))
 assert.equal(new Set(expected.map(x=>x.id)).size,size)
 const intermediate=route==='completed'?'active':'completed'
 await p.waitForFunction(n=>document.querySelectorAll('.todo-list li').length===n,shown(expected,intermediate).length)
 await p.evaluate(r=>{location.hash=r==='all'?'#/':'#/'+r},route)
 await p.waitForFunction(n=>document.querySelectorAll('.todo-list li').length===n,shown(expected,route).length)
 await exactView(p,expected,route)
 await p.evaluate(()=>{
  const w=window as any;w.pilotLong=[]
  if(PerformanceObserver.supportedEntryTypes.includes('longtask'))new PerformanceObserver(l=>w.pilotLong.push(...l.getEntries().map(e=>({start:e.startTime,duration:e.duration})))).observe({type:'longtask'})
  const name=(e:Event)=>e.target instanceof Element?e.target.matches('.clear-completed')?'clear':e.target.matches('.toggle-all-label')?'bulk':null:null
  window.addEventListener('click',e=>{const n=name(e);if(n)performance.mark('tg.'+n+'.start')},true)
  window.addEventListener('click',e=>{const n=name(e);if(n)performance.mark('tg.'+n+'.end')})
 })
 await delay(60)
 return expected
}
export async function ui(p:Page){
 const rows=await readRows(p)
 return {visible:rows.length,visibleCompleted:rows.filter(x=>x.completed).length,firstTitles:rows.slice(0,5).map(x=>x.title),remaining:(await p.locator('.todo-count').textContent())??'',clearVisible:await p.locator('.clear-completed').isVisible(),route:new URL(p.url()).hash||'#/'}
}
export async function clickAction(p:Page,action:'clear'|'bulk'){
 const t=performance.now();await p.locator(action==='clear'?'button.clear-completed':'.toggle-all-label').click()
 const clickMs=performance.now()-t
 const measured=await p.evaluate(name=>{
   const a=performance.getEntriesByName('tg.'+name+'.start').at(-1),z=performance.getEntriesByName('tg.'+name+'.end').at(-1)
   if(!a||!z)throw Error('action marks absent')
   return {dispatchMs:z.startTime-a.startTime,longTasks:((window as any).pilotLong as any[]).filter(l=>l.start+l.duration>=a.startTime&&l.start<=z.startTime).map(l=>l.duration)}
 },action)
 return {...measured,clickMs,ui:await ui(p)}
}
export async function checkOrdinary(p:Page,kept:Todo[]){
 assert.ok(kept.length>=1)
 await p.getByRole('link',{name:'All',exact:true}).click()
 const id=kept[0].id,row=p.locator('li[data-id="'+id+'"]')
 await row.locator('label').dblclick();await row.locator('input.edit').fill('Edited active item');await row.locator('input.edit').press('Enter')
 const state=await readModel(p);assert.equal(state.find(x=>x.id===id)!.title,'Edited active item')
 await row.locator('.toggle').click();assert.equal((await readModel(p)).find(x=>x.id===id)!.completed,true)
 await p.getByRole('link',{name:'Active',exact:true}).click();assert.equal(await row.count(),0)
 await p.getByRole('link',{name:'All',exact:true}).click();await row.hover();await row.locator('button.destroy').click()
 assert.equal((await readModel(p)).some(x=>x.id===id),false)
 await p.locator('.new-todo').fill('An independent new item');await p.locator('.new-todo').press('Enter')
 const now=await readModel(p);assert.equal(now.at(-1)!.title,'An independent new item');assert.equal(now.length,kept.length)
 assert.deepEqual(now.slice(0,-1),kept.slice(1))
 await exactView(p,now,'all')
}
