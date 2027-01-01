# Memory and retention

Inspect authorized existing local V8 heap snapshots before collecting new raw data.

~~~text
traceglint heap-growth baseline.heapsnapshot after.heapsnapshot --names
traceglint heap-census baseline.heapsnapshot --class ConstructorName
traceglint heap-inspect after.heapsnapshot --class ConstructorName
traceglint heap-compare --class ConstructorName baseline.heapsnapshot after.heapsnapshot
traceglint heap-class-cut after.heapsnapshot --class ConstructorName --memory-mib 64
~~~

When the constructor is unknown, use `heap-growth` in the current development build first. It ranks positive object-count and shallow-byte changes from two explicitly selected local V8 snapshots. `--names` explicitly permits disclosure of eligible identifier-like class names; omit it for an anonymous ranking. Sensitive/nonidentifier labels are aggregated and never matched across snapshots, so a partial result is honest. A larger candidate is a lead, not a leak finding. The result intentionally leaves the leak verdict unknown (exit 5), with no retained-byte attribution. Follow with the actual class name and snapshots from the same relevant workload. Census reports counts and shallow bytes, not retained bytes. Inspect/compare/cut depend on the validated graph, supported format and boundaries; cut estimates rooted reachability with/without the selected class, not a per-instance deletion recommendation. Do not interpret constructor growth alone as a memory leak. A stable cache and a retained event listener can have very different release/retainer behavior.

For a real investigation, take a baseline, perform a bounded user action repeatedly on the same owned test page, take another snapshot, reproduce the intended teardown, and compare another snapshot. Choose whether an explicit additional GC is authorized; gc false does not imply that the V8 snapshot itself cannot trigger GC. Check actual UI and application state after each meaningful phase. If strong retention stays across disposal, inspect the actual registration/disposal path and rerun a matched test. No invented retained paths or automatic leak diagnosis.

Existing-page snapshot capture requires the test runner's actual dedicated temporary BrowserServer and stable isolated Page, explicit local origin and raw consent. Use the [owner adapter's captureOwnedHeap](https://github.com/aquaori/TraceGlint/blob/v0.1.0-alpha-2/adapters/playwright/README.md#snapshot-the-same-existing-pages-heap). An arbitrary CDP port or page handle is not ownership proof. Alternatively heap-record OWN_LEASE NEW.heapsnapshot --local-raw is for an explicitly owned disposable lease, with --gc only if authorized. Never capture a personal profile, customer data or unexpected other tabs/frames/workers. A raw heap contains strings and may substantially pause/affect browser memory; its file limit is not a browser RSS guarantee. Use new local paths, bounded size/time, handle partial/failure honestly, and keep/share only authorized minimized evidence.
