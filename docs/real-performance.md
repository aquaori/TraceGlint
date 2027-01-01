# Diagnose actual complex UI performance

This is a real local application investigation, not a benchmark built around a deliberately busy synthetic loop. It uses the unchanged, pinned MIT JavaScript ES5 TodoMVC distribution (tastejs/todomvc commit `ff43b02e59dfa604386bb382034b2cd07c2bcd8a`) from an explicitly authorized local cache. Website-only sidebar/analytics code is not served. A fresh browser and independent synthetic todo state are used each trial; no external traffic or user's personal state. The original app's Store API seeds the chosen number of entries before recording. Ordinary real **Mark all as complete** and **Clear completed** clicks are the measured actions, with independent actual model and DOM verification after each. The first three trials used the previously verified local candidate, then the 640-item case was repeated on the new hotspot-enabled binary.

The [existing Playwright capture adapter](../adapters/playwright/README.md) records the same already-running owned page and original browser process with no reload. User Timing marks are runner-installed at click capture and bubble boundaries. The independent page clock and Long Tasks observer measure the actual native event dispatch interval/overlapping long tasks.

| Fixture size / run | Actual page event, bulk / clear (ms) | Selected renderer instrumented union (ms) | Independently observed Long Tasks (ms) |
| --- | ---: | ---: | --- |
| 24 | 0.8 / 2.1 | 0.763 / 2.159 | none observed |
| 320 | 19.4 / 35.1 | 19.315 / 35.132 | none observed |
| 640 previous candidate | 81.3 / 107.0 | 81.311 / 106.960 | 99 / 112 |
| 640 new hotspot-enabled native | 66.8 / 99.3 | 66.795 / 99.318 | 81 / 102 |

One observation per size plus an independent 640-item repeat; timing varies under browser/OS scheduling and recording overhead. Not a comparison claiming a speedup in the application or TraceGlint. All runs independently verified correct model and visible count, all items completed after bulk action, and zero model/visible items after clear, no new app network requests during capture and the same browser process/document. The Long Task duration includes work beyond the marked synchronous click interval. No frame-drop count is inferred from the measured wall times.

## How to investigate using the native product

1. Explicitly capture a local test action on an already-running, isolated owned page.
2. Discover relevant renderer and action marks using `trace-scan FILE` or the ready summary of `openTimelineWorkbench` (see [reusable timeline](large-imports.md)). Query each action's exact PID/TID and absolute marked interval. The single indexed open handles both queries and subsequent narrowing.
3. Discover recorded CPU profiles with `trace-profiles FILE`. Select the actual renderer thread's profile. Run the new optional `trace-cpu FILE PID TID PROFILE FROM_US TO_US --hotspots` locally to examine the highest sampled self/inclusive profile nodes by bounded function name. Select a candidate name and use the ordinary `--symbol NAME` mode to get an aggregate exact-name estimate if useful.
4. Inspect independently authorized source for that name, and validate the application outcome separately. Treat sampled time as an estimate, not exact CPU cycles or evidence that a function caused every visual delay. Different stack nodes can have the same name; inclusive weights overlap.

In the initial tests the prior native engine could query an exact known symbol but only exposed profile-local node IDs for hottest sampled stacks. We had to consult the **independent raw profiler** to choose names. This is now addressed by explicit, bounded named hotspot discovery. On the final actual 640-item repeat (native SHA-256 `C36E5718140368D4738C32738D09CC3662E7DE66C1269362C66E6BA447FAA86F`, 3,457,024 bytes), the tool itself exposed the two prominent application functions, before using the raw oracle for any symbol selection:

| Actual action | Native selected symbol | Sample-weighted self | Sample-weighted inclusive |
| --- | --- | ---: | ---: |
| Bulk mark complete | `Store.save` | 57.923 ms | 63.844 ms |
| Clear completed | `Store.remove` | 37.555 ms | 49.638 ms |

The independent raw profile parser verified the exact names, profile-local node IDs and both time weights of **every returned ranked node**, and the subsequent ordinary exact-name symbol queries agreed with independently accumulated weights. Actual implementation source shows `toggleAll` invokes `toggleComplete` for each matching item, with each update performing a Store save/JSON serialization. Clear likewise calls `removeItem` repeatedly and updates filtering/count state; this is a source-supported hypothesis explaining why a larger list incurs repeated work, not a causal guarantee solely from samples. No upstream source changes were applied. An actual app fix is not part of these measurements.

