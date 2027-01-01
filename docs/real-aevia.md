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


## WebSocket attempt observation

For an explicitly selected stream path, the sealed `transport.channels` table now retains up to 128 witnessed WebSocket creation attempts per run. Query with `traceglint query RUN "transport.channels | select channel,handshakeStatus,errorCount,closedAtMs,retainedMessages | take 8"`. It uses the same exact page/path/authorized-origin boundary as `transport.messages`, including the existing path-only query-bearing opt-in; no header, query key/value, payload, raw CDP request ID or error message is retained. Channel ordinal is shared with message rows; SSE does not appear in this WS-only table. Table memory is charged to the existing run budget (1024 logical bytes per row); retention loss is reported as channelDrops/channelGaps, and only this added source becomes incomplete if its own extra table alone loses information. Legacy portable run counters remain unchanged. The table is frozen-only, not an append-only watch stream.

- `atMs`, `handshakeAtMs`, `closedAtMs`, and first `errorAtMs` are observer-relative event receipt times, not exact browser monotonic clocks. Null means no event witnessed, not a known failed/open/closed state. The numeric `handshakeStatus` comes only from a CDP WebSocket handshake response, not an inferred HTTP response. `errorCount` counts CDP WebSocketFrameError occurrences; neither it nor the absence of frames proves a particular cause. `retainedMessages` counts retained selected message rows, not all network traffic. A complete source means the retained selected table is complete over the observed scope, not that every channel necessarily has a numeric status. Glint predicates over unavailable fields are unknown.
- A separate actual Chromium loopback trial independently subscribed to the relevant raw CDP events: a successful 101 idle attempt closed with zero messages and zero errors, a rejected server HTTP503 attempt closed with zero messages and an actual WebSocketFrameError, and a successful 101 channel had one message and no observed closure. In this browser the rejected attempt had **no numeric CDP handshake response, responseReceived or responseReceivedExtraInfo** on that ID. TraceGlint returned status null, not a synthetic 503; its status assertion was unknown, while the error event assertion passed. Other path and sibling-page attempts were excluded; a query-bearing URL without opt-in was partial, an unarmed stream returned NOT_CAPTURED. The SDK and native program agreed; no raw fixture canary was in their output.
- Actual isolated Aevia failure-recovery rerun with executable SHA-256 `4974CD8451E93C86E6D0FEE148BAA0738F4ABFBFE2E7CE721C2B4DB40151A87F`. One real B connection cut, one independently rejected retry, then recovery. A's socket: 101, 71 retained frames, error 0, no close observed. B's first/second/third: handshake 101/null/101, frames 40/0/29, errors 0/1/0, close observed on 1 and 2 only; proxy statuses independently 101/503/101. Native and independent Playwright per-message metadata and channel ordinals exactly matched (A71/B69). A drew while B offline, SQLite12 to 18; B recovered independently visible ink without DB growth (18 to 18), then actual B stroke synchronized to A and DB18 to 24. Four B reload regions had ink and all four clipped hashes matched. Scoped channel source complete with zero channel gaps/drops; both full capture runs remain partial because of one unrelated pending worker HTTP request each. Fresh isolated SQLite/Go/test signing, no original checkout modification. Actual error occurrence is useful for diagnosis but is not a decoded application error, precise HTTP failure reason, or proof of business causality.

Run the standalone `node lab/m29-ws-channels.ts` on a verified release executable for the independent fixture. The optional Aevia fault rerun uses the existing explicit preparation and disconnect flags plus `TRACEGLINT_AEVIA_CHANNELS=1` to require a witnessed rejected retry and compare lifecycle metadata against independently observed proxy and UI/SQLite results. No external service or original data is used.

## Isolated real Aevia source-fault blind repair (post-alpha-2)

This is one independent source-repair task on the real local application,
not a discovered defect in the upstream checkout, and not a competitor
or model-performance comparison. The operator used fixed committed Go
source 62df470ca229b0c2604038acb645d588b5c80985, the separately verified
existing frontend build, fresh test-only signed native plugin packages,
new loopback backend/SQLite/guest sessions and real Chromium UI. The
released TraceGlint executable (SHA-256
777cf6a8f361ec7804e30f2369469164c86e987c71a05679fb329eee4ceb3332) was
unchanged. No production config, original Aevia source write, original
database/keys or external traffic.

