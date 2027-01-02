# TraceGlint for Windows x64 — development preview

**Programmable browser DevTools for AI agents.** Observe one web-app action,
query what happened, independently check the result, and diagnose errors,
network traffic, performance and memory without keeping DevTools open.

**Unpublished development candidate (preparing a later alpha).** This is not a GitHub release or the
published release. The CLI reports its base version, not a new release identity. The
accompanying SHA256SUMS.json identifies the exact source commit, executable,
ZIPs and hashes; `releaseTag` is null. Do not redistribute it as a tagged release.

Current source adds a native MCP short structured query for up to four
authorized metadata questions, including safe dependent fields from an
earlier first-row query; the existing Glint program and authorization are
unchanged. See [native MCP](native-mcp.md) and the [actual model-usage
study](actual-token-evaluation.md) for measured diagnostic strengths and
limitations, including negative results. This is not a claim that every
Agent task is faster or cheaper, or that source-repair token cost was measured.

## Get started in two minutes

On Windows PowerShell, check the ZIP against the matching local manifest:

~~~powershell
$m = Get-Content -Raw -Encoding UTF8 .\SHA256SUMS.json | ConvertFrom-Json
$zip = $m.archives | Where-Object file -eq 'traceglint-windows-x64.zip'
if ((Get-FileHash .\traceglint-windows-x64.zip).Hash -ne $zip.sha256) { throw 'Checksum mismatch' }
Expand-Archive -LiteralPath .\traceglint-windows-x64.zip -DestinationPath '.\TraceGlint candidate'
Set-Location '.\TraceGlint candidate'
.\traceglint.exe doctor
.\traceglint.exe demo
~~~

The CLI is an unsigned portable executable. No installation, Node, Rust,
PATH change, global service or network access is needed. A local Chrome
installation and writable temporary folder are required for real browser
capture; a clean Windows machine may need the official Microsoft x64 Visual
C++ v14 Redistributable. Do not download individual DLLs or disable the
browser sandbox. Doctor is read-only, checks the binary hash and known
browser executable, and does not open a browser. The demo starts only an
isolated test browser, exercises an HTTP 409 failed save and an HTTP 204
retest, independently checks that the latter persisted across reload, and
cleans up. If Chrome is unavailable, offline trace and heap analysis still
work. See the demo's returned status, not just the command exit code.

## Investigate one action on your test page

For a local app that is already serving, the shortest isolated setup is:

~~~powershell
.\traceglint.exe launch http://127.0.0.1:5173/ --ttl 120
~~~

Use your actual local URL and connect your own test driver to the private
ready endpoint; see `help launch`. This foreground owner closes only its
own sandboxed test browser. Do not expose the session or use a daily
browser. For an existing test runner with its own page, use the attach
workflow below.


For a test launcher that provides its own isolated local Chromium endpoint,
use the actual loopback CDP port and exact page target ID. Do not attach to
your signed-in or personal Chrome, and do not expose a debugging port or
session bearer. `pages` intentionally returns an origin, context and target
ID, not title or full path. If the authorized target is not uniquely
identified, stop and ask the operator or use the driver's known exact ID;
never guess between two pages with the same origin. TraceGlint is an observer;
your normal test driver performs the authorized action. No screenshots, app source or external browser
service is required for this metadata example.

~~~powershell
$tg = (Resolve-Path .\traceglint.exe).Path
$conn = & $tg attach --port 9222 | ConvertFrom-Json # use your authorized port
if ($LASTEXITCODE -ne 0) { throw 'Check the isolated browser and port.' }
$env:TRACEGLINT_SESSION = $conn.session
try {
    & $tg pages
    $target = Read-Host 'Exact intended targetId' # inspect the returned pages
    & $tg bind $target
    if ($LASTEXITCODE -ne 0) { throw 'Check selected test page.' }
    $run = & $tg start 30 | ConvertFrom-Json
    if ($LASTEXITCODE -ne 0 -or $run.state -ne 'armed') { throw 'Capture not ready.' }
    Read-Host 'Perform one action with your test driver, then press Enter'
    & $tg stop $run.run
    & $tg inspect errors $run.run
    & $tg query $run.run 'logs | group level' # includes warnings
    & $tg query $run.run 'requests | where status >= 400 | select method,path,status,outcome'
} finally {
    & $tg detach
    Remove-Item Env:TRACEGLINT_SESSION -ErrorAction SilentlyContinue
}
~~~

`inspect errors` counts HTTP/transport errors, console errors and exceptions;
use the Console grouped query for warnings (not all warnings are errors).
For an automated agent, replace the two Read-Host prompts with the exact
operator/driver-provided target ID and the driver action; do not wait for
manual input in an unattended shell. When viewing UTF-8 Markdown in
PowerShell, use `Get-Content -Encoding UTF8`.

`start 30` selects main-frame HTTP and Console metadata. Choose
`start 30 --sources network` if Console is unnecessary. Start before the
operation; seal before the separate independent reload. A count of zero
is not a known absence if the source was unobserved, pending or partial.
Read actual evidence/status/coverage before inferring a result; HTTP 2xx
alone does not prove the operation was persisted. Detach closes the
observer, not the driver-owned test browser. Close that browser yourself.

## Agent command discovery

~~~powershell
.\traceglint.exe capabilities topics
.\traceglint.exe capabilities sources
.\traceglint.exe capabilities network
.\traceglint.exe capabilities console
.\traceglint.exe help query
.\traceglint.exe help glint
~~~

Use `capabilities <topic>` to discover exact current commands and scope;
`capabilities sources` is the canonical typed-field catalog, including
aliases; unknown source errors suggest supported names. For one question,
a direct query or `inspect` is often enough. For a cross-source question, use the ordinary inline query against a sealed run:

