# T07: save verification and local SDK latency (development preview)

This experiment uses a deterministic driver and independent application/backend. It does **not** report an Agent/model score or claim general DevTools parity. There are four true variants, each with two independently seeded paths and orders:

- A real click issues one 2xx PUT, writes server-side state and the new value survives a fresh page load: pass.
- A genuine 409 does not persist: fail.
- A genuine click has no save operation; a fresh page load proves the value did not persist: fail.
- The observer was armed after a genuine click, and the user did not grant an independent persistence recheck: unknown. The grader knows the fixture persisted, but the observer must not infer it.

All variants include an earlier 409 PUT to the identical path and a failing PUT in another tab. The driver knows the selected test target and controls actions through Playwright in both arms. Each engine receives a separate new temporary browser with identical app logic and seed, on the same Chrome installation with its sandbox enabled. No signed-in profiles, production backend, network replay or external service. The oracle is independent of the observation tool: backend request counts / state and actual rendered value after a reload. The two engines share the same final postcondition policy, not the grader's hidden state.

## Reproduce

Build the Rust executable and install lab dependencies. The optional comparator is not part of TraceGlint or its published artifacts. Locally install the official version into a disposable project output prefix, keeping its license and original package integrity:

```powershell
npm.cmd install --prefix output/m9-official-devtools-mcp --save-exact --ignore-scripts --no-audit --no-fund chrome-devtools-mcp@1.17.0
```

Prepare the optional independent MCP-client prefix with the existing `lab/m6-mcp.ps1` procedure. Prefer `--offline` after caching. The comparison validates the comparator package-lock integrity, pinning official 1.17.0 to SHA-512 `ak40ip3Q5hp9U45Dta4nKM1rmG1PhKO66JoQvR1jCdfqK8m/HWPxEhXC9LZT4VVenAUkNjkfnYCjrisX53rHPg==`. It verifies actual tool responses, not claims in the README. The Chrome DevTools MCP receives the fixture's explicit browser URL, not auto-connect. Its flags disable usage statistics, CrUX, JS evaluation and file navigation in the test. No persistent page is owned or closed by the comparator. It lists network records before and after the marked action, excludes older IDs, filters by the exact route and page. TraceGlint attaches and binds before the action, then captures an explicit interval; both use existing browser processes.

```powershell
$env:TRACEGLINT_BIN = (Resolve-Path 'target/release/traceglint.exe').Path
$env:TRACEGLINT_TASK_SEED = '83174'
node lab/m9-save-comparison.ts
$env:TRACEGLINT_TASK_SEED = '62841'
node lab/m9-save-comparison.ts
node lab/m9-ipc.ts
```

The oracle asserts the same four outcomes for both tools. TraceGlint's native Glint text and typed plan return identical retained selected rows. The SDK consumes the same sealed run, with an operator-registered immutable named recipe, through its default authenticated IPv4 loopback IPC and explicitly selected CLI fallback. The SDK's program endpoint atomically verifies the run was sealed, so there is no separate export precheck. Its normal count and aggregate operations still validate seal and scope on the native response contract. No arbitrary command or page control is exposed by this reader; errors do not cause silent retry or CLI fallback. Tests reject incorrect digests, run grants, active-run programs, malformed or multiple reply frames, invalid UTF-8, overlong replies, forged run identifiers, concurrent overflow and disconnected/timeout reads. Local socket framing is synthetic and does not replace real browser tests.

## Observations (Windows / Chrome 159.0.8154.113)

A complete two-seed run has eight correct deterministic answers for **each** engine; there is no evidence from this task that either owns a unique saving capability. With the same native preview executable (2,972,160 bytes), the following mean local query times were observed on the final pair of seed trials:

| Measured interface | Mean wall ms | Mean request bytes | Mean result bytes |
| --- | ---: | ---: | ---: |
| Glint CLI | 48.20 | 114.50 | 852.62 |
| Equal-core typed plan CLI | 50.96 | 164.50 | 852.62 |
| Typed SDK named recipe, explicit CLI transport | 51.34 | 26.00 | 203.88 |
| Typed SDK named recipe, direct IPC transport | 6.29 | 26.00 | 203.88 |
| Official DevTools MCP list_network_requests | 3.08 | 97.00 | 156.00 |

Each row is 8 calls, one per variant/seed. CLI bytes are actual argument/stdout bytes, SDK and MCP sizes are serialized API request/result objects (different envelopes, not directly comparable network bytes or model tokens). SDK registration of the entire recipe averaged 264.5 bytes; the SDK setup (including executable SHA-256) and browser launch, action and reload are separate. The latter are common independent driver operations; the MCP handshake and page discovery / before-list and native attach/bind/start/stop are recorded separately in receipts. Do not infer whole-workflow performance from the query table. The MCP query returns a small list in this tiny shared-support workload; the native CLI includes run/coverage proof, which the SDK caller sees in its structured contract. None of these numbers is a competitive claim across workloads.

Earlier paired trials exposed a real bottleneck: spawning a CLI child twice (summary then program) from the SDK took 67–81ms, versus a direct daemon request pair around 24ms. Trusting only the existing native sealed-program atomic check and removing that redundant round trip further reduced the direct SDK result to 6.29ms in the measured case. The same Rust executable and observation policy were used throughout. This did not replace CDP collection with JavaScript, increase resident native memory or change the public alpha. More complex comparisons, independent model turns and aggregate evaluation remain future work; do not extrapolate these timings to arbitrary scripts or pages.
