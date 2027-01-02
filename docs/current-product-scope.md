# Current product scope and release gaps

This describes the implementation included in the **v0.1.0-beta-1**
source and Windows qualification target. Alpha-2, Alpha-3 and Alpha-4 remain separate
historical artifacts. Feature-specific measurements below retain their
tested binary identities; the actual released Windows
binary/source ZIP and checksums are identified by the Beta-1 release
manifest, not by old measurements or the version string alone. See the
[Windows guide](portable-windows.md), [release overview](release-beta-1.md)
and [agent workflows](agent-entry.md) for actual command entry points.

TraceGlint's product is a bounded, repeatable browser investigation: an
operator specifies an isolated test page and action; an agent arms the
observation, an external driver performs the action, the agent queries a
sealed result and uses an independent retest to evaluate a hypothesis.
The native runtime is small, but browser instrumentation is not free.
It does not try to replace Playwright or every Chrome DevTools panel.

## What is actually available

The rows below map the original task areas to current, exercised slices.
`Native` indicates a scoped runtime capability; `derived` indicates a
bounded analysis of retained evidence; `adapter` indicates a separate
explicit host/driver workflow. Partial or unavailable data is not zero.
Earlier evidence links are intentionally versioned by their own receipts;
not every historical workload has been repeated against the latest binary.

| Area | Exercised native / derived / adapter capability | Important boundary or remaining gap |
| --- | --- | --- |
| S01 Session / target | Native exact local target, page/context identity, bounded capture and retained references, explicit detach; private owned foreground launch, TTL and guardian cleanup. SDK launch automates exact grant handoff; ordinary attachment has a configurable short terminal-CDP-fence idle retention with authenticated frozen reads and self-expiry. | Not arbitrary personal browser attach, automatic cross-process recovery by workspace name, unbounded session persistence, or transparent full multi-target routing. |
| S02 Console | Native selected level/time/source/exception metadata, counts, scoped opt-in tagged argument projections; bounded snapshots and typed leaves. | No unrestricted log of all message contents, live object/getter expansion, arbitrary evaluation or automatic long-term monitoring. |
| S03 Network | Native request lifecycle, status/effective vs wire statuses, failure/cancel/gap semantics, redirects, initiator evidence, selected response values; real CORS enums and CSP blocked reasons. | Explicit same-origin scope and limited selected extra origin; explicit direct worker terminal only when witnessed; no raw response/credential dump, arbitrary proxy or complete HAR replacement. |
| S04 Glint / tasks | Native query, filter/group/window, bounded watch, references, structured sealed program and three-valued assertions; aliases and focused discovery; named JSON leaf view (explicit read and program grants); actual same-run conditional composition across authorized sources through the same typed IR including inline `query RUN TEXT`. Alpha-4 native sealed MCP also offers a short four-query form with explicit earlier-first scalar dependencies. | No arbitrary code / loops / generic browser actions; ad-hoc host programs cannot import views, and custom authorized recipes remain bounded. Scoped scalar source grants are separate from value or capture permissions. |
| S05 Evidence / comparison | Derived frozen views, retention, normalized exports, explicit evidence scope and comparison contracts; real before/after DOM, storage, network and transport workflows. | Independent business postconditions and action driver still required; no global history recorder or persistent unlimited case database, no causal guarantee from time proximity. |
| S06 Elements / CSS | Native hit-test, bounded role/state/box and open shadow, computed visibility blockers with candidate rule locations; explicitly owned layout probes. | Not a full Elements editor or exact general cascade winner/event-listener inspector; no closed shadow flattening, unrestricted DOM text or complete accessibility audit. |
| S07 Application | Native named key presence, explicit numeric local/session and record projection for IDB/cache, script-visible cookie and SW metadata; named JSON read/same-shape comparison and exact-leaf sealed program. Actual DUEL storage/reload and HTTP 204 false-success cases. | No full key dump, HttpOnly value access, arbitrary IDB enumeration, hidden application values, storage mutation/reset or proof of which script wrote a value. |
| S08 Realtime / multi-target | Native selected-path WS/SSE direction/format/bytes, optional bounded schema-selected JSON data, supported handshake/close metadata, target-generation observations. Real isolated Aevia bilateral drawing, reload, disconnect/reconnect and independent SQLite/UI checks. Explicit CLI-only HTTP evidence for one newly created directly owned main-frame worker, with observed exact bootstrap terminal linked in a real Aevia app. | A general binary/protobuf decoder, arbitrary nested workers/frames, historical worker observation, guaranteed effective bootstrap response and whole-browser business causality are not established. |
| S09 Controlled simulation | Native new disposable sandbox lease, scoped offline/throttle/cache/viewport and limited style probes; safe ownership and cleanup checks. | No general interception/mock engine, interception ownership takeover, arbitrary write replay or changes to a borrowed page. |
| S10 Sources | Derived exact ordinary v3 source map and pinned build manifest; actual passive exception-frame to explicit original source-label mapped segment anchor, same-script/document proof at arm and seal on isolated lease; explicit optional same-run HTTP metadata and independent source completeness (actual save rejection/valid retest). Native one-shot named local value observation with bounded opt-in shapes on explicit owner. | Not a complete debugger: indexed/section mapping, arbitrary/cross-source label reads, full async stacks, search, general step/pause/conditional/logpoint controls and arbitrary expressions are not comprehensive. |
| S11 Probes | Native one-shot bounded local probes/cancellation and conservative pause ownership/recovery; scoped event watch and sealed evidence. | Continuous broad debugger instrumentation, arbitrary DOM/XHR/event breaks, general sampling and unambiguous coordination with every external debugger are not established. |
| S12 Performance | Adapter explicitly owned recording (including existing Playwright page); derived trace windows, threads/frames, profile focus, opt-in named hotspots and selected streaming large traces. Separate native MCP reuses one pinned immutable trace with bounded catalog and known-window batches. Real TodoMVC independent trace/repair workflows and actual Alpha-4 model-usage diagnosis. | No complete Trace Engine, arbitrary cross-process attribution/profiling or general large-file algorithm guarantee. Timeline-only reader accepts bounded ignored source-rundown strings; CPU/other reader limits remain unchanged. Raw source and symbols are only as good as captured evidence. |
| S13 Memory | Adapter explicit owned V8 snapshots (including existing Playwright page) and independent action/retained state; derived class census/growth, selected heap graph domination/retention and bounded large class analysis. Actual repeated growth and repair workflows. | Larger structural inputs do not imply every graph analysis supports them. No automatic leak verdict, full allocation profiler or guaranteed low overhead during snapshots. |
| S14 Additional panels | Native scoped CSP issue-notification summary even without a request row and exact selected-script V8 precise coverage; real DOM visibility and accessibility slices. | Both special owner modes can conservatively refuse unexpected browser target inventories even on a fresh profile; the later unified candidate passed both complete actual suites without weakening the guard. No complete Issues/Coverage panel, CSS coverage, Security/Animations/Media/Lighthouse or general audit. |

