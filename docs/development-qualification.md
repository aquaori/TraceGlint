# Consolidated unpublished development qualification

This document describes a **local Windows x64 development candidate**, not a
new GitHub artifact, npm publication, version bump or universal support claim.
The published alpha-2 tag and download are unchanged. Public source after
that release includes the earlier Linux live CI success; Windows/Linux/macOS
native CI previously passed, while macOS real live test timed out before
fixture readiness. These current candidate tests do not qualify Unix live
support or retroactively alter any previous release.

## Tested executable identity

- Exact Windows native SHA-256:
  `94d78e21652b897337b9f64bb824ab2ad35ca883761514ee9c6edbedba7a7a98`.
- 4,551,168 bytes (4.551 MB / 4.340 MiB); unsigned MSVC, locked Rust graph,
  remapped source paths and reproducible PE link. Engine source digest
  `d25efcf25ae0f895d13a508e3689aaacc6c4b0a3fe676b69cf9846c6b2099a1c`.
- First audited candidate commit `6735704f5fee77d045c8c7a8788040269b958226`.
  Its source ZIP 1,002,649 bytes SHA-256
  `ecada240831fb62d2ce8a73aaf2eb6a0dbf8d5911f685718357140b4e2231529`;
  its Windows ZIP 1,867,553 bytes SHA-256
  `50ba0ec2b16f95992c1f5f6e008f717366e995be140f382f4bb1694e8ac26901`.
  These identify the package used for the fresh environment and independent
  first-use trial, not a description of any later documentation-only repack.
  Use the accompanying SHA256SUMS.json for the exact archive and source
  commit of whichever local candidate is being used. Release tag must be null.

Actual clean path-with-spaces extraction, no Rust/Node on CLI PATH, version
and help, read-only doctor, real browser demo 409 rejected (zero stored)
then 204 retest (one persisted and visible after reload), independent real
204 save in separate borrowed isolated page, correctly detached without
closing that page. Offline educational timeline wall union 80µs and
RunTask self 45µs. The extracted source independently built using locked
offline dependencies, all 55+1 Rust tests passed; remapped release rebuilt
byte-for-byte identical. Staged source ZIP exactly matched all 265 tracked
files, with no omitted, unexpected or differing member; 65 dependency
license/notice sets. A bounded pattern audit checked 11 unreleased commits,
105 distinct file versions for common credential and private-path signatures,
no findings. This is not a comprehensive security/privacy review. Temporary
reconstruction was removed, and no publish or system installation occurred.

## Same executable integrated tests

15 serial validation entry points on this exact remapped binary completed:

- Agent discovery/presets (M38), 18 focused capability topics and canonical
  type registry (M47). Selected worker HTTP real requests/terminal/negative
  scopes (M53), independent pending HTTP and otherwise complete selected
  WS/Console logic (M24). Explicit CORS/CSP request metadata (M48).
- Actual named JSON storage/reload (M50), sealed Glint typed leaf boundary
  and stale/fixed/wrong-type postconditions (M51), real DOM visibility (M46),
  bounded unknown-constructor growth overview and refusal fixtures (M45).
- Actual already-owned Playwright capture plus focus and independent
  renderer window analysis (M41); same-page real owned heap capture and
  independent retained fixture counts (M32) 0→16→32→0 and observed deltas
  +16,+16,−32, no automatic leak verdict. Small streaming/import malformed
  and edge checks (M7). Earlier separate 100–500 MB dataset qualifications
  not rerun and not represented as this candidate's new measurements.
- Actual official MCP clients on protocols 2025-11-25 and 2026-07-28,
  native/Node contracts and default deny/negative bounds (M33). Native
  daemon baseline working set 5,865,472 and private bytes 962,560; sealed
  two native daemon+adapter sums 3,108,864 / 3,858,432 private bytes,
  corresponding Node adapter+daemon 111,517,696 / 112,594,944 private
  bytes. These exclude Chrome and external client; not a comparison of
  browser/page impact or arbitrary matched competitor workflows.
- Actual isolated CSP issue mode (M49) both enforced and report-only with
  independent browser/server oracle, observed empty, four scope refusals,
  complete TTL cleanup. Actual JS coverage mode (M52) Unicode 216 used /
  129 uncovered of 345 reported source-offset units; pinned DUEL TodoMVC
  9,291 / 5,539 of 14,830 units, native matches independent range oracle;
  real ambiguity, missing/child/reload refusals and TTL cleanup. Prior
  intermittent conservative startup refusals in both modes remain known;
  this full same-binary pass does not prove universal startup reliability.

The previous exact Worker/real Aevia integration and all other earlier
functional proofs remain scoped to their own identified binaries and
receipts. The candidate is not a guarantee of every feature under all apps
or concurrent debugger agents. See [current product scope](current-product-scope.md).

## Independent documentation/Skill-only first use

A separate agent without development context/source/evaluator received only
the first audited candidate ZIP/manifest, README, Skill, and one authorized
isolated test action. It verified package hash, ran actual doctor/demo and
successfully diagnosed a randomly generated service task. Independent
server oracle observed exactly one click and three POSTs (204,503,204);
its count=1 and returned erroneous status503 with exact path matched those
actual records. Independent Playwright Console listener saw two warnings;
the returned actual CLI Console query held two `warning` rows,
sourceComplete=true, zero gaps/drops/pending. Independent UI read exactly
`Check complete (3 service calls)`, matching the agent. It detached its own
observer and left the test page intact; fixture owner then closed it.

