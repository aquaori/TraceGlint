# Record a page your Playwright runner already owns

This development adapter records real Chromium timeline/CPU trace data around a test action on the **existing** document. Its adjacent `trace.d.mts` exposes the existing owner, action/cancellation and receipt interface to TypeScript test runners. It neither opens nor reloads a page. State established before recording is preserved. It is not browser-wide attachment for arbitrary profiles.

Bring the **actual** Playwright `BrowserServer` returned by your test runner's `chromium.launchServer({channel:'chrome', headless:true, chromiumSandbox:true, host:'127.0.0.1'})`, together with the already-connected `Page`. An endpoint string or page handle alone is not ownership proof. This implementation requires an isolated temporary Playwright profile, pipe-based browser debugging, one nonpersistent context, one page, and an HTTP origin at an explicit port on `127.0.0.1`. Do not use a personal profile or production/customer data. Do not switch from an existing page to a new one to make the test pass.

```js
import { captureOwnedPage } from './adapters/playwright/trace.mjs';
const receipt = await captureOwnedPage({
  server, page,
  expectedOrigin: fixtureOrigin,          // e.g. http://127.0.0.1:38123
  executable: absoluteTraceglintExe,       // reviewed native build
  sha256: expectedNativeReleaseHash,      // pin the trusted artifact, not a downloaded replacement
  output: newAbsoluteTraceJsonPath,       // existing local directory, new *.trace.json only
  syntheticLocalRaw: true, maxActionMs: 5000, signal: abortSignal
}, async ({ signal }) => {
  if (signal.aborted) throw Error('cancelled');
  await page.getByRole('button', { name: 'Apply' }).click();
  await page.getByText('Saved').waitFor({timeout: 3000});
});
```

- Chromium Tracing is process-wide. Same-page validation is **not** independent privacy isolation. A process-owned fixture, no external resources, synthetic inputs and an explicit raw-file opt-in are required. A raw trace can contain file paths, source addresses, symbols and event arguments; don't publish one by default.
- Refuses an identity mismatch, concurrent capture, another tab, external resources or replacement of the main document. An already-running foreign trace remains its owner's; the adapter does not terminate it to seize the recorder. On failure it detaches its own sessions and discards unpublished output. It never closes the test runner's browser. A rejected callback/cancellation does not roll back UI changes; bound your Playwright calls and honor its signal.
- Capture is intentionally shorter and smaller than offline import: inspect the adapter's time limits; Chromium uses an 8 MiB recording buffer, output is capped at 32 MiB. If Chromium indicates data loss, the recording receipt is partial. Actual scope, capture loss and analyzer gaps are three separate facts.
- Analyze the saved file with `trace-index`, `trace-window` (fine-detail bounded), `trace-scan` or `trace-slice`. The adapter only coordinates capture; native Rust validates the trace before a new output becomes visible. Choose a fresh output even on retries. Keep a summary/checksum, then remove sensitive raw test material when no longer needed.

## Snapshot the same existing page's heap

Use the same independently verified BrowserServer and Page, not a CDP port or personal browser. On the caller-owned page, take a baseline, perform actual authorized test actions, then take another snapshot on that same page. No replacement page, automatic UI operation, reload, or GC call other than the explicit selection:

```ts
import { captureOwnedHeap } from './adapters/playwright/trace.mjs';
const snapshotOptions = {
  server, page, expectedOrigin: fixtureOrigin,
  executable: absoluteTraceglintExe, sha256: expectedNativeReleaseHash,
  syntheticLocalRaw: true as const,
  gc: true, maxMiB: 16, maxCaptureMs: 15000
};
const baseline = await captureOwnedHeap({...snapshotOptions, output: baselinePath});
// Existing test runner performs and independently verifies its real UI actions.
const after = await captureOwnedHeap({...snapshotOptions, output: afterPath});
```

The main-page target must be the one verified dedicated temporary BrowserServer process, nonpersistent context, explicit local origin and unchanged document; no additional page or child frame. Worker heaps are not captured as a whole-process aggregate. Choose `gc` explicitly; false declines the additional CDP GC request, not a promise the V8 snapshot itself causes no GC. The capture deadline is 1–30s, with separate bounded identity/cleanup/native validation waits; the raw budget is 1–32 MiB, enforced both in the owner and native spool. The additional chunk queue is at most 8 MiB; it refuses excess rather than buffering without bound. Snapshot collection can itself substantially disturb Chromium memory/time; raw output budget is not a browser RSS bound. The owner must coordinate exclusive profiler use on this isolated test page.

The native guard validates the complete heap schema, counts, indexes and unique node IDs before publishing a fresh file. No raw snapshot or script strings are returned through the API. On cancellation/invalid scope/budget/format it abandons the spool; it never closes the owner browser/page. An in-flight CDP snapshot is not forcefully canceled at the browser level; it waits a short grace for its own command and detaches its own sessions. If cleanup cannot be verified, it specifically fails with HEAP_CLEANUP_UNCONFIRMED. The verified capture boundary precedes the native commit marker; do not assume aborting after that marker undoes an already completed snapshot. Raw files are sensitive local artifacts. Analyze with `heap-census`, `heap-inspect` and `heap-compare`, then remove or protect the raw files.

See [real existing-page memory investigation](../../docs/real-memory.md) for seeded retention on actual upstream TodoMVC, native and independent object counts, stream cancellation, and a real large script-string limit repair.

See `lab/m7-existing-page.ts` for failure/foreign-owner recovery tests, `lab/m7-todomvc.ts` for an external, pinned app using synthetic records, and [complex real TodoMVC profiling](../../docs/real-performance.md) for actual larger-state bulk/clear UI tasks and independent profiler checks. Neither is evidence for Firefox, WebKit or a remote-browser tenancy.
