// Offline user-entry capability index. No daemon, browser launch or network.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync,writeFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {bin} from './client.ts'
const canary='INVALID_PRIVATE_SESSION_CANARY',run=(args:string[],code=0)=>{const p=spawnSync(bin,args,{env:{...process.env,TRACEGLINT_SESSION:canary},encoding:'utf8',windowsHide:true,timeout:5000});assert.ok(!p.error);assert.equal(p.status,code,p.stdout+p.stderr);assert.ok(!p.stdout.includes(canary)&&!p.stderr.includes(canary));const bytes=Buffer.byteLength(p.stdout);assert.ok(bytes<8192);return {v:JSON.parse(p.stdout),bytes}}
const old=run(['capabilities']),fields=run(['capabilities','sources']),index=run(['capabilities','topics'])
assert.equal(index.v.schema,'traceglint.capability-index.v1');assert.equal(index.v.open,'traceglint capabilities TOPIC');assert.match(old.v.discovery,/capabilities topics/)
for(const key of ['sources','fieldTypes','discovery','importableSnapshots','inspection','controls','debugger','watches','programs','offlineArtifacts','additional','aggregates','operators','comparisons','scope','omitted','optIn','limits','example'])assert.ok(key in old.v,key)
const names=index.v.topics.map((r:any)=>r.topic);assert.equal(new Set(names).size,names.length)
assert.deepEqual(names,['attach','launch','capture','query','inspect','network','console','transport','worker','dom','issues','coverage','storage','debugging','performance','memory','glint','mcp'])
const pages:Record<string,any>={},sizes:Record<string,number>={},checked=new Set<string>()
for(const t of index.v.topics){const p=run(['capabilities',t.topic]);assert.equal(p.v.schema,'traceglint.capability-topic.v1');assert.equal(p.v.topic,t.topic);assert.equal(p.v.purpose,t.purpose);assert.equal(p.v.authority,t.authority);assert.equal(p.v.usage,run(['help',p.v.helpTopic]).v.help);assert.ok(p.v.usage.length>0&&p.v.seeAlso.includes('capabilities topics'));assert.ok(p.bytes<old.bytes,'focused page larger than legacy');for(const [name,map]of Object.entries(p.v.sources)){assert.deepEqual(map,fields.v.sources[name]);if(['source.stack_frames','worker.requests'].includes(name))assert.equal(old.v.fieldTypes[name],undefined);else assert.deepEqual(map,old.v.fieldTypes[name]);checked.add(name)}for(const [alias,source]of Object.entries(p.v.textAliases))assert.equal(fields.v.textAliases[alias],source)
 pages[t.topic]=p.v;sizes[t.topic]=p.bytes}
assert.deepEqual([...checked].sort(),['console.events','diagnostics.projected','network.requests','run.coverage','targets.events','transport.channels','transport.messages','source.stack_frames','worker.requests'].sort())
assert.ok(fields.v.sources['diagnostics.projected']);assert.ok(old.v.fieldTypes['diagnostics.projected']);assert.ok(pages.console.details.programs['diagnostics.projected'])
assert.ok(pages.dom.details.inspection.visibility);assert.match(pages.dom.usage,/traceglint visibility SELECTOR/);assert.match(pages.issues.usage,/--policy-issues/);assert.equal(pages.issues.details.policyObservation.maxNotifications,128);assert.match(pages.coverage.usage,/--js-coverage/);assert.equal(pages.coverage.details.jsCoverage.bounds.outputUncoveredRanges,16);assert.match(pages.worker.usage,/--worker-http/);assert.ok(pages.worker.details.workerHttp.owner)
assert.ok(pages.storage.details.importableSnapshots['storage.boundary']);assert.match(pages.storage.usage,/record-snapshot idb DB STORE KEY/)
assert.ok(pages.memory.details.offlineArtifacts['heap-growth']);assert.match(pages.memory.usage,/heap-growth OLDER NEWER --names/)
assert.match(pages.mcp.details.sealedReports.mode,/sealed-report-manifest/);assert.equal(fields.v.sources['source.stack_frames'].consoleSeq,'number');assert.equal(fields.v.sources['worker.requests'].wireStatus,'number');assert.match(pages.performance.usage,/trace-focus FILE.trace.json/);assert.match(pages.launch.usage,/private ready handoff/);assert.match(pages.transport.details.transportScope,/no.*query|path only/i)
assert.equal(run(['capabilities','unregistered'],2).v.error.code,'CAPABILITY_TOPIC');assert.equal(run(['capabilities','network','extra'],2).v.error.code,'CAPABILITY_TOPIC')
assert.ok(index.bytes<old.bytes)
const doc={nativeSHA256:createHash('sha256').update(readFileSync(bin)).digest('hex'),legacyBytes:old.bytes,sourceRegistryBytes:fields.bytes,indexBytes:index.bytes,topicBytes:sizes,topicNames:names,maximumFocusedBytes:Math.max(...Object.values(sizes)),authorityAndUsageParity:true,canonicalRegistryParity:true,legacyKeysPreserved:true,invalidTopicsRefused:true,noSessionNeeded:true,scope:'actual CLI metadata only; response bytes not model tokens or proven user-time improvement'}
const out='output/m47-capability-topics-'+Date.now()+'.json';writeFileSync(out,JSON.stringify(doc,null,2)+'\n',{flag:'wx'});console.log(out,JSON.stringify(doc))