Friction mattered: first target-title/full-URL check failed because page
metadata is deliberately origin/context/ID only. The agent safely detached
before any action, found the unique authorized origin/ID, and clicked once.
`inspect errors` does not count warning; the agent discovered the documented
`logs | group level`. PowerShell UTF-8 viewing and manual Read-Host prompts
required ordinary shell adjustment. The next documentation revision
explicitly explains these details without broadening browser data access.
That revision is not a second independent blind run. This is a one-task
product-usability check, not general Agent success rate, elapsed-model-time
or token benchmark, and no competitor speed/quality advantage is implied.

## Offline Windows npm rehearsal (not published)

The same candidate executable was packed under a local development version,
using exact `traceglint.native-targets.v2` commit/platform/bytes/hash and
optional native dependency. Actual clean consumer in a path with spaces,
`npm install --offline --ignore-scripts`, local CLI invocation, actual
isolated browser save, real SDK typed consumer and owned-page lifecycle,
missing native package, unsupported platform metadata, and tampered copy
refusals passed. No registry publication, no postinstall network fetch or
new packages for other platforms. Native tar 1,832,285 bytes, wrapper 6,974
bytes and SDK 29,428 bytes for the first audited candidate. The native
engine and installed contracts remained unchanged by the documentation-only
revision; wrapper exit-code handling is also corrected to report verified
success after the expected tamper negative.

## Reproduce and choose scope

Follow the normal [development guide](build-and-test.md) and the standalone
candidate quickstart included in the local ZIP. On Windows from committed
source, `pwsh -File lab/release-build.ps1 -Offline` then
`pwsh -File lab/bundle-release.ps1 -DevelopmentCandidate` produce checked
local archives, matching build provenance and local manifest with no
release tag. `node lab/portable-smoke.ts output/release/<actual-id>`
exercises the fresh portable and independent reconstruction. The existing
npm private rehearsal script accepts the same actual candidate directory.
Tests require existing authorized offline lab dependencies and optional
pinned local upstream fixtures, not package downloads. No paid model or
production website is needed.

Next high-value capability: map captured safe exception positions back to
actual pinned TypeScript/compiled source-map segments, with exact loaded
script identity and unknown for missing or ambiguous evidence, without
arbitrary debugger control or raw source disclosure. Broader historical
worker/frame scope, debugger functions and macOS live require separate
real qualification. User-facing diagnosis and independent retesting are a
better priority than panel count or a speculative product completion percent.

## Later M55/M56 development candidate increment

The previous M54 package identity, independent README/Skill trial and
15-entry integrated gate above remain historical and do **not** include
this increment. Since then, two local feature checkpoints introduced
passive pinned exception-to-original mapped source anchors and an optional
explicit same-run HTTP metadata grant (`observeNetwork: true`, default
false). See [source diagnostics](m3-guide.md) and [agent entry](agent-entry.md).
The earlier exact M54 portable/source ZIPs and manifest remain preserved.
This source revision has no new publication or version/tag change, and no
new independent Agent blind trial. A later remapped local candidate uses
its own exact manifest hashes; do not treat the historical M54 SHA-256 as
the new executable's identity.

- M55 commit `8498390b85313af1a4a146c0a922a2a924822096`; actual native
  executable SHA-256 `e8ae42d86c0d41dd9cf69d137f97fbf29dacaef65a4e50a9ead83515d81b3542`,
  4,531,712 bytes. Stock TypeScript 5.9.3/Preact 11.3.0 actual exception
  mapped generated 3:15 to the independent Node SourceMap original
  `../src/engine.ts` 3:11, exact segment anchor. Deep stack stayed partial,
  unrelated same-origin peer and other script excluded, no label grant
  null, confirmed empty 0, wrong hash/map/borrowed/label/reload/TTL/same-URL
  distinct script refusal. Earlier independent CDP qualification proved
  actual script identity across metadata sessions without a pause. Final
  old M3 actual four diagnostics, M5 genuine compiler reverse probe, M47,
  ordinary launch M39 and SDK/MCP M43 all passed.
- M56 commit `1606ede05e6718e6e85f8c8447bfdde11b9e759c`; actual native
  executable SHA-256 `3a683ffcd15fb52abd031e92901aab0856f247a563e80e3f0ec9644df930f8eb`,
  4,545,024 bytes. A single explicit lease observation on real compiled
  TS/Preact witnessed actual POST 409 and four independently verified
  mapped source anchors; independent local persisted file unchanged `old`
  and UI rejected. Whole stack partial, independently complete same-run
  HTTP and Console metadata. Controlled retest of the same action with
  valid input actual 204, no exception, file became `approved` and the
  actual reloaded page showed it. HTTP-disabled default made a real
  submission yet network unobserved/null. An actual unfinished response
  plus another rejected POST/exception kept all complete HTTP counts null,
  retained only the observed 409 lower-bound preview; the older M24 source
  fallback could not turn this scope green. Business verdict remains
  `unknown`; timing does not prove causality. Final same-executable M55,
  M24, M38, M47, actual official-client native MCP M33 and ordinary SDK/MCP
  M43 passed, alongside 56+1 Rust tests, strict Clippy, fmt and TS.
- Final same M56 executable ordinary daemon working set 5,902,336 and
  private bytes 970,752. Native daemon+MCP sealed private 3,104,768 /
  3,846,144 bytes compared with Node 111,407,104 / 113,422,336 in those
  matched local protocol windows. Excludes Chrome and external client;
  not a general competitor or real-page performance result.

For later candidate qualification, the new remapped executable must be
checked using the same actual combined and default source-stack fixtures,
old source completeness and normal authorized entrances, fresh portable
first use and byte-identical source reconstruction. The local manifest is
the source of truth for new commit/archive/executable identities; its
`releaseTag` remains null. No new huge-data stress test, paid/model-token
benchmark, cross-platform live certification or independent CLI first-use
agent trial is implied. No published release unless explicitly approved.


