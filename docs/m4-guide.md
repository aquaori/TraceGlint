# Local Trace and Memory investigations

The Windows x64 release supports off-process, offline inspection of **Chrome Trace Event JSON** and **ordinary V8 heap snapshots**. Raw artifacts are local files that can include URLs, application source metadata, strings and sensitive values. Use only isolated consented test origins. Do not share raw files without reviewing them; the CLI reports and repository fixtures here are intentionally bounded/synthetic.

## Capture, then query

* `trace-record http://127.0.0.1:PORT/test 3 trial.trace.json --local-raw` starts a new headless Chrome with a fresh, empty temporary profile, sandbox on. It never starts browser-wide tracing on a borrowed browsing session. Navigate to a self-contained reproduction that drives its own test action in the requested 1–10 s. Windows uses the machine-wide Chrome installation. It deliberately uses the page's tracing session so the official Chrome Trace Engine receives frame metadata. Raw stream size capped at 32 MiB; complete, new file only; an existing name is never replaced. Loss indications remain visible.
* `trace-index trial.trace.json` lists candidate thread IDs/roles and opted-in `tg.*` User Timing marks. Choose the actual page and a measured time window rather than assuming the first renderer.
* `trace-window trial.trace.json PID TID FROM_US TO_US [--symbol Name]` uses **absolute trace microseconds**. It reports same-thread clipped RunTask/wall slices, inclusive versus exclusive relative to captured children, bounded direct caller/callee aggregates in two orders, distinct callback/compositor-draw/presentation intervals, and separate sampled CPU estimates/stacks. Inclusive times can nest; do not sum them as wall time. Missing tracks are unknown; a presentation interval is not its frame's CPU cost. Nonmonotonic sample deltas are explicitly counted and sample times reordered; the preceding sample interval is attributed to the observation, an estimate.
* `heap-record <lease> trial.heapsnapshot --local-raw [--gc]` captures **only the page of a verified disposable sandbox lease**. A short-lived CLI streams the snapshot to the specified fresh path and detaches. Explicit `--gc` may disturb the workload; use the same collection protocol in all comparison arms. Browsers/other debugger clients can retain objects.
* The development [existing Playwright owner adapter](../adapters/playwright/README.md#snapshot-the-same-existing-pages-heap) also captures a single explicitly authorized main-page target on its original dedicated temporary BrowserServer, with an explicit GC choice, raw/queue/deadline budget and parsed-before-publication native spool. No personal page, generic attach, other frame/worker aggregate, or action is granted; see the [real memory investigation](real-memory.md).
* `heap-inspect trial.heapsnapshot --class Row` selects JS object nodes whose constructor name matches exactly. It validates field layouts, counts and target indexes, walks the rooted graph, shows redacted retaining paths and immediate dominators, and computes retained bytes on its declared graph (without double-counting selected descendants). Weak edges, conditional ephemeron entries and non-root shortcuts are excluded. This is **not** Chrome's page-ownership-adjusted retained-size algorithm, a simulation of V8 GC, or whole-process RSS. Raw string values never appear in the summary.
* `heap-compare --class Row a.heapsnapshot b.heapsnapshot c.heapsnapshot` reports counts, shallow/graph-retained series and object-count deltas, never a leak verdict from growth alone. Exit code 5 for unknown leak verdict is intentional. A controlled listener/cache action count, strong retaining path and independent debugger-handle release check give stronger evidence than one delta.

## Reproduce the matched tests

The comparator is **not** a runtime dependency. From the project directory, optionally install the specific official comparison release in a test-only prefix:
```powershell
npm install --prefix ./output/m4-comparators --no-save --ignore-scripts --no-audit --no-fund trace-engine-cli@0.4.0
cargo build --release --locked
$env:TRACEGLINT_BIN=(Resolve-Path target/release/traceglint.exe).Path
npm run test:m4
```

`lab/m4-trace.ts` compares the actual same file, PID/TID and absolute interval to [Chrome DevTools Trace Engine CLI](https://github.com/ChromeDevTools/trace-engine-cli). Four slow/control recordings include independent page clocks, Worker-only CPU and unrelated-thread negative controls. `lab/m4-heap.ts` compares native analysis with application-owned live counts and an independent raw-node counter across cache, listener, debugger-held and released states. Only synthetic sanitized reports belong in the repository. Full raw artifacts stay in ignored `output/`.

## Supported boundaries and memory

Offline import is a short-lived separate process, not retained in the resident runtime. JSON files are capped at 32 MiB. Trace: 200,000 events/samples and bounded tracks, profile nodes, spans and displayed results; not protobuf/gz, screenshots or all performance insights. Heap: 220,000 nodes/800,000 edges and bounded iterative dominator work; a real larger recording is explicitly out of scope pending a budgeted streaming engine. Keep capture and analysis costs separate. The Windows sample records the resident and isolated Chrome separately during matched GC versus GC+capture and separately samples offline process working set, private bytes and OS peak working set. Small synthetic runs are not a maximum, proof of lower resource usage than native DevTools, or cross-platform validation.

Primary formats: [Chrome Tracing protocol](https://chromedevtools.github.io/devtools-protocol/tot/Tracing/), [HeapProfiler protocol](https://chromedevtools.github.io/devtools-protocol/tot/HeapProfiler/), [Chrome heap snapshot interpretation](https://developer.chrome.com/docs/devtools/memory-problems/heap-snapshots).

## M5 ownership and import refinements
Only while recording, a small separate child owns the newly created spool file; for trace recording it also owns the exact privately launched sandboxed Chrome and its unique profile. On parent death, pipe EOF aborts unpublished output and disposes that Chrome; the parent connects to a fixed browser **instance**, not simply any browser listening on a reused port. Scope: killed recording CLI in an otherwise running OS, not physical power loss or terminating the whole process tree. No extra long-lived helper in the ordinary observation daemon.

The wall-time union includes crossing slices without inventing their exclusive times; unfinished boundaries no longer silently validate the affected interval. Anonymous instrumented tracks can be listed without claiming an invented role. Duplicate snapshot object IDs are rejected rather than attaching a retaining path to an ambiguous identity. See [release qualification](release-validation.md).
