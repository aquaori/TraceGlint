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

Plain own data fields and bounded arrays are eligible. Getter values, proxy objects and custom classes are not. The one-shot probe removes its own breakpoint and confirms resume on a positively identified, exclusively owned hit. Do not resume another debugger's pause. At most 24 descriptor reads are attempted; the soft 400 ms sample budget is separate from in-flight protocol/cleanup time. Diagnostic breakpoints may perturb execution: do **not** treat their observed timings as CPU benchmarks.

## Results, privacy and validation

- The JSON schema accepts numeric values up to magnitude 1e9, booleans, null, strings with an explicit byte cap (up to 128), named fields and arrays with an explicit bound (up to 8). One projected value is limited to 2 KiB; the schema has depth/node caps.
- Select authorized diagnostic fields only. Pattern-based redaction is not an anonymizer or a guarantee of catching arbitrary secrets. Do not log or publish session credentials or customer data. Actual opted-in values may be sensitive even if the schema permits them.
- The local SDK requires `allowProjectedValues: true` for a granted sealed HTTP/Console run. Generic metadata queries, summaries, portable count cases and the default offline MCP do not print these projections. The debugger result is a separate operator-only CLI operation.
- `npm run test:m6` reruns eight live synthetic groups and ties each report to a single native binary. Separately, a real, unmodified compiled Vue frontend with an isolated **mock** backend showed the same selected refusal reason in the UI; no production backend, collaboration success or universal application compatibility is claimed.