For all four measured trials, the raw interval-union oracle and native `trace-slice` / one-open `trace-workbench` results agreed exactly over the selected thread/window. The separately installed official Chrome Trace Engine 0.4.0 independently matched the largest clipped task on the same file/thread. All sampled symbol costs used the same actual recorded profile. Raw files were removed after retaining compact independent receipts and SHA-256 provenance (2.14–5.32 MB each). No other browser/profiler, user data or competitor speed claim is made.

## Bounded disclosure and transient cost

Named discovery is **opt-in**, separate from ordinary exact-symbol profiling. Up to eight self and eight inclusive profile-local nodes are returned, with strict identifier-shaped names and conservative sensitive-pattern redaction. It never reads out script URLs, file paths, page values, source text or arbitrary error data. No eligible name, damaged stack or wrong profile owner are explicitly partial/unknown. A high cost with a withheld leaf name is accounted by `unlabeledLeafUs`, not silently attributed elsewhere. The resulting name list is not a full source-symbol table or uniqueness guarantee; use only with local artifacts you are authorized to inspect.

A separate structural synthetic maximum-size **node dictionary** check (131,072 nodes including root; 131,071 named/sample-bearing nodes, actual 23,389,853-byte JSON) showed the normal exact-symbol process peak working set 16,990,208 B, 469.8 ms; explicit hotspot process peak 37,818,368 B, 560.7 ms with 5,111,769 name-pool bytes. The output stayed bounded at 8 ranked rows per list. These are one run per mode on Windows, not a broad speed/memory benchmark. This is transient offline import memory, distinct from daemon resident memory; no change to passive CDP capture behavior.

To reproduce with the prewarmed local TodoMVC Git cache and official Trace Engine development oracle, set `TRACEGLINT_TODOMVC_GIT` to the verified local cache, `TRACEGLINT_BIN` to the exact native executable and `TRACEGLINT_PERF_SIZES=640`, `TRACEGLINT_PERF_HOTSPOTS=1` for the real hotspot investigation with `node lab/m31-real-perf.ts`. The synthetic bounds and privacy test is `node lab/m31-hotspots.ts`. Omit the sizes variable for all three sizes. This procedure requires only the authorized local cached source, synthetic fixture values, and short isolated Chromium runs, not network downloads or production data.

## Automatic focus (current native CLI)

For a local recording, the first useful question no longer requires PID, TID,
absolute microsecond offsets or a profile ID:

    traceglint trace-focus capture.trace.json
    traceglint trace-focus capture.trace.json --hotspots

The first command selects the uniquely longest observed RunTask on a known
renderer-main thread (not an arbitrary worker or browser thread), reports
its absolute window and instrumented wall costs, and discovers a unique
recorded profile for that exact thread if available. The second explicitly
opts in to the bounded named CPU hotspot projection for the selected profile.
No function names are returned by default. Sums of inclusive instrumentation
and CPU estimates are different measures. The selected longest task is a
useful triage lead, not attribution to a particular tab or proof of causation.

For a user-designated interaction, the page can emit the exact explicit marks
tg.bulk.start and tg.bulk.end; then run:

    traceglint trace-focus capture.trace.json --mark bulk --hotspots

The pair must be unique, ordered, and on the same known renderer-main thread.
An equally long candidate, conflicting role metadata, missing/truncated mark
pair, unsupported or ambiguous profile ownership is explicitly partial with
a reason. A known selected wall window remains available when only CPU
evidence is unavailable; the command never chooses the first arbitrary
profile. At most 8 window candidates / 4 profile candidates are displayed.
Two streaming passes over the same admitted file handle for a selected wall
window, four if named hotspots are requested and a profile is uniquely
identified. No reopening by pathname between these related scans. The same
input bounds and 120-second window limit apply. Use trace-workbench instead
for repeated adaptive wall-time windows over a retained index.

