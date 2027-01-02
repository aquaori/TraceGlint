---
name: traceglint
description: Investigate an actual authorized Chromium web-app test page, or analyze local Chrome traces and V8 heaps, using TraceGlint's bounded observations to diagnose and verify frontend/network/performance/memory problems. Not a browser automation or arbitrary production-CDP tool.
---

# TraceGlint

Use the installed or explicitly provided executable (Windows portable: .\traceglint.exe; no Node/Rust needed). Do not install/download without authorization. Alpha-4 supports the documented core queries and structured sealed MCP entry. Alpha-3 lacks the newer scoped error context and batched known-window interface; alpha-2 uses canonical queries instead of newer shortcuts.

## Choose one evidence query, not another runtime

Glint runs through the same CLI. One simple count/filter is usually best as an ordinary pipeline; use a Glint program when a later filter depends on an earlier result or several selected sources belong in one structured answer. That can eliminate extra calls and copying earlier results. It does not add permissions.

    traceglint query RUN 'requests | where status >= 400 | count'
    traceglint query RUN 'let slow = requests | sort durationMs desc | first method; let related = requests | where method == slow.method | count; let warn = logs | where level == "warning" | count; return {slowestMethod:slow.method,sameMethod:related.count,warnings:warn.count}'

In ordinary pipelines use select fields | take 1; first fields is shorthand inside Glint lets. The Console enum is "warning", not "warn"; inspect errors does not count warnings. Network `status` is effective HTTP (null=unknown): `where status >= 200 and status < 300` is HTTP 2xx, `status >= 400` is HTTP errors. `outcome` is transport (finished even for HTTP 503; failed, cancelled, redirect, pending), not business success. Metadata uses `path`, not raw URL/header/body/message. Alpha-4 accepts lowercase and as consecutive filters; older alpha uses repeated | where. Substitute the actual returned run ID for RUN (e.g. 1), not literal RUN or run-1. For a grouped return select its bounded rows, not the bare binding:

    let levels = logs | group level
    return {levels:rows(levels,8,bucket,count)}

PowerShell: use a single-quoted whole query with one pair of JSON double quotes for each string (not doubled quotes). If inline quoting is uncertain, write UTF-8 .glint, check FILE, then run RUN FILE. This executes the same frozen program.

For a granted integer snapshot, let before = view "@ACTUAL_BEFORE_REF" then before.integer; a separately granted projected JSON number leaf uses view "@ACTUAL_REF" path "$.revision" then name.numberValue. These are different fields; prepend allow projected values only if granted. Ordinary storage-diff OLD_REF NEW_REF also reads an exact retained integer pair. Do not guess refs or infer business success without independent state.

## Shortest useful path

For a failed-save/retest, see the [tested two-editor example](../../docs/save-investigation.md). Often metadata suffices: arm, authorized driver action, seal, query, independent reload or server check. SDK launchTestPage handles exact local owner/grant; MCP has its own trusted-host mode. Discover only the capability needed.

