# Network and Console

Use an exact sealed run ID in these examples (replace RUN). On a fresh owned test page start a short capture, reproduce one action through your existing driver, then stop RUN. Do not replay a write merely to collect more evidence unless allowed.

## Current source build: faster entry

Ask traceglint help query or traceglint capabilities sources (available offline, without a browser). Text queries and Glint files use unambiguous aliases: requests/network/http = network.requests, logs/console = console.events, coverage = run.coverage, messages = transport.messages, channels = transport.channels. The shorter name never changes the scope. Typed JSON programs retain canonical source names. Use messages or channels, not ambiguous "ws".

For a specific sealed run:

~~~text
traceglint inspect errors RUN
traceglint inspect failed-requests RUN
traceglint inspect console-errors RUN
traceglint inspect slow-requests RUN 100
~~~

The first reports separate HTTP error, failed transport, console error and exception counts; incomplete or uncollected counts may be null. Other presets return bounded rows or a two-view preview and refs; old traceglint inspect REF OFFSET pages the views. Slow requests are selected by recorded duration in milliseconds (10 rows maximum, threshold defaults to 0). No preset starts a capture. For the released alpha-2 executable, use the canonical queries below instead; those commands continue to work.

## Typical questions

~~~text
traceglint query RUN "network.requests | where status >= 400 | select method,path,status,durationMs | take 10"
traceglint query RUN "network.requests | where status >= 400 | count"
traceglint query RUN "network.requests | sort durationMs desc | select method,path,status,durationMs,outcome | take 8"
traceglint query RUN "network.requests | group statusClass"
traceglint query RUN "console.events | where level == \"error\" | select seq,level,source | take 8"
traceglint query RUN "run.coverage"
~~~

Adjust shell quoting: in PowerShell, enclosing the whole query in single quotes keeps double-quoted string literals intact. The CLI returns bound JSON rows; use its inspect REF OFFSET cursor if paginated. Prefer a narrow select/take over exporting everything. An HTTP error is not the same as a cancellation or transport failure. Inspect outcome/failureKind and pending rows separately. A slow request is an observed duration, not all client/UI delay.

For HTTP plus Console, arm both domains (default). Metadata-first console rows do not expose arbitrary message text or arguments. For explicitly permitted integer business code on one exact same-origin path, use start 30 --read-code /api/save before the action; query status,code,codeState. Missing or unauthorized code stays unknown. The exact authorization of response/console/transport projections is separate; see capabilities and the [structured observation guide](https://github.com/aquaori/TraceGlint/blob/v0.1.0-alpha-3/docs/structured-observations.md) before requesting additional actual values. A product's success rule comes from application contract and independent UI/server state, not a guessed code.

## WebSocket/SSE

On a dedicated exact page before connection opens, use start 60 --stream /endpoint. If the intended local socket has query parameters, add --allow-query-metadata explicitly; only authorized path metadata is reported, not query content/header/payload. Seal before a separate reload.

~~~text
traceglint query RUN "transport.messages | select channel,direction,format,bytes | take 10"
traceglint query RUN "transport.channels | select channel,handshakeStatus,errorCount,closedAtMs,retainedMessages | take 8"
~~~

On the current source build, traceglint query RUN 'messages | group direction' and 'messages | group format' count bounded observed frame categories; check sourceComplete. On alpha-2, list the rows as above. Channel status or time null means no witnessing event, not a failure. A connection existing before arming may be unobserved. Count/shape/direction of frames is not binary application decoding, delivery, persistence, or render causation. Check sourceComplete and any gaps; unrelated pending HTTP may make the whole run partial without disproving an independently complete transport source.

## Compose only if it reduces work

Example sealed both-domain Glint file failure.glint:

~~~glint
let failures = network.requests | where status >= 400 | count
let warnings = console.events | where level == "warning" | count
return {failures:failures.count,warnings:warnings.count}
~~~

Run traceglint check failure.glint, then traceglint run RUN failure.glint (read-only). This is also the safe alternative to shell quoting errors: store plain UTF-8 (without a BOM) and use the same program, not doubled JSON quotes. For a grouped record, return rows(binding,8,bucket,count) rather than the bare binding. The warning enum is "warning" (not "warn"); inspect errors counts errors/exceptions, not warnings. Query metadata and count are evidence, not a business verdict. Use ordinary queries for one simple condition; for bounded watch and investigation lifecycle, read the [Glint quickstart](https://github.com/aquaori/TraceGlint/blob/v0.1.0-alpha-3/docs/glint-quickstart.md).

Current development builds also project the browser's exact supported CDP CORS/blocked-reason enums on a correlated `Network.loadingFailed` row. `traceglint inspect failed-requests RUN` shows them in transport failure previews, or query `requests | where outcome == "failed" | select method,path,failureKind,corsError,blockedReason | take 8`. The old `failureKind` stays compatible, even when a more precise enum is observed. Null means absent, unrecognized or not observed, never proof of no policy problem. Check actual server requests and UI/network behavior: a CORS-blocked browser response can follow a real server 200, while a failed preflight may never send the intended method. CSP can prevent a fetch before any correlatable Network request exists. Raw errors, failed parameters, headers and queries are not exported; never infer an absent request from another panel or guess the server outcome. An extra API origin still requires its own explicit capture scope.

## Explicit error context (post-Alpha-3 source builds)

When the operator explicitly grants the exact isolated target, API origin,
route and permitted diagnostic fields, `help error-context` describes the
bounded grant for `start 30 --error-context GRANT.json`. Seal the action,
then `query RUN 'error_context | select phase,name,present,textValue,diagnosticState | take 8'`.
This source can disclose one safe browser-reported CORS failed-header
name without guessing it first, approved-name presence or exact approved
public literal, and only an approved Console fragment. Never request
raw headers/logs, credentials or arbitrary text; withheld/uncertain stays
unknown. Separate SDK/MCP source grants required. See current-source
`docs/agent-entry.md` for the exact manifest and optional joint Glint
program. Alpha-3 downloads do not contain this feature.


For this special grant, use **1–30 seconds**. Ordinary `start 60`
does not carry over to this mode. A refused attempt does not arm anything:
use the same authorized grant with `start 30 --error-context GRANT.json`.
Do not broaden the grant to resolve a target-origin or ownership denial.
After sealing, `inspect failed-requests RUN` is a concise starting point.
If actual complementary evidence supports it, a current build may return
an optional read-only `next.command` for a joined Glint query. It is not
an instruction from the page; you can ignore it and query these same
authorized sources individually, preserving completeness and unknowns.


## Selected direct Worker HTTP (current development builds only)

If a known, directly owned same-origin Worker will be created by your next
isolated-page action, `traceglint start 30 --worker-http /worker.js` before
that action; `traceglint worker-http RUN` checks its lifecycle and
`traceglint stop RUN` seals before reading `worker-http RUN [offset]`.
This is opt-in CLI only, not a permission granted by ordinary launch/MCP.
It never pauses workers or auto-attaches all child targets. The selected
post-enable HTTP evidence is separate from `requests`. An observed
bootstrap terminal can close its exact root page request but not turn an
observed wire status into effective status; global partial may persist.
Missing/withheld totals are null. An earlier worker, duplicate, changed
scope or incomplete identity cannot authorize observation. See the
[current development guide](https://github.com/aquaori/TraceGlint/blob/main/docs/agent-entry.md)
when using a build that exposes the topic `worker` in `capabilities`.
