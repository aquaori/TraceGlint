export type EvidenceStatus = 'ok'|'partial';
export type SourceBasis='whole-run'|'isolated-pending-http'|'isolated-source-stack'|'selected-worker'|'incomplete'|'not-captured';
export interface SourceProof {readonly runStatus:EvidenceStatus;readonly sourceStatus:EvidenceStatus;readonly sourceComplete:boolean;readonly completenessBasis:SourceBasis}
export type SealedState = 'done'|'cancelled'|'expired'|'target_closed'|'scope_changed'|'disconnected';
/** Null means this source was not collected, never an observed zero. */
export type Counts = Readonly<Record<'requests'|'console'|'httpErrors'|'finished'|'redirects'|'cancelled'|'failed',number|null>>;
export type Coverage = Readonly<Record<'dropped'|'gaps'|'pending'|'excluded',number>&{transportUrlExcluded?:number}>;
export interface Summary {
 readonly schema:'traceglint.summary.v1'; readonly run:number; readonly epochs:number; readonly state:SealedState; readonly status:EvidenceStatus; readonly cleanup:boolean;
 readonly counts:Counts; readonly coverage:Coverage; readonly businessVerdict:'unknown';
 readonly scope:{readonly mainFrame:true;readonly additionalOrigin:boolean;readonly integerCodeRequested:boolean;readonly networkEnabled:boolean;readonly consoleEnabled:boolean;readonly queryMetadataAllowed:boolean;readonly extended:Readonly<Record<'targets'|'nestedTargets'|'stream'|'scalarStreamProjection'|'correlationLedger'|'responseMatchRequested'|'responseValueRequested'|'consoleValueRequested'|'streamValueRequested',boolean>>|null};
}
type NumberFilter<F extends string>={field:F;op:'=='|'!='|'<'|'>'|'<='|'>=';value:number};
type TextFilter<F extends string,V extends string>={field:F;op:'=='|'!=';value:V};
export type CountPlan =
 | {source:'network.requests';where?:NumberFilter<'seq'|'epoch'|'atMs'|'status'|'wireStatus'|'durationMs'|'bytes'|'hop'> | {field:'responseMatches';op:'=='|'!=';value:boolean} | TextFilter<'outcome','finished'|'failed'|'cancelled'|'redirect'|'pending'> | TextFilter<'method','GET'|'POST'|'PUT'|'PATCH'|'DELETE'|'HEAD'|'OPTIONS'> | TextFilter<'failureKind','cancelled'|'browser-policy'|'offline'|'connection-refused'|'name-resolution'|'network-changed'|'connection-interrupted'|'timeout'|'unknown'>}
 | {source:'console.events';where?:NumberFilter<'seq'|'epoch'|'atMs'> | TextFilter<'level','log'|'info'|'warning'|'error'|'debug'|'exception'>};