- Offline discovery: traceglint capabilities topics, then the relevant network/dom/storage/performance/memory/glint topic; capabilities sources lists exact typed fields. Released alpha-2: use capabilities and command help.
- Existing recording: stay offline. Related timeline windows: traceglint trace-workbench FILE --memory-mib 64 reuses one index. Use actual ready tracks/marks; direct JSONL window or (Alpha-4) compact one-element batch for an adaptive question, up to six already-known windows per batch. Consume returned JSON, not manual transcription. Close with {"op":"close"}. [Copyable examples](../../docs/large-imports.md#reuse-one-validated-timeline-for-several-questions); use ordinary slices/scripts for small or custom questions.
- For an already sealed run, query the actual RUN. Use help query, capabilities sources or help glint for exact fields/syntax. inspect errors RUN separates HTTP/transport/console errors. Query form examples above require a sealed run.
- For a new explicitly authorized local test app on Alpha-3 or Alpha-4, traceglint launch http://127.0.0.1:PORT/path opens and binds its own headless page. Run it as a foreground child, read the first private ready JSON line without logging it, connect the existing test driver to browserPort and use the private session for observation. No bind is needed. Detach or let the TTL close only this owned browser. See traceglint help launch. Alpha-2 uses attach instead.
- For a real live action, use an explicitly authorized isolated local Chromium test endpoint, not a signed-in/daily browser. Attach to its loopback port, retain the session privately, list pages, and bind the exact intended targetId. `pages` returns origin/context/targetId, not title/full URL; if the authorized exact target is ambiguous, obtain the driver/operator-known ID rather than choosing an arbitrary same-origin page. For an ordinary CLI attachment, after sealing a run you can keep the same verified connected session/binding through an authorized same-target same-origin reload, then start a new run. Do not reuse a sealed run or rearm a spent one-use grant.

PowerShell example when the operator supplies a dedicated test port:

~~~powershell
$tg = (Resolve-Path .\traceglint.exe).Path
$conn = & $tg attach --port 9222 | ConvertFrom-Json # use the real test port
if ($LASTEXITCODE -ne 0) { throw 'Attach failed; check isolated endpoint.' }
$env:TRACEGLINT_SESSION = $conn.session
try {
    & $tg pages
    & $tg bind EXACT_AUTHORIZED_TARGET_ID
    if ($LASTEXITCODE -ne 0) { throw 'Exact target not bound.' }
    $run = & $tg start 30 --sources network | ConvertFrom-Json
    if ($LASTEXITCODE -ne 0 -or $run.state -ne 'armed') { throw 'Not armed.' }
    # Your existing test driver performs the intended action.
    & $tg stop $run.run
    & $tg query $run.run 'network.requests | where status >= 400 | count'
} finally {
    & $tg detach
    Remove-Item Env:TRACEGLINT_SESSION
}
~~~

In unattended scripts, use the operator/driver-supplied exact ID and existing action, not interactive prompts.

Current-build shortcuts: traceglint inspect failed-requests RUN; traceglint inspect slow-requests RUN 100. Run traceglint help inspect for exact meaning. Use both domains only when needed; default capture includes Network and Console. Seal before separate reload/retest. The capture cannot reconstruct events that preceded arming.

On an Alpha-4 attachment, use `status.retention` after terminal CDP loss. Previously sealed evidence stays readable for a short authenticated idle grace (default 120s; operator can configure it before attaching). Do not try to resume live observations on this old session; attach explicitly to the authorized isolated endpoint when needed. Detach normally.

Partial, dropped, pending, expired, excluded or unselected evidence is not a negative result. Check coverage and the applicable source before asserting absence. HTTP success alone does not prove state, persistence or rendering. Verify the real application outcome independently. Keep bearer/session values and raw artifacts private. Detach only your own runtime; do not seize a browser, debugger or capture owned by another process.

## Read one relevant reference when needed

- [Network and console](references/network.md): failed/slow requests, selected WebSocket metadata, business response vs UI state, concise cross-source Glint.
- [Performance](references/performance.md): first useful query on a trace, sampled hot functions and real action windows, capture on an owned Playwright page.
- [Memory](references/memory.md): compare actual snapshots, retained size/reachability and controlled reproduction, no automatic leak verdict.
- [Debugging](references/debugging.md): DOM hit testing, named storage, source mapping and scoped control, SDK/MCP entry.

Use authorized existing MCP/SDK grants if the host already provides them; no need to switch from a working CLI to them. Browser actions stay with the user's test driver. Prefer short, selective captures; raw profiling/heap files, actual values and debugger/control operations require separate explicit scope.

If a trusted host configured native MCP `--sealed-report-manifest`, use
`traceglint_list_reports` when the granted slot is not already known. Read only the listed slot/report
pairs with `traceglint_read_report`, follow the returned `next` cursor,
and keep `observedCounts` separate from complete `counts`. A source-stack
report can include already-granted same-run HTTP metadata; a worker report
never substitutes wire for effective status. These tools are read-only
and do not create observations. If the slot also grants `querySources`, use
its actual slot directly (e.g. `r1`). For counts or row
previews, use `traceglint_query` if advertised (e.g.
`{"slot":"r1","queries":[{"key":"errors","source":"network.requests","mode":"count","where":[["status",">=",400]]}]}`).
To avoid a second call for dependent metadata, select fields using
`mode:"first"` and use `{"ref":"earlierKey.field"}` as the value in a later
where filter in that same batch. For assertions or richer programs use
`traceglint_run_glint`; call
`traceglint_glint_schema` only when you need the scoped fields. Query those exact sources together. `bindings` qualifies partial and missing evidence;
`stack_frames` links to the exact same-run Console sequence, and
`worker_requests` has its own selected Worker scope, not page identity. Do not invent grants or try to recover an
evicted run by recapturing. Ordinary investigation tools are a separate
explicit grant; a fixed report grant alone implies neither a query grant nor actual-value permission.
