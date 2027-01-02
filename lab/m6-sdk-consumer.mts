// Compiled as a separate consumer of the packed library, not from the workspace path.
import {openEvidenceReader,openInvestigation,parseSealedSummary,type CountPlan,type EvidenceStatus,type DiagnosticValue,type InvestigationOptions} from 'traceglint-evidence-sdk'
export async function example(opts:Parameters<typeof openEvidenceReader>[0],run:number){
 const reader=await openEvidenceReader(opts)
 if(opts.programs){const output=await reader.runProgram(run,Object.keys(opts.programs)[0]);const verified:DiagnosticValue=output.result;void verified}
 if(opts.adHocRuns?.includes(run)){const catalog=await reader.glintCatalog(run);const returnedRows:16|undefined=catalog.limits.returnedRowsPerList;void returnedRows;const input=await reader.runGlint(run,catalog.example);const selected:DiagnosticValue=input.result;void selected}
 // @ts-expect-error Dynamic Glint requires bounded text, not arbitrary JS objects.
 if(false)await reader.runGlint(run,{source:'network.requests'})
 // @ts-expect-error The consumer gets an operator-granted name, not permission to submit arbitrary recipes.
 if(false)await reader.runProgram(run,{let:[],return:{}})
 const checked:CountPlan={source:'network.requests',where:{field:'status',op:'>=',value:400}}
 if(opts.allowProjectedValues){const log=await reader.projectedConsole(run);const selected:DiagnosticValue=log.entries[0]?.projection.value??null;void selected}
 const g=await reader.aggregate(run,{source:'network.requests',window:[0,500],group:'statusClass'});if(g.kind==='group')g.buckets.forEach(b=>void b.count)
 // @ts-expect-error Only network records have byte statistics.
 if(false)await reader.aggregate(run,{source:'console.events',summarize:'bytes'})
 const res=await reader.count(run,checked);const s:EvidenceStatus=res.status
 // @ts-expect-error No general browser execution on an evidence reader.
 if(false)await reader.evaluate('1+1')
 // @ts-expect-error No path / arbitrary text projection in this contract.
 if(false)await reader.count(run,{source:'network.requests',where:{field:'path',op:'==',value:'/private'}})
 reader.close();return s
}
export async function investigationExample(opts:InvestigationOptions){
 const investigation=await openInvestigation(opts)
 try{
  const s=await investigation.arm();if(s.run===null)throw new Error('not armed')
  const observed:number|null=s.counts.requests;void observed
  // @ts-expect-error A grant does not expose an arbitrary browser mutation API.
  if(false)await investigation.navigate('https://example.com')
  const sealed=await investigation.stop();if(sealed.run===null)throw new Error('not observed')
  return opts.allowAdHocProgram?await investigation.runGlint('let n = network.requests | count\nreturn n.count'):await investigation.summary()
 }finally{await investigation.close()}
}
export const projected=parseSealedSummary

export async function timelineExample(opts:Parameters<typeof import('traceglint-evidence-sdk').openTimelineWorkbench>[0]){
 const {openTimelineWorkbench}=await import('traceglint-evidence-sdk')
 const timeline=await openTimelineWorkbench(opts)
 try{
  const thread=timeline.summary.threads[0]
  if(thread){const result=await timeline.query({pid:thread.pid,tid:thread.tid,fromUs:0,toUs:1000});const observed:number|null=result.window.observedInstrumentedWallUnionUs;void observed}
  // @ts-expect-error Only the host can choose the artifact once, at opening.
  if(false)await timeline.query({pid:1,tid:1,fromUs:0,toUs:1000,path:'private.trace.json'})
 }finally{await timeline.close()}
}
