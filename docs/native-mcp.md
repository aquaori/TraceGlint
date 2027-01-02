# Native MCP investigations

The portable native executable can be an MCP stdio server for **one explicit
metadata investigation of a designated, already-running isolated Chromium
page**. It uses the existing TraceGlint daemon, typed Glint compiler, bounded
capture and one-use investigation ticket. It does not open a browser, navigate,
click, attach to another page, change the active binding, expose raw CDP, read
arbitrary files or allow new value projections. It needs no Node process or
additional local listening port. The host/test driver acts independently.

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
[explicit launchTestPage MCP mode](../sdk/README.md#launch-your-local-test-page-current-development-sdk)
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
has no Node dependency. It is a development feature not in the historical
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
query-only reader lists three tools (list + schema + run), not an empty
report reader. No ordinary investigation manifest is expanded.

For one real example, see [cross-source investigation](glint-quickstart.md#one-query-across-authorized-sources-current-development-source).
Per-binding `state` and `completenessBasis` qualify the result; a verified
selected worker is not the page, and a truncated stack does not establish
absence of another frame. `businessVerdict` is always `unknown`. The agent
must check independent UI, backend or persisted state. The reader never
returns the legacy ungranted source inventory. `SEAL_FIRST`/`EVICTED` or exact
source denial do not trigger recapture. A host-approved source grant is not
a grant to launch or use an arbitrary target.
