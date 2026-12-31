import assert from 'node:assert/strict'
import type {Browser} from 'playwright-core'
import {setTimeout as delay} from 'node:timers/promises'
import {oracle} from './m3-oracle.ts'
// Only native DevTools of a newly launched, single-page synthetic browser.
// Never relax remote origins or connect a panel to an existing user session.
export async function panel(br:Browser){
const b=await br.newBrowserCDPSession();let natives=[] as {targetId:string}[]
for(let i=0;i<40;i++){natives=(await b.send('Target.getTargets')).targetInfos.filter(t=>t.url.startsWith('devtools://devtools/bundled/devtools_app.html'));if(natives.length===1)break;await delay(100)}assert.equal(natives.length,1)
const o=await oracle(b,natives[0].targetId)
const nodes='(()=>{const list=[];function walk(r){for(const e of r.querySelectorAll("*")){list.push(e);if(e.shadowRoot)walk(e.shadowRoot)}}walk(document);return list})()'
const select=async(name:'network'|'console')=>{const id='tab-'+name;for(let i=0;i<30;i++){const hit=await o.run(nodes+'.some(e=>{if(e.id!=='+JSON.stringify(id)+')return false;e.click();return true})');if(hit){await delay(220);const selected=await o.run(nodes+'.filter(e=>e.getAttribute("role")==="tab"&&e.getAttribute("aria-selected")==="true").map(e=>e.getAttribute("aria-label")).slice(0,6)');if(selected.includes(name==='network'?'Network':'Console'))return;const center=await o.run(nodes+'.filter(e=>e.id==='+JSON.stringify(id)+').map(e=>{const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})[0]');if(center){await o.send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',buttons:1,clickCount:1,...center});await o.send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',buttons:0,clickCount:1,...center});await delay(150);}}await delay(100)}throw Error('native DevTools tab not found: '+name)}
const visibleText=async(marker:string)=>{for(let i=0;i<30;i++){const hit=await o.run(nodes+'.some(e=>e.getClientRects().length>0&&(e.innerText=== '+JSON.stringify(marker)+'||e.getAttribute("aria-label")=== '+JSON.stringify(marker)+'||e.title=== '+JSON.stringify(marker)+'))');if(hit)return true;await delay(100)}return false}
const describe=()=>o.run(nodes+'.filter(e=>e.getClientRects().length&&((e.childElementCount===0&&(e.textContent??"").includes("m5-"))||e.getAttribute("aria-selected")==="true"||e.getAttribute("aria-modal")==="true")).map(e=>({text:(e.textContent??"").slice(0,110),label:e.getAttribute("aria-label")})).slice(-12)')
return{select,visibleText,describe,close:async()=>{await o.close();await b.detach()}}
}
