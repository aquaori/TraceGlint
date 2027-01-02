# Actual model-token diagnosis experiments (development only)

January 2, 2027. These are exploratory, matched **read-only diagnosis and
proposed remedy** experiments, not executed repair benchmarks or release
qualification. No broadly faster / fewer-token competitor claim follows.

## Method and constraints

- Windows x64, Chromium 159.0.8154.113, installed Codex CLI 0.146.0,
  requested and observed model gpt-5.6-luna, low reasoning. Fresh ephemeral
  sessions on the owner's normal ChatGPT entitlement; no alternative
  account, paid API, quota workaround or unrestricted sandbox. Per-tool
  permission was restricted to the explicitly authorized synthetic local
  fixture and its named evidence. No credentials, user data or personal
  browser.
- Sequential randomized pairs, the same fixture seed, selected page,
  actual server/Console/cache truth, task and scoring within each pair.
  Separate browser/runtime and sessions. The official Chrome DevTools MCP
  version was 1.17.0. Normal query/pagination/filters and permitted ordinary
  read-only local processing were available to both arms. A common driver
  independently read UI and named synthetic cache. No agent was ordered
  to use Glint; the exact observer schemas and scoped usage descriptions
  were available. There was no actual source edit in the scored pairs.
- The cumulative Codex turn.completed usage reported input, cached input,
  output and reasoning output. Total here is input + output. Cached input
  is a subset of input; reasoning output is a subset of output. Uncached
  input = input minus cached input; it is not a billed-price claim. Do not
  subtract an assumed context baseline or convert bytes into model tokens.
  Global skill discovery was not identical in every runtime despite the same
  explicit configuration; the normal skill-budget warning appeared in
  some sessions only. Model sampling and network/approval delays are not
  controlled or separable exactly. The initial model pilot itself consumed
  19,068 input and 6 output tokens.
- Elapsed time is the actual complete Codex process time after the sealed
  page was ready, including model/tool/connection latency. Host preparation
  (observer connect/arming, real action, sealing) is separately observed;
  it is not the entire browser-instance lifetime or user repair time.
  All nonzero tool errors and negative results remain included. The first
  two scored stages used a generic argv relay, not the native named
  TraceGlint schema. The early native bridge wrapped the full MCP value
  as text; from the 96-event stages it forwarded native content and
  structuredContent directly and equally. The first 96 stage also had
  a shared broker concurrency refusal; the FIFO stage fixes that harness
  fault for both arms. Do not pool stages as an apples-to-apples release
  trajectory or treat later seeds as a controlled single-variable causal
  attribution.
- Full receipt SHA-256, actual event streams, prompt, independent truth,
  observer evidence and all tool arguments are retained privately in the
  ignored output directory. This document names the receipts for local
  reproduction; it does not publish raw recordings or local paths. Model
  repair permission failures and the incomplete offline attempt are
  reported separately below.

## Matched actual measurements

Each cell is TraceGlint / official MCP. Time is seconds; tokens are exact
reported cumulative usage. Observer calls include actual failed calls;
driver calls are additional. Correctness uses the same eight independent
checks per paired seed.

