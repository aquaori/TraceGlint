# Glint: one-page local investigation

A short textual front end for TraceGlint's existing typed plans and frozen programs. It is not JavaScript and has no ambient browser authority. Use a **disposable, local Chromium test instance** driven by your own tests. See traceglint help glint and traceglint capabilities for discoverable fields. The original JSON and legacy pipe-only files remain available.
For a simple query use `network.requests`, `console.events` or
`run.coverage`. Run `traceglint capabilities sources` for the current
canonical source list and typed fields, or `traceglint help glint` for
syntax (the legacy overview is intentionally bounded). For
an independent reload to check persisted state, stop the action capture
first; a navigation within the capture may make its document-bound
observations partial. Do not guess missing evidence.

## Start and observe one action

PowerShell example (select your built executable; replace port and target with your real isolated test browser):

    $tg = (Resolve-Path target/release/traceglint.exe).Path
    $conn = & $tg attach --port 9222 | ConvertFrom-Json
    $env:TRACEGLINT_SESSION = $conn.session
    & $tg pages
    & $tg bind REPLACE_WITH_TEST_TARGET
    $run = (& $tg start 30 | ConvertFrom-Json).run

Keep the session credential private. Wait for readiness before your own browser driver performs the action. Prior events, other pages, and information outside the selected scope are not reconstructed. If only metadata from one domain is needed, choose `start 30 --sources network` (Page and Network only) or `start 30 --sources console` (Page and Runtime only); decide before the action. In selective mode other metadata sources are not subscribed and cannot be recovered later. Query `run.coverage` for enabled and observedRows; missing sources return null counts, while a selected source with no rows returns an observed 0. A direct query/watch on an unselected source is NOT_CAPTURED; the frozen program reports that binding as not-captured and related values/assertions are unknown. Existing full capture and explicit value/stream/target grants keep their original syntax. Do not combine --sources with those options.

To wait for a *future* event, save failure-watch.glint:

    watch network.requests within 5000ms
      | where status >= 500
      | min 1
      | select method,status,seq
      | retain 1

    & $tg check failure-watch.glint
    $w = (& $tg watch $run failure-watch.glint | ConvertFrom-Json).watch
    # The test driver performs one action. If asynchronous, await concurrently.
    & $tg await $w 3000
    & $tg stop $run

The watch can return state matched with partial coverage. A positive retained HTTP header witness is not a claim of complete coverage, body completion, or application success. Caller timeout does not cancel the watch; watch-status and watch-cancel use the actual opaque watch ID.

## Explain the sealed evidence

Save failure.glint:

    let firstFailure = network.requests
      | where status >= 500
      | first status,method
    let sameStatus = network.requests
      | where status == firstFailure.status
      | count
    let allFailures = network.requests | where status >= 500 | count
    assert exactlyOneFailure: allFailures.count == 1
    return {status: firstFailure.status, method: firstFailure.method,
            sameStatus: sameStatus.count, failures: allFailures.count}

    & $tg check failure.glint
    & $tg run $run failure.glint

On current development builds you do not need to create a temporary file for
an ad-hoc sealed program. Use the ordinary query command with the same text
and semicolons (or newlines):

```powershell
& $tg query $run 'let n = requests | where status >= 400 | count; let c = logs | where level == "warning" | count; return {http:n.count,warnings:c.count}'
```

Use `run RUN FILE` for stored/repeated scripts. Both compile and execute the
same frozen IR; inline programs need a sealed run, and cannot arm a watch,
project application values, start an investigation or perform browser actions.
This inline form is not in the historical alpha-2 download.

No execute or browser access is needed for check or compile. Compile displays the actual typed IR. The run command is read-only (sealed program or legacy query); it cannot initiate a watch or new capture. The watcher and projection forms use distinct commands.

