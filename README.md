<p align="center">
  <img src="docs/assets/traceglint-logo.png" width="132" height="132" alt="TraceGlint logo">
</p>

<h1 align="center">TraceGlint</h1>

<p align="center"><strong>English</strong> &nbsp;|&nbsp; <a href="README.zh-CN.md">简体中文</a></p>

<p align="center"><strong>Programmable browser DevTools for AI agents</strong></p>

<p align="center">
  Local browser inspection, programmable evidence queries, and application verification.
</p>

<p align="center">
  <a href="https://github.com/aquaori/TraceGlint/releases/tag/v0.1.0-beta-1"><img src="docs/assets/badge-release.svg" alt="Release beta-1"></a>
  <a href="https://github.com/aquaori/TraceGlint/blob/v0.1.0-beta-1/LICENSE"><img src="docs/assets/badge-license.svg" alt="MIT license"></a>
  <a href="https://github.com/aquaori/TraceGlint/blob/v0.1.0-beta-1/Cargo.toml"><img src="docs/assets/badge-rust.svg" alt="Built with Rust"></a>
  <a href="https://github.com/aquaori/TraceGlint/releases/download/v0.1.0-beta-1/traceglint-windows-x64.zip"><img src="docs/assets/badge-platform.svg" alt="Portable Windows x64"></a>
</p>

<p align="center">
  <a href="#quick-start"><strong>Get started ↓</strong></a>
  &nbsp;·&nbsp; <a href="https://github.com/aquaori/TraceGlint/releases/tag/v0.1.0-beta-1">Release assets</a>
  &nbsp;·&nbsp; <a href="https://github.com/aquaori/TraceGlint/blob/v0.1.0-beta-1/skills/traceglint/SKILL.md">Agent Skill</a>
  &nbsp;·&nbsp; <a href="#benchmarks">Benchmarks</a>
</p>

<p align="center"><strong>5.3 MB standalone executable</strong> &nbsp;·&nbsp; <strong>~2.5 MB private memory*</strong> &nbsp;·&nbsp; <strong>Local Rust runtime</strong></p>

<p align="center"><code>Network</code> &nbsp; <code>Console</code> &nbsp; <code>Performance</code> &nbsp; <code>Memory</code> &nbsp; <code>Storage</code> &nbsp; <code>Transport</code></p>

## Overview

TraceGlint is a lightweight Rust runtime that gives coding agents structured access to browser debugging evidence. It observes a selected Chromium test session through the Chrome DevTools Protocol (CDP), and can also analyze existing Chrome trace recordings and V8 heap snapshots offline.

Rather than sending whole event logs or profile files into a model, an agent can filter, group and compose evidence locally. It can ask which requests failed, where the main thread spent time, which object classes grew, or whether a known application action changed the expected state. This reduces the evidence that needs to cross the tool/model boundary.

The same core supports command-line tools, native MCP, and a typed TypeScript SDK. Glint provides a small query language for combining evidence from multiple observed sources.

## Workflow

TraceGlint follows a capture, query and verification workflow. In the built-in demonstration, the test server deliberately rejects the first save and returns HTTP 409. The controlled retest switches the handler to accept the same save. Network and Console queries show the change from 409 with one warning to 204 with no warnings; independently checking the server and reloading the page verifies that a record was actually stored.

![Actual TraceGlint local demo: capture the POST save action, query HTTP 409 and 1 warning then 204 and 0 warnings, verify stored records increased from 0 to 1 and reload shows Saved](docs/assets/showcase-demo.svg)

This distinction is important in application debugging: a request or assertion can succeed without establishing that the intended business state changed. TraceGlint gathers the evidence; the application state provides independent verification.

## Quick start

### npm

Install and run with npm (Node.js 22+):

~~~shell
npm install -g traceglint
traceglint doctor
traceglint demo
~~~

The npm launcher selects the native Rust executable for the supported platform.

### Portable executable (optional)