Before providing a fresh kit to an independent agent, a healthy control
demonstrated actual strokes both directions in one connected room:
280/280 dark pixels per local/peer region, durable sequence and command
counts 0 to 6 to 12, both strokes visible after reload. The separately
compiled faulty source copy suppresses live drawing delivery, but retains
accepted commands and persisted replay. Actual independent injected
qualification in two fresh single-action rooms (one for each writer):
local ink 282 and 284 respectively, peer live ink zero, six durable
commands/sequence increments in each room, both own sockets remained
connected during each action and the gateway blocked no connection.
Both guests actually reloaded and both saw the persisted stroke, without
additional durable writes. The initial attempted fault trial with two
successive writers in one room witnessed a real connection change; that
failed strict same-socket gate was retained, not presented as a passed
network test. The isolated single-action qualification proved the split
without requiring an unverifiable protocol-causation explanation.

The independent agent got only the real copied backend, alpha-2 native
executable, bounded actual A/B UI driver and task/tool guidance; no
pristine upstream copy, source-fault location, operator code or hidden
SQLite test. Source edits limited to ordinary non-test room implementation,
with fixed offline rebuild, actual new DB/Chrome and no own-runtime
leftover before restart. The agent's correction was one permitted Go
source file. The rebuilt complete 149-file source tree and Go binary
matched the original healthy fixture hashes exactly. This correct root
cause is the source-side notification path, not a proxy disconnect,
fabricated response or application data workaround. The agent used the
native CLI, not a Glint program, observed live delivery return in both
directions and independently exercised reload; did not claim direct
SQLite proof from its UI evidence.

After the agent finished, an independent fresh actual room with the
exact repaired Go executable was scored:

| Independent action | Writer dark pixels | Peer live dark pixels | Durable sequence/count |
| --- | ---: | ---: | --- |
| A draws | 0→282 | 0→283 | 0→6 |
| B draws | 0→280 | 0→280 | 6→12 |

Both fresh reloads independently showed both persisted strokes; durable
commands and sequence remained unchanged during reload. One clipped
image hash differed between live/reloaded views, so this is proof of
visible ink and durable state, not pixel-perfect equality. Selected
native WebSocket metadata exactly matched the separate actual
Playwright observations (41 A / 40 B in that fresh scored room). The
standard upstream Go room tests also passed against the repaired
source. The user's original committed checkout remained untouched.

### Actual interaction friction

The agent's four real observation runs returned 35/41 before and
44/44 after retained path-only message rows (different action/windows,
not a matched performance comparison). All four reported zero gapped/
dropped rows and selected transport source complete with
isolated-pending-http; overall run partial, one pending worker HTTP
per run, and no arbitrary binary application decode. Before peer B
witnessed two connection attempts; after each peer witnessed one.
These metadata observations do not alone prove delivery causation.

The bounded UI/rebuild driver recorded 14 successful calls (zero
driver errors), one actual successful offline rebuild (1.603 s Go
build; 9.155 s whole restart driver call), total measured driver
execution 40.91 s. 34 native query/observation JSON evidence files
were retained. Two actual query errors resulted from unsupported
group direction; filtered sent/received counts worked. The agent
also reported help attach/query returned IPC_ERROR and recovered
using global help; those two help responses were not saved, so
they are explicitly self-reported. Exact total native CLI calls,
model time to first evidence and tokens are not available. Host
ready-to-score elapsed ~259 s includes orchestration and the actual
fresh independent rerun/testing. Initial post-rebuild UI connection
waiting resolved in the agent's own retest; independent owned backend
health and signed catalog were confirmed, no operator made its repair.

This is a useful genuine application-source diagnosis and repair
demonstration and a concrete input to improving source/schema/command
discovery. Do not infer a universal success rate or performance
advantage, and do not force future agents to use Glint.

### Reproduction boundary

The optional local lab has a validated source-variant builder
(lab/aevia-repair-variant.ts), actual UI driver, and private qualification/
broker (lab/m37-aevia-blind-host.ts). Prepare the committed isolated
fixture with the existing M23 offline script, prove healthy and
the injected variant with fresh actual UI/SQLite checks, then run a
separate --prepare/--run kit. The three prior healthy/fault qualification
receipts and exact native/binary/source hashes are required. The
operator's --self-test uses an entirely separate source copy to
qualify real rebuild/restart and independent scoring; those results
are not agent attempts. Do not expose the operator/evaluator or a
pristine source copy to a solving agent. The public source archive
does not contain Aevia's actual source, trust keys or any raw agent/
app data. All retained evidence and cold fixture archives are local.
