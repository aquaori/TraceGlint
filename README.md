# TraceGlint

**Programmable browser DevTools for AI agents.** A lightweight, local Rust runtime for inspecting, debugging, profiling and verifying web applications.

An agent should not have to scroll through DevTools or ingest a huge log dump to figure out why a save failed. TraceGlint observes a specified browser action, lets the agent query the relevant evidence, and makes missing or incomplete evidence visible instead of inventing a conclusion.

[Download v0.1.0-alpha-2 for Windows x64](https://github.com/aquaori/TraceGlint/releases/download/v0.1.0-alpha-2/traceglint-windows-x64.zip) · [Quick start](docs/portable-windows.md) · [Glint](docs/glint-quickstart.md) · [MCP](docs/native-mcp.md)

> v0.1.0-alpha-2 is an unsigned experimental Windows x64/Chromium release. Linux x64 native build and offline analysis have been independently exercised; Linux live browser capture and macOS are not qualified.

## Try it in two commands

1. Download the [Windows ZIP](https://github.com/aquaori/TraceGlint/releases/download/v0.1.0-alpha-2/traceglint-windows-x64.zip) and [SHA256SUMS.json](https://github.com/aquaori/TraceGlint/releases/download/v0.1.0-alpha-2/SHA256SUMS.json). Compare with Get-FileHash .\traceglint-windows-x64.zip, then extract it into an ordinary folder.
2. Open a PowerShell terminal in that folder:

~~~powershell
.\traceglint.exe doctor
.\traceglint.exe demo
~~~

No TraceGlint installer, Rust, Node or npm is needed. The live demo uses the system-installed Chrome/Chromium and creates its own disposable profile. It does not attach to your daily browser. On Windows you may need Microsoft's official x64 Visual C++ runtime if it is not already installed. [Installation details](docs/portable-windows.md).

The demo is a real local web app, not prerecorded output. It clicks Save, observes the request and warning, then performs a controlled successful retest. This is the expected result:

| What happened | HTTP | Warnings | Records independently verified |
| --- | ---: | ---: | ---: |
| First save was rejected | 409 | 1 | 0 |
| Retest succeeded | 204 | 0 | 1, still visible after reload |

Each action has an actual observation and a separate check of the application's state. The second row is not inferred from HTTP 204 alone. The demo automatically closes its own browser and temporary profile.

**Want to investigate a real stale-save workflow using your test runner?** The [same two-editor note example](docs/save-investigation.md) runs a local app, compares the failed save with an independently persisted reload/retry, and works through CLI, ordinary SDK, optional Glint or a trusted MCP host. No forced DSL, manual ticket creation or daily browser.

## Inspect your own application

Start a dedicated Chromium test instance with a fresh profile and a loopback debugging port (for example, 9222). Have Playwright or your normal test driver perform browser actions. TraceGlint is the independent observer.

~~~powershell
$tg = (Resolve-Path .\traceglint.exe).Path
$conn = & $tg attach --port 9222 | ConvertFrom-Json
if ($LASTEXITCODE -ne 0) { throw 'Check the isolated browser and port.' }
$env:TRACEGLINT_SESSION = $conn.session
try {
    & $tg pages
    $target = Read-Host "Exact intended test page targetId"
    & $tg bind $target
    if ($LASTEXITCODE -ne 0) { throw 'Check the selected test page.' }
    $run = & $tg start 30 --sources network | ConvertFrom-Json
    if ($LASTEXITCODE -ne 0 -or $run.state -ne 'armed') { throw 'Capture not ready.' }
    Read-Host "Perform one test action, then press Enter"
    & $tg stop $run.run
    & $tg query $run.run 'network.requests | where status >= 400 | count'
} finally {
    & $tg detach
    Remove-Item Env:TRACEGLINT_SESSION
}
~~~

**New development build, no existing browser session?** With your test app
already running locally, `traceglint launch http://127.0.0.1:5173/ --ttl 120`
starts a fresh sandboxed test page. Connect your normal test driver to its
private ready endpoint; the native owner expires or closes on detach. The
SDK has the equivalent `launchTestPage` helper, so you need not allocate a
CDP port manually. [One-command launch guide](docs/launch.md). This is newer
than the historical alpha-2 download.

Wait for the capture to be ready before performing the action. Seal it with stop before an independent reload: a navigation during capture can invalidate the document boundary. Partial/unknown is not zero or success. Use a short capture, avoid your signed-in browser, and keep the session credential private. The program leaves your test browser open when detached. Current development attachments also retain frozen evidence for a configurable short idle period after terminal CDP loss (default 120 seconds); see [attachment lifetime](docs/launch.md#existing-isolated-browser-attachment-lifetime). Explicitly reconnect with a new attachment, not an old session.

Discover the actual schema using traceglint capabilities (alpha-2 source names and typed fields) and traceglint help glint (syntax). In later development builds, `traceglint capabilities topics` lists focused offline guides; `traceglint capabilities network`, `dom`, `memory`, or `performance` provides the relevant commands and permission boundaries; `traceglint capabilities sources` supplies the shared exact typed-field registry. The main sources are network.requests, console.events and run.coverage; the names are not bare "network" or "console". Try a small query such as network.requests | where status >= 400 | count. Do not guess a field or treat inaccessible data as empty.

For a more involved investigation, write a few lines of Glint:

~~~glint
investigate within 20s observe network,console
watch network.requests within 5000ms | where status >= 400 | min 1
then
let failures = network.requests | where status >= 400 | count
let warnings = console.events | where level == "warning" | count
return {failures:failures.count,warnings:warnings.count}
~~~

With an explicitly authorized investigation, these instructions arm the observation, optionally wait for a new witness and return the final structured analysis after sealing. They cannot perform the UI action. [Glint quickstart](docs/glint-quickstart.md).

## What can it investigate?

- **Network and Console:** request outcomes, redirects, failures, selected value projections and logs; find which observations are missing rather than treating missing data as zero.
- **DOM and application state:** bounded hit testing, selected style and accessibility facts, named storage observations and isolated test controls.
- **Performance:** import a Chrome trace, automatically locate an observed renderer-main task and its recorded CPU profile, or set a precise action window. For example, `traceglint trace-focus recording.trace.json --hotspots` finds bounded named sampled hotspots without manual PID/TID lookup. [Real performance investigation](docs/real-performance.md).
- **Memory:** capture a V8 heap in an explicitly owned test page, inspect a class, compare snapshots and investigate reachable retained objects. [Real memory investigation](docs/real-memory.md).
- **Sources, transport and evidence:** scoped source mapping and one-shot probes, selected WebSocket/SSE observations, and repeatable metadata queries across captured boundaries.

The [current development source](docs/current-product-scope.md) also lets one authorized Glint program link request metadata to the exact Console exception and its mapped source frames, or separately query a selected worker. This is not included in the historical alpha-2 download.

These are scoped capabilities, not a claim to reproduce every Chrome DevTools panel. [Historical M5 audit](docs/m5-capabilities.md) · [Current development capability matrix and release gaps](docs/current-product-scope.md) (later source, not the alpha-2 download).

## Real investigation examples

- In the real [Aevia collaborative whiteboard](docs/real-aevia.md) experiment,
  two isolated clients used the actual Go backend and SQLite. An intentionally
  injected live-delivery defect left a peer's canvas blank while the drawing
  was durably stored and appeared after reload. An independent agent repaired
  the copied backend; both clients' actual strokes, persistence and reload
  passed the separate test oracle. This was an injected source fault, not a
  reported production bug, and the original project was untouched.
- In a [new browser Worker investigation](docs/agent-joint-pilot.md), a real
  synthetic inventory transfer had already committed, but the UI still showed
  failure. Selected worker requests, page metadata and independent SQLite/UI
  evidence exposed the disagreement; an independent repair passed five
  response/persistence cases. The agent used ordinary CLI reports, not Glint;
  this is a functional example, not a claim of comparative efficiency.

- In an [independent six-round 500 MB trace investigation](docs/agent-trace-multiround.md), a fresh agent chose one reusable workbench and answered all six synthetic timeline questions against a hidden interval oracle, including an unknown empty window. This is a development-source experiment, not a matched tool or token benchmark.
- **Why use an existing timeline workbench instead of writing analysis code?** On [one independent matched 500 MB workflow](docs/agent-trace-paired.md), both agents answered all six questions exactly. The generic agent wrote a Python/SQLite index that took 53.3s to build; the TraceGlint agent used the ready workbench after 4.6s, with about 89 MB rather than 769 MB observed peak private memory and no new analysis script. Whole-agent wall time differed much less (169 versus 187s); subsequent submissions were slower with TraceGlint and stdout slightly larger. Synthetic input, one pair, no generic or competitor-product superiority claim.

## Three ways to use it

**CLI:** the native executable above. Use CLI commands for simple queries and local trace/heap files, or Glint for a bounded composition. It works without Node.

**MCP:** point your MCP host at the native executable using a host-provided grant for one specific test page. For example:

~~~json
{
  "command": "C:\\Tools\\TraceGlint\\traceglint.exe",
  "args": ["mcp", "--investigation-manifest", "C:\\Tools\\TraceGlint\\grant.json"]
}
~~~

The grant defines the exact page, origin, allowed observation domains and time. The host supplies the private session environment. [Copyable configuration and permissions](docs/native-mcp.md). The optional [Node adapter](adapters/mcp/README.md) also reads explicitly authorized sealed runs and offline summaries. Current development source has a separate [native offline timeline MCP](docs/native-mcp.md#offline-timeline-workbench-development) for one host-pinned trace and repeated queries without a browser or session.

**TypeScript SDK:** the source archive includes a thin typed client of the same local runtime. Import `openEvidenceReader` or `openInvestigation` from `sdk/evidence.mjs`. For an operator-created reader, `await reader.summary(run)` reads a specific sealed run without browser access. [Complete minimal SDK setup](sdk/README.md). The [local npm rehearsal](packaging/npm/README.md) already verifies the Windows native package and installed SDK; it is not published on npm.

**New local test page (development source):** launch an isolated headless page with traceglint launch http://127.0.0.1:PORT/path. It automatically binds the exact target, gives a private ready handoff to your existing test runner, and closes its own browser on detach or timeout. No manual browser profile, port selection or binding is needed. [Launch workflow and limits](docs/launch.md). For TypeScript, the current source also provides [launchTestPage](sdk/README.md#launch-your-local-test-page-current-development-sdk), which creates the scoped investigation grant or an explicit private MCP host configuration. Released alpha-2 retains the existing attach workflow.

**Agent skill (current source):** [TraceGlint skill](skills/traceglint/SKILL.md) with short Network, Performance, Memory and debugging recipes. The development tree adds offline help topics, a compact typed source catalog, text query aliases, sealed-run inspections and an [optional verified native analysis with the existing owned-page trace capture](adapters/playwright/README.md); alpha-2 downloads retain the canonical commands above. [What's new and verified](docs/agent-entry.md).

## Designed to stay lightweight

The current Windows development executable is about 4.94 MB (4,936,192 bytes); the historical alpha-2 download is a different build. In the recent Windows development protocol test, an ordinary native daemon used 5.91 MB working set / 0.97 MB private memory while idle. After observing 20 HTTP requests and 240 console warnings, native MCP plus its daemon used 3.13–3.80 MB private memory and 14.77–15.43 MB summed working sets. The corresponding optional Node MCP stack used 112.87–112.92 MB private memory in that matched local sequence.

These figures exclude Chrome and the external test client; summed working sets can count shared pages more than once. They are workload-specific, not a general speed comparison. Live instrumentation itself can affect page performance during event bursts, so prefer short, selective observations over continuous full-domain monitoring. [MCP measurements](docs/native-mcp.md) · [Page interference measurements](docs/interference.md).

## How to interpret an alpha

- Use a disposable, locally authorized Chromium instance. A debugging endpoint can provide broad browser access; TraceGlint is not a substitute for isolating your test setup.
- Missing evidence, dropped events, expired observations and ambiguous targets stay partial or unknown. Transport success is not proof of persistence, rendering or correctness.
- Actual selected values, control and raw profiling artifacts have separate explicit permissions. The default workflow is metadata-first.
- The downloadable alpha is Windows x64. Later development-source hosted CI passed Windows/Linux/macOS native builds and offline checks, plus the isolated live Chrome demonstration on Linux x64. macOS ARM64 live navigation remains unqualified; the Linux smoke is not full product or package qualification. See [actual platform checks](docs/build-and-test.md). The native MCP entry supports one live metadata investigation and, with separate explicit development grants, sealed reports or one pinned offline timeline; other supported modes have the optional Node adapter.
- The product is experimental, unsigned and not a full DevTools replacement.

[Independent repair](docs/agent-tool-pilot.md), [cross-origin report investigation (matched pair)](docs/agent-report-paired.md), [natural performance](docs/agent-performance-pilot.md) and [memory investigation](docs/agent-memory-pilot.md) pilots (small exploratory comparisons, no superiority claim). [Build and test from source](docs/build-and-test.md) · [Release verification](docs/release-validation.md) · [License](LICENSE)