[Download and extract the Windows x64 ZIP](https://github.com/aquaori/TraceGlint/releases/download/v0.1.0-beta-1/traceglint-windows-x64.zip) ([SHA-256](https://github.com/aquaori/TraceGlint/releases/download/v0.1.0-beta-1/SHA256SUMS.json)). With Chrome installed:

~~~powershell
.\traceglint.exe doctor
.\traceglint.exe demo
~~~

The portable executable runs without Node.js or a Rust toolchain. The demo uses a temporary browser profile and cleans it up afterward.

To observe your own running local app, launch an isolated test page at its actual address (the app server must already be running):

~~~powershell
.\traceglint.exe launch http://127.0.0.1:5173/ --ttl 120
~~~

For an existing Chrome performance recording:

~~~powershell
.\traceglint.exe trace-focus recording.trace.json --hotspots
~~~

[Local browser workflow](https://github.com/aquaori/TraceGlint/blob/v0.1.0-beta-1/docs/launch.md) &nbsp;·&nbsp; [Agent Skill](https://github.com/aquaori/TraceGlint/blob/v0.1.0-beta-1/skills/traceglint/SKILL.md)

## Benchmarks

![TodoMVC performance: paired totals, 55.3 percent fewer tokens, 43.3 percent less diagnostic time, 6 vs 77 observation calls](docs/assets/benchmark-performance-light.svg)

![Retained observer footprint: approximately 2.5 MB private memory versus 139.5 MB and 13.6 MB working set versus 127.6 MB](docs/assets/benchmark-runtime-light.svg)

*Private memory above is for the native MCP + daemon after the measured workload; browser and client excluded.*

![Network diagnosis: average token use and diagnostic time at 3, 24, 96 and 384 request sizes](docs/assets/benchmark-network-light.svg)

![Heap growth investigation: model tokens and elapsed time for one strict matched pair](docs/assets/benchmark-heap-light.svg)

![Local analysis of two genuine 22 MB Chrome trace recordings: tool time and peak working set compared with a reusable Python script](docs/assets/benchmark-trace-light.svg)

Matched read-only agent diagnostics on Beta-1 versus Chrome DevTools MCP 1.17.0 with shared evidence access, using the same model and effort. [All 14 pairs, results and methodology →](docs/benchmark-beta-1.md)

## Capabilities

### Network and Console

Inspect request metadata and captured console events from a known action. Filter HTTP 4xx/5xx responses, distinguish transport failures from returned status codes, group requests by path, and inspect authorized error context. For example, a failed save can be investigated by combining the failed request and its observed console warning.

### Performance

Analyze Chrome recordings by time window and thread. Find long instrumented tasks and sampled CPU hotspots, then narrow analysis to the relevant activity. The trace workbench reads an authorized local recording once to answer multiple bounded window queries without reopening the source for every question.

### Memory

Compare V8 heap snapshots to find growing classes and inspect retention paths. Repeated snapshots can help distinguish a stable cache from objects continuing to accumulate; retaining references provide evidence of why an object remains reachable.

### Application state

Inspect DOM and layout, selected storage entries, source-mapped stacks from a pinned build, and authorized WebSocket, SSE or owned Worker metadata. For example, correlate a chosen network response with a storage revision or investigate whether a reconnect was followed by observed message traffic. These sources complement an independent UI or server-state check.

## Glint

Glint expresses evidence selection and composition as a small program. A query can filter, count, group or select records; earlier scalar results can be referenced by later queries. Textual Glint and structured queries use the same bounded, typed Rust query implementation.

~~~glint
let failures = network.requests | where status >= 400 | count
let warnings = console.events | where level == "warning" | count
return {failures:failures.count,warnings:warnings.count}
~~~

This example returns two counts from the same observed run. In the first save capture, both are 1; after the controlled retry, both are 0. A compact result can be consumed directly by the agent instead of passing the full event history.

[Glint guide](https://github.com/aquaori/TraceGlint/blob/v0.1.0-beta-1/docs/glint-quickstart.md) &nbsp;·&nbsp; [Complete save investigation](https://github.com/aquaori/TraceGlint/blob/v0.1.0-beta-1/docs/save-investigation.md)

## Integration and development

### Interfaces

| Interface | Use |
| --- | --- |
| [CLI](https://github.com/aquaori/TraceGlint/blob/v0.1.0-beta-1/docs/agent-entry.md) | Interactive and scripted capture, inspection, and artifact analysis. |
| [Native MCP](https://github.com/aquaori/TraceGlint/blob/v0.1.0-beta-1/docs/native-mcp.md) | Connect compatible coding agents to explicitly granted evidence through native stdio tools. |
| [TypeScript SDK](https://github.com/aquaori/TraceGlint/blob/v0.1.0-beta-1/sdk/README.md) | Typed integration for test runners, agent hosts, and local investigation workflows. |
| [Agent Skill](https://github.com/aquaori/TraceGlint/blob/v0.1.0-beta-1/skills/traceglint/SKILL.md) | Discoverable task-oriented instructions for using the engine effectively. |

### Architecture

TraceGlint separates the observation and analysis engine from the interfaces used by an agent. The Rust runtime manages the local CDP connection, scoped capture, evidence retention and analysis. Glint is compiled into a typed query/program IR, which operates on authorized evidence. Existing Trace and Heap files can be read by bounded local analyzers without launching a browser.

- `src/`: Native runtime, CDP capture, typed query IR, profiling/heap analyzers and native MCP adapter.
- `sdk/`: ESM implementation and TypeScript declarations for verified native execution and scoped evidence access.
- `packaging/npm/`: Thin Node CLI and hash-pinned platform-native package preparation.
- `skills/traceglint/`: Agent-facing documentation; `lab/`: Real-browser and artifact regression tests.

For secondary development, use the SDK to embed ownership, queries and local analyzers in a host workflow, or connect the native MCP server to grant a controlled set of tools. New evidence sources or query operators belong in the shared Rust field/IR implementation, with source completeness, authorization and regression tests kept consistent.

### Build from source

Windows native development requires Rust 1.100.1, its MSVC linker and PowerShell 7. Clone the repository, choose the Beta-1 tag, and build the executable:

~~~powershell
git clone https://github.com/aquaori/TraceGlint.git
cd TraceGlint
git checkout v0.1.0-beta-1
pwsh -NoProfile -File lab/release-build.ps1
.\target\release\traceglint.exe doctor
~~~

For development checks (Node.js 22+ is required for the TypeScript/lab tooling):

~~~powershell
cargo test --locked
npm ci --ignore-scripts
npm run typecheck
~~~

A cached locked toolchain can build offline using `lab/release-build.ps1 -Offline`. The build script checks the native source identity and remaps machine-specific source paths. [Build and validation guide](https://github.com/aquaori/TraceGlint/blob/v0.1.0-beta-1/docs/build-and-test.md) includes lint, real-browser tests and release reproducibility.

### Local npm packaging preview

Developers can reproduce the private Windows package rehearsal from a qualified build using the documented source packaging scripts. The present preview consists of `traceglint-local-cli`, an exact-version `traceglint-native-win32-x64` package, and the optional `traceglint-evidence-sdk`. Packaging verifies the native binary hash and does not run install hooks.

[Local npm packaging procedure](https://github.com/aquaori/TraceGlint/blob/v0.1.0-beta-1/packaging/npm/README.md) &nbsp;·&nbsp; [SDK examples](https://github.com/aquaori/TraceGlint/blob/v0.1.0-beta-1/sdk/README.md)

## FAQ

**Do I need Node.js or Rust?** The portable executable needs neither. The npm launcher needs Node.js 22+; compiling the native engine requires Rust.

**Can I use an existing browser or Playwright test?** Yes. Attach to an explicitly authorized isolated test session, or let `launch` own a temporary browser. Use the [local browser workflow](https://github.com/aquaori/TraceGlint/blob/v0.1.0-beta-1/docs/launch.md) to choose the appropriate ownership and cleanup mode.

**Can I analyze recordings without Chrome running?** Yes. The CLI can read local Chrome Trace and V8 Heap files; see [large artifact analysis](https://github.com/aquaori/TraceGlint/blob/v0.1.0-beta-1/docs/large-imports.md) for supported analyzers and limits.

**Which platforms are available?** Beta-1 provides a Windows x64 portable release. Linux x64 passes the tagged native/live smoke tests; macOS ARM64 passes the native/offline tests. [Platform details](https://github.com/aquaori/TraceGlint/blob/v0.1.0-beta-1/docs/build-and-test.md).

<p align="center"><a href="https://github.com/aquaori/TraceGlint/releases/tag/v0.1.0-beta-1">Releases</a> &nbsp;·&nbsp; <a href="https://github.com/aquaori/TraceGlint/blob/v0.1.0-beta-1/LICENSE">MIT</a></p>
