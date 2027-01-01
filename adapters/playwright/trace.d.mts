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
