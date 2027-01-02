# How to qualify a local Windows x64 build

A test is evidence for its stated scope, not for all of DevTools. The Windows x64 alpha is unsigned. Use the actual binary --version and the tag plus exact SHA-256 to identify the candidate. For Alpha-4, use the [release overview](release-alpha-4.md) and tagged checksum manifest; the older qualification sections below are historical evidence and refer to their own build identities. Unsigned checksums identify content, not the creator. Source uses Rust 2024; tested with rustc 1.100.1, Node 24.15, PowerShell 7 and installed Chrome 159. No external AI service, API key or browser profile is needed.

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


## 2027-01-01 integrated development candidate qualification (M32)

This is local Windows x64 development-source readiness, **not** a new downloadable release or npm publication. Canonical path-remapped reproducible-build candidate SHA-256: `90a850dad169ec1b83745c98b13da3ef331844eea11b8a8dc2936393863ba3ec`, 3,463,680 bytes (3.463680 MB / 3.30322265625 MiB). No current local checkout, Cargo or user profile paths were found in the release script's ASCII/UTF-16LE views. Rust 38 unit + 1 integration tests, formatting, strict Clippy and TypeScript passed. Native functional results below use this exact executable, not just older evidence or a debug build.

- Base actual Chrome probe, T01–T08 E2E, M1 stability/paired/retention (including 12 rounds, 304 semantics, cancellation, IPC timing, budgets/loss); M2 seven cards, M3 four cards, M4 four actual Trace/Heap/resource/import cards, and M5 nine public withheld cases (including pinned genuine TodoMVC, compiler, lifecycle, malformed import, and force-terminated private recording cleanup) passed.
- M6 eight opt-in/authorization/evidence/projection groups; M7 existing original Playwright page recording incl foreign tracing, cancellation and identity failures, eight import-boundary checks; M8 two seeded deterministic workflow variants and program/watch; M9 bounded IPC peer, M10 projected rows, M12 DOM evidence, M13 storage/reload, M14 actual debugger ownership limits/stream projection, M15 joint capture, M16 mixed-status recipe, M17 textual Glint, M18 dynamic sealed grants, M20 selected-domain unknown/known semantics, M21 one-shot authority/recovery, M22 actual official MCP legacy/current clients and cancellation/TTL, M23 URL-scope metadata, M24 narrow independent source proof, M25 actual workbench/index parity, M26 unified plan and lost reply recovery, and M29 actual channel/error/unknown boundaries all passed. The aggregate runner stopped once at M26 without a diagnostic; standalone and local installed-SDK repetitions of that card passed on the same executable, and the identified disconnected test-only daemon and incomplete staging file were explicitly cleaned. This does not claim every gate passed on the first attempt.
- M31 genuine unchanged TodoMVC 640-item UI bulk/clear actions, same-file native/independent interval and official Trace Engine task checks: clipped marked tasks 76.126/103.453 ms, independent browser long tasks 92/106 ms. Native opt-in hotspot names selected Store.save and Store.remove; sampled self/inclusive weights 66.855/72.391 ms and 37.508/42.992 ms, every returned ranked node and subsequent exact-name statistic agreed with the independent raw oracle. No arbitrary raw names in default mode; maximum 131,072-node structural dictionary test passed (native ordinary import peak working set 16,957,440 B, opt-in 37,863,424 B; transient not daemon). No application speedup or competitor claim.
- M32 original owned TodoMVC page, test-only retained-undo defect via actual UI, independent model/visible anchor and detached-element counts; raw census / native reachable 0,16,32,0; projected strong-graph retention 0,41,608,83,128,0 B. Same process/target/loader, no additional app HTTP, actual stream interruption after observing native spool bytes, explicit GC/no extra-GC choices and native malformed/limit/no-replace guards passed. Real round-two raw size 6,708,995 B, max string 334,229 code units, offline census peak WS5,607,424 B/OS peak commit1,875,968 B. Near-4 MiB synthetic string boundary peak WS14,123,008 B/peak commit10,346,496 B, above limit and prior Trace 256 KiB limit refused. All raw test artifacts were removed after compact checksums/independent reports.
- Optional actual isolated dual-client Aevia fault trial: verified original committed source archive, real separately built Go backend, synthetic signed local test configuration/fresh SQLite, no original user data or tracked checkout modification. One peer cut and a genuinely rejected retry; other peer continued, SQLite12→17 while B offline, catch-up 17→17, subsequent B stroke 17→23 and four reload regions visibly retained ink/all clipped hashes matched. Exact independent metadata A69/B68 frames/channel ordinal, B attempts 101/null/101 and one actual error event; proxy separately observed 101/503/101. Both global captures partial from a worker HTTP pending, selected channel/transport evidence complete within narrow verified scope. No binary application-protocol/causality inferred.