## M61 and M62: independent large-trace use and ordinary attachment lifetime

- M61 independent fresh agent completed all six adapted synthetic 500 MB
  timeline questions with one voluntarily selected trace-workbench. See
  [the independent pilot](agent-trace-multiround.md) for exact candidate,
  oracle, memory and timing limits. It did not requalify browser capture.
- Subsequent M62 corrects the ordinary attached runtime's retention after
  a terminal CDP fence and sealing, not the foreground owned-launch TTL.
  Healthy idle remains 900s; terminal frozen evidence default 120s,
  operator-selectable 5–600s before attach; authenticated activity renews.
  An already-admitted IPC frame may finish within its existing 1s
  framing deadline; new peers are not admitted after idle expiry.
  No automatic reconnect or borrowed browser shutdown.
- Real sandboxed Chromium test with abnormal attaching child exit 41,
  sealed 204, actual browser closure, five authorized frozen reads across
  the 5s accelerated idle deadline, and a valid partially admitted frame
  completed just after the nominal boundary. Unauthenticated frames could
  not renew; both old daemon processes exited without an external kill
  and the old session refused IPC. A separate active run on graceful
  target closure was partial, target_closed, cleanup false. A TCP relay
  owned solely by the test then dropped one actual CDP connection while
  leaving Chromium alive; partial disconnected/cleanup false, explicit
  fresh attach succeeded, old session stayed fenced and self-expired.
  Independent connected daemon survived with actual 204 and four total
  server actions; usual detach left its browser open. Default/config
  validation and malformed refusal tested without expanding permissions.
- Exact raw Windows executable 4,801,536 bytes SHA-256
  d0310898ffb45e462915bd454cc41b782daa02da36aca4a390b8fb8e37066ee7.
  Same binary passed actual M1 stability, M21 scoped SDK lifecycle,
  M22 MCP investigation, M43 owned launch (SDK/MCP/TTL), M47 discovery,
  M6 SDK and M33 actual official MCP client on both protocols; Rust
  56+5, strict Clippy, fmt and TS passed. Ordinary attached runtime
  observed WS 5,885,952B, private 962,560B (one M33 sample);
  sealed daemon+native adapter private 3,158,016 / 3,874,816B vs the
  optional Node adapter pair 111,050,752 / 113,164,288B in those same
  bounded protocol workloads. Browser/client memory excluded, not a
  matched page-impact/competitor benchmark.
- The earlier M60 candidate's two abnormal Windows Node pipeline
  exits (0xC0000409) remain unattributed. Direct isolated repeats passed
  and one old daemon left by that test was confirmed and removed. M62
  fixes the new disconnected idle policy; it does not claim to fix the
  originating external process crash or prove indefinite runtime
  reliability. Independent M61 used the older M60 candidate, not M62.


## M63 native offline timeline MCP

The existing native workbench is now shared with a distinct host-pinned
offline MCP mode, no browser/daemon/session. One 48,050,754B standard
synthetic trace, 500,070 records, SHA-256
60b3c2c0d4b4f2cf24e91d10514c6515d477e38a72e7e05829cb983dd7b7183b.
Actual parser bytes hashed from one bounded read of one opened file,
exact byte count and before/after file metadata, no output before
identity verified. Catalog and window, no arbitrary file paths. On both
official protocols actual four windows matched independent match-count,
clipped union, largest RunTask and costs exactly (163/34,676/502us;
93/19,839/502us; 47/18,901/unavailable; 0/unknown/unknown partial).
30 threads/40 opt-in markers bounded to paged 24/32 with truncation.
Actual replacement of the path with different equal-length bytes after
admission left original index answers unchanged; new process with former
SHA refused. Invalid hash/length, relative and traversal paths,
manifest unknown fields and budgets, wrong executable, malformed exact
artifact, ungranted path argument, invalid offsets/window and exhausted
query budget denied. Raw EOF exit0; both actual official-client PIDs
exited. Legacy protocol private9,900,032B ready to1,531,904 after fourth
query exhausted; modern9,895,936B ready and retained while one query
remained, then EOF exited. Connect incl client setup 0.480/0.491s in two
trials, not model-time/cross-tool performance; earlier small14,380,754B
same independently verified test separate. Temp fixtures removed.
Same raw final Windows exe B5410ABA2ABA771979CF73C9D5B576A2C502EC389AF0E64CEEC339B38D21AFEB
5,011,456B (slightly above soft 5MB, below 10MB ceiling); actual old
M25 CLI/SDK workbench, M47 discovery, M7 malformed/offline import edges,
M33 official live MCP original modes and M62 disconnected idle passed.
Rust56+5 / strict Clippy / fmt / TS. Same executable ordinary attached
WS5,906,432/private966,656B; native paired sealed private3,129,344 /
3,801,088B vs optional Node112,918,528 /112,869,376B on matched local
protocol runs, excluding browser/client. No live overhead, broad MCP
source permissions, general profiler/heap API, or superiority claim.


## M64 one ordinary developer workflow across existing entry paths

