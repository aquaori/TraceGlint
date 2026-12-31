// Compiled as a separate consumer of the packed library, not from the workspace path.
import {openEvidenceReader,parseSealedSummary,type CountPlan,type EvidenceStatus} from 'traceglint-evidence-sdk'
export async function example(opts:Parameters<typeof openEvidenceReader>[0],run:number){
 const reader=await openEvidenceReader(opts)
 const checked:CountPlan={source:'network.requests',where:{field:'status',op:'>=',value:400}}
 const res=await reader.count(run,checked);const s:EvidenceStatus=res.status
 // @ts-expect-error No general browser execution on an evidence reader.
 if(false)await reader.evaluate('1+1')
 // @ts-expect-error No path / arbitrary text projection in this contract.
 if(false)await reader.count(run,{source:'network.requests',where:{field:'path',op:'==',value:'/private'}})
 reader.close();return s
}
export const projected=parseSealedSummary