### Resource and compatibility checks

Native ordinary observation ABBA, two newly isolated profiles per arm, fixed 60 HTTP +960 Console object logs: idle sampled working set 5,844,992–5,849,088 B and private commit 958,464–966,656 B; loaded 7,135,232 B working set /2,105,344 B private. Native peak here is not Chromium, total app, or Node MCP adapter memory. Actual M4 matched capture resource screen on the same build still shows substantially more Chrome process-tree memory during snapshot than GC alone (summed working sets can double-count shared pages). Do not claim zero overhead; earlier [matched workload interference](interference.md) shows high event density can cost page responsiveness. Prefer explicit short/selective observation and local offline profiling rather than continuous all-domain capture.

Current installed TypeScript SDK locally packed (24,702 bytes, no install hooks), actual current candidate and historical published alpha passed real browser read-only SDK, new one-shot scope, one-read timeline and planned investigation integration. Installed official MCP client 2.6.0 exercised actual legacy and current protocol versions with metadata/value grants, programs, ownership, eviction and finish behavior. The optional Node adapter has separately measured overhead; its entire runtime cannot be represented by the native's few-MiB figure. Direct SDK access and CLI remain separate from optional Node MCP service.

### Scope and publication

Independent user-approved agent holdouts in earlier exact builds remain described in [first independent diagnostic trial](agent-holdout.md) and [second real diagnosis/repair trial](agent-repair-holdout.md); they were not re-run with another model for this candidate and do not establish universal success or model-token savings. Historical 100/500 MB synthetic import and reusable timeline evidence remains in [large imports](large-imports.md); the large datasets were not regenerated during this heat-conscious gate. Latest real smaller profiles, bounded maximum-node CPU dictionary, heap script-string boundary, and existing-page recording were specifically reverified. This does not establish full Chrome DevTools parity, generic personal tab/other browser profiling, broad OS support, a formal security audit, or production reliability.

The eight implementation/evidence commits after the previously published M24 main were separately reviewed: 52 changed files, no dependency-lock or MIT license change, no tracked test output/heap/trace/archive/key or private owner documents, and zero findings in the common credential/exact-machine-path pattern screen over added history. This is a local release-readiness check, not an exhaustive security audit. Only Windows x64 Chromium has actually been qualified. All raw app data and independent private test receipts stay local. The GitHub main and published v0.1.0-alpha remain untouched during preparation; future external publication requires a separate explicit owner decision.

### Local distribution rehearsal

The same native SHA was packaged with 202 reviewed source members, 14 portable members, and all 64 locked dependency notice packages. Actual extraction into a fresh Windows directory containing spaces, with no Rust/Node on the launched native process PATH, passed version/help/plan, offline tutorial and real isolated browser save/HTTP204/detach. The original test page remained alive after detach. A clean independent extracted-source build using the locked dependencies offline reproduced every one of the 3,463,680 EXE bytes, including the linker timestamp; all 26 public Markdown files' local links were checked. The fresh extraction/build was removed. Same-host/toolchain reproducibility is not a cross-machine certification. Final documentation-only archive refresh retains this exact tested native and source code.

The local private npm candidate `0.1.0-dev.b90a850dad169` pins the same binary: native tgz 1,423,328 bytes, thin JS launcher 4,216 bytes, separately installed TypeScript SDK 24,702 bytes. Actual clean offline installation into a path with spaces, Windows bin shim, local npm exec, and real Chromium save+SDK/independent reload checks passed. A missing platform package, a same-length modified executable, and simulated unsupported OS are explicit refusals; no lifecycle downloads/hooks, registry publication, package-name reservation or global install. See [local packaging rehearsal](../packaging/npm/README.md). No untested Linux/macOS binary is claimed by this qualification.

## Independent Linux x64 native check (M35 snapshot)

An independent worker verified the source snapshot based on commit
c4b835eb5e6f3cd4e86321faef61fafafb6de898, with only the cross-platform CI
script/guide overlay. Its source ZIP SHA-256 was
ad9255169369f25eb76c7fd8c56971e65c4a3e383f2fd970304967fc28d6d4f3
(695,048 bytes; 213 source files; no app data or build artifacts).
The native x86_64 Linux Rust 1.100.1 locked build passed formatting, strict
Clippy, 39 library and 1 binary tests, and the release build. The resulting
development ELF was 3,556,512 bytes, SHA-256
eb7dca9e0a8974a0fef5bf622cec31c4b5364fcb284cf9144152c216c57a6fac.
The release build took 38.48 seconds on this one cloud machine.