For a selected WebSocket path, query frozen channel attempts (not a live watch):
```glint
let attempts = transport.channels | select channel,handshakeStatus,errorCount,closedAtMs,retainedMessages | take 8
return rows(attempts,8,channel,handshakeStatus,errorCount,closedAtMs,retainedMessages)
```
The operator must first use `start N --stream /path` (explicit `--allow-query-metadata` for query-bearing URLs). Each row is one witnessed WS creation; only the numeric response in a WebSocket handshake CDP event is a status. Missing status/close/error time is null, even when an independent server saw an HTTP rejection. An error count records actual WS-specific error events, not their text or cause. Retained messages count retained frame records, not all traffic. These rows are mutable until seal, intentionally not watch sources. See [actual reconnect evidence](real-aevia.md#websocket-attempt-observation).

Inside a Glint let, first fields is select fields | take 1; an ordinary standalone pipeline uses explicit select/take instead. With multiple rows explicitly select scalar columns then take N (<=32); binding.field is row zero, binding[2].field is row two. Return objects/arrays of references, or rows(binding,4,status,method) for a bounded list. A grouped binding is not itself a return value; use rows above with bucket,count, for example:

~~~glint
let status = requests | group statusClass
let warn = logs | where level == "warning" | count
return {statuses:rows(status,8,bucket,count),warnings:warn.count}
~~~

On current development builds, a filter such as `where status >= 200 and status < 300` compiles to the same two bounded where steps; each predicate counts toward the existing limit. Earlier alpha builds use two explicit where steps. HTTP status is the observed effective response status (null if unknown); `outcome` means transport lifecycle (finished can include HTTP 503, not HTTP success). Use `status >= 400` for HTTP errors and `outcome == "failed"` for transport failures. No raw URL query, headers, body or Console message is implied by these metadata fields.

The list includes sourceComplete and truncated; neither omitted rows nor unknown fields mean zero. Group the supported statusClass dimension (2xx/4xx/5xx) rather than numeric status; for exact individual status codes use explicit filtered rows/counts. The actual Console enum is "warning", not "warn".

If the shell mangles the double quotes inside an inline program, use the same existing file interface instead of weakening the program or retrying unbounded queries. In PowerShell this keeps the text literal and UTF-8 without a BOM (choose an authorized scratch directory):

~~~powershell
$program = @'
let n = requests | where status >= 400 | count
let c = logs | where level == "warning" | count
return {httpErrors:n.count,warnings:c.count}
'@
$file = Join-Path $PWD ('joint-' + [Guid]::NewGuid().ToString('N') + '.glint')
[IO.File]::WriteAllText($file, $program, [Text.UTF8Encoding]::new($false))
& $tg check $file
if ($LASTEXITCODE -eq 0) { & $tg run $run $file }
~~~

Declare assertions before or after the one return. Where operands may be literals or earlier refs; no forward refs or implicit coercion. Four lets and assertions, 8 KiB output, no loops. Unknown inputs stay unknown. Check failures include line/column; runtime type/scope validation is still authoritative. Exit 0 success, 1 known failed assertion, 5 partial/unknown; other errors have explicit codes. Check verdict/status in JSON as well as exit code. A sealed run may remain globally partial while separately witnessed Console/transport metadata has a known assertion. Inspect each assertion, its binding state and metadataSourceBasis; never infer a complete HTTP result from a partial run. See [source completeness](source-completeness.md).

## Explicit authorization for selected values

Ordinary captures expose metadata; selected business values must be granted deliberately. On an **owned, fresh temporary lease** from sandbox-open <local URL> <TTL>, save a project.glint with the exact intended route and shape (one to three policies):

    project within 20s
    http "/commit" {op: {id: text(24)}, stored: boolean}
    console info prefix "apply:" max 1 json [1] {arg1: {op: {id: text(24)}}}
    stream "/events" received {op: {id: text(24)}}

Then check project.glint, project LEASE project.glint, drive the authorized action externally, and stop the returned run. This uses the same operator policies as response-project, console-project, stream-project and project-capture. It is not an arbitrary CDP/evaluation interface. Shape types: number, boolean, null, text(n), {field: shape}, list(maxItems, shape). Existing type, redaction, payload, event and TTL limits apply. For example, conservative text redaction may make an otherwise ordinary ID containing sk- unavailable; never interpret unavailable as a known null or failure.

Only then query literal selected values in a program:

    allow projected values
    let receipt = diagnostics.projected
      | where sourceName == "transport.messages"
      | where valuePath == "$.op.id"
      | first textValue,eventSeq
    return {operation: receipt.textValue, seq: receipt.eventSeq}

SourceName + eventSeq is observation identity, not causation. Independently verify the actual application result. A view from an existing sanctioned snapshot can be imported with let before = view "@actual-ref"; view types and identity are deferred to runtime, never invented by check. Explicit numeric/projected import also requires allow projected values. A granted --integer snapshot or record exposes binding.integer; a separately granted JSON numeric projection is view REF path "$.field" and binding.numberValue. These are different types/fields; neither is an invitation to read arbitrary storage. For a simple retained integer pair compare, storage-diff OLD_REF NEW_REF is an ordinary read-only alternative; use a joint program only if the same authorized Network/Console evidence belongs in the answer.

For an authorized existing SDK/MCP reader, the operator may separately enable ad-hoc programs on selected sealed runs (SDK adHocRuns or MCP adHocProgram:true for a slot). Discover scalar fields through glintCatalog / traceglint_glint_schema, then send this same program text to runGlint / traceglint_run_glint. Dynamic imports of snapshot refs and all browser/capture/watch/project forms stay refused. For selected actual values the host and text both need explicit permission. No pre-registration is needed when that per-run permission is enabled; default readers still require registered recipes.

Raw window capture can influence page performance under bursts; see [actual local interference test](interference.md). Prefer inactive attachment and short bounded scopes.

## Finish

    & $tg detach
    Remove-Item Env:TRACEGLINT_SESSION

Detach leaves the independently owned browser open, retires its runtime and releases any disposable owned lease. Do not copy session strings into a report. For advanced recipes, see [recipes](agent-recipes.md), [structured observations](structured-observations.md) and [SDK/MCP constraints](post-alpha-preview.md). This is a local preview; no new registry/release is implied.

## One planned investigation (preferred when an Agent already knows its question)

A cooperating host first grants one exact isolated existing page, loopback origin, maximum capture domains/time and ad-hoc metadata program permission. The Agent does not need to create another manifest, select a ticket, bind a different page, or acquire a sandbox lease per question. A single [investigation.glint](../examples/investigation.glint) document declares observation, an optional bounded positive watch, and the frozen result:

```glint
investigate within 20s
observe network,console
watch network.requests within 5000ms
  | where status >= 500 | min 1
  | select method,status | retain 1
then
let failed = network.requests | where status >= 500 | count
let warning = console.events | where level == "warning" | count
assert oneFailure: failed.count == 1
assert oneWarning: warning.count == 1
return {failures:failed.count,warnings:warning.count}
```

This assertion describes a diagnostic hypothesis, not a successful business transaction. Change predicates to the actual question. Observe network, console, or network,console (the older observe both remains valid); the sources can only narrow the host permission. Workers are not an investigation source. Prefer explicit units: within 20s for investigation/project and within 500ms or within 5s for watches. Capture uses whole seconds (investigation 1–60, project 1–30); millisecond input must convert exactly to whole seconds. Watches are 100–15000 ms and cannot exceed capture duration. Older bare values keep their original context units, without rounding or increased authority. Omit the watch for a planned negative/aggregate check; specify the final metadata program after `then`. No selected business values, raw response, foreign target, imported view, loop, arbitrary expression or UI action is granted by the text. The existing typed fields/where/count/first/group/summarize reference rules and four lets/asserts apply. `check FILE` and `compile FILE` are offline, using the same compiler and existing Watch/Program IR; these do not observe a browser.

**Agent MCP:** if the owner enabled ad-hoc metadata programs, send this text to `traceglint_begin_investigation({plan: text})` (omit seconds). Wait for ready before independently performing the authorized test action. Optionally `traceglint_investigation_status({waitMs: 3000})` waits only on the selected watch; it is not a click or browser automation. Then `traceglint_finish_investigation({mode: "stop"})` seals that capture and returns its watch witness plus the structured program result. For a lost reply inspect the same plan via status or cancel, never begin again. No additional MCP tool names; conventional arm/read/Glint flow remains for callers choosing it. Watch absence, deadline, loss or cancelled observation is not a positive witness; a known program assertion can remain separate from a partial watch. The program's business truth still needs an independent application check. To retest after a separately authorized repair, the host grants another fresh one-use investigation; do not replay a write in Glint.

**CLI host alternative:** with the exact existing target/origin and authorized source/time, generate a fresh UUID, then:

```powershell
& $tg check examples/investigation.glint
$ticket = [Guid]::NewGuid().ToString()
& $tg investigate $ticket $target $origin 30 both examples/investigation.glint
# Wait for armed/ready, then drive the one authorized test action separately.
& $tg capture-plan-watch $ticket
& $tg capture-stop $ticket
& $tg capture-plan-program $ticket
```

`capture-plan-status` recovers the same plan (no re-arm); on abort use `capture-cancel`. Keep session credential/ticket with the operator. An already retained watch can answer a bounded question without granting another collection; if the watch could not be installed, the native runtime cancels its own capture rather than return ready. The plan and result are scoped to this retained run, not a reusable global script or persistent monitor. A summary/watch/analysis that exceeds the existing bounded tool reply is explicitly refused; use a narrower program/selection.

### Local validation of the planned path (2027-01-01, development)

Native Windows x64 SHA-256 `994AC362FC8B1E9F5BA3E3C0ACC542719DF487996CE4327349ED9189A3D5C4A9` (3,397,632 bytes). Real Chromium local test with one actual button action and independent HTTP server: pre-arm 503 and same-URL sibling page 503 excluded; one selected 503 and independent Console warning observed. The CLI, source and independently installed SDK, and actual MCP official client all returned the selected watch witness and the same structured assertions. A separately configured repaired fixture action actually persisted one result, no HTTP error, narrowed Network-only and Console count null. This is a deterministic test fixture retest, not an independent agent source repair. Deliberately sealing before the watch fired returned partial witness plus known failed assertions (not a claimed app success). Forged source/TTL, actual-value/old view grant, watch-code misuse, concurrent and repeat arm were rejected. A test-only relay discarded an already-successful native plan arm response; status recovered the same run and watch, rearm refused and the later actual action was observed/finished correctly.

The actual MCP test used three plan tools (begin, status/wait, finish) plus the separate UI action; existing six authorized tool names remain. The serialized six-tool discovery result for the same legacy protocol increased from 3,306 to 4,054 bytes, including the grant-compatible plan example; this is wire size, **not** model tokens or a same-task usability comparison. One agent workflow cannot yet establish adoption/quality/time improvement. Actual offline SDK archive 24,389 bytes, old alpha/current read-only consumer and former one-time capture, M17 text/JSON parity, M18 ad-hoc, M22 official legacy/modern, disconnect, arm-race and TTL cleanup, ordinary e2e, M24 source proof, M25 timeline short regression passed. A separate ordinary 60 HTTP + 960 Console object workload native idle sampled WS 5.56–5.57 MiB/private 0.91–0.93 MiB; loaded 6.76–6.79 MiB/private 2.01–2.02 MiB. This is not Node adapter or overall browser memory. Reproduce native/SDK with `node lab/m26-investigation-plan.ts`, and actual MCP after the local offline pack/install with `TRACEGLINT_TEST_MCP=1`. No release or npm publication implied.


## One query across authorized sources (current development source)

For example, a Save action rejected by the server may also raise an exception
in a compiled script. After explicitly granting the pinned script via
[source-stack capture](agent-entry.md#passive-exception-frames-to-original-source-development-cli)
with `observeNetwork:true`, perform the action, seal the run, and use the
same Glint language instead of reading several separately shaped reports:

```glint
let reply = requests | where path == "/api/save" | first status
let exception = console | where level == "exception" | first seq
let frame = stack_frames | where consoleSeq == exception.seq
  | where mappingState == "mapped" | first originalSource,originalLine,originalColumn
assert rejected: reply.status == 409
return {http:reply.status,source:frame.originalSource,line:frame.originalLine}
```

Save as `investigate.glint`, then `traceglint run RUN investigate.glint`.
`stack_frames` is `source.stack_frames`; only selected, explicitly granted
mapped frame anchors exist, and `consoleSeq` is the exact same-run Console
record, not an inferred time correlation. A truncated stack may still have
verified anchors while its completeness and dependent assertions stay
unknown. `worker_requests` is `worker.requests` for the specifically
selected direct Worker's own metadata after its Network enable; its sequence
is **worker-local**, not a page request identifier. No source arm, raw
values, arbitrary page, or extra grant is implied by the query. The existing
source-stack/worker reports remain useful for their capture-specific details.

Use `bindings` to distinguish observed, partial, not-captured and
dependency-unknown conditions. A count in a partial binding is a retained
observation, not a complete count. A verified selected Worker may be complete
while the page's network data and the overall run remain partial. A missing
source returns a null dependent result, not zero. In a frozen program or an
assertion, a requested `window A B` extending outside the actual observation
interval is incomplete (worker observation starts after enable and ends
before subscription shutdown). Legacy pure row filtering outside that
interval does not imply a complete observation there. Use same-run identities,
not timestamps alone, and independently verify application state after reset
or reload.

The [SDK](../sdk/README.md) and [native MCP](native-mcp.md) support the same
program when the trusted host explicitly grants the exact scalar data sources
for that sealed run. Ordinary MCP/SDK ad-hoc grants do not add these sources.
The legacy `run.coverage` rows and overview are compatibility contracts;
advanced per-binding source proof is in each actual query/program result.
These additions are not in the historical alpha-2 downloadable binary.