Use `traceglint capabilities topics`, `traceglint capabilities TOPIC`, and
`traceglint capabilities sources` on the matching Alpha-3 binary to discover
exact inputs, fields, and authorization. The historical
[M5 capability audit](m5-capabilities.md) is not a current comprehensive
feature list; the [agent entry guide](agent-entry.md) records the newer
actual tests and command-specific limits. Coverage, debugger values and
heavy trace/heap operations require additional explicit test authority;
they are not automatically or permanently enabled by the default MCP host.

## Newer source-only work after Alpha-3

The current development source adds narrow operator-granted error-header
facts and approved Console fragments, compact batches of one to six
known windows in the immutable trace workbench, and optional context-aware
Glint follow-up guidance from complementary actual captured evidence.
These are not in the Alpha-3 ZIP. The scope/unknown and manifest boundaries
are unchanged; see [Agent entry](agent-entry.md) and [large-file limits](large-imports.md).
No new published artifact is implied.

## Product experience since alpha-2

The published alpha-2 already has a native CLI, verified portable Windows
installation and real demo, bounded Glint, explicit native MCP and a thin
TypeScript SDK; use the tagged artifact for its actual commands. This
later source adds one-command owned-page launch, guarded SDK-host manifest
preparation, the [Agent skill](../skills/traceglint/SKILL.md), scoped
shortcuts and focused schema discovery, owned trace focus and more useful
memory/visibility/network/storage observations. Alpha-3 is now the published
Windows x64 target; the earlier M54 and M56 candidates remain historical
checkpoints (see [development qualification](development-qualification.md)). The SDK and native MCP are not
three duplicate analysis engines: they use the same native runtime with
explicit host-granted authority. A separately pinned read-only native MCP
mode exposes explicitly granted sealed error, source-stack and selected
worker HTTP reports via one paged tool, or the same Glint query as CLI/SDK
with an explicit per-run scalar source list (ordinary MCP is unchanged). See
[native MCP](native-mcp.md); the earlier M56 local portable candidate does
not include this new reader or the later common-source queries. Unrestricted autonomous browser actions,
external model access or automatic source modification are not included.

