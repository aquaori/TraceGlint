# A real two-client Aevia investigation

Post-alpha M23 optional local integration. This supplements the earlier M5 frontend-only mock and does not change what was released in v0.1.0-alpha. It is a real browser/app/backend trial, not a model or competitor benchmark.

## Safe, repeatable setup

The operator explicitly points to a local Aevia repository with its existing compiled frontend dist. Never use a daily browser, the original app database, original APG trust root, user account, dotenv, or production endpoint. The fixture requires the compiled dist's local default HTTP/WS origin to be 127.0.0.1:4646 and refuses to start if that port is occupied. It does not modify the app or use a route fulfillment as a backend substitute.

```powershell
$env:TRACEGLINT_BIN = (Resolve-Path target/release/traceglint.exe).Path
$env:TRACEGLINT_AEVIA_ROOT = 'REPLACE_WITH_AUTHORIZED_LOCAL_CHECKOUT'
pwsh -NoProfile -File lab/m23-aevia-prepare.ps1 -AeviaRoot $env:TRACEGLINT_AEVIA_ROOT
$env:TRACEGLINT_AEVIA_BACKEND_ROOT = 'REPLACE_WITH_PRINTED_ISOLATED_FIXTURE_ROOT'
$env:TRACEGLINT_AEVIA_ALLOW_QUERY = '1'
node lab/m23-aevia-real.ts
$env:TRACEGLINT_AEVIA_ALLOW_QUERY = '0'
node lab/m23-aevia-real.ts
node lab/m23-query-metadata.ts
```

Preparation uses only Git-committed backend and the two official native-brush/palette manifest files, exports them into a unique TraceGlint-owned output directory, uses local Go caches with no network downloads, and builds two short-job binaries with read-only module mode. The app checkout is never built/reset/written. It creates a fresh test signing key, packages/signs/installs/enables the official manifests with Aevia's real APG CLI, and removes that temporary private key. Only the resulting signed packages and test public trust store are copied into each run; require-signed remains enabled. The test trust root must never be used in a real deployment. Validate source, executable, package and trust-store hashes from fixture-provenance.json before starting. The frontend asset bytes are separately snapshotted and hashed; do not assume the prebuilt frontend matches the source commit. No frontend build/install required. If that checkout's dist or endpoints are incompatible, the test explicitly refuses or fails, rather than changing the app or contacting its normal endpoints.

The real backend listens only on a unique verified localhost port with new SQLite, synthetic JWT, synthetic room and identities, test APG catalog, and a minimal process environment. A test-owned local gateway on 4646 serves unchanged frontend assets and transparently forwards HTTP and WS to the actual Go process (no body/status rewriting). An unguessable synthetic cookie fences the gateway and is stripped before forwarding. Both fresh headless Chromium contexts block external HTTP/WS, service workers and external connections using routes/CSP; local socket traffic is not intercepted. Each run closes its own observers, browser contexts, gateway, sockets and backend, then removes its validated test-only per-run DB directory. The prepared scratch can be reused across runs and removed after the compact receipt is preserved and no test processes use it.

## Independent verdict and discovered gap

On 2027-01-01, the existing dist and Go backend built offline from exact committed Aevia HEAD 62df470ca229b0c2604038acb645d588b5c80985 were compatible. The original workspace contained unrelated working changes; none were touched. The small source archive was 901,120 B / SHA-256 85235A4C67F3685AD690A7EB803042DB8817F0A6672120298EFEEF38B320BDFB, Go 1.26.5 backend built with two jobs in 22.61 s (18,224,640 B / SHA-256 56B193419E277EB1F694FD8662F5C6DD16C4501A553C4F93A88232E0D6DE7DA6). These bytes identify this test, not TraceGlint's release. The initial attempts exposed the actual deployment's empty APG catalog disabling pen tools; plain guest navigation and real WebSocket traffic worked but there were zero saved drawing commands. The signed native packages (with the synthetic trust root) resolved this without using the user's deployment or changing signature verification. A first-use drawer and brush popover also interfered with pointer delivery; normal UI dismiss/pen shortcut resolved it. Failed attempts are not counted as successful drawings.

