# How to qualify a local Windows x64 build

A test is evidence for its stated scope, not for all of DevTools. The Windows x64 alpha is unsigned. The binary reports 0.1.0; the alpha tag and SHA-256 identify the particular candidate. Unsigned checksums identify content, not the creator. Source uses Rust 2024; tested with rustc 1.100.1, Node 24.15, PowerShell 7 and installed Chrome 159. No external AI service, API key or browser profile is needed.

## First-run and test setup
Use a dedicated source directory. Install Rust MSVC with its linker and a compatible Chrome separately. The public distribution contains neither Chrome nor JS test dependencies. Run in the extracted repository root:

```powershell
cargo test --locked
cargo clippy --locked --all-targets -- -D warnings
pwsh -File ./lab/release-build.ps1
$env:TRACEGLINT_BIN = (Resolve-Path ./target/release/traceglint.exe).Path
New-Item -ItemType Directory -Force output | Out-Null
npm ci --ignore-scripts
npm run typecheck
npm test
npm run test:pairs
npm run test:retention
$env:TRACEGLINT_SOAK_ROUNDS = '150'
npm run test:stability
npm run test:m2
npm run test:m3
node lab/m23-query-metadata.ts
node lab/m24-worker-cdp.ts
node lab/m24-source-completeness.ts
```

The [optional Aevia integration](real-aevia.md) uses an explicitly provided local checkout and existing frontend dist, offline committed Go source build, and isolated demo APG signing. It is never required on machines without those authorized inputs and never uses the real deployment. It supplies a real application oracle separate from the portable synthetic suite.

Two optional external test comparators are deliberately **not runtime dependencies**. If you choose to run those suites, install the precise versions only into the named disposable prefixes (no global install, no lifecycle hooks). Then:
```powershell
npm install --prefix output/m4-comparators --ignore-scripts --no-save --package-lock=false trace-engine-cli@0.4.0
npm install --prefix output/m5-fixture-deps --ignore-scripts --no-save --package-lock=false preact@11.3.0
npm run test:m4
npm run test:m5
npm run test:resident
node lab/m5-panel-memory.ts
```

The public M5 suite uses a genuine compiler plus Preact, class/role vs actual UI state, scoped children/negative controls, preflight reordering, HTTP versus transport failures, crossing/incomplete/fractional trace intervals, independent graph oracles, cancellation and abnormal recorder death. The Windows scale test uses 66,000 events and 48,601 heap nodes, not a universal memory upper bound. An author-only application harness is not included, and an absent fixture must not be reported as passed.

