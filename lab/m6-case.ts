// Save cases while a genuine browser session exists; evaluate them only after that browser and daemon exit.
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,readFileSync,realpathSync,unlinkSync,rmdirSync} from 'node:fs'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {setTimeout as delay} from 'node:timers/promises'
import {fixture,target} from './browser.ts'
import {bin,attach} from './client.ts'
const dir=mkdtempSync(join(realpathSync.native('output'),'m6-saved-case-')),created:string[]=[]
const save=(name:string,v:any)=>{const path=join(dir,name);writeFileSync(path,JSON.stringify(v)+'\n',{flag:'wx'});created.push(path);return path}
const okSpec=save('observed.json',[{metric:'requests',op:'eq',value:1},{metric:'httpErrors',op:'eq',value:1}])
const maxSpec=save('limit.json',[{metric:'httpErrors',op:'le',value:0}]);let calls=0
const lab=await fixture((q,r)=>{if(q.url==='/test'){calls++;r.writeHead(503).end('LOCAL_PRIVATE_PAYLOAD')}else r.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><p>fixture</p>')})
const bundles:any[]=[]
try{
 try{const ctl=attach(lab.port);try{ctl.call(['bind',(await target(lab.page)).targetId]);const id=ctl.call(['start','30']).result.run
 assert.equal(await lab.page.evaluate(async()=>{const r=await fetch('/test');await r.text();return r.status}),503)
 for(let i=0;i<40;i++){const s=ctl.call(['status']).result.runs.find((r:any)=>r.run===id)?.coverage;if(s?.pending===0&&s?.requests===1)break;await delay(25)}ctl.call(['stop',String(id)])
 for(const p of [okSpec,maxSpec])bundles.push(ctl.call(['case-bundle',String(id),p]).result)
 const cancelled=ctl.call(['start','30']).result.run;ctl.call(['cancel',String(cancelled)],5);bundles.push(ctl.call(['case-bundle',String(cancelled),okSpec],5).result)
 }finally{ctl.call(['detach'])}}finally{await lab.close()}
 const run=(path:string)=>{const env={...process.env};delete env.TRACEGLINT_SESSION;const p=spawnSync(bin,['case-replay',path],{env,timeout:3500,encoding:'utf8',windowsHide:true});assert.ok(!p.error);assert.equal(p.stderr,'');assert.ok(!p.stdout.includes('LOCAL_PRIVATE_PAYLOAD'));return{code:p.status,v:JSON.parse(p.stdout)}}
 const actual=[];for(const [i,b]of bundles.entries()){const f=save('sealed-'+i+'.json',b),a=run(f),again=run(f);assert.deepEqual(a,again);assert.equal(a.v.businessVerdict,'unknown');assert.equal(a.code,[0,1,5][i]);assert.equal(a.v.verdict,['pass','fail','unknown'][i]);actual.push({code:a.code,verdict:a.v.verdict,observed:a.v.checks.map((x:any)=>x.observed)})}
 const tampered=structuredClone(bundles[0]);tampered.summary.counts.httpErrors=null;assert.equal(run(save('bad.json',tampered)).v.error.code,'INVALID_EVIDENCE')
 const unchecked=structuredClone(bundles[0]);unchecked.checks[0]={metric:'path',op:'eq',value:1};assert.equal(run(save('bad-field.json',unchecked)).code,2)
 assert.equal(calls,1);const name='output/m6-case-'+Date.now()+'.json';writeFileSync(name,JSON.stringify({utc:new Date().toISOString(),binarySHA256:createHash('sha256').update(readFileSync(bin)).digest('hex'),serverCalls:calls,noRuntimeOrBrowserDuringReplay:true,stableReplay:2,rejectedMalformedOrUnsafe:2,actual,scope:'assertions over saved counts only; not deterministic browser/app replay or authenticated transcript'},null,2)+'\n',{flag:'wx'});console.log(name,JSON.stringify(actual))
}finally{for(const f of created)unlinkSync(f);rmdirSync(dir)}