Actual two fresh browser users joined one room. In the initial successful strict-scope run, A's real pointer stroke changed the two displays and increased SQLite durable sequence and commands 0→6. B's real stroke changed both displays and persisted 6→12. The independent Playwright WS sensor captured 29 A/29 B frames during that drawing phase; TraceGlint however retained zero stream rows, while HTTP admission was captured on each page. Inspection identified a genuine scope problem: the app's selected /ws URL uses query parameters, and default exclusion was not distinguished from true absence.

New explicitly granted path-only **--allow-query-metadata** (contract 8) permits this common case without retaining the URL query or decoding the application payload. After the fix, we validated the same app again from a fresh database:

| Independent check | Observed result |
| --- | --- |
| Separate real guest identities and room database | 2 |
| Real stroke A on both displays, dark pixels in initially blank strip | 0→280 and 0→280 |
| Real stroke B on both displays | 0→280 and 0→281 |
| Independent SQLite command count/durable sequence | 0→5→11 |
| B after actual page reload | both strips still have 280 dark pixels (one exact hash matches, other differs) |
| Exact TraceGlint admission observation | one on each page |
| Native WS vs independent Playwright per-page sequence | 40/40 A, 40/40 B, exact direction/format/payload byte length, no transport gaps/drops/URL exclusions |
| Full capture status | partial: each has one pending HTTP request, despite exact transport parity |

The visual check hashes clipped screenshots and independently decodes their PNG pixels to measure dark ink against the blank region; no internal drawing function or force click. Screenshot equality alone is not persistence proof. The backend oracle is a read-only query of the test's SQLite durable command sequence/count, independent of selected CDP rows. Reload ink proves those strokes are still visible, not identical rendering or mathematically equivalent complete state. The frame sensor is an independent Playwright listener; no native binary application decoding or arbitrary payload content exported. Two separately bound native captures on one Chromium browser, not a single multi-target run or a full collaboration qualification.

The fixed strict default was independently rerun with a fresh DB: real A/B WS counts 40/38, same two real UI strokes and durable seq 0→6→11, both ink strips remained after reload. Zero admitted WS rows was now explicitly **partial with one URL-scope-excluded channel per run**. The final preparation script itself was then executed again against a separate scratch: cached Go backend and APG CLI built offline in 3.57 s; backend SHA was byte-identical, newly generated test signatures and trust root differed. A third independent fresh-database actual app run in that new fixture again saw both strokes persist and reappear (0→6→11, each reloaded strip 280 dark pixels) and exact per-page transport parity A40/B38. The full runs honestly remained partial because a real canvasWorker JS GET lacked a terminal HTTP event; query confirmed that pending path on both, not missing WS frame coverage. An unrelated URL/path/page/origin is not admitted by the new grant. An already-open socket with no witnessed creation cannot be backfilled; real late frames produce unknown/gaps. The separate short real Chromium fixture includes query/payload canaries, exact lengths/direction, boundaries, portable case replays and SDK scope/forged-evidence checks.

M24 subsequently reran the same real dual-client workflow using a newly prepared database/backend and a separately signed synthetic APG catalog. Exact source archive, independently hashed backend and frontend artifact hashes were checked again. Native A40/B38 matched independent Playwright per-page metadata; database 0 to 6 to 11 and both reloaded ink strips were independently verified. Each globally partial run's actual one pending worker-script GET remained unknown while the independently complete transport assertion passed. Set TRACEGLINT_AEVIA_SOURCE_PROOF=1 with TRACEGLINT_AEVIA_ALLOW_QUERY=1 to reproduce the additional checks; see [the precise source proof](source-completeness.md).

These observations establish this test fixture's add/visible/readback path and metadata coverage, not undo/redo, reconnection, concurrent conflict handling, binary schema interpretation, or production reliability. The local development release is not published; no dependency or material from Aevia's checkout is included in TraceGlint's source package.

## Actual single-peer WebSocket outage and reconnection (M28 local)