No engine or authority expansion. The development-source developer guide
and copyable local app use a real stale optimistic revision: a separate editor
POST succeeds, selected old page POST409, independently persisted version2
unchanged and actual reload shows other editor's note; new explicit owner
page retries POST204 and independent version3 and reload contain the desired
note. One observed Network request per action; separate earlier POST not
included. Actual CLI/ordinary SDK/official MCP/optional Glint plan all passed
same business oracle and actual cleanup. Exact raw M63 executable unchanged,
B5410ABA...; real script modes 4/4/6/3 top-level operations until sealed
result (MCP includes connect/list, not native packet count), about
1.83/1.19, 1.22/1.31, 1.31/1.26, 1.22/1.20s first/retest respectively in
one local sequential deterministic run. Actual ordinary SDK/MCP error count
1 then0, exact HTTP driver status independently 409 then204; CLI/Glint
also return native observed status. No model-token or comparative claim.
The one-use native/SDK/MCP scope, new isolated profile per round, short
Network-only capture, actual file/reload and cleanup preserved. New example
and guide, no product/API change and not a new independent Agent test.
Exact default example also passed with previous packaged M62 executable
1f5f3ad3..., both real outcomes/reload and owner cleanup.


## M65 independent developer-guide usability holdout

One fresh Agent, real synthetic catalog filtering UI, actual local response
race. M65 separate hidden independent oracle verified initial selected beta
but displayed alpha/24, expected beta/40, both finished HTTP200 with old
alpha later. Only app/filter.js changed; actual retest beta/34 and three
different hidden timing/group/count scenarios all passed. Reported
generation guard, exact agent repair source not retained after evaluating
it; future harness stores that source hash/file. Actual submitted before
and after network/coverage JSON hashes matched transparent wrapper
outputs independently; 15 native calls, one capabilities network, zero
nonzero/errors/partial, two attach/bind pairs, 4 successful driver calls,
14,951B output, wrapper elapsed727.5ms, actual first before/after Network
query evidence 55.636/75.639s from host ready including agent work.
No actual model token usage/uninstrumented calls count. Different task from
M59; one case comparison not causal or general performance claim. Both
kit runtimes independently verified gone, original disposable app closed
and kit/admin removed, 12 compact raw evidence/answer files retained.
Later separate actual reference qualification reused one ordinary verified
attachment and binding through a sealed run, same target reload and another
capture with actual correct UI and both HTTP200. This supports short guide
clarification, not a claim the independent agent used it. No engine change.
See [independent filter pilot](agent-filter-pilot.md).


## M66 one matched independent large-file workflow

Independent fresh agents sequentially used the same 500,209,419B
standard synthetic trace, questions, oracle and time/model configuration,
generic first then TraceGlint. Generic chose streaming Python + SQLite
cache (not repeated raw reads) and both achieved 6/6 exact. Actual generic
53.279s index vs native4.606s ready, six query invocations 0.182–0.984s incl
Python process start/exit vs native0.139–0.456ms sequential line exchanges;
3,590B generated script/243,232,768B durable cache vs native no script or
disk cache. Actual sampled tree private peak769,015,808 vs88,793,088B and
individual OS WS peak775,704,576 vs93,499,392B. Actual host-ready first
146.069 vs78.088s and all187.208 vs168.847s; native after-first90.759s vs
generic41.139s, and stdout bytes7303 vs6276 (native higher). No tokens,
causal claim, official MCP comparison or general product advantage.
Native exited with actual independently metered code2 after a Windows
PTY Ctrl-Z literal invalid JSON at teardown (agent reported code1 and
INVALID_INPUT; full error JSON not retained). All six native answers
passed before teardown; not a successful close. Generic reported
initial sandbox/tunnel administrative retries, no analysis failures.
Both arms measured processes exited. Shared 500 MB raw and 243 MB
reconstructible SQLite cache cleaned, exact script/answers/summary/
compact score retained. See [the paired workflow](agent-trace-paired.md).
This new evidence motivates a separately qualified explicit native
workbench close frame, not retroactive reinterpretation of the old result.


## M67 explicit interactive workbench closure

Narrow correction to actual M66 Windows PTY Ctrl-Z failure. Exactly
`{"op":"close"}` closes the same foreground workbench with
reason=requested; cumulative partial status and exit5 are retained.
No additional authority/arguments; EOF, 64-query limit and existing SDK
automatic close unchanged. Actual release raw Windows binary SHA
4678322F1196FA2D7FD0132D55AE014FF7C47E795E17B45C52E8A126FB649203,
4,936,192 bytes (under soft 5MB, no separate compression optimization).
Actual 13 noninteractive exit/frame tests including zero queries,
normal/partial explicit close, old EOF/partial EOF, old limit, ignoring
trailing queries after close, denial of extra path/browser/query fields,
unknown/duplicate close, no forbidden file creation and original source
unchanged. Actual Windows direct PTY observed valid 80us window then
requested/ok/exit0. Actual Windows PTY Node stdin proxy, same mode of
interaction as prior measured bug, empty partial (null union and largest
task), requested/partial, actual native child exit5 and propagated outer
exit5. A previous shell trial mapped nonzero to generic outer status1;
the repeated explicit child receipt distinguished them. Actual same
binary old M25 CLI/SDK session (EOF, typed windows) and M47 capability
regression passed, Rust56+5/strict Clippy/fmt/TS. No retroactive change to
M66 original teardown failure or paired performance claim; no build or
publication beyond local validation.

## M68 independent paired cross-origin report repair

