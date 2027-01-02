# Native MCP investigations

Since Alpha-3, there are separate read-only modes for an
explicit set of frozen investigation reports and [one pinned offline
trace](#offline-timeline-workbench-development). They are different host
authority grants; neither adds tools to the ordinary investigation. The
downloaded alpha-2 predates the offline timeline mode. Alpha-4 adds the
short structured metadata query and the bounded known-window batch in
their respective separate grants.

The portable native executable can be an MCP stdio server for **one explicit
metadata investigation of a designated, already-running isolated Chromium
page**. It uses the existing TraceGlint daemon, typed Glint compiler, bounded
capture and one-use investigation ticket. It does not open a browser, navigate,
click, attach to another page, change the active binding, expose raw CDP, read
arbitrary files or allow new value projections. It needs no Node process or
additional local listening port. The host/test driver acts independently.

For the complete small local app example using this same trusted-host launch configuration, see [save investigation](save-investigation.md).

## Configure an MCP host

1. Start a disposable Chromium/Playwright context with a loopback CDP endpoint.
   Use TraceGlint's existing attach/pages commands to identify the exact target.
   Keep the returned session secret in the trusted host's environment only.
2. Create a local JSON grant with the same schema as the existing Node
   investigation adapter. Replace the example with the exact current
   executable path, a lowercase known SHA-256, your owned target and origin.
   Use canonical absolute local paths (Windows native separators; no UNC,
   device prefix, symlink or traversal). Manifest size is at most 8 KiB.
3. Configure the MCP command to that executable, arguments
   ["mcp","--investigation-manifest","C:\\...\\grant.json"].
   Provide TRACEGLINT_SESSION through the trusted host's private environment,
   never in the JSON, command argument, tool description, chat or evidence.

~~~json
{
  "schema": "traceglint.mcp.investigation.v1",
  "executable": "C:\\Tools\\TraceGlint\\traceglint.exe",
  "sha256": "replace-with-verified-lowercase-sha256",
  "targetId": "replace-with-your-exact-isolated-target",
  "origin": "http://127.0.0.1:3000",
  "sources": "both",
  "maxSeconds": 20,
  "allowAdHocProgram": true
}
~~~

The native server verifies the exact current binary path and digest, not an
arbitrary external executable. The manifest is read once, with unknown
properties rejected. Changing the file after launch does not change the grant.
The session authenticates to a local daemon; a file hash is **not** attestation
of a hostile listening process or a defense against another process with the
same user's permissions.

The host gets four baseline tools: begin, status, finish and summary. Explicit
allowAdHocProgram:true adds the Glint field catalog and sealed program tool
and permits the bounded combined plan in begin. Prefer a plan if granted;
arm before the independent app action, wait for a witness if needed, seal and
analyze. The Node investigation adapter and native transport share the same
native capture semantics, Glint compiler, ownership and scope restrictions;
the native transport restricts wire replies to the compatible bounded evidence
shape and exercises discovery and result parity against the Node implementation.
Unknown is not zero. Complete transport metadata cannot establish that an
application persisted anything. No new actual-value permission is implied.

EOF waits for the one bounded in-flight operation then cancels its own ticket
when needed. A dropped arm reply can be recovered by status of the same grant;
an additional arm is refused. Cancel explicitly for abandoned work. Concurrent
investigation operations are rejected while the current one is in flight.
Abrupt child termination, broken stdout/backpressure or host transport loss
can prevent prompt wrapper cleanup; native TTL still bounds the observation.
Never detach or close the browser to clean up another owner's work.

## What was exercised

Current Windows x64 development candidate tested with actual official MCP
client 2.6.0, negotiated 2025-11-25 and 2026-07-28, actual local Chromium HTTP
and Console activity, typed plan/watch/seal/program, startup hash and scope
refusals, concurrent requests, changed manifest, delayed/lost successful arm
replies, normal EOF, over-limit pipe and abrupt process kill. See the
[reproducible matched lab](../lab/m33-native-mcp.ts) and existing
[m22](../lab/m22-mcp-investigation.ts) / [m26](../lab/m26-investigation-plan.ts)
labs (TRACEGLINT_NATIVE_MCP=1 selects the native transport). Only Windows x64
was exercised. There is no complete MCP protocol compatibility claim; the
transport advertises the granted tools, not prompts, resources, task
subscriptions or browser action tools.

In a four-window balanced Node/native test, same daemon and disposable page
workload, each run observed 20 requests (10 independently verified HTTP 503,
10 HTTP 204) and 240 console warnings; both implementations returned matching
tool constraints and normalized evidence. After workload, combined daemon +
adapter working-set sums were 91.56–96.33 MB (Node) versus 14.43–15.12 MB
(native); combined private memory 112.22–112.75 MB versus 3.08–3.77 MB. Idle
after initialization/negative checks was 89.99–94.92 MB versus 13.47–14.01 MB
working-set sums and 111.13–112.23 MB versus 2.47–3.00 MB private memory.
Four actual samples, not a broad benchmark. Working-set sums may double-count
shared executable pages; Chrome and the official test client are excluded.
This is not an Agent throughput/token comparison or a claim of zero page
impact. Continue to capture selectively for short tasks.

The development native executable also has the separate, fixed sealed-report
mode below. Use the [existing Node adapter](../adapters/mcp/README.md) for
other sealed-session grants, offline exports, caller-authored metadata
programs on earlier runs, named recipes and separately authorized projected
actual values. The old Node entry point remains supported. The typed SDK
and ordinary native CLI work without any MCP process.

For a new authorized local test page in the development SDK, the
[explicit launchTestPage MCP mode](../sdk/README.md#launch-your-local-test-page-alpha-4-sdk)
can generate this exact temporary non-secret manifest and hand its private
stdio configuration to the trusted MCP host. The native permissions, session
scope, TTL and tool contracts above are unchanged. Do not copy that private
environment into a conversation or page content. Close the MCP client before
closing the foreground owner.

## Explicit sealed reports (development, separate read-only grant)

Do not add new authority to an ordinary investigation simply because a
professional report exists. A trusted host can **separately** share exact
already-sealed reports from its existing private daemon, including newer
source-stack/network investigations and selected Worker HTTP evidence.
This native mode shares the same stdio protocol, binary pinning, limits and
native daemon analysis as the one-use investigation, but cannot arm, stop,
mutate a page, run arbitrary IPC or create/read other capture scopes. It
has no Node dependency. It is an Alpha-3 feature not in the historical
alpha-2 download.

Create a private local manifest with 1–4 distinct actual retained run IDs,
1–3 explicit report kinds per run. Replace the example binary/hash/IDs with
actual authorized values. The allowed report name is itself the explicit
sharing grant for that fixed field scope; no wildcard or inherited grant.

~~~json
{
  "schema":"traceglint.mcp.sealed-reports.v1",
  "executable":"C:\\Tools\\TraceGlint\\traceglint.exe",
  "sha256":"replace-with-exact-verified-lowercase-sha256",
  "runs":[
    {"id":1,"reports":["errors","source-stack"]},
    {"id":2,"reports":["worker-http"]}
  ]
}
~~~

Configure the MCP host with command the verified executable and args
`["mcp","--sealed-report-manifest","<absolute canonical grant.json>"]`,
private `TRACEGLINT_SESSION` environment as above. The host first uses the
actual existing native CLI/driver to perform and seal the intended
investigations under their own strict permissions. No manifest may create
or substitute a run. It is read once; every run/report pair must actually
be sealed and retained at startup. Active or unavailable pairs, duplicate
slots/report types, unknown fields and binary/hash mismatch refuse. File
replacement after connection does not change privileges. Later evicted
runs return `EVICTED`; no automatic replay or fallback to a different run.
Use the designated trusted host; the hash is not proof of a hostile daemon
or another process with the same local-user permissions.

| One common tool | Purpose |
| --- | --- |
| `traceglint_list_reports` | Discover opaque slots `r1`–`r4` and exact report kinds granted for each. |
| `traceglint_read_report` | Read a fixed pair (`slot`, `report`), follow its bounded `next` cursor (`offset`, and only for a source-stack event, `frame`). |

With fixed reports only, these are the only two tools. `errors` returns the existing native fixed
preset for observed HTTP/transport errors and Console errors/exceptions,
with `counts` only where metadata completeness is established and
`observedCounts` lower bounds otherwise. It never exposes request paths or
actual values. `source-stack` shares the explicitly authorized original
relative labels and selected mapped frame anchors from the actual sealed
capture (two selected frames at most per call). Its optional same-run HTTP
summary and one safe observed failure preview exist only when the original
manifest explicitly enabled HTTP metadata. `worker-http` shares only the
selected direct Worker's safe request metadata (three rows per call) and
verified bootstrap terminal status; wire status is never substituted for
effective status. For these latter reports, `retainedRows` is paging scope,
**not** an assertion of complete capture; `counts` are qualified by
`sourceComplete`, `observedCounts` are retained observations. Refused,
unknown, uncollected and incomplete scopes remain null/partial. Agent can
read multiple granted report types on the same slot (e.g. errors and
source-stack) with the same semantics, not infer causality across slots or
replace independent business/UI/retention checks. Fixed reports alone grant no dynamic query. No raw script identifiers,
response bodies/source contents, browser target IDs, ungranted queries, actual
values or private bearer are supplied.

Closing this reader does **not** cancel, detach or otherwise change the
source/runtime; it owns no capture. The bounded JSONL framing/result limits
and explicit startup scope remain identical to the investigation mode.
Native ordinary investigation manifests still list their original four or
six tools, not these read-only exports. Node sealed SDK/Glint grant types
remain separate; this reader is not a broad replacement for those modes.

Actual qualification uses `TRACEGLINT_SEALED_REPORT_TEST=1` with the existing
`lab/m56-combined-investigation.ts` and `lab/m53-worker-http.ts`, plus the
shared independent official-client verifier `lab/m57-report-oracle.ts`.
Both supported actual client protocols read the native M56 same-run four
mapped TS/Preact exception frames (two pages, exact independent source-map
anchors) and the fixed HTTP/Console count for real POST409/failed UI vs
controlled valid POST204/independent persisted and reload UI. The same
read-only tools read all14 actual selected Worker HTTP rows (five pages)
and exact startup terminal, effective status null/observed wire200. No
additional capture was started by the reader. Actual active/evicted/wrong
report and slot/caller argument, digest, malformed grant and changed grant
refusals, ordinary independent page/daemon continuation, incomplete and
not-granted null/observed counts were exercised. This is not a broad new
MCP protocol or same-model comparative Agent-efficiency claim.


### Optional scalar Glint queries in the same sealed reader (development)

A trusted host can add the exact `querySources` list to a run entry. It is
separate from `reports`: opting into a report does not automatically grant all
scalar fields in that source. For example, an explicitly shared investigation:

```json
{"id":1,"reports":["errors","source-stack"],"querySources":["network.requests","console.events","source.stack_frames"]}
```

Use the same pinned binary and private session configuration above. The host
may use `reports:[]` for query-only access. Choose only required canonical
sources, no wildcard, raw application values, imported snapshots, browser
control or capture permission. The permitted list is at most seven distinct
metadata sources from `capabilities sources` (excluding `run.coverage` and
`diagnostics.projected`). It is immutable for the connection. A grant to
share a source is not authorization to capture it; missing data stays unknown.

`traceglint_list_reports` now includes `querySources` only for slots that have
it. For those slots, the existing Glint tool names `traceglint_glint_schema`
(`slot`) and `traceglint_run_glint` (`slot`, `source` text) discover only
permitted scalar fields and evaluate the same bounded typed program as the
CLI/SDK. Fixed-only readers still advertise their original two tools. A
query-only reader lists list + schema + run (and, for ordinary metadata
sources, the structured query below), not an empty report reader. No
ordinary investigation manifest is expanded.

For bounded metadata questions, Alpha-4 advertises
`traceglint_query`. For example, if the host already grants the slot:

~~~json
{
  "slot": "r1",
  "queries": [
    {"key":"httpErrors","source":"network.requests","mode":"count","where":[["status",">=",400]]},
    {"key":"warnings","source":"console.events","mode":"count","where":[["level","==","warning"]]}
  ]
}
~~~

This is the same bounded typed read as Glint, without writing a program.
Use up to four queries; each has a unique identifier key,
canonical granted source, and count, rows, first or group mode. Optional where
triplets are ANDed; rows require explicit fields (up to eight), optionally
sort by `[field,"asc"]` or `[field,"desc"]`, and return at most 16 rows
(default eight). The advertised fields enum is the union of actual
granted scalar fields; the source description maps each granted source
to its own scalar fields. Each query still uses only the correct source
and slot. `path` is a sanitized pathname, not a raw URL. For transport
channels, `closedAtMs` is an observed close time or null (not a `closed`
boolean and not proof of openness); `handshakeStatus` is an observed
browser status or null. Group uses a fixed `by` dimension (e.g. statusClass or
level), returning bucket/count previews. To use a value from an earlier
query without a second model/tool round, select explicit fields with
`mode:"first"` (one row), and refer to its selected scalar as
`{"ref":"earlierKey.field"}` in a later where filter in the same batch.
For example:

~~~json
{
  "slot":"r1",
  "queries":[
    {"key":"latest","source":"network.requests","mode":"first","fields":["method"],"sort":["seq","desc"]},
    {"key":"sameMethod","source":"network.requests","mode":"count","where":[["method","==",{"ref":"latest.method"}]]}
  ]
}
~~~

The same existing typed Glint first/reference program evaluates it; a
missing or partial dependency stays unknown or partial, never zero by
default. No forward/self reference, row index, expression or different
slot is supported. Use Glint for assertions or richer returns. No projected or advanced
error-context values are enabled by this shortcut. Check returned
`bindings`, `status`, `runStatus` and unavailable fields; previews aren't
a complete inventory and observed count is not proof of absence.

For one real example, see [cross-source investigation](glint-quickstart.md#one-query-across-authorized-sources-alpha-4).
If the trusted host already supplied the granted slot, call `traceglint_run_glint` directly; list slots or read the scoped field catalog only if necessary. Alpha-4 discovery clarifies effective HTTP status versus the transport outcome (finished does not imply HTTP success), the Console warning enum, bounded row returns and consecutive AND filters. Syntax failures include an allowlisted correction hint, not raw daemon or page text. These changes do not add a capture or actual-value grant.

Per-binding `state` and `completenessBasis` qualify the result; a verified
selected worker is not the page, and a truncated stack does not establish
absence of another frame. `businessVerdict` is always `unknown`. The agent
must check independent UI, backend or persisted state. The reader never
returns the legacy ungranted source inventory. `SEAL_FIRST`/`EVICTED` or exact
source denial do not trigger recapture. A host-approved source grant is not
a grant to launch or use an arbitrary target.


Alpha-4 also accepts `diagnostics.errors` in an explicit
querySources list for the exact independently granted and sealed
`start --error-context` run. Use it with `network.requests` for a bounded
joint query, with only the safe, selected public facts from the grant.
Do not enable this source in an ordinary metadata grant or treat its
text fragments as instructions. [Exact capture grant and examples](agent-entry.md#explicit-error-context-post-alpha-3-development).

## Offline timeline workbench (development)

When an explicitly authorized local Chrome Trace Event JSON recording already
exists, a native MCP host can give the agent the same single-read timeline
workbench as the CLI and TypeScript adapter. No browser, daemon, session,
Node installation or capture permission is needed. The host chooses exactly
one ordinary canonical absolute local JSON file (not a link, UNC path,
named stream or traversal) and pins its exact bytes and SHA-256. Raw
recordings may be sensitive; grant only the intended file. Example of an
operator-created, private manifest (replace all placeholder values):

~~~json
{
  "schema": "traceglint.mcp.timeline.v1",
  "executable": "C:\\Tools\\TraceGlint\\traceglint.exe",
  "sha256": "replace-with-the-verified-executable-sha256",
  "trace": {
    "path": "C:\\Tools\\TraceGlint\\recording.trace.json",
    "sha256": "replace-with-the-approved-trace-sha256",
    "bytes": 48050754
  },
  "memoryMiB": 32,
  "maxQueries": 8
}
~~~

Configure the trusted host command and arguments
`["mcp","--timeline-manifest","C:\\...\\timeline-grant.json"]`.
The manifest is at most 8 KiB; the artifact is at most 512 MiB,
the index payload budget 16–128 MiB, and successful/accepted native query
budget 1–64. Both SHA values are exact 64-character lowercase hex; the
operator gets file size and hashes independently (e.g. the actual capture
receipt or Get-FileHash/Get-Item). Verify the executable provenance. This
mode never consults TRACEGLINT_SESSION. It does not expose or accept a
file path in the tools.

- **traceglint_trace_catalog** returns the verified source identity and
  index budget, record/thread/marker counts and the first six recorded
  thread/explicit `tg.` marker rows. Follow `nextThreads` and `nextMarks`
  with their respective offset parameters (use the end of the retained
  inventory, e.g. 24/32, when only the other list has more pages).
  Truncated inventory is not proof of absence.
- **traceglint_trace_window** accepts `pid,tid,fromUs,toUs`, from the
  recorded timeline, with a half-open microseconds window <=120 seconds.
  Returns the same matched/clipped instrumented wall-span observations
  and completeness semantics as `trace-workbench`. Its remaining query
  budget is included. Empty windows are partial, not a zero-time claim;
  instrumented spans are not CPU samples, attribution or proof of cause.
  This mode does not provide heap, raw trace text, arbitrary searches,
  recording or general profiling access.

- **traceglint_trace_windows** (Alpha-4 and later) accepts one to six
  already-known `windows`, each with the same `pid,tid,fromUs,toUs`.
  One ordered compact result shares metadata, preserving individual
  exact window status and sequence; each window consumes one remaining
  query. Reject invalid or over-budget groups before consuming any;
  actual analysis failure closes the index as before. Results that
  cannot fit the bounded output must use a smaller valid group. No file
  or browser authority is added. Use adaptive single-window analysis
  when the next question depends on the earlier answer.

The native index is immutable. SHA-256 is calculated over the actual
bounded parse stream, using the same opened file, exactly the admitted
length, and before/after metadata verification. No answer is exposed
until that identity agrees. The index is built once; queries never reopen
the file, even if its path is replaced after admission. A new MCP session
checks the host's pin again. This is not an attestation against a hostile
same-user process. Invalid input is refused; exhausted query budget closes
the existing index instead of recapturing/reopening it. An actual analysis
failure also closes it. EOF closes this foreground MCP process and drops
its memory. No live sessions, arbitrary paths, other MCP tool families or
browser authority are added. To query a different file an operator must
provide a new exact grant.

Actual official-client qualification used a standard synthetic
48,050,754-byte Trace Event JSON file (500,070 records, not a production
trace) and two supported client protocols. Four requested windows per
client matched an independent interval oracle (including a partial empty
window); the 30-thread/40-mark inventory exposed bounded paged 24/32 rows
with truncation flags. Changing the same-size file after opening did not
change existing query results; a fresh launch with the former pin was
refused. Wrong hashes/size, unknown fields, relative/traversal paths,
malformed input, out-of-scope path-taking tool parameters and invalid
window/offset inputs were refused. After the legacy session's fourth
query, measured private bytes fell from 9,900,032 to 1,531,904; the modern
client closed with an unused query remaining and its actual PID exited,
as did the legacy process. A separate ordinary stdin EOF returned clean
exit 0. Connect and ready took about 0.48–0.49s in these two local runs;
this includes official-client protocol setup, not model time or a
matched cross-tool benchmark. See the reproducible
[official-client fixture](../lab/m63-native-timeline.ts) and the separate
[independent 500 MB CLI agent pilot](agent-trace-multiround.md).
