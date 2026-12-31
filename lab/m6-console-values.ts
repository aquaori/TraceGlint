// Real isolated Chrome console diagnostics: actual bounded data, named logger, never object handles.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync,mkdtempSync,unlinkSync,rmdirSync,realpathSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {setTimeout as delay} from 'node:timers/promises'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {bin,cli} from './client.ts'
import {fixture,target} from './browser.ts'
import {oracle} from './m3-oracle.ts'
const {openEvidenceReader}=await import(pathToFileURL(resolve('sdk/evidence.mjs')).href)
const folder=mkdtempSync(join(realpathSync.native('output'),'m6-console-schema-'))
const files=['config','bad','other'].map(x=>join(folder,x+'.json')),spec={level:'info',prefix:'jobs:',maxEvents:1,fields:{message:{text:64},arg1:{text:24},arg2:'number',arg3:'boolean',arg4:{fields:{items:{items:{fields:{kind:{text:20},ready:'boolean'}},maxItems:2}}}},jsonArgs:[4]}
for(const [i,x] of [spec,{...spec,fields:{arg4:{fields:{password:{text:12}}}}},{...spec,prefix:'other:'}].entries())writeFileSync(files[i],JSON.stringify(x),{flag:'wx'})
const hash=createHash('sha256').update(readFileSync(bin)).digest('hex'),audit:any[]=[]
const lab=await fixture((_q,res)=>{res.writeHead(200,{'Content-Type':'text/html'}).end('<link rel="icon" href="data:,"><output>ready</output>')})
try{const session=cli('',['attach','--port',String(lab.port)]).result.session,call=async(args:string[],code=0)=>{let n=0,s='';try{s=(await promisify(execFile)(bin,args,{windowsHide:true,encoding:'utf8',timeout:10000,env:{...process.env,TRACEGLINT_SESSION:session}})).stdout}catch(e:any){n=e.code;s=e.stdout??''}assert.equal(n,code,args[0]+' exit '+n+' '+s.slice(0,120));const v=JSON.parse(s);assert.doesNotMatch(JSON.stringify(v),/NEVER_PRINT|operator@example.test/);return v},browser=await lab.browser.newBrowserCDPSession()
 try{const borrowed=(await target(lab.page)).targetId;await call(['bind',borrowed]);const lease=await call(['sandbox-open',lab.origin+'/','120']);assert.notEqual(lease.target,borrowed);const owned=await oracle(browser,lease.target)
  const cfg={executable:bin,sha256:hash,session,runs:[1,2,3,4]},ordinary=await openEvidenceReader(cfg),consented=await openEvidenceReader({...cfg,allowProjectedValues:true})
  try{assert.equal((await call(['console-project','not-a-lease','5',files[0]],3)).error.code,'CONTROL_BUSY');assert.equal((await call(['console-project',lease.lease,'5',files[1]],2)).error.code,'INVALID_INPUT')
   for(const variant of ['valid','bounded','overflow','not-observed']){
    const id=(await call(['console-project',lease.lease,'15',files[variant==='not-observed'?2:0]])).run
    await lab.page.evaluate(()=>console.info('jobs: borrowed secret','NEVER_PRINT'))
    await owned.run('console.warn("jobs: wrong level","NEVER_PRINT");console.info("wrong prefix","NEVER_PRINT");0')
    if(variant==='valid'||variant==='overflow'){await owned.run('console.info("jobs: import ready","mesh",7,false,JSON.stringify({items:[{kind:"tile",ready:true}],ignored:"NEVER_PRINT"}));document.querySelector("output").textContent="mesh"')
     if(variant==='overflow')await owned.run('console.info("jobs: second event","NEVER_PRINT");0')
    }else if(variant==='bounded'){await owned.run('globalThis.reads=0;console.info("jobs: incomplete","operator@example.test",9,"wrong",{get items(){globalThis.reads++;throw Error("not allowed")}});0')}
    if(variant!=='not-observed'){const expect=variant==='overflow'?2:1;let seen=0;for(let i=0;i<30;i++){seen=(await call(['status'])).runs.find((r:any)=>r.run===id)?.coverage?.consoleValueMatches??0;if(seen===expect)break;await delay(30)}assert.equal(seen,expect)}
    const incomplete=variant==='bounded'||variant==='overflow';await call(['stop',String(id)],incomplete?5:0);const v=await consented.projectedConsole(id),s=await ordinary.summary(id);const publicRows=(await call(['query',String(id),'console.events | take 4'],incomplete?5:0)).rows;assert.doesNotMatch(JSON.stringify(publicRows),/jobs:|consoleProjection/)
    assert.equal(s.scope.extended.consoleValueRequested,true);assert.doesNotMatch(JSON.stringify(s),/jobs:|NEVER_PRINT|operator@example.test/);await assert.rejects(ordinary.projectedConsole(id),(e:any)=>e.code==='VALUES_NOT_GRANTED')
    if(variant==='valid'||variant==='overflow'){assert.equal(v.status,incomplete?'partial':'ok');assert.equal(v.matched,incomplete?2:1);assert.equal(v.entries.length,1);assert.deepEqual(v.entries[0].projection.value,{message:'jobs: import ready',arg1:'mesh',arg2:7,arg3:false,arg4:{items:[{kind:'tile',ready:true}]}});assert.equal(await owned.run('document.querySelector("output").textContent'),'mesh')}
    else if(variant==='bounded'){assert.equal(v.status,'partial');assert.equal(v.matched,1);assert.deepEqual(v.entries[0].projection.value,{message:'jobs: incomplete',arg1:null,arg2:9,arg3:null,arg4:null});assert.deepEqual(v.entries[0].projection.issues.map((i:any)=>i.reason).sort(),['redacted','type-mismatch','not-by-value'].sort());assert.equal(await owned.run('globalThis.reads'),0)}
    else{assert.equal(v.status,'partial');assert.equal(v.matched,0);assert.deepEqual(v.entries,[])}
    audit.push({variant,status:v.status,matched:v.matched,observations:v.entries.map((e:any)=>({level:e.level,...e.projection}))})
   }
   assert.equal((await consented.compare(1,2)).status,'partial');await assert.rejects(consented.compare(1,4),(e:any)=>e.code==='INCOMPARABLE_SCOPE')
  }finally{ordinary.close();consented.close();await owned.close();await call(['sandbox',lease.lease,'close'])}
  const f='output/m6-console-values-'+Date.now()+'.json';writeFileSync(f,JSON.stringify({utc:new Date().toISOString(),binarySHA256:hash,borrowedPageExcluded:true,wrongTagLevelExcluded:true,defaultSDKDenied:true,unchangedGetterCount:0,irrelevantAndSensitiveValuesNotReturned:true,comparableScopeChecked:true,audit},null,2)+'\n',{flag:'wx'});console.log(f,JSON.stringify(audit))
 }finally{await browser.detach();await call(['detach'])}
}finally{await lab.close();for(const f of files)unlinkSync(f);rmdirSync(folder)}
