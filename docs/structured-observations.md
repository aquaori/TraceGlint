# Reading selected application state (local development preview)

Use this when a failing HTTP status alone cannot explain what the UI reported. Start with a disposable **loopback development build**, synthetic accounts/data, and a locally attached session. Do not use an existing signed-in page as the observation target. These examples do not create browser actions, read arbitrary payloads or start an MCP session.

## 1. Does a failed operation explain the message the user sees?

1. Bind a local test page and open a fresh context at its origin with `sandbox-open http://127.0.0.1:PORT/ 120`. Use the returned lease, not the bound page ID. Open the newly created test page; enter only synthetic values.
2. Write `error-shape.json` containing `{"fields":{"code":"number","msg":{"text":64},"data":{"fields":{"retry":"boolean"}}}}`.
3. Before clicking the button, run `response-project LEASE 20 /jobs/submit error-shape.json`. Capture starts before the action.
4. Click once, wait for the operation to settle, then `stop RUN` and `projected-response RUN`. Independently compare the returned `msg` with the actual UI text and the expected server transaction. `businessVerdict` stays unknown: an error-free request does not show that the app saved anything.
5. Finish with `sandbox LEASE close` and `detach`.

The capture considers an exact same-origin, query-free route in the fresh page and only a small JSON response. It does not generalize across borrowed contexts, domains, streaming bodies, redirects or arbitrary content. Length overflows, missing fields, wrong types and protected-looking strings are flagged, not silently converted to false or zero. A legitimate observed JSON null is different from a missing value: check `complete`, `issues` and coverage.

## 2. Which tagged diagnostic did the application actually log?

Create `logger.json`:

```json
{
  "level": "info",
  "prefix": "jobs:",
  "maxEvents": 2,
  "fields": {
    "message": {"text": 64},
    "arg1": "number",
    "arg2": {"fields": {"done": "boolean", "labels": {"items": {"text": 24}, "maxItems": 2}}}
  },
  "jsonArgs": [2]
}
```

Arm `console-project LEASE 15 logger.json`, invoke the application once, `stop RUN`, then `projected-console RUN`. A matching `console.info("jobs: merge", 7, JSON.stringify({done:false, labels:["left","right"]}))` yields the observed message, number and declared typed fields. The label and level must match; an ordinary object handle is not its contents and yields incomplete evidence rather than invoking getters or following handles. When two records were allowed but three matched, inspect the count: the omitted event is **not** recoverable through a cursor.

## 3. Which local property existed at a known source location?

Use `debug-project LEASE manifest.json src/state.ts 2 1 diagnostic 7 shape.json`, where the compiled script and matching v3 source map are pinned in the manifest. Line/column are one-based original-source coordinates. Invoke the application, then `sandbox LEASE debug-status`. No user expression is accepted. The root is one named local; nested selections are declared in the same JSON shape vocabulary. An inaccessible property stays unknown, not a genuine null. No live object handles, global search or prototype enumeration. Use `sandbox LEASE debug-cancel` to cancel an unhit probe.

Plain own data fields and bounded arrays are eligible. Getter values, proxy objects and custom classes are not. The one-shot probe removes its breakpoint and confirms resume on a matching visible breakpoint hit. Operate an exclusive disposable lease, with no concurrent debugger: CDP breakpoint events are session-scoped and a co-located external breakpoint may be indistinguishable or hidden. See the independently reproduced limitation in the source debugging guide. At most 24 descriptor reads are attempted; the soft 400 ms sample budget is separate from in-flight protocol/cleanup time. Diagnostic breakpoints may perturb execution: do **not** treat their observed timings as CPU benchmarks.

## Results, privacy and validation