Actual isolated Chromium capture of the unchanged upstream TodoMVC app with
640 items and independent Store/DOM oracle: default auto focus found an
observed renderer-main RunTask of 108,909 us, correctly selected its recorded
profile, and reported Store.remove self 31,744 us / inclusive 41,156 us.
The explicit bulk action mark pair was 73,808 us and returned Store.save self
66,829 us / inclusive 70,153 us. Both selected coordinates, interval union,
sample weights and named node costs agreed with independent raw-event
oracles; the ordinary per-action official Chrome Trace Engine task comparison
also passed. One real 5,236,437-byte recording; this is an application
investigation example, not a claim about all traces or general speed.
For reproduction use the existing lab m31-real-perf.ts with
TRACEGLINT_PERF_SIZES=640, TRACEGLINT_PERF_FOCUS=1 and
TRACEGLINT_PERF_HOTSPOTS=1. Separately lab/m34-focus.ts exercises synthetic
structural controls including longer worker/browser tasks, equal maxima,
cross-thread, duplicate/truncated marks and ambiguous/missing profiles.

## Post-pilot optional native capture + focus (development source)

The [independent natural-performance pilot](agent-performance-pilot.md) caught real discovery friction: wrong mark prefix, missing trace-cpu topic, and several follow-up tool invocations. Do not retroactively replace those results. The current source-owned adapter can opt in to focus:{mark:"clear",hotspots:true} while recording the same original authorized test-page action. It returns the raw receipt and native focus result together, not a second capture or separately implemented JS analyzer. Named samples remain explicit, default raw-only path unchanged. See [owner adapter](../adapters/playwright/README.md).

Windows x64 Chrome 159.0.8154.113 candidate SHA-256 05a680f147d5c63cc6f634e5fa71f61b384ce3ff7bec6b7e1b33aba6ddddf004, 4,032,000 bytes (4.032 MB / 3.845 MiB). Actual [real test](../lab/m41-capture-focus.ts): mixed 640 upstream items, 480 completed/160 active, one original clear click, actual model and rendered state independently matched 160, same page/browser/document-load count. Page dispatch 73.5 ms, native exact marked renderer window 73.506 ms, capture plus native evaluation 1,809.86 ms on this particular run, raw 2,829,050 B. The raw streamed hash bdbad40e3f2a0414db45e2771c88f85c19d65908b15cf2870e6bb46ac15f13e8 matched the exact native opened handle SHA twice (two explicit digest passes); test-only separate public CLI reproduced the same native report and independent raw mark matched PID/TID/window. Unique recorded profile known; named Controller.removeCompletedItems / Model.read / Store.find sample-weighted inclusive estimates 70.415 ms. Capture ok, analysis partial due other incomplete timeline/profile evidence; not proof of global completeness or causal certainty.

Real wrong-prefix request tg.clear on actual distinct 24-item capture returned partial, no selected window, and suggested retry --mark clear based on the observed unique pair. A separate actual correct marked 24-item capture without hotspots returned no named samples. Five invalid focus option/length/getter cases (getter not invoked) refused before capture/action; heap focus refused. An actual retained public alpha-2 binary preserved a valid raw-only capture on a 16-item test; new optional focus was explicitly unavailable (older unsupported native verifier), raw receipt not erased. Existing public unpinned native result remains backward compatible and has no new digest passes.

Same-binary M7 existing-page raw-only/foreign recorder/cancel/drift passed; independent M31 real 640-item bulk/clear and official task/CPU samples agreed; M32 actual owned-heap retention 0/16/32/0 with independent app/graph oracle and cancellation passed (31.48 MB sensitive synthetic raw removed after checks). Rust 41+1/strict Clippy/TS, existing M34 structural focus/missing/tied/truncated/cross-thread/profile negatives, new exact-prefix/backward-compatible wrong-mark corrections and expected SHA mismatch denial passed. This verifies function and evidence, not independent Agent speed or memory overhead versus another product. The next independent use must be a different task, not this known example.

M33 same-candidate official-client MCP regression passed; ordinary attached native daemon baseline 5,873,664 B working set / 958,464 B private. Optional offline digest/focus does not run in the resident live observer. The actual post-pilot TraceGlint reference self-test exercised the new one-call focus result, kit-relative raw trace path, seven-symbol evidence note and actual hover/delete; zero broker or ordinary driver errors, one genuine partial result, all hidden functions passed. This is a product/driver validation, not a new independent-agent result. A separate abort-only host exited and recorded no hidden score started. Test artifacts removed after compact SHA/score retention.
