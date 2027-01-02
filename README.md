# TraceGlint

**Programmable browser DevTools for AI agents.** Investigate a broken save, a slow interaction or a growing heap without dumping the entire browser session into your agent's context.

TraceGlint is a small local Rust runtime. It observes a specific web-app action, returns queryable evidence and helps the agent verify a repair. Missing evidence remains unknown rather than being treated as success.

[Download Beta-1 for Windows x64](https://github.com/aquaori/TraceGlint/releases/download/v0.1.0-beta-1/traceglint-windows-x64.zip) | [Quick start](docs/portable-windows.md) | [Agent skill](skills/traceglint/SKILL.md) | [MCP](docs/native-mcp.md)

## Try it in minutes

Download the ZIP and compare its SHA-256 with the [release checksums](https://github.com/aquaori/TraceGlint/releases/download/v0.1.0-beta-1/SHA256SUMS.json). Extract to an ordinary folder and open PowerShell there:

~~~powershell
.\traceglint.exe doctor
.\traceglint.exe demo
~~~

No installer, Rust, Node or npm needed. The demo uses an installed Chrome/Chromium and a fresh disposable profile. It never connects to your daily browser. A clean Windows machine may need Microsoft's official x64 Visual C++ runtime.

The demo executes a real local save twice. The first request returns **409**, with the data unchanged; the second returns **204**, and an independent application check finds one saved record, including after reload. It closes its own browser and profile. [Expected output and setup](docs/portable-windows.md).

## Investigate your app

**A local test site**

~~~powershell
.\traceglint.exe launch http://127.0.0.1:5173/ --ttl 120
~~~

Use your running local app's actual URL. Connect your existing test driver to the privately supplied ready endpoint, observe an action, then query the sealed result. The owned test browser is closed on detach or expiration. [Launch workflow](docs/launch.md) | [Existing isolated browser setup](docs/portable-windows.md#your-own-test-page)

**A Chrome performance recording**

~~~powershell
.\traceglint.exe trace-focus recording.trace.json --hotspots
~~~

Find the longest observed renderer-main task and its matching sampled CPU hotspots without manually searching process/thread IDs. A supported timeline window remains available as partial evidence if CPU attribution is unavailable. Use the reusable, bounded [timeline workbench](docs/large-imports.md) for multiple questions on one large trace. Raw recordings can contain private data; authorize them separately.

**A failed save, bad UI state or mixed symptoms**

TraceGlint can capture selected Network/Console events, inspect DOM and named storage, map selected exception frames, and observe authorized WebSocket, SSE or directly owned Worker metadata. It also reads V8 heap snapshots and estimates class growth/retention without declaring a leak automatically.

Use the [complete save-and-reload example](docs/save-investigation.md). Do not infer a successful save from HTTP alone.

## What it looks like in a real investigation

- **Aevia collaborative whiteboard:** real isolated Go backend, SQLite and two browser clients. An injected copied-source fault left the peer canvas blank even though the command was durably stored and visible after reload. An independent agent repaired it; actual two-way drawing, durable storage and reload passed the independent oracle. This was not a production bug, and the original project was untouched. [Experiment](docs/real-aevia.md#isolated-real-aevia-source-fault-blind-repair-post-alpha-2)
- **Repeated questions about a 500 MB trace:** in one matched synthetic investigation, both independent agents answered all six questions correctly. The native workbench became ready in 4.6s versus 53.3s to construct the agent-authored Python/SQLite index, with roughly 89 MB versus 769 MB sampled private-memory peaks and no new analysis script. Total ready-to-score workflow time was much closer (169s vs 187s); later interactions were slower with TraceGlint and stdout was slightly larger. One matched pair, not universal superiority or a model-token benchmark. [Independent comparison](docs/agent-trace-paired.md)

These examples validate particular workflows. Other tests compare [real browser request diagnosis](docs/agent-report-paired.md), [performance repairs](docs/agent-performance-pilot.md) and [memory repairs](docs/agent-memory-pilot.md) without claiming a general advantage over DevTools.

The [real model-usage study](docs/actual-token-evaluation.md) measured actual Codex input + output tokens and complete read-only diagnosis time on matched tasks, with the same model and independent scoring. Three representative positive pairs from the Alpha-4 development cycle:

| Diagnostic task | Fewer tokens | Less elapsed time |
| --- | ---: | ---: |
| 384-request local dashboard | 41.3% | 14.2% |
| Real isolated Aevia collaboration | 52.9% | 30.8% |
| Actual 640-item TodoMVC trace | 70.1% | 64.7% |

Both arms achieved the same correct answers in these pairs. The study includes all earlier negative results, models' chosen official MCP plus permitted common raw metadata fallbacks, permission blocks and exact tested development-build identities. No universal speed or token advantage, actual source-repair token comparison, Python token comparison, or claim about every DevTools capability follows. The tagged Windows release is independently qualified; the study is not a rerun on that exact tagged binary.

## Choose the interface that fits

- **CLI:** the standalone executable. Try [the short commands](docs/agent-entry.md), or discover the exact fields with capabilities sources and focused syntax with help glint.
- **TypeScript SDK:** a thin typed API to the same engine, including launchTestPage, openEvidenceReader and openInvestigation. [SDK](sdk/README.md). The npm package has an offline local installation rehearsal, but is not published.
- **MCP:** run the native executable with the host's explicit, narrow investigation grant. Configure your MCP host using the [copyable setup](docs/native-mcp.md). Use one short structured query for up to four related metadata questions (including selected earlier-result fields) and batches known windows on a separately pinned trace, without a browser.

Simple questions can use ordinary queries; combine them only when it helps. Glint is optional:

~~~glint
let failures = network.requests | where status >= 400 | count
let warnings = console.events | where level == "warning" | count
return {failures:failures.count,warnings:warnings.count}
~~~

This is a single read-only query of one sealed, authorized capture, not a browser action or a causal verdict. [Glint quickstart](docs/glint-quickstart.md).

Agents can load the included [TraceGlint skill](skills/traceglint/SKILL.md) instead of guessing commands. The [Agent workflow guide](docs/agent-entry.md) describes the entry points and exact permission boundaries.

## Lightweight, not zero-overhead

The exact unsigned Beta-1 executable and archive sizes are in the tagged checksum manifest. In an Alpha-4 development candidate's matched Windows test, the native MCP + daemon used 3.12–3.85 MB of private memory after 20 HTTP requests and 240 logs; the optional Node MCP stack used 93.90–96.07 MB. These figures are scoped to that test and exclude Chrome and the external client, not a Chrome DevTools memory comparison. Capture itself can still affect browser performance, especially during bursts. Use short, selective observations. [Measurements](docs/interference.md) | [MCP resource tests](docs/native-mcp.md)

## Scope and release status

**Beta-1 (prerelease):** Windows x64, unsigned experimental software, Chrome/Chromium. Opt-in scoped error-header facts and approved Console fragments, structured sealed metadata queries, optional Glint guidance, and batched known-window trace queries are included. Exact authorization and completeness boundaries remain in the [Agent guide](docs/agent-entry.md) and [large-file guide](docs/large-imports.md). Prior hosted Alpha-3 Linux x64 and macOS ARM64 native/offline builds passed, as did a bounded Linux live-browser demonstration; they do not establish independent Beta-1 Linux/macOS package support. No Linux or macOS portable package is supplied and macOS live-browser qualification remains open. [Release details](docs/release-beta-1.md) | [Platform tests](docs/build-and-test.md).

TraceGlint is not all of Chrome DevTools or a browser automation engine. Use a dedicated isolated test page, not your signed-in browser. Actual values and raw profiles need separate permission; don't share credentials. A partial or expired observation is not proof of absence; stop before an independent reload and verify application behavior. [Capability matrix](docs/current-product-scope.md) | [Build from source](docs/build-and-test.md) | [Release verification](docs/release-validation.md) | [MIT license](LICENSE).