Actual randomized one-pair official DevTools MCP 1.17.0 and native
TraceGlint CLI on identical synthetic application/input/driver and exact
authorized page, API origin and named numeric storage. Both diagnosed
the extra forbidden request header and produced byte-identical minimal
client repair. Independent selected GET originally blocked despite a
204 preflight and a real peer GET200; repaired GET200, UI/cache changed
12->68 and reload persisted. Two unseen normal/503 cases and independent
third-origin preflight403/no GET passed for both. The original scorer's
native after-Console false flag was an empty-source scoring defect; the
actual digested complete Console query had matched0, rows[] and all
coverage clear, independent warning count0. Preserve original raw flag;
correct future matcher, do not rerun or replace trial results. Official/
native observer wrapper15/12, nonzero0/1 (correct native partial exit5),
script wrapper0/0, output14113/11705B (official excluding schema6026B),
wrapper wall904.65/427.40ms, host ready-to-actual post-click query
63.362/168.096s and final result93.643/190.416s. Native later/slower
despite fewer calls; sandbox delay reported but not separately measured.
Actual raw output, independent truth, repairs and original meters retained,
both hosts/observers cleaned. No model tokens/fully metered agent time,
memory comparison, production bug or broad competing-tool advantage.
See [the paired live investigation](agent-report-paired.md).


## Post-Alpha-3 explicit diagnostic context (M70)

Actual new isolated Chromium two-origin report app with synthetic
Authorization and header value canaries; one exact page, API route and
explicit 30s maximum diagnostic grant. Native CORS terminal identified
x-report-legacy without it being named in the operator grant. Actual
GET failed/null and OPTIONS204, selected x-report-client present and
approved dashboard value, preflight request/response membership true;
only approved Console fragment, wrong-source noise/neighbor excluded.
Independent API saw only peer GET200 and main UI/cache remained12.
With separately approved new header on controlled retest, actual
x-report-legacy presence/public value enabled and request-list true/
response-list false. Valid repaired request GET200, UI/cache68 and actual
reload; actual service503 kept old cache. Independent credential/opaque
failed names withheld, mismatched value and secret-bearing Console fragment
withheld, query/other source/neighbor target excluded; 8 invalid grants,
live query, no grant and same-origin reload refusals. Actual CLI inline
Glint, SDK IPC and official native MCP 2025-11-25/2026-07-28 equivalent
structured evidence with separate source grants and normal metadata denied.
First actual browser observation passed but ordinary SDK discovery rejected
new advanced source accidentally present in default catalog; corrected by
using the central advanced-source predicate, no permission weakening.
Actual final real receipt output/m70-error-context-1798870937944.json
(pre-help refinement binary SHA 867ca4f67ff1f0acc73dc37e8a0ca57e21297b9ff2ca25cd3820572f689bc837
is not the historical Alpha-3 package; see local exact receipt for hash).
This is a deterministic
real selected-page qualification, not a new independent Agent comparator.
No arbitrary raw header or Console access, no general-purpose secret detector,
no certainty about CORS/CDP wire content beyond the exact witnessed phase.


Final post-help refinement actual executable SHA-256
21d11fe97aebc7b412cdb1e5c6b3a16fc1666ccbf74cd366a5d73f783a95cef2,
5,041,664 bytes (5.042 MB, slightly above the soft 5 MB target; below
10 MB). Final repeated real receipt output/m70-error-context-1798871119095.json,
M47 legacy metadata8,089B/source registry4,506B and focused network2,908B,
M56 old scoped source+HTTP and M33 legacy/default/new official MCP
passed on same binary. Full Rust58+5 passed including explicit out-of-order
preflight reduction/foreign parent and bounded admitted names, strict Clippy
and TypeScript passed. Same new source requires an explicit capture grant
and separately explicit SDK/MCP scoped host source grant; generic catalog
excludes every advanced source by the shared predicate. Query fields
always represent actual witnessed events; absence is not claimed on a
partial or unobserved source. Local-only work, not Alpha-3 release asset.

## Post-Alpha-3 compact known-window group (M71)

Actual same-file 48,050,754 B / 500,070 record standard synthetic Trace,
exact same immutable native timeline index and four fixed known windows.
Actual official MCP both protocol versions used individual window calls
then one group against retained original bytes after source path
replacement. All four window bodies/costs, status, sequence and candidate
counts matched independent oracle and each individual result. Observed
response-object bytes 6,590 -> 4,194 (36.4% lower) and 6,998 -> 4,294
(38.6% lower), four observed tool invocations -> one. Native CLI actual
complete stdout including its same ready/close 14,450 -> 6,201 bytes
(57.1% lower), input219 -> 246 bytes, 4 window frames -> 1. The new
result removes repeated catalog/base facts, not observed interval values.
Actual SDK queryMany equivalence, invalid/over-budget no execution, valid
post-group single query and partial EOF verified. Real CLI22 cases
include old window/close/EOF, mixed partial batch, 64 quota closes on
window count, over-limit and malformed whole group/forbidden path
refusals. Old ordinary SDK/CLI regression passed. This is a deterministic
known-window tool-protocol improvement, not another independent agent
test, model-token measure or proof that progressive questions on a 500MB
trace can be batched. The source remains immutable and each window
consumes the existing grant; no new path, live session, authority or
algorithm performance claim. Actual local receipts
m63-native-timeline-1798871414904.json, m67-workbench-close-1798871404671.json,
m25-timeline-workbench-1798871415783.json; raw native SHA
f881fb5616ab889e924155efe2eb620b747c8c196180d34cf8883782c9be8ab8
5,071,872 bytes (5.072 MB). Historical Alpha-3 package unchanged.

## Independent unfamiliar dispatch investigation and follow-up friction

