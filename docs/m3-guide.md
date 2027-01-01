# Locally exercised source-level diagnostics (M3)

Build and run `npm run test:m3` with `TRACEGLINT_BIN` pointing to the release executable. No Node dependency in the shipped Rust tool. The test harness opens fresh, sandboxed local Chrome contexts. Ordinary web pages are observation-only. Do not point this prototype at a personal profile.

## A pinned source position and one-shot sample

1. Bind an isolated local test URL's exact target. Create an exclusive new page via `sandbox-open <same-origin-url> 90`; this does **not** clone the borrowed page's cookies or login.
2. Supply a trusted build manifest from your build process, not one invented from the running page: `{"generated":"/bundle.js","generatedSha256":"<lowercase hex>","map":"/bundle.js.map","mapSha256":"<lowercase hex>"}`. The debugger checks the loaded default-world script's Chrome content digest, actual map URL and served map bytes. It accepts only unique ordinary v3 source/line/column segments. Missing columns do not silently bind nearby.
3. `source-map <lease> <manifest.json> src/state.ts 2 1`. Public positions are one-based. Breakpoint installation may relocate to the first executable column **only inside the same mapped segment**. The actual generated position is returned.
4. `debug-arm <lease> <manifest.json> src/state.ts 2 1 maybe 8`. When phase is `armed`, use the application's own reproduction on the **new** page. The terminal may exit. `sandbox <lease> debug-status` retrieves a one-shot result; `sandbox <lease> debug-cancel` removes an unhit probe. Only a named own data binding in the current local scope is considered. Null, Boolean and a bounded number are supported; arbitrary strings, objects, getters, unbound names and globals never become output.
5. The fixed probe samples once and removes its breakpoint before resuming a pause whose *visible* ID and location match its own breakpoint. This requires an exclusively operated disposable lease: do not attach another debugger at the same time. Chromium CDP reports breakpoint IDs per session; an independent two-session test shows that coincident breakpoints can have identical IDs (script-location) or different IDs hidden from each other (URL vs script-location). The exact visible ID cannot prove no other debugger also owns the pause. Pre-existing or distinguishable unrelated pauses are refused; coincident ownership and simultaneous external resume cannot be certified. Authentication, page identity, timeout, distinguishable foreign pauses, expired/closed lease and abrupt daemon death are tested. No reusable frame or remote-object identifier is exported. Detached/unconfirmed cleanup is not success. `sandbox <lease> close` disposes only the new context.

## From one received operation to an independently observed pixel

`start 30 --correlate /messages 42` opens an opt-in single-main-frame scope for the exact local WS/SSE endpoint. Arm first, perform the action, then `stop <run>` and `correlate <run>`. Selection projects numeric JSON field `op`; no payloads are returned. With no application instrumentation, receipt can be observed but decoding, schedules and paint remain unknown.

The consenting application can emit `console.debug("traceglint.application.v1", 42, sequence, generation, phase)`: integers only, 1-based contiguous sequence, at most 64 marks per run. Phases: begin, decoded, applied, scheduled, paintCallback, workerAck, duplicate, gap, end. A closed ordered ledger supports “not reported in this interval” for a missing phase, **not** a universal claim. Malformed, missing, reordered and explicitly gapped intervals are partial. Worker acknowledgements use application generation labels, **not** fabricated CDP target IDs. Identical transport numbers alone do not prove logical deduplication. A separate physical target-lifetime count is available.

Paint callback is not a pixel. The laboratory compares PNGs of a fixed 32×32 patch with a simultaneously drawn independent comparison patch, covering a same-length decoy, missing schedule, late visible change, unchanged same-color repaint, skipped ledger entry, worker replacement/retry, and a worker coverage gap. A missing HTTP terminal event for a worker script keeps the run partial even when the application's acknowledged sequence remains coherent.

## Boundaries

This is a local functional subset, not arbitrary production debugging, general JavaScript evaluation, all Source Map formats, every breakpoint/logpoint/exception facility, all DevTools panels, or a claim about independent model success or comparative speed. Browser crashes can destroy the private test context; they cannot guarantee application-state recovery. Real comparative studies and other declarative controls are separate work.