| Trial | Correct | Input + output total | Uncached input | Output (reasoning subset) | Codex elapsed s | Host prep s | Observer calls (errors) |
|---|---|---:|---:|---:|---:|---:|---:|
| CORS / argv relay | 7/8 vs 7/8 | 206588 / 155152 | 12900 / 18591 | 1373 (510) / 604 (198) | 66.971 / 44.892 | 1.026 / 1.029 | 11 (8) / 4 (0) |
| 3 requests / argv relay | 8/8 vs 8/8 | 206188 / 96799 | 14408 / 17044 | 1377 (482) / 501 (176) | 74.863 / 47.531 | 0.927 / 1.371 | 12 (3) / 3 (0) |
| 3 requests / initial native | 8/8 vs 8/8 | 217059 / 107969 | 20511 / 19711 | 1032 (320) / 456 (147) | 54.158 / 40.683 | 0.958 / 1.376 | 6 (1) / 2 (0) |
| 3 requests / AND + hints | 8/8 vs 8/8 | 195632 / 96087 | 22751 / 16738 | 681 (210) / 468 (182) | 37.084 / 30.983 | 0.912 / 0.883 | 2 (0) / 2 (0) |
| 96 / transparent, pre-FIFO | 8/8 vs 7/8 | 155098 / 130161 | 13500 / 19995 | 1059 (393) / 588 (215) | 43.194 / 29.872 | 1.100 / 1.035 | 5 (2) / 4 (1) |
| 96 / shared FIFO | 8/8 vs 8/8 | 85576 / 101531 | 12588 / 20298 | 701 (319) / 685 (333) | 29.541 / 29.319 | 1.646 / 1.076 | 2 (0) / 3 (0) |
| 3 / structured query | 8/8 vs 8/8 | 98383 / 96627 | 17610 / 16799 | 639 (198) / 600 (292) | 26.188 / 26.416 | 1.148 / 1.399 | 2 (1) / 3 (0) |
| 3 / equality hint | 8/8 vs 8/8 | 164778 / 124073 | 21636 / 17240 | 993 (360) / 621 (276) | 38.373 / 28.914 | 1.558 / 0.912 | 3 (1) / 3 (0) |
| 96 / equality hint | 8/8 vs 8/8 | 92971 / 100673 | 9538 / 20201 | 888 (309) / 518 (224) | 33.912 / 25.249 | 1.127 / 1.627 | 3 (1) / 2 (0) |
| 384 / group and let hints | 8/8 vs 8/8 | 114332 / 121084 | 10442 / 32009 | 822 (246) / 566 (230) | 34.481 / 28.423 | 1.744 / 1.655 | 4 (1) / 3 (0) |
| 384 / field enum | 8/8 vs 8/8 | 74200 / 120926 | 9420 / 31887 | 610 (161) / 507 (219) | 25.818 / 26.104 | 1.798 / 2.253 | 2 (0) / 2 (0) |
| 384 / bounded first + ref | 8/8 vs 8/8 | 63722 / 108594 | 12092 / 28235 | 465 (113) / 650 (343) | 23.504 / 27.384 | 2.303 / 1.648 | 1 (0) / 2 (0) |

## Observed causes and product changes

- The first small trials showed many unnecessary discovery/failed attempts:
  literal run placeholder, wrong field names, SQL-style filters, transport
  outcome confused with HTTP success, unbounded/unsupported bare binding
  returns. Actual metadata remained safe. The canonical slot/field notes,
  quote-aware AND as the same existing repeated Where steps and fixed
  error hints improved correctness and successful call count but did not
  by themselves establish lower cumulative tokens.
- In the first 96-request trial the official agent counted nine Console
  display rows rather than eleven actual grouped warning emissions; its
  correctness was 7/8 and a common broker rejected a concurrent read.
  This is not an efficiency comparison at equal correctness. The fresh
  FIFO pair was 8/8 each: native total 85,576 vs 101,531 (-15.7%),
  but 29.541 vs 29.319 s, essentially equal. The agent voluntarily used
  a four-let cross-source dependent Glint program, not a forced DSL.
- The new native sealed reader structured query is a short general input
  for one to four independent count/rows/group requests. The same typed
  Glint program, grants and bounds evaluate it. It omits constant fields
  unrelated to the selected result, but retains global and per-binding
  completeness, unknown/unavailable fields and businessVerdict. It
  grants no raw, projected or advanced diagnostic values and no control.
  A separate Glint program remains the appropriate existing form for
  dependencies between bindings, assertions and richer return shape.
  The first structured tiny pair was almost tied, then the next still
  lost: the models guessed single =, fixed group status vs statusClass,
  or an unsupported raw url field, despite partial hints. The 96 round
  also demonstrated a real unbounded/over-four-let/alias-as-source
  mistake. The fixes are static diagnostics and exact metadata schema,
  not relaxed rejection, more captured data, or task-specific shortcuts.
- At 384 actual business data requests (48 pages across eight categories)
  the initial pair was correct on both: native total 114,332 vs 121,084
  (-5.6%) but elapsed 34.481 vs 28.423 s. One invalid url column caused
  a tool error, full schema discovery and a split query.
