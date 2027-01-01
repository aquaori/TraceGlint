# Natural application performance: independent agent pilot

An additional local development experiment after alpha-2, using the actual pinned MIT TodoMVC ES5 distribution at commit ff43b02e59dfa604386bb382034b2cd07c2bcd8a. [Upstream license](../lab/todomvc-license.md). The task was to diagnose and repair the natural slow Clear completed interaction on a large mixed-status list. There was no injected busy loop or fabricated server behavior. This fixture's original Store uses MemoryStorage, not durable localStorage; reload resets it. Correctness was evaluated on actual same-document model and rendered state, not invented persistence.

## Equal task, explicit limits

Three independent fresh agents, randomly ordered official Chrome DevTools MCP 1.17.0, TraceGlint, direct CDP; one per arm, serial, same configured model and 12-minute host authorization. The source digest was identical before work, with only five ordinary client JS files eligible for edits. The task, shared real browser action driver, synthetic source state, trace recording permissions, local raw-file access and independent evaluator were equivalent. Agent tools could inspect source and raw local trace but not access the hidden scorer, other arms, or original development context. This was instruction-based separation on an authorized local computer, not an OS-level proof of isolation.

The official MCP used its supported dedicated loopback CDP endpoint with exact selected pageId and filesystem root restricted to that arm's scratch. TraceGlint and direct CDP used dedicated Playwright BrowserServer pipe-owned test pages. All used the same installed Chrome version and headless sandbox, no personal browser, external traffic, paid/model API or production data. Raw capture categories/buffer differ inherently between the official tool and the two owned-pipe routes. The official stop call returns its own real trace summary; the other routes capture the actual trace and let agents analyze it. The shared profile-action wrapper uses each arm's real start/stop/stream mechanism and one identical external click. Agent tool definitions and commands are not hidden or replaced by a fake diagnostic interface.

The independent evaluator closed that tool host, used new contexts on the same local untraced Chromium evaluation process for each arm, and interleaved original and edited sources (three paired 640-item mixed-status cases). It checked exact active IDs, titles, order, completion, visible DOM and remaining count, smaller mixed/all/none, active/completed filters plus actual add/edit/toggle/single-delete. The gate was at least 30% untraced median improvement and no pair more than 10% slower; any functional failure would prevent a pass. A private previously qualified reference proved this was solvable (roughly 54–63 ms original to ~3 ms), but never entered formal agent kits.

## Results

All three independently diagnosed repeated parse/stringify and per-item update/refilter work using real before/after traces. All made ordinary local app-source improvements with no timing/oracle manipulation; the first two batched storage and refiltered once, direct CDP also performed Set-based bulk DOM deletion. These are three actual different repairs to a real application; their exact optimization magnitude must not be attributed to the observation tool.

| Independent checks | Official MCP | TraceGlint | Direct CDP |
| --- | ---: | ---: | ---: |
| Permitted edits only; genuine before/after marked traces and hashes | Pass | Pass | Pass |
| Functional hidden groups | 5/5 | 5/5 | 5/5 |
| Untraced original / edited median dispatch (ms) | 57.2 / 2.1 | 56.1 / 2.0 | 57.4 / 2.8 |
| Same-arm actual improvement | 96.33% | 96.43% | 95.12% |
| First successful profile from host ready (s) | 57.310 | 50.826 | 48.046 |
| First named trace-backed note from host ready (s) | 91.440 | 110.051 | 64.513 |
| Observation broker calls / invalid or error | 2 / 0 | 9 / 2 | 2 / 0 |
| Additional native partial result (not invalid) | n/a | 1 | n/a |
| Common driver calls / errors | 18 / 2 | 17 / 1 | 18 / 0 |
| Observation wrapper summed execution (ms) | 2,232.209 | 951.107 | 503.690 |
| Driver wrapper summed execution (ms) | 7,021.846 | 1,555.528 | 2,177.133 |
| Observation input / output JSON bytes | 99 / 14,053 | 524 / 10,627 | 99 / 1,838 |
| Original + edited raw bytes | 11,593,597 | 2,661,889 | 2,628,989 |
| Host ready to scored (s) | 228.702 | 260.637 | 267.214 |