Actual first pilot, exact native SHA f26f4aaee4402853f6654b3bc2940b75e8de37bdf3b35458ed61b0d8980245a0 (5,097,984 bytes). A different randomized synthetic dispatch board and two independent loopback endpoints in real Chromium, one hidden conflicting revision condition, an unrelated real peer. The Agent was fresh with only the public task/contract, allowed application copy, actual observer and driver. It was not required to use Glint. Private independent evaluator verified public before and after/reload, all four hidden cases (coherent 200+200, 200+503, mismatched-revision 200+200, 503+200), strict source edit app/board.js only, and a third-origin preflight 403 with zero intended GETs. Before the main summary GET returned 200 while the availability GET was CORS-blocked after preflight 204. The UI and named storage showed a real inconsistent mixed snapshot 7/86/2 but labeled Updated; initial 6/14/2. After real two-endpoint success, coherent 7/86/30 persisted after reload; all three unsuccessful/contradictory hidden response pairs preserved whole old state. The Agent diagnosed both defects and repaired atomic update. Its independent response records match actual driver UI and named cache; it did NOT use the native typed storage projection (the authorized driver gave the named cache directly).

The first attempt did NOT exercise advanced diagnostics or natural Glint adoption: both actual start 60 --error-context grant.json attempts were refused PERMISSION_DENIED, despite operator-provided correct exact scope. The second used an absolute file path; both used TTL 60 (confirmed from actual Agent commands); status showed connected and no active runs. This is the intended 1..30-second narrow-permission rejection but the returned generic loopback-page suggestion was misleading. Agent saw actual CORS-classified metadata and a Console warning location, then read the allowed app source for the header and warning phrase, explicitly acknowledging these were not observed advanced values. It used ordinary metadata start 60 --include-origin, subsequent actual queries and independently observed app state. The optional inspect/Glint follow-up was not invoked. No natural Glint adoption, comparative superiority or advanced header evidence claim follows from this pilot.

Actual wrapper 12 native invocations including --help once (7,586 B), two refusal errors, no Glint or partial; 18,044 stdout bytes, 576.819 ms aggregate wrapper time. First metered verified network query 75.735 s after ready and about 246 ms after completed real driver action; diagnosis file modification 101.874 s after ready, reset at 117.707 s, after action at 141.590 s, actual reload at 142.215 s. Host ready-to-score 182.553 s includes Agent/approval/scheduling and is not model time. Shell/source editing unmetered, token counts unavailable. Raw receipt m72-dispatch-1798871897274-9f4b3048.json; qualification m72-dispatch-1798871884872-33153dc2.json. Original scorer's helpCalls field was 0 because it checked help rather than --help; the actual native log has one --help call, explicitly corrected here. Actual raw files parsed and retained; actual driver cache matches separate state but native projection proof correctly false. All test-owned processes gone and duplicate executable/kit/admin removed.

Follow-up product change: the exact same permission code and limits are preserved, with distinct denial advice for TTL, full operator attachment and bound target/page mismatch. Actual real lab/m70-error-context.ts ran the exact 60-second denied start, checked zero armed runs, retried 30 seconds without changing the grant, observed real failed-header metadata. All prior header/Console privacy and CLI/SDK/both official MCP protocol checks also passed; actual receipt m70-error-context-1798872199711.json, same build e67f82e2f02419ff8fcc7a4ae8d09027037933c06e92fc687277f6f76649c3bf, 5,097,984 bytes. Documentation explicitly differentiates 1..30s from ordinary metadata capture; optional context-aware guidance remains read-only. No Alpha-4 asset/publish assumed.

### Independent short diagnostic-facts follow-up after the TTL correction

An entirely new synthetic real Chromium checkout page (no app source or hidden answer in the kit) used an unknown randomized disallowed header and one of three operator-approved Console fragments. The Agent's first special capture used 30s, armed successfully, performed precisely one driver action and sealed; no grant failures. Actual private oracle saw preflight204 with x-quote-legacy, no intended checkout GET at the service, one browser GET failure, one approved quote-calculation-failed warning; a separate peer's own valid GET200 was not mixed. All five submitted answers matched: actual header, actual fragment, failed intended request, preflight204, visible Quote unavailable. All three actual retained evidence classes matched recorded raw-result digests. This validates use of the new explicit diagnostic capability by an independent Agent on one new fixture, not broad error coverage or automatic secret redaction.

The Agent naturally used inspect errors and three ordinary native queries, not Glint. That existing preset did not yet offer the optional follow-up; no suggestion or spontaneous Glint was observed. The metadata summary was partial on the unknown HTTP status despite complete raw capture; it did not turn failure into complete HTTP absence. The Agent used detailed sealed evidence instead. Actual nine metered native calls, three help/discovery (including --help 7,602B), zero errors, one correct partial exit5. Output20,302B, aggregate wrapper430.627ms. Actual first header+Console facts at 86.567s after host ready; action finished at60.519s, stop61.878s. Ready-to-score122.669s includes external scheduling and the brief Windows reconnection, not model/tool inference time. All attachment/kit/admin processes cleaned normally, no native remainder. Actual output/m73-error-discovery-1798872288505-2931eca0.json, qualification m73-error-discovery-1798872258253-2a162751.json, binary e67f82e2f02419ff8fcc7a4ae8d09027037933c06e92fc687277f6f76649c3bf. This is not a comparison against the earlier dispatch task, which required code repair and hidden state tests; no model token count or proof of fewer reasoning rounds. No new independent rerun is implied if a later local build adds the same optional suggestion to the general preset.

Final follow-up for the actually chosen general inspect errors preset: the same existing bounded optional suggestion is now returned by either error inspection when actual complementary evidence warrants it. The suggested output labels are failedHeader, consoleFragment and transportFailures (the phrase can be a warning or error). Actual CORS rejection with unknown status still made the general HTTP summary partial and counted one transport failure; the new suggestion was identical to the existing failed-requests suggestion and its exact read-only command independently returned the same actual facts. No hint on single-source capture for either preset. All explicit-authorization and scoped CLI/SDK/MCP real regressions passed on raw SHA 28cbc02166806f841dd4c7ff4c9e41a8902c8049d08def6c2c87ae53fc682327, receipt m70-error-context-1798872524286.json; fresh deterministic qualification m73-error-discovery-1798872524845-db86134f.json. No third independent Agent trial; natural Glint adoption is not yet proven. The product offers useful existing operations, not a forced DSL.