- On the field-enum 384 pair, exact source-specific scalar union
  discovery was advertised in the tool schema. Both agents answered
  8/8 with all evidence domains, two observer calls and one driver
  call, no failed calls. TraceGlint chose two structured queries and
  no schema fetch or handwritten script; the official agent used its
  ordinary list calls with pageSize 1000 and all 384 rows visible.
  Native actual total 74,200 vs 120,926 (-38.64%); uncached input
  9,420 vs 31,887 (-70.46%); first useful observation 15.250 vs
  17.123 s. Measured MCP observer result bytes 2,668 vs 32,434
  (-91.77%), not token counts. Actual advertised observer tool
  schemas 4,327 vs 6,411 bytes. Complete Codex elapsed 25.818 vs
  26.104 s (-1.10%); with separately measured capture/observer
  setup 27.616 vs 28.357 s (-2.61%). These time differences are
  small, not a demonstrated meaningful speed advantage. The earlier
  384 pair, all small losses and the different global skill-warning
  conditions are retained. The change and fresh seed are not isolated
  causal effects.

- The next, bounded dependency input reused the existing Glint first
  and earlier scalar reference semantics, in the same short query
  schema. A later filter accepts exactly one {"ref":"earlierKey.field"}
  to a selected scalar of an earlier first query. Same old typed IR,
  grants, four-let / bounded step and output budgets; no row index,
  forward/self reference, arbitrary expression, raw values or
  different slot. Both real clients agreed with ordinary Glint; a
  missing first row produced dependency-unknown and null, a partial
  dependency stayed partial. The new 384 seed had 39 observed warning
  emissions and both independent model answers 8/8. The agent chose
  one actual four-query call with the earlier firstErr.path reference
  and one common driver call, no failed calls, no catalog, no script.
  Token total **63,722 vs 108,594 (-41.32%)**, uncached
  12,092 vs 28,235. Codex elapsed **23.504 vs 27.384 s
  (-14.17%)**, separately observed setup plus elapsed
  25.807 vs 29.032 s (-11.11%). First observer evidence was
  17.139 vs 16.809 s, so total time savings are not a faster first
  response. Actual observer result bytes 1,710 vs 29,082; tool
  schemas 4,723 vs 6,411 bytes. The official agent used normal
  pageSize 500 and warning-type filtering. This is a genuine
  dual improvement for this single matched large workload, not
  a universal or independently replicated release claim. Later
  real-application and unrelated task-family results are needed;
  prior negative seeds remain part of the record.
## Incomplete tasks (not successful comparisons)

- The initial two attempted repair pairs were blocked by normal tool and
  file-write policy (including apply_patch cancellation). Their actual
  partial usage was recorded: first argv pair TraceGlint 225,138 input +
  1,163 output, official 388,907 + 1,928; second pair TraceGlint 360,066 +
  1,759, official 203,532 + 1,522. Neither pair produced the required
  real repair and independent post-repair result. A separate harmless
  ordinary workspace-write canary was declined by policy, no file was
  created, and model-driven writes were not attempted by another route.
- The exact 100,025,823-byte standard synthetic Trace was temporarily
  restored from a verified gzip archive. Native offline MCP mathematical
  qualification passed 6/6 known windows (one source read), but the
  first generic model arm's three ordinary read-only analytical shell
  commands were policy refused, 0/6, usage 106,417 input + 1,627 output,
  time 49.972 s. No native model arm was started; no offline real-model
  token comparison exists. The exact raw file was removed after preserving
  its verified lossless archive. Prior independent non-Codex large Trace
  workbench timings are separate evidence, not a substitute for this
  model telemetry. No claims of beating Python or CDP on actual model
  tokens can be made from this blocked attempt.

## Proven product vs benchmark limitations

