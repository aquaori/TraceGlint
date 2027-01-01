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

See `lab/m7-existing-page.ts` for failure/foreign-owner recovery tests, `lab/m7-todomvc.ts` for an external, pinned app using synthetic records, and [complex real TodoMVC profiling](../../docs/real-performance.md) for actual larger-state bulk/clear UI tasks and independent profiler checks. Neither is evidence for Firefox, WebKit or a remote-browser tenancy.
