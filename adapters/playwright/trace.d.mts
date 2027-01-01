import type { BrowserServer, Page } from "playwright-core";

/** One real, independently owned temporary test page; no arbitrary remote attach. */
export interface OwnedPageTraceFocusOptions {
  /** LABEL for unique tg.LABEL.start/end; omit for automatic observed focus. */
  readonly mark?: string;
  /** Explicit opt-in to bounded sampled CPU function names; defaults false. */
  readonly hotspots?: boolean;
}
export interface NativeTraceFocusWindow {
  readonly pid:number; readonly tid:number; readonly fromUs:number; readonly toUs:number;
  readonly role:string; readonly observedInstrumentedWallUnionUs:number; readonly largestClippedRunTaskUs:number|null;
  readonly [field:string]:unknown;
}
export interface NativeTraceFocusHotspot {
  readonly node:number; readonly functionName:string; readonly selfEstimatedUs:number; readonly inclusiveEstimatedUs:number;
}
export interface NativeTraceFocusResult {
  readonly schema:"traceglint.trace-focus.v1";
  readonly status:"ok"|"partial";
  readonly selectionState:"unknown"|"selected-observed-window";
  readonly reason:string|null; readonly fileBytes:number; readonly hotspotsRequested:boolean;
  readonly verifiedRawSha256:string; readonly digestReads:2;
  readonly window:NativeTraceFocusWindow|null;
  readonly profileSelection:Readonly<{status:string;profile:string|null;[field:string]:unknown}>|null;
  readonly hotspots:Readonly<{status:string;topSelf?:readonly NativeTraceFocusHotspot[];topInclusive?:readonly NativeTraceFocusHotspot[];[field:string]:unknown}>|null;
  readonly observedUniqueMarkLabels?:readonly string[]; readonly suggestedMarkLabel?:string; readonly next?:string;
  readonly [field:string]:unknown;
}
export interface OwnedPageTraceFocusReceipt {
  readonly status:"ok"|"partial"|"unavailable";
  /** Hash of the exact streamed capture, verified before and after analysis. */
  readonly rawSha256:string;
  readonly requestedMark:string|null;
  readonly hotspotsRequested:boolean;
  readonly nativeExitCode:number|null;
  readonly result:NativeTraceFocusResult|null;
  readonly errorCode:string|null;
}
export interface OwnedPageTraceOptions {
  readonly server: BrowserServer;
  readonly page: Page;
  readonly expectedOrigin: string;
  readonly executable: string;
  readonly sha256: string;
  readonly output: string;
  readonly syntheticLocalRaw: true;
  readonly maxActionMs?: number;
  /** Optional offline native analysis after raw capture commits and sessions detach. */
  readonly focus?: OwnedPageTraceFocusOptions;
  readonly signal?: AbortSignal;
}
export interface OwnedPageHeapOptions extends Omit<OwnedPageTraceOptions, "maxActionMs" | "focus"> {
  /** Explicitly request or decline an extra HeapProfiler.collectGarbage call. */
  readonly gc: boolean;
  /** Hard raw-file size budget, native and owner-side: 1..32 MiB. */
  readonly maxMiB: number;
  /** 1000..30000 milliseconds; cleanup may have a separate short grace. */
  readonly maxCaptureMs: number;
}
export interface OwnedPageHeapReceipt {
  readonly kind: "existing-playwright-heap";
  readonly status: "ok";
  readonly bytes: number;
  readonly chunks: number;
  readonly explicitGC: boolean;
  readonly maxBytes: number;
  readonly startedNewBrowser: false;
  readonly reloadedPage: false;
  readonly scope: string;
}
export interface OwnedPageTraceReceipt {
  readonly kind: "existing-playwright-trace";
  readonly bytes: number;
  readonly status: "ok" | "partial";
  readonly observedLoss: boolean | null;
  /** Independent result; absent in the legacy raw-only path. */
  readonly focus?: Readonly<OwnedPageTraceFocusReceipt>;
  readonly startedNewBrowser: false;
  readonly reloadedPage: false;
  readonly scope: string;
}
export class TraceCaptureError extends Error {
  readonly code: string;
  constructor(code: string);
}
/** Capture around an existing, host-owned action. The supplied action must respect cancellation. */
export function captureOwnedPage<T>(
  options: OwnedPageTraceOptions,
  action: (context: { readonly signal: AbortSignal }) => T | Promise<T>,
): Promise<Readonly<OwnedPageTraceReceipt>>;
/** Snapshot the original authorized owned main-page target; no UI action or browser close. */
export function captureOwnedHeap(options: OwnedPageHeapOptions): Promise<Readonly<OwnedPageHeapReceipt>>;
