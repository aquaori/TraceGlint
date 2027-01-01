// Executes the actual public documentation example against independent HTTP truth.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {fixture,target} from './browser.ts'
import {attach,bin} from './client.ts'
const doc=readFileSync('docs/agent-recipes.md','utf8')
const matches=[...doc.matchAll(/```json\s+([\s\S]*?)```/g)].map(m=>JSON.parse(m[1])).filter(x=>x.assert?.some((a:any)=>a.name==='exactlyOneFailure'))
assert.equal(matches.length,1)
const recipe=matches[0],hits:number[]=[]
const lab=await fixture((q,r)=>{const m=/^\/code\/(200|500|502|503)$/.exec(q.url??'');if(m){const code=Number(m[1]);hits.push(code);r.writeHead(code,{'Cache-Control':'no-store'}).end('ok');return}r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><output>idle</output>')},undefined,false,true)
const rows=[]
try{
 const api=attach(lab.port)
 try{
  await api.asyncCmd(['bind',(await target(lab.page)).targetId])
  for(const test of [{codes:[502],verdict:'pass',exit:0},{codes:[500,502,503],verdict:'fail',exit:1},{codes:[200],verdict:'fail',exit:1},{codes:[500],verdict:'unknown',exit:5,cancel:true}]){
   const run=String((await api.asyncCmd(['start','15'])).run),base=hits.length
   const actual=await lab.page.evaluate(async codes=>{let out=[];for(const code of codes){const r=await fetch('/code/'+code);await r.text();out.push(r.status)}document.querySelector('output')!.textContent=String(out.length);return out},test.codes)
   assert.deepEqual(actual,test.codes);assert.deepEqual(hits.slice(base),test.codes)
   await api.asyncCmd([test.cancel?'cancel':'stop',run],test.cancel?5:0)
   const result=await api.asyncCmd(['program',run,JSON.stringify(recipe)],test.exit),truth=test.codes.filter(n=>n>=500).length
   assert.equal(result.verdict,test.verdict);assert.equal(result.result.http.failureCount,truth)
   if(test.codes.length===3)assert.equal(result.result.http.sameStatusCount,1)
   rows.push({truth,independentStatuses:actual,result:result.result,verdict:result.verdict,expected:test.verdict,complete:!test.cancel})
  }
 }finally{await api.asyncCmd(['detach'])}
}finally{await lab.close()}
const file='output/m16-recipe-'+Date.now()+'.json';writeFileSync(file,JSON.stringify({sha256:createHash('sha256').update(readFileSync(bin)).digest('hex'),source:'docs/agent-recipes.md',rows},null,2)+'\n',{flag:'wx'});console.log(file,JSON.stringify(rows))