export type AggregatePlan=(Extract<CountPlan,{source:'network.requests'}>&({group:'method'|'statusClass'|'outcome';summarize?:never}|{summarize:'durationMs'|'bytes';group?:never})|Extract<CountPlan,{source:'console.events'}>&{group:'level';summarize?:never})&{window?:readonly [number,number]};
type AggregateBase=SourceProof&{readonly run:number;readonly source:CountPlan['source'];readonly matched:number;readonly unknown:number;readonly status:EvidenceStatus;readonly coverage:Coverage;readonly businessVerdict:'unknown'};
export type AggregateResult=AggregateBase&({readonly kind:'group';readonly field:'statusClass'|'method'|'outcome'|'level';readonly buckets:readonly Readonly<{bucket:string;count:number}>[]}|{readonly kind:'statistics';readonly field:'bytes'|'durationMs';readonly observed:number;readonly missing:number;readonly min:number|null;readonly max:number|null;readonly mean:number|null});
export interface ObservedCount extends SourceProof {readonly run:number;readonly source:CountPlan['source'];readonly observed:number;readonly unknownPredicateRows:number;readonly status:EvidenceStatus;readonly coverage:Coverage;readonly businessVerdict:'unknown'}
export type DiagnosticValue=null|boolean|number|string|readonly DiagnosticValue[]|{readonly [field:string]:DiagnosticValue};
export interface ValueProjection {readonly value:DiagnosticValue;readonly complete:boolean;readonly issues:readonly Readonly<{path:string;reason:string}>[];readonly issueCount:number}
export interface Comparison {readonly before:Summary;readonly after:Summary;readonly delta:Counts;readonly status:EvidenceStatus;readonly businessVerdict:'unknown'}
export class EvidenceError extends Error {readonly code:string;readonly location?:Readonly<{line:number;column:number}>;constructor(code:string,location?:Readonly<{line:number;column:number}>);}
export function parseSealedSummary(raw:string):Summary;
export type ProgramSource='network.requests'|'console.events'|'targets.events'|'transport.messages'|'transport.channels'|'run.coverage'|'diagnostics.projected'|'source.stack_frames'|'worker.requests'|'diagnostics.errors'
export interface ProgramField {readonly from:string;readonly row:number;readonly field:string}
export type ProgramOperand=string|number|boolean|ProgramField
export type ProgramStep='count'|{readonly where:readonly[string,'=='|'!='|'<'|'<='|'>'|'>=',ProgramOperand]}|{readonly sort:readonly[string,'asc'|'desc']}|{readonly select:readonly string[]}|{readonly take:number}|{readonly group:string}|{readonly summarize:string}|{readonly window:readonly[number,number]}
export type ProgramReturn=ProgramField|{readonly from:string;readonly columns:readonly string[];readonly take:number}|readonly ProgramReturn[]|{readonly [key:string]:ProgramReturn}
export interface FrozenProgram {readonly allowProjectedValues?:boolean;readonly let:readonly ({readonly name:string;readonly query:{readonly source:ProgramSource;readonly steps:readonly ProgramStep[]}}|{readonly name:string;readonly view:string;readonly viewPath?:string})[];readonly return:ProgramReturn;readonly assert?:readonly {readonly name:string;readonly left:ProgramField;readonly op:'=='|'!='|'<'|'<='|'>'|'>=';readonly right:ProgramField|{readonly literal:string|number|boolean}}[]}
export type ScopedProgramSource=Exclude<ProgramSource,'run.coverage'|'diagnostics.projected'>;
export interface ScopedBinding {readonly name:string;readonly source:ScopedProgramSource;readonly state:'observed'|'partial'|'not-captured'|'dependency-unknown';readonly completenessBasis:SourceBasis|'dependency-unknown';readonly rows:number|null}
export interface FrozenResult {readonly scopedSources?:readonly ScopedProgramSource[];readonly bindings?:readonly ScopedBinding[];readonly businessVerdict?:'unknown';readonly run:number;readonly program:string;readonly status:EvidenceStatus;readonly runStatus:EvidenceStatus|null;readonly metadataSourceBasis:Readonly<Record<'network.requests'|'console.events'|'transport.messages',SourceBasis>&{'transport.channels'?:SourceBasis}>|null;readonly verdict:'pass'|'fail'|'unknown'|null;readonly assertions:readonly {readonly name:string;readonly verdict:'pass'|'fail'|'unknown'}[];readonly result:DiagnosticValue;readonly unavailableReturnedFields:number}
export interface GlintCatalog {readonly scopedSources?:readonly ScopedProgramSource[];readonly run:number;readonly schema:'traceglint.glint-catalog.v1';readonly status:'ok';readonly allowProjectedValues:boolean;readonly viewImports:false;readonly sources:Readonly<Partial<Record<ProgramSource,Readonly<Record<string,'number'|'boolean'|'string'>>>>>;readonly limits:Readonly<{lets:4;assertions:4;rowsPerBinding:32;returnedRowsPerList?:16;columns:8;textBytes:4096}>;readonly example:string;readonly syntax:string}
export function openEvidenceReader(options:{executable:string;sha256:string;session:string;runs:readonly number[];adHocRuns?:readonly number[];sourceGrants?:readonly {readonly run:number;readonly sources:readonly ScopedProgramSource[]}[];allowProjectedValues?:boolean;transport?:'ipc'|'cli';programs?:Readonly<Record<string,FrozenProgram>>}):Promise<Readonly<{
 runProgram(run:number,registeredName:string):Promise<FrozenResult>;
 runGlint(run:number,source:string):Promise<FrozenResult>;
 glintCatalog(run:number):Promise<GlintCatalog>;
 aggregate(run:number,plan:AggregatePlan):Promise<AggregateResult>;
 projectedConsole(run:number):Promise<Readonly<{run:number;status:EvidenceStatus;matched:number;entries:readonly Readonly<{seq:number;level:string;projection:ValueProjection}>[];coverage:Coverage;businessVerdict:'unknown'}>>; projectedResponse(run:number):Promise<Readonly<{run:number;status:EvidenceStatus;observed:boolean;projection:ValueProjection|null;coverage:Coverage;businessVerdict:'unknown'}>>; summary(run:number):Promise<Summary>; count(run:number,plan:CountPlan):Promise<ObservedCount>; compare(before:number,after:number):Promise<Comparison>; close():void;
}>>;