- The JSON schema accepts numeric values up to magnitude 1e9, booleans, null, strings with an explicit byte cap (up to 128), named fields and arrays with an explicit bound (up to 8). One projected value is limited to 2 KiB; the schema has depth/node caps.
- Select authorized diagnostic fields only. Pattern-based redaction is not an anonymizer or a guarantee of catching arbitrary secrets. Do not log or publish session credentials or customer data. Actual opted-in values may be sensitive even if the schema permits them.
- The local SDK requires `allowProjectedValues: true` for a granted sealed HTTP/Console run. Generic metadata queries, summaries, portable count cases and the default offline MCP do not print these projections. The debugger result is a separate operator-only CLI operation.
- `npm run test:m6` reruns eight live synthetic groups and ties each report to a single native binary. Separately, a real, unmodified compiled Vue frontend with an isolated **mock** backend showed the same selected refusal reason in the UI; no production backend, collaboration success or universal application compatibility is claimed.

## 4. Compose explicitly projected leaves without moving the entire JSON object

After a `response-project` or `console-project` run is **sealed**, the derived source `diagnostics.projected` exposes only bounded leaf records from that run's already-approved projection. It does not reread bodies, page objects or arbitrary console arguments. The HTTP and console projections are still separately armed scopes, not a combined raw recorder.

```text
diagnostics.projected | where valuePath == "$.result.revision" | select eventSeq,valueKind,numberValue | take 1
```

Each row identifies its originating `sourceName` (network.requests or console.events), original eventSeq, epoch and observed relative time. Paths use the original selected schema, for example `$.result.jobs[0].done`. The typed columns are `textValue`, `numberValue`, and `booleanValue` (only the corresponding type is populated). A default/whole-row query omits all three value columns. Ordinary HTTP/console metadata, summaries, portable cases and offline MCP continue to omit diagnostic data.

`valueKind` distinguishes number, text, boolean, observed JSON null, empty-array/empty-object marker, and unavailable. An unavailable null has an `unavailableReason` (e.g. missing, redacted, type-mismatch, or unlisted-issue); an observed null has kind `null`. A retained actual false or numeric zero stays false or zero. Do not use null as a blanket default or infer complete coverage from one field. Select a path/kind before testing its typed column. Any incomplete projection (including omitted console events), unobserved eligible event, or underlying capture gap makes the derived source partial. A captured valid empty array is represented by an explicit marker, not confused with no observed event. `run.coverage` reports whether this source was granted; leaf-row counts there are null because derivation is deferred until explicitly queried. An ungranted derived source is NOT_CAPTURED, never a genuine zero count.

A native frozen program must opt into projected-value composition separately, even to reuse a cached view of that source. Example:

```json
{
  "allowProjectedValues": true,
  "let": [
    {"name":"rev","query":{"source":"diagnostics.projected","steps":[
      {"where":["valuePath","==","$.result.revision"]},
      {"select":["eventSeq","numberValue"]},{"take":1}]}},
    {"name":"request","query":{"source":"network.requests","steps":[
      {"where":["seq","==",{"from":"rev","row":0,"field":"eventSeq"}]},
      {"select":["status","method"]},{"take":1}]}}
  ],
  "return":{
    "revision":{"from":"rev","row":0,"field":"numberValue"},
    "http":{"from":"request","row":0,"field":"status"}
  }
}
```

Here the linkage is the original observed event sequence, not a guessed timestamp match. On a console-projected run, use the same pattern with `console.events`. Assertions apply to selected typed values, not business truth. An HTTP 409/403 plus matching nested data is evidence of the observed denial; independently verify user-visible behavior. The TypeScript reader additionally requires `allowProjectedValues: true` in its reader configuration **and** the immutable registered recipe flag. Missing either refuses the capability. There are no live value watches, schema-bypassing queries, cross-run joins, new body reads or generic debugger object access here. Derivation is temporary, bounded to 192 leaf rows (three retained events × the original 64-node schema cap), retains existing row/view and 8 KiB wire budgets, and adds no capture-time retained data.

Reproduce the local synthetic HTTP/Console, missing/partial, false/zero/null/array, cached-reference and SDK grant controls with `node lab/m10-projected-rows.ts` against the selected optimized executable. A separate owner-only harness verified the same native dataflow against a genuine unmodified compiled Vue Aevia guest-admission workflow served from its local fixture, with mock HTTP backend. No actual production account, authentication or collaboration was touched.
