# An agent workflow: wait for a failure, then explain it using frozen evidence

The preferred authoring surface is now [Glint in one page](glint-quickstart.md). The examples below also show the JSON IR for SDK integration and compatibility; agents do not need to hand-write nested JSON to execute these bounded recipes.

Use this development build on your authorized local Chromium test target. Bind the page and start capture **before** the action; the passive daemon does not reconstruct the past. Keep the session capability private. The examples use synthetic data.

**1. Wait for a new observation.** With the run active, put this in failure-watch.glint and call watch RUN failure-watch.glint:

```glint
watch network.requests within 5000
  | where status >= 500 | min 1
  | select method,status | retain 1
```

Equivalent JSON IR for watch-open RUN 5000 SPEC:

```json
{"source":"network.requests","where":[["status",">=",500]],"min":1,"select":["method","status"],"retain":1}
```

Save the opaque watch ID. Trigger your normal UI action, or let your own Playwright runner trigger it while `await WATCH 3000` waits. A positive result has `state:"matched"`, the run/sequence, and the **selected metadata at the time of observation**. HTTP status can be known at headers; this proves neither response-body completion nor application success. Other terminal fields wait for a terminal record. An already-retained 503 is not a new witness. You can use `watch-list`, `watch-status WATCH` and `watch-cancel WATCH`. Caller timeout does **not** implicitly cancel the watch. There is no callback script, browser mutation, cross-origin expansion or unbounded event stream.

At most four armed watches/eight retained records, 100–15,000 ms TTL, four scalar filters, threshold 1–64. Optionally keep 1–4 witness rows with up to four allowlisted scalar fields. Truncated/unknown values become null with a counter (not unlabelled strings). Per-watch deferred network queue is 64; overflow and missing data are reported. No raw bodies, cookie values, stack objects, arbitrary console arguments or nested diagnostic payloads are exposed by a watch. Deadline, caller timeout, lost run, source not armed and sealed-before-match are distinct outcomes. A failed wait is not proof of absence.

**2. Compose a known answer after stop RUN.** Use examples/failure-program.glint with run RUN examples/failure-program.glint. For the existing richer example including warnings, use:

```glint
let failed = network.requests | where status >= 500 | first status,method
let same = network.requests | where status == failed.status | count
let failures = network.requests | where status >= 500 | count
let warning = console.events | where level == "warning" | count
assert exactlyOneFailure: failures.count == 1
return {http: {status: failed.status, sameStatusCount: same.count, failureCount: failures.count},
        warningCount: warning.count}
```

This compiles to the following typed JSON-compatible form (program-file RUN recipe.json remains supported):

```json
{
  "let": [
    {"name":"failed","query":{"source":"network.requests","steps":[
      {"where":["status",">=",500]},{"select":["status","method"]},{"take":1}]}},
    {"name":"same","query":{"source":"network.requests","steps":[
      {"where":["status","==",{"from":"failed","row":0,"field":"status"}]},"count"]}},
    {"name":"failures","query":{"source":"network.requests","steps":[
      {"where":["status",">=",500]},"count"]}},
    {"name":"warning","query":{"source":"console.events","steps":[
      {"where":["level","==","warning"]},"count"]}}
  ],
  "return":{
    "http":{"status":{"from":"failed","row":0,"field":"status"},"sameStatusCount":{"from":"same","row":0,"field":"count"},"failureCount":{"from":"failures","row":0,"field":"count"}},
    "warningCount":{"from":"warning","row":0,"field":"count"}
  },
  "assert":[{"name":"exactlyOneFailure","left":{"from":"failures","row":0,"field":"count"},"op":"==","right":{"literal":1}}]
}
```

The same-status count describes only requests with the first observed failure's status. The all-5xx count is the independent operand of exactlyOneFailure; one 500, one 502 and one 503 means three failures, not one. See the executable documentation regression in lab/m16-recipe.ts.

Bindings are evaluated once in order. A missing field leaves a downstream binding at `dependency-unknown`, **not** a query with zero substituted. Assertions on partial/absent data are unknown; known contradictions fail. CLI exit 0 = success, 1 = known assertion failure, 5 = partial/unknown. No claim that temporal co-occurrence proves causation.

To reuse a previous query snapshot rather than recompute it, use `{"name":"earlier","view":"@…"}` in the let list, using an actual reference returned by a count/group/summarize or scalar select+take. An active snapshot stays a partial snapshot even after the run seals. Foreign-run, evicted, unsupported-shape and forward references are rejected. Composing does not install or evict any previously held views. A list return is `{"from":"failed","columns":["method","status"],"take":1}`; it includes truncation relative to the binding's already limited row set and source collection completeness; a `take` never proves there were no additional matching rows. The program verdict applies only to its declared assertions; an unrelated missing returned field can still make the overall status partial (exit 5). `run.coverage` lets you query whether, e.g., transport observation was enabled: disabled is *unknown* for how many rows existed, not zero.