- Actual Windows development M52 foreground launch in the ordinary mode:
  355.99 ms private ready handoff in one test; combined foreground/guardian
  working-set 12.28 MB and private bytes 2.22 MB idle, 13.12 MB / 2.63 MB
  retained. These exclude Chrome and the test driver; two-process working
  sets can count shared pages twice. The native executable remains below
  the 5 MB aspirational size target. See [resource checks](interference.md)
  for older single-runtime and browser workload measurements.
- The prior matched native-vs-Node MCP adapter workload had combined
  daemon/adapter private memory 3.08-3.77 MB (native) vs 112.22-112.75 MB
  (Node), four actual windows with the same app observation. This is a real
  implementation-level saving, **not** a measured Chrome DevTools MCP memory
  comparison ([measurement](native-mcp.md)).
- Selective instrumentation is important. In the prior headless high-burst
  120-request/4,800-log workload, median paired page completion overhead was
  +83.20 ms for both domains versus +3.05 ms for Network only; the latter
  retained all selected network records, but browser CPU was still nonzero.
  Normal-load differences were near baseline noise, and broad continuous
  capture is not justified by a small resident process ([details](interference.md)).
- In a synthetic 500,394,841-byte timeline repeated-window experiment, three
  streamed queries took 14,250.39 ms total versus 4,763.51 ms initial workbench
  opening and 0.26-0.72 ms individual hot replies. Same-file independent
  interval answers agreed; the index has a temporary memory cost and dies
  with its foreground process. One trial per size, not a cross-tool or
  general performance claim ([large imports](large-imports.md)).
- An independent unfamiliar six-round synthetic 500,209,520-byte trace
  task used one native workbench voluntarily; 6/6 answers matched the
  hidden clipping/union oracle, including an empty partial window. Initial
  ready 4.381s, peak observed WS 88.55MiB, sampled private 83.45MiB.
  Not a competitor comparison or pure query/model latency; no token
  count ([pilot](agent-trace-multiround.md)).
- A separate [single matched 500 MB pair](agent-trace-paired.md) compared the independently chosen reusable native index with a real agent-authored streaming Python/SQLite cache; both 6/6, materially lower native index/workspace overhead but only about 10% shorter whole workflow, slower later submissions and larger stdout. The native teardown error was subsequently corrected by an explicit bounded close frame, with actual PTY and pipe/SDK checks. No model token or official MCP competitor conclusion.

## Real investigation/repair evidence and what it does not establish

- [Unfamiliar worker/page/SQLite joint task](agent-joint-pilot.md): an
  independent agent's repair on a new synthetic real-browser app passed the
  public case and four hidden business response/persistence cases. It used
  ordinary CLI reports (31 instrumented calls, nine discovery calls), not
  dynamic Glint/SDK/MCP; new composition is available but natural adoption
  and comparative advantage are **not** demonstrated.

- [Three same-task tool arms](agent-tool-pilot.md): independent app oracles
  passed nine repairs (three tasks per arm) for direct CDP, official
  DevTools MCP and TraceGlint. The TraceGlint broker had a discovery defect
  and its agent made many extra calls; current offline discovery/aliases
  were improved afterward, not retroactively applied to the result.
- [Real TodoMVC performance pilot](agent-performance-pilot.md): independent
  source/trace/functional checks passed each of the three arms. An actual
  matched within-arm improvement occurred in each, but different source
  repairs were made. TraceGlint's observation calls were 9 (2 errors, one
  partial) vs 2 each in the other two arms; no general advantage claim.
- [Real browser memory pilot](agent-memory-pilot.md): the three independent
  agents repaired the injected lifecycle fault and passed independent
  hidden workloads. TraceGlint used 15 observation calls vs Direct CDP 4
  and official MCP 30; first verified-growth evidence was later for
  TraceGlint in that sample. New unknown-class discovery was added after
  the pilot and has genuine raw snapshot verification, not a rerun of the
  Agent comparison.
- [Actual Aevia integration and blinded repair](real-aevia.md): isolated
  real backend/frontend/SQLite, both clients, actual drawing reload and
  controlled failure/reconnect; an independent agent repaired one injected
  source fault, independently checked by bilateral UI/DB oracles. Real
  business evidence, but just one planned task and no competitor arm.
