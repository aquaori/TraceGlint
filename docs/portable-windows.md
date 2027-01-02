# TraceGlint for Windows x64

**Programmable browser DevTools for AI agents.** Observe one web-app action,
query what happened, and independently verify the result.

## Start

Compare the ZIP's SHA-256 to the checksum supplied with the trusted GitHub
release: Get-FileHash .\traceglint-windows-x64.zip. Extract it to its own
folder. The v0.1.0-beta-1 unsigned MSVC executable does not need an installer, Node, Rust
or a PATH change. A clean Windows installation may need Microsoft's official
x64 Visual C++ v14 Redistributable; do not download individual DLLs from
untrusted sites or override signing policy.

Open PowerShell in the extracted folder, then:

~~~powershell
.\traceglint.exe doctor
.\traceglint.exe demo
~~~

Doctor reports the local executable hash and whether the known system Chrome
executable is present. It does not launch or inspect your current browser.
Demo performs a real save attempt on a tiny local test app in a **new temporary
Chrome profile**, using a separate driver and TraceGlint observer. Then it
performs a controlled retest, checks the independent application state and
reloads the page. The isolated profile and fixture are cleaned up. If demo returns BROWSER_STARTUP, check the local Chromium installation, permission to launch its private profile and writable temporary folder; keep the browser sandbox enabled.

Expected output (excerpt):

| Step | HTTP status | Console warnings | Independent stored records |
| --- | --- | --- | --- |
| First save | 409 | 1 | 0 |
| Retest and reload | 204 | 0 | 1 |

The experiment is synthetic, but the browser, network requests, observations
and reload are real. The final demo status is not inferred from HTTP status
alone.

No Chrome installed? The native offline reader is still usable:

~~~powershell
.\traceglint.exe trace-index examples/mini-timeline.json
.\traceglint.exe trace-window examples/mini-timeline.json 1 7 1000 1100
~~~

This hand-written educational timeline has an observed wall-time union of
80 microseconds and parent RunTask self time of 45 microseconds. It is not a
real browser recording.

## Your own test page

Use a new, dedicated Chromium user data directory and loopback CDP port
provided by your test launcher, not a signed-in or daily browser. A debugging
endpoint grants broad browser access; keep the environment isolated. Inspect
exact page identity because two pages may share a URL.

~~~powershell
$tg = (Resolve-Path .\traceglint.exe).Path
$conn = & $tg attach --port 9222 | ConvertFrom-Json # your actual isolated port
if ($LASTEXITCODE -ne 0) { throw 'Check the isolated browser and port.' }
$env:TRACEGLINT_SESSION = $conn.session
try {
    & $tg pages
    $target = Read-Host 'Exact intended targetId'
    & $tg bind $target
    if ($LASTEXITCODE -ne 0) { throw 'Check the selected test page.' }
    $run = & $tg start 30 --sources network | ConvertFrom-Json
    if ($LASTEXITCODE -ne 0 -or $run.state -ne 'armed') { throw 'Capture not ready.' }
    Read-Host 'Perform one test action, then press Enter'
    & $tg stop $run.run
    & $tg query $run.run 'network.requests | where status >= 400 | count'
} finally {
    & $tg detach
    Remove-Item Env:TRACEGLINT_SESSION -ErrorAction SilentlyContinue
}
~~~

The 30-second capture is bounded; if it expires before the action is finished,
inspect the returned state and use a new explicitly authorized run. Seal the action before independently reloading the page. Discover actual source names and fields with traceglint capabilities; network.requests and console.events are the primary sources. For syntax see traceglint help glint. Never infer
that no captured error means the action succeeded. Check lost/pending rows,
scope, coverage and independent application behavior.

For current focused command discovery, try traceglint capabilities topics and traceglint capabilities sources. For agents, use the bounded textual Glint workflow or native MCP (see
the included docs/native-mcp.md guide). For an authorized local Chrome trace,
try trace-focus recording.trace.json --hotspots to automatically locate the
largest observed renderer-main task and matching profile. The named hotspot
option is explicit; missing/ambiguous evidence is not guessed. If CPU attribution is unavailable, inspect the partial result and use the observed timeline window; wall spans are not sampled CPU.

For a real local test app, Beta-1 supports an isolated owned browser:
traceglint launch http://127.0.0.1:5173/ --ttl 120 starts the app URL
in a dedicated fresh browser profile and binds its precise page. Read the
private ready handoff without printing the session bearer; connect your
ordinary test driver. See [launch and ownership](launch.md) for the
lifecycle and [a complete save investigation](save-investigation.md) for
a reproducible CLI, SDK, MCP or Glint workflow.

For repeated offline questions on one local trace, the foreground bounded
workbench accepts JSON lines and an explicit close frame:

~~~text
traceglint trace-workbench examples/mini-timeline.json --memory-mib 16
{"pid":1,"tid":7,"fromUs":1000,"toUs":1100}
{"op":"close"}
~~~

See [the separate native timeline MCP](native-mcp.md#offline-timeline-workbench-development)
for the one-file host grant. It confers no browser access. A partial
window still closes with exit 5. Review [the Alpha-4 release scope](release-alpha-4.md)
and independent evidence before using it for a larger investigation.

## Cleanup and limits

Detach releases TraceGlint's runtime; it does not close your own browser
instance. Close your own test browser and delete the extracted folder when
done. No registry/service change is made. Raw traces and heaps you explicitly
save elsewhere remain until you remove them; they may contain private data.

Windows x64 Chromium is the exercised release platform; no Linux or macOS portable download is supplied. The tool is experimental,
not all of DevTools, and not a browser automation or arbitrary-CDP interface.
A passing diagnostic assertion does not prove a real app's business
postcondition. Exit 0 is successful command execution; 1 a known failed
assertion; 2 invalid input; 3 forbidden/unsupported operation; 4 stale or
ambiguous reference; 5 incomplete/unknown evidence; 6 transport or cleanup
failure. See the included capability and release-validation guides.