Four lets, 32 scalar rows per row binding, eight columns, 32 KiB maximum staged rows, 8 KiB request/reply envelope, four tri-state assertions. No loops, effects, general joins, shell code, network access, implicit cross-run or cross-origin data access. This is a small relational composition, not full SQL.

**TypeScript consumer.** An operator may register 1–8 fixed `programs` when opening the existing sealed evidence reader. An agent calls `reader.runProgram(run, 'SaveOutcome')` by name. Registration copies the plan, so mutating the original JS object later cannot change the capability. Unregistered programs and ungranted runs are refused; the reader has no live watch or browser-control authority. Raw diagnostics still require their own explicit projections. The Rust engine, not the JS wrapper, evaluates the recipes. The GitHub alpha and npm registry do not include this preview.

## Reproduce a data-dependent, same-core task comparison

Run `lab/m8-agent-task.ts` with the release executable selected in `TRACEGLINT_BIN`. Set `TRACEGLINT_TASK_SEED` to another unsigned 32-bit seed to change routes and variant order. It creates a disposable loopback browser with two tabs, observes the target only, captures a pre-action SSE event and warning, then executes a genuine save-button action in the target tab. The alternatives are healthy, rejected, duplicated and no-op. The post-arm query ties a count of subsequent warnings and event receipts to the actual PUT's recorded request-start time, checks the HTTP status and the number of sends, and keeps the no-op result unknown. The server and the page supply separate postconditions. Earlier events and a failing peer tab must not affect the answer.

Each sealed capture is reused for three alternating repetitions of both a frozen native program and an efficient native plan+batch with local JavaScript assertions. No separate browser run per syntax, artificial single-query baseline, or model is used. Reports contain CLI argument bytes, raw stdout bytes, tool process-spawn wall time, call counts, exact version hash, results and independent server facts. The comparison measures a narrow deterministic dataflow, not human usability, AI correctness, cost, or tokens. Program requests contain the whole recipe; do not hide this cost when comparing against the shorter batch input. Named registered recipes can avoid re-authoring but were not measured in this comparison.

A temporal association is not causation. HTTP success, warnings, and SSE evidence are not themselves proof of a saved application state or of a particular operation reaching the presentation layer. Observe the actual application postcondition separately.

## Compose DOM boundary observations with a sealed capture

A center-point inspection explains what the browser hit at that **specific observation**, not an actual future click. Do not inspect during a capture: `hit-test` and `element-snapshot` deliberately refuse then, avoiding separate CDP inspection traffic interfering with capture.

```text
element-snapshot Before #save --suspect #shield
start 30
# Your own test driver or operator clicks once, independently checks the outcome.
stop RUN
element-snapshot After #save --suspect #shield
```

Use the actual returned refs in a frozen program (the following are placeholders, not reusable handles):

```json
{
  "let": [
    {"name":"pre","view":"@REPLACE_WITH_BEFORE_REF"},
    {"name":"post","view":"@REPLACE_WITH_AFTER_REF"},
    {"name":"sends","query":{"source":"network.requests","steps":[
      {"where":["method","==","POST"]},"count"]}}
  ],
  "return":{
    "before":{"from":"pre","row":0,"field":"relation"},
    "after":{"from":"post","row":0,"field":"relation"},
    "requests":{"from":"sends","row":0,"field":"count"},
    "beforeGapMs":{"from":"pre","row":0,"field":"gapMs"},
    "afterGapMs":{"from":"post","row":0,"field":"gapMs"}
  }
}
```

Each boundary snapshot is one bounded scalar row: label, relation (`self`, `descendant`, `other`, or `unknown`), safe tag, optional suspect hit, point coordinates, opacity, pointer-events, and snapshot duration. On import it also has `phase` before/after and the observed gap in milliseconds to the run boundary. Inspect the scalar row or use it in typed assertions/refs.

The daemon verifies that the snapshot completed at most five seconds before arming, or began at most five seconds after sealing, with a maximum two-second inspection. A matching main-document target/origin, private frame and loader stamps, capture epoch 1, normal completion, confirmed cleanup, and same document at the actual stop boundary are required. A same-URL peer, reload, changed epoch, cancelled/expired/abandoned run, overlapping inspection, invalid/stale/evicted ref or out-of-window observation is rejected. A partial capture or uncertain hit relation propagates partial evidence. There are eight retained snapshots; old refs can be evicted. The snapshot contains no raw selector, loader, candidate CSS rules, attributes, text, or handles. The label is a short explicit identifier, not proof that two selectors denote the same DOM object.