## Post-Alpha-3 Agent query evaluation and focused usability follow-up

This is a local, unpublished development checkpoint, based on Alpha-3,
not a new release or an additional supported platform. All comparisons
below were run **before** the targeted usability follow-up, on the
frozen Windows x64 executable SHA-256
`85d9d4d767b0db53a797ae2ab731156afc363338e412ba685fcbcdac80469224`.
The rebuilt follow-up executable SHA-256 is
`385af444b2be3623117e8f1b5e20397e6fea4f10390ca9556e8e3819bb9810ef`,
5,098,496 bytes (5.098 MB, 4.862 MiB), +512 bytes. The native build
recipe and source digest are in the matching local manifest; this source
has no new dependency, capture authority, query budget or trace protocol.

### Independent Agent choice and complete-query results

These are small matched, fresh-context trials on one Windows computer,
not model benchmarks, population estimates or a comprehensive DevTools
comparison. The Agent could choose any permitted ordinary analysis and
was never required to use Glint or the native workbench. Time is host
ready to actual verified answer submission; it includes external scheduling,
tool attachment/approvals, model and shell work. Model token counts and
separate inference time were unavailable. Actual output bytes are not
token counts. Private raw receipts and reproducible local experiment
scripts are retained separately, not included in the source package.

- An actual pinned upstream TodoMVC Chrome trace (4,042,936 bytes, 17,353
  records, synthetic UI items) gave the same five known windows to three
  Agents with generic/current/Alpha-3 tool availability. All chose Node,
  all 15 numerical answers agreed with an independent oracle. The
  strict whole-file status differed on four nonempty windows per arm
  because selected-window vs whole-file completeness was ambiguous in the
  question; retain this limitation rather than claim 15/15 strict status.
  The interrupted original current attempt produced no analysis before
  disconnection and the exact same bytes were reused in its fresh retry.
- A standard synthetic 100,025,823-byte Chrome Trace Event JSON
  (1,001,069 records; SHA-256
  `a5ef11068dc77e356b3ca5389a5cfb74374ee55b1fd9d10932154b200a663d6e`)
  supplied six progressively disclosed windows. With the original entry
  the current-available and generic Agents chose Node; the latter had one
  absent-RunTask null/zero semantic mismatch, 5/6 strict vs 6/6. A fresh
  exact-same-task trial with a neutral concrete workbench entry chose the
  native index without an extra analysis script/cache, 6/6. Its first
  evidence was earlier (72.111s vs 100.339s/103.059s), but total submission
  was slower (169.495s vs 147.534s/155.947s). It manually transcribed
  structured replies; no claim of a total adaptive-query speedup.
- On that exact 100 MB input, the earlier Agent-authored streaming
  Python/SQLite approach (only the input path changed, one index and six
  queries) and native workbench were tested directly in two reversed
  warm-cache serial orders, with 6/6 strict results in every case. Total
  tool-control wall times were native 1.108/1.325s versus Python
  9.694/9.756s (about 8x in this control), sampled private commit
  16.1/18.5MB versus 123.8/148.4MB, and derived disk 0 versus 50.8MB.
  Native stdout was larger (7,391 versus 2,321 bytes). This is a
  tool-control result, not model or complete Agent performance.
- On the same immutable synthetic trace, two fresh matched trials
  with **new, fully known six-window sets** gave 6/6 to every Agent. The
  actual current Agent chose one native index/one batch and submitted
  machine-extracted structured replies; each generic Agent wrote a
  different one-read/one-scan Node program (2,590/2,627 bytes). No forced
  repeated scan or manual transcription. Native submission was
  54.572/59.104s versus generic 87.730/89.730s (37.8%/34.1% shorter in
  these two trials); sampled private commit 15.831/16.896MB versus
  415.228/354.333MB. Native process time itself was 1.044/1.089s
  versus Node 0.946/0.784s, so this is not an engine speed win over Node.
  Native stdout was 3,975/3,972 bytes versus 1,097/1,094 bytes. In the
  original three-arm comparison the Alpha-3 Agent chose one native
  index and piped six scalar replies, also 6/6, 86.287s to submission,
  1.074s native process, 7,285 stdout bytes. Both native approaches
  reused one source read and returned a legitimate partial exit 5 for
  the outside window. The new native batch used one result frame
  rather than six in the existing single process. Actual first driver
  receipt to submission was current 8.750/13.164s versus Node
  38.222/42.559s; current first driver receipts already occurred
  45.822/45.940s after host ready. These observed intervals do not
  reveal how much of the earlier delay was connection, approval,
  document reading or model inference.
- Direct same-window control repeated old scalar/current scalar,
  current one-element batch and all-known batch in two reversed warm
  serial orders; all 8 runs 6/6. Total stdout 7,285/7,285/5,550/3,975
  bytes, and window reply bytes 6,067/6,067/4,332/2,757. All process
  times 0.890-0.950s, without a meaningful speed difference. The
  existing one-element batch is a compact option for one already
  disclosed adaptive query. Empty, invalid interval, extra field,
  seven-window batch all refused with zero results; 64 singleton
  batches closed at quota, and a two-window batch after 63 was
  atomically refused. No added protocol or inference of future queries.

### Glint discovery, correctness and observed friction