/** A one-use metadata-only investigation granted by a trusted host for an exact existing test page. */
export interface InvestigationOptions {
 readonly executable:string; readonly sha256:string; readonly session:string;
 readonly targetId:string; readonly origin:string;
 readonly sources:'both'|'network'|'console'; readonly maxSeconds:number;
 readonly allowAdHocProgram?:boolean;
}
type InvestigationBase={readonly schema:'traceglint.investigation-state.v1';readonly status:EvidenceStatus;readonly sources:Readonly<{network:boolean;console:boolean}>;readonly counts:Readonly<{requests:number|null;console:number|null}>}
export type InvestigationState = InvestigationBase & (
 {readonly state:'not-started';readonly run:null;readonly cleanup:true;readonly epoch:null;readonly coverage:null} |
 {readonly state:'armed'|SealedState;readonly run:number;readonly cleanup:boolean|null;readonly epoch:number;readonly coverage:Readonly<Coverage&{elapsedMs:number;ttlMs:number}>}
);
export interface InvestigationPlan {readonly sources:'both'|'network'|'console';readonly ttlSeconds:number;readonly hasWatch:boolean}
export type InvestigationWitness=Readonly<
 {status:'ok';state:'not-requested'}|
 {status:'partial';state:'unavailable';source:'network.requests'|'console.events'}|
 {status:EvidenceStatus;state:'armed'|'matched'|'deadline'|'sealed-before-match'|'lost-run'|'cancelled';source:'network.requests'|'console.events';matched:number;minimum:number;unknown:number;fromRunMs:number;beforeRunMs:number;firstSeq:number|null;lastSeq:number|null;witnesses:DiagnosticValue}
>;
export interface PlannedInvestigationState {readonly capture:InvestigationState;readonly plan:InvestigationPlan;readonly ready:boolean;readonly witness:InvestigationWitness|null;readonly wait:'not-ready'|'caller-timeout'|'observed'}
export interface PlannedInvestigationResult {readonly status:EvidenceStatus;readonly capture:InvestigationState;readonly plan:InvestigationPlan;readonly witness:InvestigationWitness|null;readonly analysis:FrozenResult}
export function openInvestigation(options:InvestigationOptions):Promise<Readonly<{
 readonly hasPlan:boolean;
 /** A metadata-only compiled Glint investigation that may narrow the explicit host grant. */
 beginPlan(text:string):Promise<Readonly<PlannedInvestigationState>>;
 /** Read the same plan and optionally wait 0..5000ms for its independent positive watch. */
 planStatus(waitMs?:number):Promise<Readonly<PlannedInvestigationState>>;
 /** Seal the same once-only capture and return its watch and frozen analysis together. */
 finishPlan():Promise<Readonly<PlannedInvestigationResult>>;
 /** One attempt. A lost reply is recovered using status/cancel, never a repeat arm. */
 arm(seconds?:number):Promise<InvestigationState>;
 status():Promise<InvestigationState>; stop():Promise<InvestigationState>;cancel():Promise<InvestigationState>;
 summary():Promise<Summary>; glintCatalog():Promise<GlintCatalog>; runGlint(source:string):Promise<FrozenResult>;
 /** Cancel only this investigation when needed; leaves the host daemon and browser open. */
 close():Promise<InvestigationState>;
}>>;

