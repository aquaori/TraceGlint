import type { BrowserServer, Page } from "playwright-core";

/** One real, independently owned temporary test page; no arbitrary remote attach. */
export interface OwnedPageTraceOptions {
  readonly server: BrowserServer;
  readonly page: Page;
  readonly expectedOrigin: string;
  readonly executable: string;
  readonly sha256: string;
  readonly output: string;
  readonly syntheticLocalRaw: true;
  readonly maxActionMs?: number;
  readonly signal?: AbortSignal;
}
export interface OwnedPageHeapOptions extends Omit<OwnedPageTraceOptions, "maxActionMs"> {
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