Current Windows development candidate uses the existing typed engine;
ordinary legacy CLI/SDK/Glint interfaces remain compatible. Sealed
metadata-only mode advertises the short query schema as well as the
existing list/catalog/Glint tools. Selector names are generated from
actual granted scalar metadata; a slot/source mismatch, raw URL,
projected values, duplicate keys, over-limit preview, malformed
operator, unsupported group, and unbounded Glint are rejected. Error
hints are fixed product-authored text and exact query/field or parser
positions; page/daemon arbitrary strings do not become instructions.
Partial/count previews remain lower-bound observations; not-captured
counts remain null. Actual official MCP clients negotiated both existing
protocol versions. See the real browser oracle in
[lab/m57-report-oracle.ts](../lab/m57-report-oracle.ts).

A clear total-model-token saving is possible on the larger local
metadata investigation, and the engine's evidence volume is far
smaller. A dual decrease was demonstrated in one matched large seed, not across tasks; tiny
tasks may be faster or cheaper via raw-list tools, the official
competitor may also filter/page and run ordinary scripts, and there
is no cross-competitor or real repair-token superiority claim. This
is not a release decision, speed score or bill estimate. Further
work should target a lower-friction *complete* dependent investigation
using the existing typed representation, rather than add guesses as
special cases or optimize sub-millisecond engine operations. Use a
genuinely new matching task, normal safety boundaries and actual
full-model usage if a future product change justifies retesting.

### Local audit receipt identifiers

- "token-diagnosis-1798881082990-d00d8c0c.json" (SHA-256 5c94720f3108a901b069ae495c761f1eeece9db75e81789445d7234a90ff85cc).
- "token-diagnosis-1798881282454-8eac9f6d.json" (SHA-256 d8cf1c9cf6a5d19abb51aa6fca7c1d35a17a82f060e46fb008dff5b725b6c18a).
- "token-native-diagnosis-1798881539281-112f01bd.json" (SHA-256 f23fc9e05fe9e2829319b30d9b32e03d8808f289a6e70c3e9446844b6f9c42fa).
- "token-native-postfix-1798882170413-2c8fabed.json" (SHA-256 f13c169943761a8d908b0ba75e7c0b070f5c7def2df367286bc4ee80f423d00f).
- "token-native-bulk-1798882356562-fc4dc8c5.json" (SHA-256 c4b64da375ece9c08aa3263234c8d8985e259ff14f40493e8df2b4558baf485f).
- "token-native-bulk-repeat-1798882644319-60c28b60.json" (SHA-256 e0b7efb799699a2e06b68178787b45ae424573496c92baaec5e4cdf2af3c2baf).
- "token-short-tiny-1798883547948-084892fe.json" (SHA-256 a5845f24e927bb4fe23c672885ac8080e5ec6759a677b5f8f1e22e8a6e969e2d).
- "token-short-hint-tiny-1798883758616-2443f424.json" (SHA-256 4b8f6d37e14eff5529884ffd1f4bc16c71ac9ce7dc919d27b45233aee542805c).
- "token-short-hint-bulk-1798883843176-7c41671e.json" (SHA-256 d6eaba9b760b89575a26e5449e059529bace66a3e8d7e47e36d79d7c3118da6c).
- "token-short-bulk384-1798884161895-4129f78d.json" (SHA-256 a69fe697a631dc099afb609c8d259e9abd419a7b209e0cea72ca63b662182aee).
- "token-short-fields-bulk384-1798884518374-27bc4e09.json" (SHA-256 0564d4309562582a1de8834361f34b33abe06bd28a8a377deda78ec0d5dd2f7a).

- "token-short-dependent-bulk384-1798885102842-2885d3fc.json" (SHA-256 4c6f930da64c27942aa9c75efa73c9b7e8cc92d990ea27ea46c4b9790efdab2c).

Incomplete receipts: token-evaluation-1798880404527-8921a608.json; token-evaluation-1798880663848-c5a50d15.json; token-write-permission-pilot-events.jsonl; token-offline-1798882879916-2acf3164.json. The associated raw evidence is intentionally not in the public source.

## Real upstream applications: collaboration and Performance

These are two additional task families, with a distinct scoring rubric from
the eight-check local dashboard tasks above. They use actual isolated
applications and real browser activity, not a claim about production
traffic or a universal debugging benchmark. The same permitted
nonaggregating raw-data fallback was available to either arm. Neither
model wrote files or changed the application's source in these scored runs.