- The latest named JSON Glint pilot used actual two HTTP-success cases
  (stale and correct state) and one typed mismatch. Actual independent
  UI/HTTP/backend/storage plus text Glint, typed IR and registered SDK
  produced fail/pass/unknown respectively ([evidence](agent-entry.md)).

No interface supplied actual model tokens for those blind tasks. Wrapper
latency/bytes, action delay, source edits and ready-to-scored host time
are distinct from model cost. These observations support usefulness and
highlight remaining usability, not an overall speed/token win or an
assertion that other tools cannot perform the same diagnoses.

The later [actual model-usage report](actual-token-evaluation.md) directly
measured total Codex input + output tokens and diagnostic elapsed time,
including matched positive and negative results for the Alpha-4 development
cycle. It does not retroactively measure those earlier blind task tokens or
establish a universal advantage; actual repair and generic offline model
usage remained blocked by the applicable platform policy.

## Publication and distribution state

- `v0.1.0-alpha-2`: already public, unsigned, Windows x64 only; its package
  and checksum must not be overwritten by a later development binary.
- Beta-1 uses source label `0.1.0-beta-1`; the release manifest binds
  the exact build to the source commit. The private source SDK/Node adapter
  shares the Beta-1 version identity; there is no npm publication.
- Previously qualified Alpha-3 hosted [native/offline](https://github.com/aquaori/TraceGlint/actions/runs/53249609629)
  and [live](https://github.com/aquaori/TraceGlint/actions/runs/53249609630)
  jobs were on `a13d42f`, not Beta-1. Windows x64,
  Linux x64 and macOS ARM64 native/offline passed. Actual Linux live local
  demo/reload and cleanup passed; macOS live navigation failed before
  document readiness despite native tests and a delayed local socket check.
  Cause unproven, no unsafe workaround. Linux has not been qualified for all
  features or a distributed platform package. See [build status](build-and-test.md).
- [Local npm rehearsal](../packaging/npm/README.md) is Windows x64 exact
  native package selection with hashes and installed SDK launch, no
  global install, lifecycle script, download fallback or registry upload.
  Linux/macOS optional package binaries and live installed qualification
  remain to be completed on suitable hosts. Signing is separate.

## Next work in product order (not an automatic publication promise)

1. **Learn from real users of the portable release.** Keep demo/CLI/SDK/
   MCP/Skill version boundaries coherent; use actual user workflows,
   independent checks, resource budgets and the exact artifact/source
   identities. Preserve historical releases, and qualify any new
   published candidate only under explicit authorization.
2. **Close the most important real-app scope gap before panel parity.**
   The new explicitly authorized direct-worker CLI closes one real Aevia
   bootstrap terminal gap without assuming the effective response status
   or global completeness. Broader existing/nested worker and iframe
   scope needs separately verified identity and actual investigation demand,
   not wider automatic subscription. Continue to return unknown for
   unproved owner, terminal or generation identity.
3. **Reduce first useful evidence friction.** The tools work, but blind
   tests showed source discovery, multiple profiling/heap calls and mode
   boundaries were costly. Use the shortest normal documented action,
   explain expected/partial state, and independently test unfamiliar
   workloads after improvements. Compare equivalent permissions, tasks,
   sources/raw artifacts and agent budget. Measure successful evidence and
   invalid calls before adding more subcommands or syntax. Do not force
   Glint to win over the SDK/CLI or a competitor's valid equivalent path.
4. **Complete controlled source debugging only where a concrete task
   requires it.** More ordinary build/source-map formats and properly
   scoped debugger operations are meaningful gaps, but cannot compromise
   existing owner isolation, safe pause recovery or explicit value grants.
   General interception/mock/replay, storage mutation and richer panels
   should have real use cases and individual safety/functional gates rather
   than be claimed from an available CDP endpoint.
5. **Finish distribution/compatibility progressively.** Windows is the
   actual released environment; The exact Alpha-3 source passed the narrow Linux live CI smoke.
   macOS live remains open, and official npm publication/signing/platform
   packaging require their own explicit verified steps. Occasional safe
   refusal in the fresh CSP/coverage modes is an acknowledged reliability
   gap; do not relax the target fence to turn a test green. Retest on an
   independently authorized platform when a genuine need justifies it.

The remaining work is about scope, ease of use and independently verified
utility. A milestone count or a fraction of the full DevTools UI is not
an objective product completion percentage.