A matching document and near timestamp reduce ambiguity, but they do not guarantee that the DOM, scroll position or business state was unchanged between inspections. In the actual independent fixture the test driver separately observed `document.elementFromPoint`, made a real mouse click, verified the target click, counted backend POST requests and checked the resulting UI. A transparent overlay intercepted the first click (zero sends/idle); after the **test driver** changed its pointer behavior, a second run sent one POST 204 and showed saved. TraceGlint did not mutate the page. The evidence program can summarize the independent observations/transport; only the driver or application oracle proves the postcondition. Temporal matching alone must not be declared causation.

Run `node lab/m12-boundary.ts` on the optimized preview executable. Set `TRACEGLINT_TEST_MCP=1` to additionally exercise the operator-granted named programs through the already-installed independent official MCP client (see adapter README). This is a local real-browser fixture, not a full layout/panel or blind Agent benchmark.

## Compose storage/record snapshots, including a verified same-origin reload

The existing `storage-snapshot` and `record-snapshot` references can also be used as `let.view` bindings; no new storage reader or capture-time inspection is introduced. Keep the usual named presence or integer-only projection and verify an independent application postcondition. For example:

```text
storage-snapshot local revision --integer
record-snapshot idb prefs settings revision --field value
start 30 --read-code /restore-report
# Your own test driver performs one action and same-origin reload; wait for its result.
stop RUN
storage-snapshot local revision --integer
record-snapshot idb prefs settings revision --field value
```

Use actual pre/post refs. A program can correlate the state and HTTP evidence, e.g.:

```json
{
  "allowProjectedValues": true,
  "let": [
    {"name":"before","view":"@REPLACE_WITH_PRE_LOCAL_REF"},
    {"name":"local","view":"@REPLACE_WITH_POST_LOCAL_REF"},
    {"name":"record","view":"@REPLACE_WITH_POST_RECORD_REF"},
    {"name":"applied","query":{"source":"network.requests","steps":[
      {"where":["path","==","/restore-report"]},
      {"select":["code","status"]},{"take":1}]}}
  ],
  "return":{
    "before":{"from":"before","row":0,"field":"integer"},
    "local":{"from":"local","row":0,"field":"integer"},
    "indexedRecord":{"from":"record","row":0,"field":"integer"},
    "applied":{"from":"applied","row":0,"field":"code"}
  },
  "assert":[
    {"name":"sameProjection","left":{"from":"before","row":0,"field":"projectionId"},"op":"==","right":{"from":"local","row":0,"field":"projectionId"}},
    {"name":"consistent","left":{"from":"local","row":0,"field":"integer"},"op":"==","right":{"from":"record","row":0,"field":"integer"}}
  ]
}
```

Unlike the DOM hit-test source, storage can survive a **same-origin reload that was actually inside the run**. A pre snapshot must match the exact initially armed frame/loader; a post snapshot must match the actual final frame/loader verified at normal stop. Same target and origin, completed capture/cleanup, ≤5 seconds to the corresponding boundary and ≤2 seconds for the snapshot are required. A different page or another reload after stopping does not match, even on the same URL; an unconfirmed/cancelled/expired or scope-changed run is refused. A captured navigation with a new final document must have a corresponding capture epoch, not merely a new loader without evidence of the navigation. Snapshots do not claim that data persisted across unobserved or unrelated documents.

Imported `storage.boundary` has typed fields in `capabilities.importableSnapshots`: phase/gap/snapshot duration; an opaque `projectionId` shared only by currently retained exact same key/kind/mode/target/origin observations; `storageKind`, `present`, `integerRequested`, optional `integer`, lookup/visibility and boundaryEpoch/differentDocument. No raw key name or document stamp leaves the composite source. Eight existing storage/record refs are retained (separate from eight DOM refs). Use an explicit projectionId equality check when comparing a before and after of the same selected state. `differentDocument` describes the snapshot relative to the initially armed document; check `boundaryEpoch` for captured navigations. Script-visible cookie absence is not HttpOnly absence. Named IDB/cache integer snapshots are not proof of which value was read or used by the application.

Numeric storage/record imports require `allowProjectedValues:true` in the frozen program and, when using the SDK/MCP, in the operator's reader/manifest grant too. Presence-only snapshots do not require a value grant and never return the underlying content. The normal snapshot/diff APIs remain unchanged. A known absent key and a present but noninteger value are distinct; the latter gives partial and a missing integer rather than 0. No active inspection, storage writes, enumerating values, arbitrary script, network fallback, or access to ungranted runs.