### Actual Aevia collaboration

The committed Go service (62df470ca229b0c2604038acb645d588b5c80985) was
independently built offline in a disposable directory. A separately pinned
existing frontend build was used, not claimed to be compiled from that
same commit; original checkout and user data were untouched. Two synthetic
guests exercised the actual application through an injected, local B-side
WebSocket network disconnection, a rejected retry, recovery of A's drawings
of persisted strokes and reverse edits from B. An independent SQLite oracle
checked 56 persisted operations and browser reloads confirmed all four
visible drawing regions. TraceGlint's selected B capture had unrelated
pending Worker HTTP responses, so the global report remained partial; the
independently verified transport source had its own completeness evidence.
The actual browser-observed handshake statuses were 101/unknown/101, not
the gateway's independently known 101/503/101. No raw frame payload, header,
URL query or credential entered either model. The comparison is official
MCP 1.17.0 **plus a shared raw CDP metadata fallback**; its payload-bearing
request getter was not authorized for this metadata-only task.

| Pair | Correct | Total tokens (TG / official) | Uncached input (TG / official) | Codex s (TG / official) | Observation calls/errors |
|---|---|---:|---:|---|---|
| Initial 142 actual frames | 11/11 both | 222229 / 258242 | 25510 / 21858 | 42.371 / 48.495 | 9/3 vs 7/1 |
| One-page fallback repeat, 143/144 actual frames | 11/11 both | 106593 / 226267 | 21914 / 25850 | 31.599 / 45.691 | 4/1 vs 2/0 |

The initial pair's shared fallback rejected larger page requests and forced
additional pagination; it therefore supplies weaker efficiency evidence.
In the repeat, a bounded 64 KiB response and up-to-2048-row request (not an
increase in browser access) were actually qualified for a whole selected
142–144-frame stream in one response on either arm. The repeat reduced
observed total model tokens by **52.89%**, elapsed by **30.83%**; measured
observer preparation was 12.951/12.714 s, combined 44.550/58.405 s
(23.72% lower). Both had one UI call. TraceGlint still guessed an unsupported
`closed` field rather than `closedAtMs`, and supplied strings rather than
arrays for `fields` and `sort` in the same rejected request. It used raw
fallback once; official
used the common fallback twice, and both answered correctly. Three of the
four official repeat raster hashes were exact while all four independent
regions were visibly present; this is not a byte-identical rendering claim.
The first pair's mixed-clock preparation measurement is invalid and omitted.

Private receipt identities:

- token-aevia-1798885519822-ef356a9a-traceglint.json SHA-256 e8b61a05c7b7d00db2d667354ae5d2d28be0b7afccc0d2b02e6e543534dc7f11.
- token-aevia-1798885519822-ef356a9a-devtools.json SHA-256 ef9f83a3ced0b817a2cc372c7eb3022663a205a94f341d6ac068edabe1112c7.
- token-aevia-1798885970020-5cf44702-traceglint.json SHA-256 47c9648b55bdb46d91b1d6664cdf15fb469d3506cf3e488713f4ed7ebbb4bf77.
- token-aevia-1798885970020-5cf44702-devtools.json SHA-256 022e3f7e5bf313f9ad75a55231ec0e284823ec9d5860ed903480db379f5aea53.

### Actual upstream TodoMVC Performance

Pinned MIT upstream TodoMVC ff43b02e59dfa604386bb382034b2cd07c2bcd8a, 640
actual model items. Chrome DevTools MCP recorded a real toggle-all action,
then clear-completed, in one trace; an independent UI oracle checked
640 visible items, then 640 completed, then zero. Both arms used the
**same exact** 13,842,817-byte Chrome recording with 19,003 records
(SHA-256 7deac0fec84223d73b0982d0117b34b99f783daf090bd607c16573b57cca7052).
They had four predefined measured User Timing windows (two dispatch and two
following animation-frame opportunities, not GPU presentation). Both could
use the shared nonaggregating span fallback, common original trace file
subject to ordinary read-only policy, and actual UI read. Official MCP's
normal Performance insight/custom-track tools remained available; a prior
qualification actually exercised its custom track. They are not claimed
to provide identical arbitrary window aggregates. The metric contract
was largest clipped RunTask, sum of clipped inclusive EventDispatch,
sum of clipped inclusive Paint, slower marker window, and actual UI truth;
wall span measures are not CPU samples. Independent interval reconstruction
from the raw file provided the scoring oracle. Both arms passed all 16
semantic checks and actual trace and UI evidence.