Real CLI execution in a fresh path with no Rust/Node on the process PATH
verified the self-reported executable identity, platform, timeline index
(6 records) and independent wall/self results (80/45 microseconds). Native
MCP stdio legacy and modern discovery (4 and 6 tools) and a wrong-executable-
SHA refusal passed. This proves a native Linux build and limited offline/
protocol functionality, not a qualified live-browser release.

The cloud system Chromium wrapper pointed at a missing internal binary.
Separate official Chrome for Testing 159.0.8154.112 probes could report
their version but could not start headless Chromium because the cloud
blocked an attempted Unix socket. The actual TraceGlint demo returned
exit 2 (ARTIFACT_IO in this earlier snapshot; approximately 45 ms), with
the temporary directory left empty and no false success. Do not treat
these probe observations as separate successful demo tests. The later
candidate improves the startup diagnostic without disabling Chromium's
sandbox. Linux live capture/heap/trace and macOS remain unqualified; CI
runner definitions are not equivalent to completed runs.

## Windows v0.1.0-alpha-2 candidate

The Windows distributable native build reports version 0.1.0-alpha-2,
is 3,888,128 bytes (3.888128 MB / 3.708008 MiB) and has SHA-256
777cf6a8f361ec7804e30f2369469164c86e987c71a05679fb329eee4ceb3332.
It was rebuilt offline using Rust 1.100.1, locked dependencies, MSVC
deterministic-link options and source path remapping. The executable
size and exact local-source/user-path screens passed. The checked Rust
graph adds SHA-256 digest support for the native MCP manifest compared
with the older released alpha; notices cover all 65 locked Windows
packages. The native release is unsigned, not an installer.

The same optimized binary passed 39 library plus one binary Rust tests,
strict Clippy/formatting and locked TypeScript checks. Actual Chromium
159.0.8154.113 regression included T01–T08, all seven DOM/application/
transport/target/control/record/layout cards and four source/probe/
recovery/correlation cards, four Performance/Memory/resource cards,
existing-Playwright-page trace and heap capture, WebSocket channel
oracle, native investigation plan and official-client native MCP
contract/negative tests. Real existing-page heap class counts were
0, 16, 32, 0 with cancellation during streaming and owned page
preservation. The standalone native offline oracle again returned
6 trace records, wall union 80 µs and RunTask self 45 µs.

The actual standalone doctor and demo succeeded from a fresh path with
spaces without Rust or Node on the launched native process PATH. The
HTTP 409 then HTTP 204 sequence was checked independently against server
records and a separate document reload. A purposely unusable temporary
directory in only the test child process caused exit 2 BROWSER_STARTUP
with no owned process/profile left. Abrupt termination of a real demo
also removed its own profile and browser; no personal Chrome was
involved. The changed query error names common sources; the separate
rehearsal exercised real capabilities/help, one expected unknown-source
refusal, and all three oracle repairs. This is not a replacement for the
nine independent attempts in [the exploratory pilot](agent-tool-pilot.md).

The final same-executable ordinary observer samples measured 5,869,568
bytes working set and 962,560 private bytes idle, and 7,135,232/
2,088,960 bytes after workload. Native MCP plus daemon in two sealed
matched samples used 14.46–15.17 MB summed working set and 3.10–3.81 MB
private memory. Optional Node MCP plus daemon was 92.75–97.60 MB and
111.87–113.49 MB respectively. These figures exclude Chrome/test clients;
summed working sets can double-count shared pages and do not prove no
page overhead. Historical high-frequency page-interference and large
100–500 MB import checks are separate; those large datasets were not
regenerated here. Earlier genuine Aevia integration/reconnection remains
limited real application evidence, not three-arm blind repair. See
[structured qualification](qualification-alpha-2.json).

The local bundle process verifies version consistency and source member
bytes, supplies checksum manifest and third-party notices, and pins
portable documentation references to the matching release tag when the
referenced source is not included. Its clean extracted-source rebuild and
docs-only agent first-use outcomes are recorded with the distributable
release candidate, rather than asserted from source or historical tests.
Windows live browser support is qualified; the independent earlier
Linux tests cover native/offline only. The read-only CI matrix is
configured for native Windows/Linux/macOS but is not a cross-platform
browser certification.