Eight fresh matched Skill trials compared the original 7,990-byte Skill
with a 9,652-byte explanatory variant. Both correctly used ordinary
single-source pipelines for the simple negative control. Both used
multi-binding Glint for a real two-run browser save/retest investigation;
the original variant made two incorrect storage-column guesses before
correcting them. The enhanced variant attempted Glint on the intermediate
cross-source question, but doubled shell quotes led to a compiler error
and it correctly fell back to ordinary queries. The original Skill
already had a joint query example; this was a change in placement,
choice guidance and examples, not a comparison with a deliberately
example-free baseline.

The initially narrow meter omitted the ordinary read-only storage-diff
route. That limitation is preserved in the result. A fresh new-seed
state pair qualified the exact granted integer compare through the meter,
rejected a mismatched pair before native execution, and allowed both
ordinary and composed analysis. Both independent Agents voluntarily
used Glint (original mixed two programs and two ordinary compares;
enhanced combined both views and selected Network/Console in two
programs), with no query errors. All eight Agent trials agreed with the
independent server/UI and captured-source answers (76/76 fields).
There is no evidence that agents inherently refuse Glint, nor that
every extra example reduces output or execution time.

A separate prompt-only fresh pair on three actual synthetic browser
candidate checks kept the original Skill and all public static kit files
except one document-reading instruction byte-identical. Both Agents
read the Skill even when it was optional and voluntarily chose Glint.
Their independently verified answer contents were 16/16 each but both
omitted the specified outer answer wrapper, so the strict submission
format was not passed. Preserve both scores rather than conflate writing
layout with diagnostic correctness. One Agent repeated invalid bare
group-binding returns, then used the correct warning vocabulary and
structured results. The experiment does not establish a causal benefit
from simply requiring the same Skill be read.

### Targeted follow-up on the rebuilt executable

The actual malformed inline text from these trials had doubled quotes
around warning. Offline check now identifies the unexpected token as
GLINT_SYNTAX at column 241 rather than incorrectly reporting
PROGRAM_BUDGET at the source column; correcting only the quote pair
passes. A genuinely missing bounded terminal still returns
PROGRAM_BUDGET, and an invalid bare binding return now suggests
rows(binding,8,bucket,count) without accepting that syntax or more rows.
A five-binding program remains refused. All original authorization and
partial semantics are unchanged. The actual supported grouping is
statusClass (2xx/4xx/5xx), not arbitrary numeric status; a preflight
refusal caught an incorrect illustration before an independent task
opened, and the documentation was corrected without widening the engine.

The current Skill is 8,885 bytes. It explains the choice of a simple
pipeline versus a combined program through the same CLI, direct
structured replies, exact warning enum, grouped returns, ordinary
select/take versus Glint first, integer versus projected JSON number
fields, and the existing literal .glint check/run route when shell
quoting is uncertain. The workbench documentation exposes existing
single-element/known-group compact replies; it adds no new protocol.

One new independent Agent used the actual updated docs and exact rebuilt
executable on a fresh three-candidate grouped browser investigation.
Each actual UI showed Finished; only one candidate satisfied the stated
HTTP/Console acceptance criteria. The Agent voluntarily read the Skill,
ran three four-binding Glint programs and three ordinary coverage
queries, and returned complete untruncated statusClass groups and
correct warning counts, selecting the independently correct candidate.
All 16 answer fields including required layout were correct, six
query/coverage raw JSON digests matched, and zero metered native errors
or partial responses occurred. One capabilities call and an initial
unmetered help call plus restricted-loopback retry were recorded. This
shows a successful fresh actual-use path after the correction, not a
universal adoption or performance increase. Actual seven metered child
calls took 240ms in total; answer file at 78.966s from host ready, with
document/model/approval timings unknown.

On the exact new binary, strict TypeScript, rustfmt, locked offline
Clippy, 59 library + 5 CLI Rust tests, debug and remapped optimized
build passed. Real core probe and T01-T08, actual Glint watch/project
and frozen/unknown/redacted programs, integer storage boundary and
pinned TodoMVC JSON projection, explicit JSON leaf same-origin
reload/SDK parity/negative scope controls, actual native MCP timeline
two protocol revisions plus CLI/SDK batch, 22 workbench close cases,
fresh no-Rust/Node doctor/offline/demo and abrupt cleanup also passed.
These existing real isolated regression entry points ran against the
exact new executable. Matched resident screen idle daemon working set
5.935/5.939 MB, private commit 0.963 MB; loaded working set
7.258/7.254 MB, private commit 2.109/2.105 MB. Resource observations
exclude a broad browser overhead or DevTools claim. No new hosted CI,
npm publication or Unix live qualification occurred. Final portable
package and independent reconstruction are separately identified by
their matching local manifest and test receipt; older published
artifacts are unchanged.

## Subsequent Agent diagnosis evaluation and local candidate

The later pre-Alpha-4 development source has a short structured native MCP
metadata query that compiles to the same sealed Glint typed program, bounded
AND shorthand, precise hints and actual-grant scalar field discovery. It
does not add authority to an existing report/SDK/ordinary investigation
grant. In the real Chrome recording workflow the timeline-only parser
ignores source-rundown strings within its existing 512 KiB record bound;
the prior CPU reader and all other artifact bounds remain unchanged.

See [actual model-usage study](actual-token-evaluation.md) for the exact
evaluated binary identities, score and all retained negative or incomplete
experiments. It separates total actual model usage, cached/uncached inputs,
time, actual tool calls and independent business/math evidence. The final
local package manifest and its separate reproducibility/installation/live
regression receipt identify the precise consolidated candidate, not every
historical evaluation binary. The current published base version and prior
tags remain unchanged, and no new npm/Unix live qualification is implied.