For the optional **separately authored TodoMVC** application, obtain a trusted local clone of [tastejs/todomvc](https://github.com/tastejs/todomvc) that contains commit `ff43b02e59dfa604386bb382034b2cd07c2bcd8a` and its JavaScript ES5 dist blobs, set `TRACEGLINT_TODOMVC_GIT` to that copy and run `node lab/m5-todomvc.ts`. It reads pinned objects without lazy fetch, never checks out, installs or executes lifecycle scripts. The original input/controller/model/store/rendering scripts are served from the test server; the separate website sidebar/analytics script is replaced with an empty script. External connections are blocked and the upstream JS is not redistributed here.

## What the comparisons mean
* Use the exact candidate digest in each JSON card. Identical case names are not evidence for a changed binary.
* Native DevTools / no observer / TraceGlint were compared in alternating order on the same fresh Chrome build and scripted workload. Windows private bytes, working sets, tool daemon and browser totals are reported separately. Summed working sets can double-count shared pages; two trials per mode are not a general performance result.
* Trace samples use the *same* file, PID, thread and time window with Chrome's Trace Engine. A clipped task is not the same question as a fully contained task. No universal speed/cost claim follows.
* Heap retained bytes refer to the documented strong-edge projection, not the DevTools adjusted heap model. Weak references/ephemerons, complete async stacks, source-map index sections, arbitrary debugger stepping, a complete accessibility audit and general browser automation are not part of this alpha.
* The alpha-era test with a prebuilt Vue/Canvas client established actual frontend actions, a visible pixel change, scoped storage separation and worker startup after simulated admission. The optional later [M23/M24 local integration](real-aevia.md) separately exercised a real Go backend and two fresh clients with independent durable SQLite results; neither test used production accounts or production services. Local app material is not a dependency or part of the distributed CLI.
* A withheld-case design and independent business/math oracles reduce circular checks, not implementer bias. The original alpha had no blinded agent trial; a separate [post-alpha single blinded-agent holdout](agent-holdout.md) has since been executed and is not a universal usability or comparative benchmark. No independent security audit, signed distribution or non-Windows support claim.
* A raw trace or heap snapshot can contain sensitive data even when CLI output is redacted. Raw files, sample Chrome profiles, local handoffs, private external app integration scripts and machine-specific evidence directories must not be published by default.

## Measured Windows candidate: 2026-12-31 (UTC)

**Binary:** SHA-256 `7410619def5003b09d08c861d96713cf792b8754192e6c9ae56a98258e9b0206`, 2,272,768 bytes (2.272768 MB, 2.167480 MiB). The full qualification on Chrome 159.0.8154.113 used Rust unit tests, lint/type checking, interval/retention/150-round stability, all M2–M4 CLI suites, ten M5 challenge groups including the opt-in local app and separately authored TodoMVC scenario. An additional **Edge 159.0.4402.78** E2E/storage/open-shadow-role smoke passed on the same binary; this is not a full second-browser qualification. To rerun just that subset, set `CHROME_PATH` to a separate installed Chromium-family browser and run `node lab/m5-browser-compat.ts`; unset it before running the primary gates.

* After a checkbox action in TodoMVC, the real UI changed, with zero scoped requests (confirmed by its local server) and no named localStorage key. Reloading discarded the task as upstream's in-memory store predicts.
* On two ordinary observation rounds the daemon used approximately **5.52 MiB working set / 0.91–0.92 MiB private** idle and **6.69–6.70 MiB / 2.00 MiB** loaded. These are observed levels, not configured memory ceilings.
* Six sequential single-page Chrome trials: baseline loaded summed working set 456.21–456.78 MiB, with TraceGlint 463.59–464.98 MiB, with the native DevTools panel 651.88–670.26 MiB. Loaded private-byte sums respectively 269.14–269.38, 274.86–279.48 and 451.18–467.43 MiB. Different panels, loads and OSes can behave very differently; this is not a speed comparison.
* Larger synthetic artifacts: 66,000 trace records gave exactly 132,000 µs of observed instrumented wall union (22,000 µs parent self time); analysis process OS-reported peak working set 14.77–14.80 MiB. For 48,601 heap nodes/49,200 edges, retained union matched an independent 305,280-byte expectation; peak working set 9.67–9.71 MiB. Offline import runs in a short-lived process, not the ordinary daemon.

## Preparing and validating distributable archives

Run `pwsh -File lab/bundle-release.ps1` from the repository root after building. It writes a new UTC-stamped folder under `output/release/` and verifies every ZIP member against its staged bytes. Then run `node lab/portable-smoke.ts "output/release/<printed UTC identifier>"` on the same host/toolchain. This checks extraction into a path with spaces, CLI execution without Rust or Node on its PATH, the no-browser tutorial, an actual isolated save/204/detach, a clean offline locked source rebuild with exactly matching EXE bytes, Markdown links, and temporary install removal. This does not establish cross-machine bit reproducibility or fresh-OS redistributable availability. See [measured qualification data](qualification.json).

## 2027-01-01 development source qualification (M24)

Local Windows x64 native release used for the broad functional suite: SHA-256 `E4AF763FFA5CA9B713B3390C3CF1B4C8E55D65AFE6405ED1597178A7EAFEE1E7`, 3,343,360 bytes (3.34336 MB). Rust 36 unit + 1 integration tests, strict Clippy and TypeScript passed. The same binary passed the M1 actual CLI, stability, independent paired and retention tests; M2 DOM/storage/streams/targets/control/records/layout; M3 mapping/probe/recovery/correlation; M4 real trace, heap, capture resource, and memory; M5 independent challenge suite (eight public fixtures); M7 already-running Playwright page record and seven import edges; M6/M8 and M10/M12–M15/M17–M18/M20–M24 functional gates, including installed SDK/MCP legacy/current clients. The pinned old 100/500 MB import evidence remains in [large imports](large-imports.md); those larger stress cases were not regenerated for this unchanged analyzer. This qualification is a development-gate record (not a retroactive alpha manifest, security audit, or cross-platform certification).

Native Windows ordinary observation ABBA: idle 6.09–6.10 MiB sampled working set, 0.91–0.93 MiB private committed; loaded with 60 HTTP and 960 Console object logs, 7.19–7.20 MiB sampled working set and 2.01–2.03 MiB private. Browser working set snapshots were 573.97–575.57 MiB control and 580.05–588.23 MiB observer, private sums 346.45–348.79 versus 354.42–357.27 MiB. Two runs per arm, summed working sets may double-count shared pages. This is not the MCP adapter process memory or a general overhead bound; see [matched interference tests](interference.md) for page workload effects.

A separate canonical locally packaged build uses the pinned linker reproducibility and source path remapping flags: SHA-256 `7D5AE0CF736CC158604A0B8533F22BC68D392E44FC9819414739122BA28A5346`, 3,342,848 bytes (3.342848 MB), no local user/checkout/Cargo paths in the release script's ASCII and UTF-16LE views. The two different digests distinguish native broad-suite evidence from portable-package validation. The canonical candidate was extracted into a fresh path containing spaces, verified actual 204 UI/server/CLI flow and detach, offline tutorial and checksum mismatch, passed a clean locked offline Rust test/build; rebuilt native bytes were exactly identical. 187 reviewed source members, 14 portable members, 64 locked Cargo notice packages, and 23 Markdown files were checked; no PATH or registry changes. With that exact canonical native build, a second M24 real MCP/CLI/SDK positive and negative test and the optional real Aevia dual-client proof also passed: exact independently observed transport A41/B40, durable commands 0 to 6 to 12, both reloaded regions visibly retained their ink (neither screenshot strip was byte-identical), the real worker-script pending HTTP stayed unknown and both global runs partial. These are local qualification results. Public downloads/tags and npm registry are not updated by this local qualification.