The same opt-in local integration now supports a deliberately bounded fault mode: set `TRACEGLINT_AEVIA_DISCONNECT=1` and `TRACEGLINT_AEVIA_ALLOW_QUERY=1` (do not also set `TRACEGLINT_AEVIA_SOURCE_PROOF=1`). The existing optional offline backend preparation, sandboxed fresh browsers, synthetic guests, private database, generated test trust root, exact localhost listener ownership and original-checkout boundaries still apply. No production configuration/accounts or original app database. The healthy mode remains default.

The temporary controlled proxy inserts a per-test-client synthetic HttpOnly identification cookie, removes the gateway and peer cookie from forwarded requests, tracks only the actual paired front/back sockets on the authorized local WebSocket endpoint, and cuts **only B's established WebSocket**. A and real HTTP endpoints remain available. During the brief outage the proxy may explicitly reject only B's subsequent selected WebSocket handshake, then remove the isolation. No production code or business payload is changed, no fabricated collaborative operation, no binary protocol decoder. An independently measured failed retry is recorded only if witnessed within a bounded wait. The test uses actual pointer-driven strokes, independent screenshot-visible ink and separately read-only SQLite durable records. When a disconnected application's overlay prevents a canvas hit, the missing visual observation is **unavailable**, not a claim that pixels were blank. The test does not silently replace an unsuccessful recovery with a reload: it checks live catch-up first and records its result, then separately verifies reload.

| Independent measure | First cut/reopen trial | Held outage through actual rejected retry |
| --- | --- | --- |
| Peer socket cut | B1, A connected throughout | B1, A connected throughout |
| B denied handshake retries during outage | 0 observed before releasing | 1 actual rejection |
| B post-cut frame delta while held | 0 | 0 |
| A actual new stroke, durable command count while B offline | 12 to 18 | 11 to 16 |
| B live reconnected and visible catch-up | yes, 280 dark pixels | yes, 280 dark pixels |
| DB count during reconnect (before any next stroke) | 18 to 18 | 16 to 16 |
| B actual new stroke after recovery, A visible | yes, DB18 to 23 | yes, DB16 to 21 |
| B reload after restored dual-client drawing | four visible, 4/4 clipped hashes match | four visible, 4/4 clipped hashes match |
| Native and independent Playwright metadata | A70/B67 frames, exact direction/format/bytes | A67/B64, exact direction/format/bytes and connection ordinal |

The second trial independently observed B's original socket, the failed handshake and the successfully reconnected socket. TraceGlint's admitted channel count was three for B: original channel 1 had 38 frames; the failed attempt (channel 2) had no observed frames; recovered channel 3 had 26 frames. A's single channel had 67 frames. We checked the actual retained per-channel queries (1 and 3 on B), the full exact per-frame metadata including independently observed connection ordinal, and zero transport loss/exclusions. Each global capture still has one unfinished worker-script HTTP request and remains **partial**; the narrowly proven selected transport source is complete under the [independent source-completeness boundary](source-completeness.md). The admitted-channel count is a witnessed creation count, not a count of successful WebSocket handshakes. The proxy's observed rejected handshake + successful upgrade, separate Playwright connection events, SQLite and visible canvas checks are essential independent business/recovery evidence. We do not infer binary application message causation, exactly-once protocol semantics for every operation, arbitrary conflict resolution, or production reliability from these frame counts. The first trial recorded proxy totals through the later readback; the second snapshots proxy counters at the capture boundary before reload.

Both observed two strokes in healthy precondition and then actually cut a peer with a third stroke while disconnected. The second independently verified one rejected reconnect attempt before release and successful recovery with a fourth stroke from B; durable sequence was unchanged while reconnecting. This is not a repeated healthy-only test. Two fresh SQLite databases in one verified isolated backend fixture prepared from committed Aevia Go source `62df470c...` (archive SHA prefix `85235a4c`, offline binary prefix `67325f28`), separate existing frontend artifact snapshot and ephemeral signed APG test catalog. Native SHA-256 `994AC362FC8B1E9F5BA3E3C0ACC542719DF487996CE4327349ED9189A3D5C4A9` (M26 implementation, no additional native runtime functionality required for these real per-channel diagnoses). Both local receipt checks independently confirm the original tracked Aevia checkout status was unchanged. Test-only database, gateway, browser and build scratch were removed; only small independent receipts/build provenance retained locally.