The real local T11 regression (`node lab/m13-storage-boundary.ts`, optional `TRACEGLINT_TEST_MCP=1`) drives a genuine save button, receives PUT204, then reloads an app whose source actually reads one selected IndexedDB record and sends a report. In the deliberately incomplete save, localStorage advances 7→11 while IDB/report/visible UI stay 7; the corrected variant updates both stores/report/UI to 11. The native program correctly fails/passes its state-consistency assertions; independent source location, backend inputs and browser UI establish the fixture's read path. A generic application's snapshots alone do not establish causation or which source it reads.


## Authorized WS/SSE data leaves (post-alpha local preview)

Use a fresh isolated local lease, then arm **before opening the selected connection**:

    stream-project LEASE 20 /events received shape.json

Choose exactly one same-origin path, a direction (sent or received), and an ordinary bounded JSON projection schema such as:

    {"fields":{"message":{"fields":{"state":{"text":16},"revision":"number","ready":"boolean","reason":"null"}}}}

The explicit grant observes the first three matching-direction JSON messages (WS text, UTF-8 binary JSON or SSE data); no raw payload is retained. Each input is at most 4096 bytes, each projected result at most 2048 bytes, with existing type/depth/item/text and sensitive-data restrictions. Transport metadata remains available separately. Additional matching messages count toward projectionDrops, malformed/oversize/wrong-type/redacted inputs produce partial evidence, and a run with no selected message is unknown. A known nonselected endpoint is excluded, while an unobserved channel creation or frame scope change remains an evidence gap. This is a single-frame scope, not a WebSocket proxy, opaque binary decoder, reconnect accounting guarantee or proof an application processed a message.

After sealing, a frozen program may bind an explicitly selected leaf of diagnostics.projected (filter valuePath, then select eventSeq and a typed value field). Use that eventSeq as the seq predicate in transport.messages to get the *same* message's channel, direction, transport or timing. The sourceName is transport.messages; eventSeq is run- and source-local, not an operation ID or message UUID. A same-sequence join is evidence identity, not causation or proof of application acknowledgment. The program's allowProjectedValues:true and an explicit SDK/MCP reader grant remain independently required. No values are returned from a generic transport query, default projection list, portable summary/export or MCP metadata tool. Use application/backend instrumentation or actual user-visible outcomes when asserting applied state.

Transport value summaries/comparison are scope contract v5 and compare only like origin, target, route, direction and schema; earlier readers without v5 support fail closed. Existing numeric --json-id, ordinary metadata, v2–v4 summaries and older sealed program controls remain unchanged.


## One operation, multiple authorized projections

The local post-alpha command project-capture LEASE 20 grants.json arms two or three existing value policies together after target/document verification, before any selected observation. The operator supplies a local JSON file of at most 4096 bytes, e.g.:

    {
      "http": {
        "route":"/commit",
        "shape":{"fields":{"op":{"fields":{"id":{"text":24}}},"stored":"boolean"}}
      },
      "console": {
        "level":"info","prefix":"apply:","maxEvents":1,"jsonArgs":[1],
        "fields":{"arg1":{"fields":{"op":{"fields":{"id":{"text":24}}}}}}
      },
      "stream": {
        "route":"/events","direction":"received",
        "shape":{"fields":{"op":{"fields":{"id":{"text":24}}}}}
      }
    }

Omit a policy you do not need; two are sufficient. HTTP still reads one bounded selected response when the run is sealed. Console and transport keep their existing event, input and output caps. The manifest grants no arbitrary evaluator or raw access; a sensitive shape, unknown property, invalid destination, unavailable budget, wrong lease or ambiguous framed stream scope refuses the whole arm. None of the otherwise valid policies is silently armed on failure. The three single-source commands also share this preparation boundary without changing their authorization scope.

Drive the action once with your test driver and seal. Query diagnostics.projected with a sourceName predicate and valuePath (the same path can appear in different sources). For example, bind arrival from transport.messages at $.op.id; bind HTTP from network.requests at $.op.id; bind a tagged log from console.events at $.arg1.op.id. Select textValue/eventSeq explicitly. In a frozen program, compare the business-key values via scalar references, then return results and independent postconditions. eventSeq identifies an event only within its source and run; the two sources may both have seq=1. Leaves are grouped by source, not implicitly ordered as a timeline; do not use sequence or time proximity to infer causality. The same event can be joined to its own network/console/transport metadata by source and sequence.

A missing or partial granted source cannot yield an all-source pass. In the independent local fixture, a 200 HTTP result and "stored":true still fail when SSE references a different operation key than the actual persisted identifier. A successfully persisted key with an omitted matching diagnostic log is unknown for the declared three-source assertion, not a capture failure disguised as success. A selected business claim and independent application truth remain distinct. Scope contract v6 and comparisons include the exact set of policies and their immutable route/shape/direction/prefix; old summary consumers can refuse v6 while current readers still accept v1–v5. Normal summaries omit actual values, and the separate recipe/reader permissions remain mandatory.
