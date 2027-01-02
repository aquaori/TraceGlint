---
name: traceglint
description: Investigate an actual authorized Chromium web-app test page, or analyze local Chrome traces and V8 heaps, using TraceGlint's bounded observations to diagnose and verify frontend/network/performance/memory problems. Not a browser automation or arbitrary production-CDP tool.
---

# TraceGlint

Use the installed or explicitly provided executable. In a Windows portable folder this is .\traceglint.exe; otherwise use its verified path. Do not install or download a replacement without authorization. If unavailable, describe what is needed. The Windows portable CLI needs no Node/Rust to run. This skill targets the current source build; if using the released alpha-2 binary, use the canonical query examples instead of the newer shortcuts and focused help.

## Shortest useful path

For an ordinary failed-save/retest task start with the [same tested two-editor example](../../docs/save-investigation.md) in the source repository. A metadata-only network capture is often enough: arm, let the authorized driver act, seal, check the relevant request and independently verify reload or the server state. You do not need Glint unless a watch, multiple conditions or a structured result would help. In a new authorized local app, the SDK launchTestPage helper handles exact page, one-use grant and private lifecycle; MCP has its distinct trusted-host mode. Do not seek every capability before making the first relevant observation.

- Current development builds: `traceglint capabilities topics` lists the available task-focused pages. Go directly to `traceglint capabilities network` / `dom` / `storage` / `performance` / `memory` / `glint` as relevant for the actual commands and permissions; `traceglint capabilities sources` is the exact shared typed-field registry. These commands run offline. Released alpha-2: use `traceglint capabilities` and the actual command help instead.
- For existing recordings, work offline: choose Performance or Memory below. Do not launch a browser merely to analyze an existing file.
- For an already sealed run, query that run. Run traceglint help query or traceglint capabilities sources for the compact exact field/type catalog. Older alpha-2 builds: traceglint capabilities. A single direct query is often sufficient; traceglint inspect errors RUN gives separate HTTP/transport/console counts on current builds. Use an inline Glint program for a cross-source question without making a file; use `run RUN FILE` for reusable scripts. Both seal first. `help glint` explains syntax.
- For a new explicitly authorized local test app on a current source build, traceglint launch http://127.0.0.1:PORT/path opens and binds its own headless page. Run it as a foreground child, read the first private ready JSON line without logging it, connect the existing test driver to browserPort and use the private session for observation. No bind is needed. Detach or let the TTL close only this owned browser. See traceglint help launch. Alpha-2 uses attach instead.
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

`inspect errors` is an error/exception summary, not a warning count. For warnings use `traceglint query RUN 'logs | group level'`. In unattended scripts, use the operator/driver-supplied exact ID and existing action instead of interactive prompts.

Current-build examples: traceglint query RUN 'requests | where status >= 400 | count'; for joint evidence `traceglint query RUN 'let n = requests | count; let c = logs | count; return {http:n.count,console:c.count}'`; traceglint inspect failed-requests RUN; traceglint inspect slow-requests RUN 100. Run traceglint help inspect for exact meaning. Use both domains only when needed; default capture includes Network and Console. Seal before separate reload/retest. The capture cannot reconstruct events that preceded arming.

On a current development attachment, use `status.retention` after terminal CDP loss. Previously sealed evidence stays readable for a short authenticated idle grace (default 120s; operator can configure it before attaching). Do not try to resume live observations on this old session; attach explicitly to the authorized isolated endpoint when needed. Detach normally.

Partial, dropped, pending, expired, excluded or unselected evidence is not a negative result. Check coverage and the applicable source before asserting absence. HTTP success alone does not prove state, persistence or rendering. Verify the real application outcome independently. Keep bearer/session values and raw artifacts private. Detach only your own runtime; do not seize a browser, debugger or capture owned by another process.

## Read one relevant reference when needed

- [Network and console](references/network.md): failed/slow requests, selected WebSocket metadata, business response vs UI state, concise cross-source Glint.
- [Performance](references/performance.md): first useful query on a trace, sampled hot functions and real action windows, capture on an owned Playwright page.
- [Memory](references/memory.md): compare actual snapshots, retained size/reachability and controlled reproduction, no automatic leak verdict.
- [Debugging](references/debugging.md): DOM hit testing, named storage, source mapping and scoped control, SDK/MCP entry.

Use authorized existing MCP/SDK grants if the host already provides them; no need to switch from a working CLI to them. Browser actions stay with the user's test driver. Prefer short, selective captures; raw profiling/heap files, actual values and debugger/control operations require separate explicit scope.

If a trusted host configured native MCP `--sealed-report-manifest`, first
use its `traceglint_list_reports` tool. Read only the listed slot/report
pairs with `traceglint_read_report`, follow the returned `next` cursor,
and keep `observedCounts` separate from complete `counts`. A source-stack
report can include already-granted same-run HTTP metadata; a worker report
never substitutes wire for effective status. These tools are read-only
and do not create observations. If the slot also lists `querySources`, use
`traceglint_glint_schema` / `traceglint_run_glint` to query those exact
sources together. `bindings` qualifies partial and missing evidence;
`stack_frames` links to the exact same-run Console sequence, and
`worker_requests` has its own selected Worker scope, not page identity. Do not invent grants or try to recover an
evicted run by recapturing. Ordinary investigation tools are a separate
explicit grant; a fixed report grant alone implies neither a query grant nor actual-value permission.
