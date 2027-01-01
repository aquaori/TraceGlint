# Discover and inspect evidence (development preview)

The repository [Agent Skill](../skills/traceglint/SKILL.md) puts offline analysis, a short real-action capture, and the separate authorization boundaries first. Its four short references are optional loading, not prerequisites for every interaction. It is a source artifact; nothing installs it in a host automatically.

On the current source build, use help query, help transport, help inspect, or capabilities sources without attaching. Topic help works with the equivalent command --help syntax. The older complete capabilities structure stays compatible. Unambiguous text aliases such as requests, logs, messages and channels compile to the canonical sources already checked by the Rust IR. Typed JSON remains canonical; ambiguous source names (e.g. ws) give an explicit correction instead of guessing. Aliases never grant capture or projected values.

For a sealed run:
- inspect errors RUN returns independent HTTP error, failed transport, console error and exception counts. Incomplete/uncollected fields can be null. A count is not a business verdict.
- inspect failed-requests RUN returns two labeled views (HTTP error response metadata and failed transport), each with an initial row preview and immutable reference; inspect REF OFFSET retrieves the stored bounded rows. Console errors uses the same approach for errors/exceptions.
- inspect http-errors RUN and inspect slow-requests RUN [MIN_MS] return up to ten observed rows; slow duration is numeric milliseconds, not user-perceived latency.
- messages | group direction or group format counts recorded frame metadata, not application delivery. Use the source completeness and scope.

All presets reject ongoing captures; none starts or broadens collection. The released v0.1.0-alpha-2 download retains the canonical query examples, while these additional shortcuts are in the development source tree.

## Evidence, 2027-01-01

Same Windows x64 optimized candidate, Chrome 159.0.8154.113. SHA-256 a4c3dc93e15d2a38e48635bfef3c5960dcfb8d4de959230971c7b87bff91d0ce, 3,936,768 bytes (3.937 MB / 3.754 MiB), distinct from the published alpha-2.

- Actual CLI [entry test](../lab/m38-agent-entry.ts): eleven offline topics; complete catalog 8,101 bytes including newline vs focused typed catalog 2,860. Exact field names agree. Three aliases return the same observed HTTP error rows as canonical; metadata Glint independently returns HTTP error count 2 / console error count 1. Unknown/ambiguous names give specific corrections; typed JSON alias, ungranted projected alias, missing run, and active capture are rejected. Independent server returned 204/409/503, page output agreed, one explicit console error and one exception witnessed separately. Four-way quick count was 2 HTTP errors, 0 failed transports, 1 console error, 1 exception. Actual socket interruption separately counted 1 failed transport. Network-only returns console fields null; console-only returns HTTP fields null. Separate HTTP and transport views, immutable ref, threshold and duration sorting checked.
- Actual [WebSocket/SSE fixture](../lab/m2-streams.ts), both legacy no decode and explicit numeric admission: primary page 6 received/1 sent, 5 binary/2 text, other page 1 message. Canonical and alias direction groups equal; old projection and scope tests (iframe fence, unselected source) still passed. Frame metadata is not proof of persistence.
- Rust 40 + 1 tests, fmt, strict Clippy, TS type check; actual M1 e2e, M17 textual/typed parity, M18 scoped Glint via SDK and official two-version MCP, M20 selected sources and M33 native MCP suite passed. No additional runtime permission or dependency.
- Same-candidate matched four-profile resident sample (60 HTTP / 960 object logs): daemon idle working set 5,861,376–5,873,664 bytes / private 966,656–983,040; loaded working set 7,163,904–7,172,096 / private 2,105,344–2,113,536. Browser private change retained ~6.25–6.51 MB with observation vs ~3.67–3.70 MB controls in these short snapshots. Not an all-page-performance, continuous-capture, or DevTools comparison claim. Measured page impact remains workload-dependent.

This closes the deterministic discovery/inspection functionality, not the independent Agent usability benchmark. The earlier alpha-2 real Aevia blind repair used mostly CLI despite Glint; an independent next-use comparison with the improved entry, equally scoped alternatives and hidden application oracle is needed to establish whether agent learning, time-to-evidence, invalid calls and task efficiency improve. Do not infer token reduction from output bytes.

Source packaging review: 227 staged source files including the five Skill documents and real entry test, no private architecture/decision/handoff/output paths. The packaging privacy scan deliberately refused the ordinary unremapped development executable; no new release archive was generated. A future distribution must use the remapped release build and its own complete release gate.