| Metric | TraceGlint | Official MCP + common raw fallback |
|---|---:|---:|
| Total actual tokens | 100102 | 334533 |
| Input / cached input subset | 99498 / 80199 | 332639 / 288158 |
| Uncached input | 19299 | 44481 |
| Output / reasoning subset | 604 / 186 | 1894 / 684 |
| Codex elapsed s | 26.250 | 74.342 |
| Observer preparation s | 0.118 | 0.002 |
| Observer calls / errors | 2 / 0 | 21 / 0 |
| Observer response bytes (not tokens) | 9048 | 445586 |
| Actual UI calls | 1 | 1 |

TraceGlint's model freely chose a catalog call and one four-window batch;
the official arm chose its real recording summary and 20 shared raw span
requests, not its custom-track tool. This is evidence that the existing
bounded local multi-window reducer avoided much of the raw event and model
organization cost for this task, not a throughput claim about all official
Performance operations. Actual total tokens were **70.08% lower** and
Codex elapsed **64.69% lower** in this one matched pair. Including the
common actual recording 3.074 s and separate readiness, elapsed was
29.441/77.418 s (61.97% lower). Both selected the same actual model and
completed without tool errors or leftover owned observers. There is normal
model/cache variability and no direct pure-model inference measurement.

Real standard-Chrome compatibility was a prerequisite. The first
qualification reported a closed native connection; the second reproduced
an explicit ARTIFACT_LIMIT. The preserved second recording contained two
source-rundown records with 348 KB source strings exceeding the old 256 KiB
token limit. The initial attempt's raw recording was not retained, so its
precise reason cannot be established independently.
The timeline-only reader now accepts opaque tokens within the existing
512 KiB record cap. It does not retain/export those source strings; CPU
and other readers keep their previous limit. Exact original 14,031,561 B
trace (same SHA before/after gzip), 19,499 records, four-window independent
math passed after the fix; original scan and CPU reader still rejected it,
and the unsupported/incomplete status remains partial (exit 5). Indexed
payload 463,744 B within 32 MiB; observed peak native working set 5,853,184 B.
Longer-than-record, malformed retained field Unicode and malformed structure
negatives are covered in the new Rust regression. No broader raw-reader or
authority expansion is implied by this narrow compatibility repair.

- Initial recovered qualification: token-real-performance-qualification-1798886284559-5da4dbaf.json, SHA-256 c196611b78c323b2d3a1ed1000c29940039d20aa989135f3bdfc1888d226ddf9.
- Exact recording compatibility: token-real-performance-compatibility-1798886672911.json, SHA-256 5eda432aeeb0f75a038e23cd6b9d49dcf1261123899a9fe051e94e397d6fdc3b.
- Successful fresh qualification: token-real-performance-qualification-1798886703368-0224f58e.json, SHA-256 f86fd77accad169727e58565e6794c1a7b0077f93d0e3963aebe47548e6fe6b3.
- Formal pair: token-real-performance-1798886742348-e16ab096.json, SHA-256 1d0f9045224261cca26d96cb6ca1da8d44d29e890390badd173fd1511b61a9f5.
- Exact evaluated native executable: 5,254,144 B, SHA-256 1cb6b6484f37b40e0558b9fe592abd068249dfb3e654b49a7d6ee92b0e166327.

The strongest actual-model evidence now spans a synthetic multi-module
dashboard, real isolated Aevia collaboration, and real TodoMVC instrumented
timeline analysis; the early tiny/browser diagnosis regressions remain in
the table. These are **diagnosis** tasks. Real executed-repair usage and
offline generic-script model usage remain unverified owing to ordinary
write/read sandbox refusals respectively; earlier independent Agent
large-file timing and memory experiments are distinct evidence, not actual
Python token savings.