The notes were submitted with their original trace reference and actual named functions from CPU profile data; the hidden scorer independently checked raw SHA, recorded action mark boundaries and existence of those named symbols. A note is trace-backed evidence, not proof that a symbol caused every slowdown or a timestamp of unobserved model reasoning. Observation calls count broker invocations, including the optional profile-action wrapper; two profile wrappers each perform real start, click, stop, and stream or native validated storage (not a claim of two raw CDP/MCP requests). The separately reported direct-CDP raw capture stream has actual IO call counts; the TraceGlint owner adapter does not expose its total internal CDP calls. Direct-CDP raw-file local script analysis and ordinary source/tool reads outside the broker are not metered, which is particularly relevant to its low wrapper output. Neither these JSON bytes nor raw bytes are model tokens. Ready-to-score includes host/dispatch/coordination delay and hidden evaluation; neither it nor first-evidence offsets are pure model latency. Wrapper time includes different work/capture categories and cannot establish intrinsic tool speed. One agent per arm and one real task is not a benchmark-grade sample or a comparative superiority claim.

## The useful product feedback

TraceGlint's original/final trace evidence and repair were genuine, but the independent agent did not choose Glint. It naturally used offline native CLI and actual raw trace analysis for a profiling task. This is not evidence that a network/console DSL must be forced into performance analysis.

There were observable discovery problems: the relative scratch path was entered with an extra scratch/ prefix (broker path error, not a native analyzer failure); the agent requested focus with mark tg.clear rather than the expected label clear and correctly received partial missing/ambiguous pair, then used the real mark timestamps via trace-window; native help trace-cpu returned unknown help topic. The resulting nine observation calls, two invalid/error, and one conservative partial result matter even though the actual repair succeeded. The official MCP stop returned useful trace information immediately, while native focus required additional discovery. In both official/TG arms the common evidence-note cap of six names caused one driver error; official also attempted the hidden single-item delete button without hovering (common driver lacked hover), while the independent evaluator performed actual hover and checked deletion. These were kept as observed; the shared driver was not changed mid-pilot for later agents.

These findings motivate focused help and marker correction, optional one-step owned capture plus existing native focus/hotspots evidence, and clearer common fixture path/control guidance. Any updated workflow needs a separate unfamiliar independent experiment; it cannot retroactively replace these results. The larger memory workflow remains a separate evaluation with explicit local snapshot and GC/ownership requirements.

## Reproduction and retained evidence

The reproducible [qualification](../lab/m40-performance-qualify.ts), [driver and hidden case helpers](../lab/m40-performance-cases.ts), [private reference qualification](../lab/m40-performance-reference.ts), and [three-arm host](../lab/m40-performance-pilot.ts) require the previously authorized pinned TodoMVC local Git cache, the locked official MCP client/tool cache and a reviewed native executable. Use TRACEGLINT_TODOMVC_GIT and TRACEGLINT_BIN, then run host --prepare and --run ID ARM with a fresh private agent, one arm at a time. Self-test is a separate private reference repair, not an independent agent. Do not reuse this published, now-exposed task as a true blind task for an agent who knows its evaluator.

The six actual formal raw traces, exact kits including source edits and responses were stored locally in a verified cold archive (66 original members, 1,240,038 bytes, each uncompressed size and SHA checked); loose redundant kits removed, compact scores/call/evidence/answers retained. Raw artifacts and private data are not shipped with the code or source archive. No agent or browser remained running after the three serial scores.

Post-pilot source changes (not a rerun): native help now includes performance subtopics and actual observed-marker correction; the owned trace adapter optionally returns exact-SHA verified native focus with the raw receipt, explicit hotspot permission and separate partial/unavailable states. [Real verification](real-performance.md). The common wrapper was subsequently clarified to accept scratch-relative or kit-relative trace paths, allow bounded evidence notes up to twelve names and real hover, and support parent abort without launching a new score. None of those changes was used by the three formal agents above.

The exact formal-run harness and unmodified result are preserved at local source checkpoint db460ac3720c6e430ca7ade38984b6ccda7fbc07. The separate post-pilot reference self-test verified the above friction corrections (actual seven-function note, hover/delete, native kit-relative path and optional exact-SHA focus return); zero observer/driver errors, real partial preserved. Abort-only host closed with no score. It was not a new agent comparison.
