# TraceGlint v0.1.0-alpha-3

This experimental release consolidates the post-alpha-2 native runtime,
bounded observation and independent investigation workflows into a
portable unsigned Windows x64 distribution. It does not change the
historical Alpha-2 release, require an installer, or publish an npm package.

- **Agent entry:** focused offline help, source registry, query aliases,
  sealed-run inspections and an included short skill. CLI, thin local SDK,
  optional Glint and native MCP share bounded typed evidence semantics.
- **Browser lifecycle and state:** isolated owned launch, explicit target/
  origin permission, scoped JSON value projections, independently
  checked save/reload, conservative Worker and source-stack evidence,
  browser-policy failure enums, and bounded terminal-disconnect retention.
- **Offline investigation:** focus and inspect trace/heap data under an
  explicitly owned scope; use one reusable bounded timeline workspace for
  repeated windows, with an explicit stdin close frame. Native MCP can
  separately serve one host-pinned immutable trace without live browser
  authority. These capabilities are still scoped, not every DevTools panel.
- **Practical evidence:** actual local browser and file workflows, real
  isolated Aevia dual-client tests, independently scored repairs, and
  matched exploratory tool/agent workflows. The task-specific source and
  executable measurements in linked reports remain tied to their original
  builds, not retrospectively attributed to this exact release binary.

## Try it

[Windows portable guide](portable-windows.md) covers checksum comparison,
`traceglint.exe doctor`, a real local save/reload `demo` and a short
isolated-page capture. The [save investigation](save-investigation.md) is
copyable from the source archive and shows the same task with four entry
paths. [Agent entry](agent-entry.md), [native MCP](native-mcp.md) and
[product scope and limitations](current-product-scope.md) describe precise
permissions and actual command names.

Use the tagged release's SHA256SUMS.json, not a historic candidate
manifest, to identify the exact Windows executable, archives and native
source commit. The distribution gate requires a locked reproducible
Windows build, exact public-source allowlist and dependency license
notices, a fresh extraction without Rust/Node on the native process PATH,
actual doctor/demo and independent reload, an exact locked source
rebuild, and relevant live/offline regression gates. The release notes
record actual results and asset identities; an old report or a passing
build alone is not the final qualification.

## What the independent comparisons show (and do not show)

- [Large trace matched pair](agent-trace-paired.md): both agents correctly
  answered six of six questions on the same synthetic ~500 MB trace.
  The generic Python/SQLite index took 53.3s to build; the native workbench
  was ready after 4.6s, with about 89 MB versus 769 MB sampled peak private
  memory and no new analysis script. Total host time was 169s versus 187s,
  and subsequent native answer submissions were slower. This is one
  paired workflow, not a comparison against all tools or algorithms.
- [Cross-origin report matched pair](agent-report-paired.md): official
  Chrome DevTools MCP and TraceGlint both independently repaired exactly
  the same frontend behavior and passed independent reload/hidden tests.
  Official MCP exposed richer headers and error messages. Native produced
  typed bounded CORS evidence and explicit storage projection, used
  fewer metered calls in this pair, but its actual host workflow was
  slower. Neither test establishes abstract superiority or model-token
  savings. Output bytes are not tokens.

## Platform and safety boundaries

Windows x64 Chromium is the qualified release target. Earlier hosted
native/offline builds passed Windows x64, Linux x64 and macOS ARM64 and
a narrow Linux live browser demonstration passed on older source. No
new independent Linux binary package or broad current Linux live
qualification exists; macOS live navigation remains unqualified following
a documented timeout. See [build and platform tests](build-and-test.md).
No npm publication or platform-wide certification is implied.

The runtime is lightweight; short, selective capture still produces CDP
page overhead in dense bursts. Use an authorized disposable browser,
preserve sandbox protections, keep raw profiling data and private
session handoffs local, and treat missing evidence as unknown. This
is not a full DevTools replacement or a proof of business causality.
