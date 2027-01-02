# Performance

Analyze an existing authorized local Chrome Trace Event JSON first; no browser attach needed.

~~~text
traceglint trace-focus recording.trace.json
traceglint trace-focus recording.trace.json --hotspots
traceglint trace-index recording.trace.json
~~~

Default focus selects the longest uniquely observed renderer-main RunTask, not a tab attribution or proof of cause. --hotspots explicitly permits bounded named sampled CPU hotspots when the selected thread has a unique recorded profile. If ambiguous, unavailable or partial, inspect the candidate window/thread and evidence reason, not the first arbitrary profile.

For a marked test action with unique tg.action.start and tg.action.end User Timing marks in the same renderer-main track:

~~~text
traceglint trace-focus recording.trace.json --mark action --hotspots
traceglint trace-window recording.trace.json PID TID FROM_US TO_US
traceglint trace-profiles recording.trace.json
traceglint trace-cpu recording.trace.json PID TID PROFILE_ID FROM_US TO_US --hotspots
~~~

On the current source build, traceglint help trace-cpu, help trace-index, help trace-window, help trace-workbench and help trace-focus are offline exact topic references. If the marker pair is missing, the result can name an already observed unique label without selecting it. Use --mark action (not --mark tg.action); with the explicit prefix form use the suggested label if available. Use actual numeric PID/TID/window and profile ID returned from index/focus, not guesses. Instrumented interval union, nested self time, sample-weighted self/inclusive cost and frame intervals are distinct measures. An exact function name can be selected using --symbol NAME. For repeated queries against one large file, trace-workbench FILE --memory-mib 64 accepts bounded JSONL queries; use help for limits, keep the session open for related windows rather than repeatedly rescanning. To finish an interactive development workbench, send the exact JSON line `{"op":"close"}` (especially on Windows PTY); it closes with reason=requested, retaining any cumulative partial status. SDK-owned workbenches can continue to use their normal close method. Offline up-to-512 MiB import is not the recording budget. If the trusted host already configured the development native timeline MCP, use traceglint_trace_catalog for recorded threads/markers and traceglint_trace_window for related windows; no path argument or browser session. It reuses one host-pinned immutable file, has a finite query budget, and closes its index on exhaustion. Do not invent a new artifact grant.

If a real reproduction requires a recording, request explicit raw artifact permission. trace-record LOOPBACK_URL 3 NEW.trace.json --local-raw launches its own fresh browser and performs a bounded page recording; it does not simulate your interaction. For a test runner already owning a dedicated BrowserServer and stable isolated Page, use the [actual Playwright owner adapter](https://github.com/aquaori/TraceGlint/blob/v0.1.0-alpha-3/adapters/playwright/README.md). On the current source build, an explicitly optional focus:{mark:"action",hotspots:true} in captureOwnedPage returns the existing native focus alongside the raw receipt, verifies exact captured SHA on the native file handle before and after analysis and leaves the raw capture status separate. Named hotspots still require explicit true; omit focus for legacy raw-only behavior. --expect-sha256 HASH is also available on trace-focus for an explicitly pinned local file. Do not switch to a fresh document when measuring state from an existing fixture. Raw traces can disclose paths, arguments and page details; capture only authorized synthetic local material, new local artifact paths, and preserve ownership/cancellation. Chromium tracing is process-wide, not a per-tab privacy boundary.

Verify the user's intended before/after interaction independently. A hotspot is a hypothesis; inspect the actual source and rerun a matching action after the repair. Do not compare different workloads or imply a timing correlation proves the cause.

Post-Alpha-3 source workbench can group one to six **already-known**
windows in a single compact JSONL frame: `{"op":"batch","windows":[{"pid":1,"tid":7,"fromUs":1000,"toUs":1100}]}`
(substitute actual observed bounds; SDK queryMany, native offline MCP
traceglint_trace_windows). All windows count against the same individual
quota and have their own status. Use a smaller group if output would not fit.
For an adaptive follow-up, ask only the now-known window: a normal scalar
frame or the same one-element batch for a compact structured response.
Keep the ready catalog and consume actual JSON directly, not repeated
transcription. See the [one-shot known-window PowerShell example](../../../docs/large-imports.md#reuse-one-validated-timeline-for-several-questions).
No new file or live-page grant.