```powershell
& $tg query $run.run 'let n = requests | count; let c = logs | count; return {http:n.count,console:c.count}'
```

For reusable Glint scripts, `check` then `run` against the sealed run uses
the same bounded compiled program. For a new local test app (already
serving at that address), `traceglint launch http://127.0.0.1:5173/ --ttl 120`
starts an isolated, headless, sandboxed owner page. `help launch` explains
using the foreground child/private ready endpoint with your test driver;
do not print the private session or confuse this with your normal browser.
Detach or TTL closes this owned browser. A controlled SDK wrapper and native
MCP are available with scoped host manifests in the
accompanying source archive, not a universal browser control grant. Agents
can use `skills/traceglint/SKILL.md` from the separate source archive;
read its focused references only for the needed task.

For actual source-level diagnosis on a known compiled local test app, see
`capabilities debugging` and the source archive's `docs/m3-guide.md` /
`docs/agent-entry.md`. On an exclusive new disposable lease, a trusted
pinned build with explicitly granted original labels can map real exception
frames back to original source-map anchors; optional `observeNetwork: true`
in that grant adds the actual same-action HTTP metadata in the same sealed
report. Partial/truncated evidence and independent UI/retention checks still
matter. This narrow explicit mode is not included in the ordinary MCP/SDK
or launch grant; no breakpoint or automatic action is performed.

For a separate local API explicitly authorized by the test operator, use
`start 30 --include-origin http://127.0.0.1:API_PORT` (substitute the actual
API port), then seal the action before querying:

~~~text
traceglint query RUN 'requests | select method,path,status,wireStatus,outcome,corsError | take 10'
traceglint query RUN 'logs | group level'
~~~

A CORS preflight may return 204 while the intended request never reaches
the service; the correlated typed failure and unknown HTTP status are not
a fabricated response. The optional inspect preset may return partial if
an HTTP status is unknown even when the transport failure is witnessed.
For the explicitly authorized named cache, the `storage` capability topic
documents narrow typed JSON snapshot and comparison. Use the independent
UI/service/reload result to confirm the fix, not the observed status alone.

For an explicitly granted error investigation on the exact selected page
with a separate API, use the local operator-created manifest; ordinary
capture does not confer header or Console content authority:

~~~text
traceglint start 30 --error-context GRANT.json
traceglint stop RUN
traceglint inspect errors RUN
traceglint query RUN 'error_context | select phase,name,present,textValue,diagnosticState | take 12'
~~~

The special capture duration is **1–30 seconds**, not the ordinary 60 or
300-second mode. See `help error-context` for the bounded manifest schema
and actual permission requirements. Do not guess the failed header;
the selected native diagnostic may disclose a safe browser-reported name
without a preapproved guess. It returns only separately approved fields or
safe literal values and approved Console fragments; no arbitrary raw text
or credentials. If an optional read-only `next.command` is returned by
`inspect errors` or `inspect failed-requests`, you may execute it as an
ordinary sealed query, or ignore it. Partial remains partial.

A minimal offline tutorial using the included educational (synthetic) file:

~~~powershell
.\traceglint.exe trace-window examples/mini-timeline.json 1 7 1000 1100
~~~

Expect observed wall-time union 80 microseconds and RunTask self time 45
microseconds. For an authorized local Chrome trace, discover `performance`
to find the native focus, hotspot and repeated workbench entry points. For one recorded trace, traceglint trace-focus recording.trace.json --hotspots is a useful first view. The
`memory` topic provides bounded heap snapshots and local class growth and
retainer investigations; observed growth is not itself proof of a leak.
For repeated questions about one authorized trace, use the same foreground
workspace once instead of starting a new raw-file scan for every window.
Each line is a bounded JSON request; send the exact final close frame to
terminate without relying on terminal EOF:

~~~text
traceglint trace-workbench examples/mini-timeline.json --memory-mib 16
{"pid":1,"tid":7,"fromUs":1000,"toUs":1100}
{"op":"close"}
~~~

The optional separate native offline MCP mode grants only one host-pinned
immutable local trace and repeated bounded windows; use the matching source
archive's `docs/native-mcp.md` for its manifest. No browser or live-session
authority is added. A partial-window session still closes with exit 5.
The matching source archive includes one copyable save investigation for
CLI, SDK, MCP and optional Glint (`docs/save-investigation.md`), plus the
actual synthetic matched large-trace and cross-origin report experiments.
They report favorable and unfavorable observations, not universal
competitor or model-token advantages.
Raw artifacts may contain private data. Never attach or import more than
needed; keep them local and clean up your own test copies.

## Qualified scope and limits

Windows x64 Chromium is the live target of this candidate qualification.
Previous public source CI passed native builds/tests on Windows, Linux and
macOS, and a narrow real Linux live demo. Current candidate-specific Unix
live support has not been qualified; macOS previously timed out before
fixture readiness. It is not a full DevTools replacement, broad background
recorder, arbitrary-CDP interface or automatic proof of business causality.
The native runtime remains small, but CDP monitoring has measured page
impact in burst workloads; choose short selective captures. Prior blind
agent comparisons did not establish general speed/quality/token advantages.
For exact exercised slices and remaining boundaries see
`docs/current-product-scope.md` in the matching source archive.

Exit 0 is successful command execution; 1 a known failed assertion; 2
invalid input; 3 forbidden/unsupported; 4 stale/ambiguous reference; 5
incomplete/unknown evidence; 6 transport/cleanup failure. Missing evidence
is never proof of success. Keep the browser sandbox enabled.