/** One explicitly selected local offline artifact; no browser session or query path authority. */
export interface TimelineWorkbenchOptions {executable:string;sha256:string;trace:string;memoryMiB?:number;maxQueries?:number}
export type TimelineRole=''|'other'|'renderer-main'|'browser-main'|'dedicated-worker'|'compositor'|'gpu-main';
export type TimelineKind='other'|'RunTask'|'FunctionCall'|'EvaluateScript'|'EventDispatch'|'UpdateLayoutTree'|'Layout'|'Paint'|'PrePaint'|'RasterTask'|'V8.Execute'|'TimerFire';
export interface TimelineQuery {pid:number;tid:number;fromUs:number;toUs:number}
export interface TimelineSummary {
 readonly status:EvidenceStatus;readonly fileBytes:number;readonly recordCount:number;readonly unusableOrUnpaired:number;
 readonly threadCount:number;readonly threads:readonly Readonly<{pid:number;tid:number;role:TimelineRole;instrumentedSpans:number;optInMarks:number}>[];readonly threadsTruncated:boolean;
 readonly optInMarks:readonly Readonly<{pid:number;tid:number;name:string;us:number}>[];readonly marksTruncated:boolean;
 readonly index:Readonly<{sourceReads:1;spans:number;blocks:number;payloadBytes:number;budgetBytes:number;maxQueries:number;immutableSnapshot:true;blockOrder:'original'}>;
}
export interface TimelineResult {readonly status:EvidenceStatus;readonly window:Readonly<TimelineQuery&{role:TimelineRole|null;matchedSpans:number;observedInstrumentedWallUnionUs:number|null;largestClippedRunTaskUs:number|null;inclusiveUsMayOverlap:readonly Readonly<{kind:TimelineKind;us:number}>[];peakDisjointIntervals:number}>;readonly workbench:Readonly<{sequence:number;sourceReads:1;candidateBlocks:number;candidateSpans:number}>}
export interface TimelineBatchResult {readonly status:EvidenceStatus;readonly sourceReads:1;readonly windows:readonly TimelineResult[]}
export function openTimelineWorkbench(options:TimelineWorkbenchOptions):Promise<Readonly<{
 summary:TimelineSummary;
 query(q:TimelineQuery):Promise<TimelineResult>;
 /** One to six already-known windows; each consumes one query from the same bound. */
 queryMany(windows:readonly TimelineQuery[]):Promise<TimelineBatchResult>;
 /** Verify close and release the child; close after each bounded investigation. */
 close():Promise<Readonly<{status:EvidenceStatus;queries:number;reason:'eof'|'query-limit'}>>;
}>>;

/** Explicit operator-owned disposable test-page launch. Native runtime owns
 * authorization and closes only this browser. It is not a generic CDP attach. */
export interface LaunchTestPageOptions {
 readonly executable:string; readonly sha256:string; readonly url:string;
 readonly sources:'network'|'console'|'both'; readonly maxSeconds:number;
 /** Foreground native TTL, 2..600 seconds, greater than maxSeconds (default 120). */
 readonly ttlSeconds?:number; readonly allowAdHocProgram?:boolean;
 /** Separate explicit SDK or private native MCP grant; default SDK. */
 readonly mode?:'sdk'|'mcp';
}
export interface LaunchedPage {
 readonly origin:string; readonly targetId:string;
 /** Local endpoint for an independently authorized test driver, not an agent permission. */
 readonly browserEndpoint:string; readonly ttlSeconds:number;
 readonly scope:'exact-owned-test-page-metadata';
}
export type LaunchCloseReceipt=Readonly<{
 status:'ok'|'partial';state:'closed';reason:'detached'|'ttl';
 captureCleanupConfirmed:boolean;browserClosed:true;manifestRemoved?:boolean
}|{
 status:'partial';state:'unconfirmed';reason:'cleanup-unconfirmed';
 captureCleanupConfirmed:null;browserClosed:null;manifestRemoved?:boolean
}>;
export interface PrivateMcpConfiguration {
 readonly command:string; readonly args:readonly string[];
 /** Sensitive private host-only environment; never print, serialize or give it to page content. */
 readonly env:Readonly<Record<string,string>>;
}
type LaunchedSdk=Readonly<{mode:'sdk';page:LaunchedPage;investigation:Awaited<ReturnType<typeof openInvestigation>>;close():Promise<LaunchCloseReceipt>}>;
type LaunchedMcp=Readonly<{mode:'mcp';page:LaunchedPage;
 /** One-use, trusted MCP host setup. Close that MCP client before closing the owner. */
 takeMcpConfiguration():PrivateMcpConfiguration;close():Promise<LaunchCloseReceipt>}>;
export function launchTestPage(options:LaunchTestPageOptions&{mode:'mcp'}):Promise<LaunchedMcp>;
export function launchTestPage(options:LaunchTestPageOptions&{mode?:'sdk'}):Promise<LaunchedSdk>;
export function launchTestPage(options:LaunchTestPageOptions):Promise<LaunchedSdk|LaunchedMcp>;
