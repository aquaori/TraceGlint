# Locally exercised source-level diagnostics (M3)

Build and run `npm run test:m3` with `TRACEGLINT_BIN` pointing to the release executable. No Node dependency in the shipped Rust tool. The test harness opens fresh, sandboxed local Chrome contexts. Ordinary web pages are observation-only. Do not point this prototype at a personal profile.

## A pinned source position and one-shot sample

1. Bind an isolated local test URL's exact target. Create an exclusive new page via `sandbox-open <same-origin-url> 90`; this does **not** clone the borrowed page's cookies or login.
2. Supply a trusted build manifest from your build process, not one invented from the running page: `{"generated":"/bundle.js","generatedSha256":"<lowercase hex>","map":"/bundle.js.map","mapSha256":"<lowercase hex>"}`. The debugger checks the loaded default-world script's Chrome content digest, actual map URL and served map bytes. It accepts only unique ordinary v3 source/line/column segments. Missing columns do not silently bind nearby.
3. `source-map <lease> <manifest.json> src/state.ts 2 1`. Public positions are one-based. Breakpoint installation may relocate to the first executable column **only inside the same mapped segment**. The actual generated position is returned.
4. `debug-arm <lease> <manifest.json> src/state.ts 2 1 maybe 8`. When phase is `armed`, use the application's own reproduction on the **new** page. The terminal may exit. `sandbox <lease> debug-status` retrieves a one-shot result; `sandbox <lease> debug-cancel` removes an unhit probe. Only a named own data binding in the current local scope is considered. Null, Boolean and a bounded number are supported; arbitrary strings, objects, getters, unbound names and globals never become output.
5. The fixed probe samples once and removes its breakpoint before resuming only its positively identified pause. Authentication, page identity, timeout, pre-existing/concurrent foreign pauses, expired/closed lease and abrupt daemon death are tested. No reusable frame or remote-object identifier is exported. Detached/unconfirmed cleanup is not success. `sandbox <lease> close` disposes only the new context.

## From one received operation to an independently observed pixel

`start 30 --correlate /messages 42` opens an opt-in single-main-frame scope for the exact local WS/SSE endpoint. Arm first, perform the action, then `stop <run>` and `correlate <run>`. Selection projects numeric JSON field `op`; no payloads are returned. With no application instrumentation, receipt can be observed but decoding, schedules and paint remain unknown.

The consenting application can emit `console.debug("traceglint.application.v1", 42, sequence, generation, phase)`: integers only, 1-based contiguous sequence, at most 64 marks per run. Phases: begin, decoded, applied, scheduled, paintCallback, workerAck, duplicate, gap, end. A closed ordered ledger supports “not reported in this interval” for a missing phase, **not** a universal claim. Malformed, missing, reordered and explicitly gapped intervals are partial. Worker acknowledgements use application generation labels, **not** fabricated CDP target IDs. Identical transport numbers alone do not prove logical deduplication. A separate physical target-lifetime count is available.

Paint callback is not a pixel. The laboratory compares PNGs of a fixed 32×32 patch with a simultaneously drawn independent comparison patch, covering a same-length decoy, missing schedule, late visible change, unchanged same-color repaint, skipped ledger entry, worker replacement/retry, and a worker coverage gap. A missing HTTP terminal event for a worker script keeps the run partial even when the application's acknowledged sequence remains coherent.

## Boundaries

This is a local functional subset, not arbitrary production debugging, general JavaScript evaluation, all Source Map formats, every breakpoint/logpoint/exception facility, all DevTools panels, or a claim about independent model success or comparative speed. Browser crashes can destroy the private test context; they cannot guarantee application-state recovery. Real comparative studies and other declarative controls are separate work.

## M5 real compiler compatibility
The source argument names an **opaque label in the approved map**; a compiler's `../src/engine.ts` or non-ASCII label is not opened as a file or fetched as a URL. SourceRoot is joined literally; ambiguous mappings still fail. The generated and map paths remain strict same-origin paths with separately verified digests. Optional v3 `file` is allowed to be absent, but a conflicting value is refused. A genuine TS/Preact build with an independent Node SourceMap consumer tests source coordinates and the resumed visible button state. This does not imply support for indexed/sectioned or arbitrary bundled maps.