## M5 real compiler compatibility
The source argument names an **opaque label in the approved map**; a compiler's `../src/engine.ts` or non-ASCII label is not opened as a file or fetched as a URL. SourceRoot is joined literally; ambiguous mappings still fail. The generated and map paths remain strict same-origin paths with separately verified digests. Optional v3 `file` is allowed to be absent, but a conflicting value is refused. A genuine TS/Preact build with an independent Node SourceMap consumer tests source coordinates and the resumed visible button state. This does not imply support for indexed/sectioned or arbitrary bundled maps.

## Passive pinned exception-to-source observation (development)

In addition to the exact source-to-generated one-shot probe above,
`source-stack-arm OWN_LEASE SECONDS MANIFEST` and sealed `source-stack RUN`
map a selected script's actually observed uncaught default-world exception
frames in the reverse direction. The separate manifest extends the earlier
pinned build fields with `sourceLabels` (1–16 exact safe public relative
labels; an explicitly listed literal `../src/engine.ts` is never resolved
or opened as a source path). Only the selected generated script and pinned
same-origin map are accessed under the exclusive disposable lease. A
short Debugger metadata enumeration verifies actual script ID/hash,
source-map URL and frame/loader/context at arm; on a valid seal it rechecks
the exact loaded script identity, never sets breakpoints or pauses/resumes.
The capture session needs only Runtime and Page metadata after the brief
enumeration. Source mapping returns the actual mapped segment's original
anchor, not invented source positions inside an interval; no source code,
inline source text, names dictionary, exception text or other script labels
are disclosed in this separate report. Ordinary capture/MCP/SDK/launch
authority is not expanded; known old debugger co-ownership limitation above
remains. See [development entry guide](agent-entry.md) for usage and bounds.

Independent real TypeScript 5.9.3 and Preact 11.3.0 qualification observed
exact script ID/hash/default context across two independent CDP sessions,
with actual `Runtime.exceptionThrown` still carrying that ID after the
brief Debugger subscription was disabled; no pause events. Real selected
script generated 3:15 mapped by the native product to the same Node
`SourceMap.findEntry` result `../src/engine.ts` 3:11, an exact generated
segment start. The actual Preact error stack exceeded the selected top
four, so the overall result stayed partial; the individual mapped frame
remains evidence. Neighbor's independent same-origin error did not enter
the selected lease; a deliberate same-page other-script exception remained
unselected. Granting another original label only leaves the selected frame
with original null. Invalid label, bad script hash, stale map hash, known
same-origin borrowed anchor, same selected URL assigned by newly executed
synthetic code with different script ID, same-origin reload and TTL did not
produce false mapped success. The actual empty capture reported zero and
normal cleanup; expired and fenced observations withheld rows/null counts.
No arbitrary minifier, indexed map or cross-origin application claim.
Reproduce the independent CDP identity check with
`lab/m55-stack-qualification.ts` and the actual native suite with
`lab/m55-source-stack.ts` using the existing locked local
TypeScript/Playwright and approved stock Preact fixture dependencies.

### Combined explicitly granted HTTP metadata (M56)

An optional trusted-manifest `observeNetwork: true` combines this source
stack observation with the normal selected same-main-frame HTTP metadata
in **one** bounded run, rather than collecting two potentially different
actions. `source-stack RUN` includes the real same-run `networkEvidence`
summary; default absent/false retains Console-only and unobserved HTTP
counts null. Both/native CLI `inspect errors` can use `isolated-source-stack`
only when normal raw metadata is independently complete, same-document and
script proof are confirmed, and the stack's narrower incompleteness is the
sole reason for a globally partial run. Pending/loss/identity or ordinary
scope failure never receives that proof; observed preview/lower bounds are
not complete totals. The separate full-stack source state remains partial.
The existing M24 pending-HTTP fallback is not used for this special mode.
No arbitrary request values, MCP/SDK permission or independent app-state
causality is implied. Real TS/Preact file/server/UI save failure and valid
retest plus pending/default negatives in `lab/m56-combined-investigation.ts`
exercise this contract. See the [development entry guide](agent-entry.md).
