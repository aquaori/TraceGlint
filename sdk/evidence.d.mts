export type EvidenceStatus = 'ok'|'partial';
export type SealedState = 'done'|'cancelled'|'expired'|'target_closed'|'scope_changed'|'disconnected';
export type Counts = Readonly<Record<'requests'|'console'|'httpErrors'|'finished'|'redirects'|'cancelled'|'failed',number>>;
export type Coverage = Readonly<Record<'dropped'|'gaps'|'pending'|'excluded',number>>;
export interface Summary {
 readonly schema:'traceglint.summary.v1'; readonly run:number; readonly epochs:number; readonly state:SealedState; readonly status:EvidenceStatus; readonly cleanup:boolean;
 readonly counts:Counts; readonly coverage:Coverage; readonly businessVerdict:'unknown';
 readonly scope:{readonly mainFrame:true;readonly additionalOrigin:boolean;readonly integerCodeRequested:boolean;readonly extended:Readonly<Record<'targets'|'nestedTargets'|'stream'|'scalarStreamProjection'|'correlationLedger',boolean>>|null};
}
type NumberFilter<F extends string>={field:F;op:'=='|'!='|'<'|'>'|'<='|'>=';value:number};
type TextFilter<F extends string,V extends string>={field:F;op:'=='|'!=';value:V};
export type CountPlan =
 | {source:'network.requests';where?:NumberFilter<'seq'|'epoch'|'atMs'|'status'|'wireStatus'|'durationMs'|'bytes'|'hop'> | TextFilter<'outcome','finished'|'failed'|'cancelled'|'redirect'|'pending'> | TextFilter<'method','GET'|'POST'|'PUT'|'PATCH'|'DELETE'|'HEAD'|'OPTIONS'> | TextFilter<'failureKind','cancelled'|'browser-policy'|'offline'|'connection-refused'|'name-resolution'|'network-changed'|'connection-interrupted'|'timeout'|'unknown'>}
 | {source:'console.events';where?:NumberFilter<'seq'|'epoch'|'atMs'> | TextFilter<'level','log'|'info'|'warning'|'error'|'debug'|'exception'>};
export interface ObservedCount {readonly run:number;readonly source:CountPlan['source'];readonly observed:number;readonly unknownPredicateRows:number;readonly status:EvidenceStatus;readonly coverage:Coverage;readonly businessVerdict:'unknown'}
export interface Comparison {readonly before:Summary;readonly after:Summary;readonly delta:Counts;readonly status:EvidenceStatus;readonly businessVerdict:'unknown'}
export class EvidenceError extends Error {readonly code:string;constructor(code:string)}
export function parseSealedSummary(raw:string):Summary;
export function openEvidenceReader(options:{executable:string;sha256:string;session:string;runs:readonly number[]}):Promise<Readonly<{
 summary(run:number):Promise<Summary>; count(run:number,plan:CountPlan):Promise<ObservedCount>; compare(before:number,after:number):Promise<Comparison>; close():void;
}>>;
