# TraceGlint Beta-1 — frozen independent diagnostic benchmark

**Scope:** Independent diagnostic evaluation of the published Beta-1, limited to the matched tasks and measurement scopes below. Exact publicly downloaded v0.1.0-beta-1 native binary (5,316,096 bytes / 5.316 MB / 5.070 MiB), commit 066c619556b91e2b0c49c12cb4fcb0797eaff526, SHA-256 b9cd1057d68c6034d07097a18f1aaa4fc145a7e8aae2d6258b0d283b98480e8f. Official Chrome DevTools MCP 1.17.0 (cached installed version). Actual Codex gpt-5.6-luna / low. Windows x64, Ryzen 9 5900HX, 16 logical CPUs, 33,719,418,880 bytes RAM, Node 24.15.0.

Each independent arm starts fresh with the same model/effort, matched task and independently computed hidden truth. No model forced to choose Glint. Trials serial, first order randomized with reverse repeat. No paid API, no bypass, no source/tool changes. Read-only diagnosis, NOT full source repair. Earlier Alpha and pre-release Beta gates excluded. Shared fallback where used remains available equally; the official comparator retains its ordinary in-scope tools. Isolated injected faults are not upstream production defects.

## All matched families — strict figures

Negative Δ = TraceGlint lower. Sums of equally qualified pairs, not a universal average and no statistical confidence claims; incomplete pair excluded from strict ratio but shown below.

| Family | Strict pairs / attempted | Exact checks each (strict only) | Actual model tokens TG / official | Δ tokens | Invocation time TG / official | Δ time | Calls TG / official |
|---|---:|---:|---:|---:|---:|---:|---:|
| Network 3 | 2/2 | 16 | 125,301 / 217,453 | -42.38% | 97.595s / 102.490s | -4.78% | 2 / 6 |
| Network 24 | 1/2 | 8 | 63,932 / 98,403 | -35.03% | 43.123s / 52.784s | -18.30% | 1 / 3 |
| Network 96 | 2/2 | 16 | 126,110 / 200,673 | -37.16% | 98.153s / 99.428s | -1.28% | 2 / 6 |
| Network 384 | 2/2 | 16 | 149,047 / 216,169 | -31.05% | 87.132s / 117.927s | -26.11% | 4 / 5 |
| Aevia | 2/2 | 22 | 328,845 / 370,942 | -11.35% | 138.062s / 130.932s | +5.45% | 9 / 4 |
| Performance | 2/2 | 32 | 218,555 / 489,359 | -55.34% | 100.221s / 176.853s | -43.33% | 6 / 77 |
| Heap | 1/2 | 13 | 165,470 / 359,453 | -53.97% | 64.541s / 97.152s | -33.57% | 6 / 14 |

Across 12/14 strict comparable pairs (all 28 independent model sessions retained), the descriptive task-mix sum is 1,177,260 vs 1,952,452 tokens (-39.70%) and 628.827 vs 777.566 seconds (-19.13%). 11/12 lower total tokens; 9/12 lower invocation time; 9/12 both lower. This weighted mixture is not a general population estimate.


## Each actual pair (retain wins, losses, and incompletes)

| Family / trial | Order | Strict comparison | Total tokens TG / O | Δ | Uncached input TG / O | Time TG / O (s) | Δ | Calls/Error TG / O |
|---|---|---|---:|---:|---:|---:|---:|---:|
| Network 3 1 | O→TG | strict-pass | 54,888 / 109,086 | -49.68% | 19,145 / 20,018 | 43.062 / 47.217 | -8.80% | 1/0 / 3/0 |
| Network 3 2 | TG→O | strict-pass | 70,413 / 108,367 | -35.02% | 16,935 / 19,798 | 54.533 / 55.273 | -1.34% | 1/0 / 3/0 |
| Network 24 1 | O→TG | strict-pass | 63,932 / 98,403 | -35.03% | 12,183 / 18,093 | 43.123 / 52.784 | -18.30% | 1/0 / 3/0 |
| Network 24 2 | TG→O | incomplete-or-unequal | 80,134 / 96,676 | n/a | 20,271 / 17,309 | 44.778 / 62.069 | n/a | 1/0 / 3/0 |
| Network 96 1 | TG→O | strict-pass | 71,223 / 99,362 | -28.32% | 27,305 / 19,796 | 56.661 / 50.049 | +13.21% | 1/0 / 3/0 |
| Network 96 2 | O→TG | strict-pass | 54,887 / 101,311 | -45.82% | 9,158 / 20,952 | 41.492 / 49.379 | -15.97% | 1/0 / 3/0 |
| Network 384 1 | TG→O | strict-pass | 74,584 / 107,757 | -30.79% | 9,603 / 27,832 | 42.495 / 49.313 | -13.83% | 2/0 / 2/0 |
| Network 384 2 | O→TG | strict-pass | 74,463 / 108,412 | -31.31% | 9,563 / 28,023 | 44.637 / 68.614 | -34.94% | 2/0 / 3/0 |
| Aevia 1 | TG→O | strict-pass | 153,937 / 199,294 | -22.76% | 25,424 / 21,908 | 68.639 / 65.843 | +4.25% | 4/1 / 2/0 |
| Aevia 2 | O→TG | strict-pass | 174,908 / 171,648 | +1.90% | 22,920 / 31,933 | 69.423 / 65.089 | +6.66% | 5/1 / 2/0 |
| Performance 1 | O→TG | strict-pass | 115,342 / 238,694 | -51.68% | 23,936 / 50,521 | 53.525 / 88.545 | -39.55% | 3/0 / 46/0 |
| Performance 2 | TG→O | strict-pass | 103,213 / 250,665 | -58.82% | 20,911 / 47,714 | 46.696 / 88.308 | -47.12% | 3/0 / 31/0 |
| Heap 1 | TG→O | strict-pass | 165,470 / 359,453 | -53.97% | 23,667 / 27,762 | 64.541 / 97.152 | -33.57% | 6/3 / 14/0 |
| Heap 2 | O→TG | semantic-pass-with-broker-confound | 144,883 / 239,261 | -39.45% | 30,340 / 37,076 | 55.158 / 73.459 | -24.91% | 6/3 / 10/0 |

**Unequal strict scores:** Network 24 pair 2: TG 8/8, official 7/8; failed checks TG none, official failurePath. Strict comparisons excluded; all actual costs and original answers remain in private receipts.

**Timing and token interpretation.** Actual model usage sums Codex JSON usage events: total=input+output; cached input is subset of input, reasoning output is subset of output, not counted twice. Uncached input is input minus reported cached input. Underlying system/skills context and repeated contexts are counted, not mechanically subtracted; actual global Skill compression notices differ across sessions. No API price/cost claim. Invocation wall time includes model/tool waits, excludes separately recorded preparation/capture, not pure model latency. Network per-arm prep = attach/arm, actual action, and seal; Performance and Heap include common browser capture separately; Aevia common preparation already includes its shared capture (do not add twice). Observer output byte counts are NOT tokens. Exact durations, raw usage fields, method choices, errors, schema/payload bytes, preparation and receipt identities in chart-data.json / .csv. Read-only script access had prior platform refusals; no actual complete-repair/Python model-token comparison.

**Task differences.** Performance: real pinned TodoMVC 640-item toggle + clear, genuine standard Chrome recording, same exact file within each pair, four half-open renderer-main instrumented wall windows. Official ordinary performance analysis plus equal shared unaggregated span fallback, freely selected. Aevia: real isolated two-client Aevia Go backend, actual frozen frontend artifact, controlled gateway interruption/rejected retry/reconnect and real SQLite/UI proof. Shared identical CDP WebSocket frame metadata fallback; globally partial HTTP capture stays partial, transport proof scoped. Network: real local synthetic report dashboard, matched seed and exact server/cache/Console oracle, normal network/console tools. Heap: new intentional lifecycle fault on upstream TodoMVC, same-page explicit GC and same three immutable standard V8 snapshots, raw V8 counts and strong-root path; native actual CLI adapter, not native Heap MCP. Legitimate native code 5 with unknown verdict was misclassified by the benchmark broker on two Compare calls per arm; original strict results remain unchanged. Supplemental digest/raw-count audit can verify actual class evidence but is not in strict pooled rows. No assumption equating projected retained size to DevTools retained size.

## Separate resource / tool-layer measurements

The public binary is 5,316,096 bytes; native daemon resource measurement must not be compared to the entire Chrome GUI. The exact same binary pre-publication M33 qualification (not a new sprint sample) on four matched stdio protocol runs had idle daemon working set 5,894,144 B/private 962,560 B; combined native daemon + native adapter sealed working set 14,782,464–15,470,592 B/private 3,104,768–3,792,896 B vs the **TraceGlint Node legacy adapter** + same daemon WS 89,890,816–95,219,712 B/private 93,163,520–99,241,984 B (not Chrome DevTools MCP). Browser and test client excluded; summed working sets can double-count shared pages. Receipt m33-native-mcp-1798892706431.json SHA C44421056D45B2C9576EAC87B7B4BE1462EC03588DEB29AB92F20297DF5DAB10.

- Larger real standard Chrome Trace trial 1: 21,822,899 bytes, 45,354 records, 8 true UI actions, exact receipt beta-sprint-larger-real-1798895508272-61d32d58.json SHA 1266119103def1667486f2caaed9818703fc4bc02f939ebc9cbbb223913d1eaf. Qualification or measurement failure retained; no comparative claim.
  - python: all windows correct, ready 336.55ms, query 11.95ms, close 10.76ms, controlled work 359.27ms, OS peak WS observed 111,349,760 B; private bytes sampled while child alive, not peak.
  - native: not qualified; ready/query/close/controlled work and peak working set were not measured in that failed attempt.

- Larger real standard Chrome Trace trial 1: 21,822,899 bytes, 45,354 records, 8 true UI actions, exact receipt beta-sprint-larger-real-1798895640728-51c68151.json SHA 41db6fa27cedbb8066a00eadf46c4b656f4340316396c95467bac512f253527b. Both deterministic tools matched all numeric windows; tool-only, no model tokens.
  - python: all windows correct, ready 317.26ms, query 10.95ms, close 10.26ms, controlled work 338.47ms, OS peak WS observed 111,448,064 B; private bytes sampled while child alive, not peak.
  - native: all windows correct, ready 151.6ms, query 1.1ms, close 1.26ms, controlled work 153.96ms, OS peak WS observed 5,500,928 B; private bytes sampled while child alive, not peak.

- Larger real standard Chrome Trace trial 2: 21,713,984 bytes, 45,280 records, 8 true UI actions, exact receipt beta-sprint-larger-real-1798895644019-0f59e61a.json SHA 92354d6c39a0d0d5c9d4b744af1c600c307f453052f3a3afb58659d0c0deb6e2. Both deterministic tools matched all numeric windows; tool-only, no model tokens.
  - native: all windows correct, ready 161.41ms, query 1.28ms, close 1.5ms, controlled work 164.2ms, OS peak WS observed 5,513,216 B; private bytes sampled while child alive, not peak.
  - python: all windows correct, ready 318.9ms, query 10.84ms, close 9.69ms, controlled work 339.42ms, OS peak WS observed 111,767,552 B; private bytes sampled while child alive, not peak.

- Matched actual installed official-vs-native resource control receipt beta-sprint-resources-1798895673478-c89671bc.json SHA 9c3e749f175353e7891922ac8e0a9f2b4ed2668b7a6aa83454514f5f05ff39ae (all six actual rows qualified).
  - official sample 1: retained observer WS 127,188,992 B / private 139,276,288 B; browser private change 5,312,512 B, actual workload 134.99ms. Browser and observer explicitly separate; tiny browser deltas not generalized.
  - control sample 2: retained observer WS 0 B / private 0 B; browser private change 6,615,040 B, actual workload 137.62ms. Browser and observer explicitly separate; tiny browser deltas not generalized.
  - native sample 3: retained observer WS 13,647,872 B / private 2,535,424 B; browser private change 7,045,120 B, actual workload 135.84ms. Browser and observer explicitly separate; tiny browser deltas not generalized.
  - native sample 4: retained observer WS 13,635,584 B / private 2,514,944 B; browser private change 7,118,848 B, actual workload 122.64ms. Browser and observer explicitly separate; tiny browser deltas not generalized.
  - control sample 5: retained observer WS 0 B / private 0 B; browser private change 6,803,456 B, actual workload 133.11ms. Browser and observer explicitly separate; tiny browser deltas not generalized.
  - official sample 6: retained observer WS 128,032,768 B / private 139,665,408 B; browser private change 7,999,488 B, actual workload 124.91ms. Browser and observer explicitly separate; tiny browser deltas not generalized.

## Reproduction and evidence

Download [chart-data.json](chart-data.json) or [chart-data.csv](chart-data.csv); inspect the [complete paired chart](assets/benchmark-beta-1-all-pairs.svg). For the 24-request reverse pair, official answered the correct category label but omitted the required absolute URL path prefix; preserve the 7/8 literal-path strict result. The initial six-window genuine 21.823MB trace native call hit the intentional output budget (actual ARTIFACT_LIMIT/exit2, same-file probe f08453a0...), despite successful one-read indexing. Documented two batches of three from the same index returned all six exact numeric windows and partial close (exit5); a separate supplemental timing on the identical input and a fresh reversed-order recording are shown above. No budget or product change. Browser capture remains shared/separate; ordinary Python can still answer all six in one batch.

Chart-ready sanitized JSON SHA 39817552f57a2db8839098e89df22c996f4ec68a6eda8c9dd013d3c1a055b721. Raw exact receipts verified by the report script; names and SHA-256 per arm/pair in exported records. Raw recordings/heaps preserved gzip losslessly with original/archived hashes. Raw browser evidence and private run state are local only; no user production data or credentials / source paths in shareable chart. Actual scope and task seed data remain available privately. Aevia source is committed isolated Go archive and separately frozen existing dist, not a newly claimed frontend rebuild.

Experimental setup: use the verified public Beta-1 binary and exact official MCP 1.17.0, Node 24.15.0, owned isolated Chromium profiles, and Codex 0.146.0 with the same model/effort and fresh read-only ephemeral sessions. Keep task, evidence access, comparator tools and hidden-oracle scope matched; run the scheduled arms serially and retain every failure. The original [benchmark plan](benchmark-plan.json), [dashboard schedule](dashboard-schedule.json) and [supplemental heap evidence audit](heap-supplemental-audit.json) record the comparison design and scoring qualification. The original raw browser captures, model transcripts, and private workload harness are not published; this is a public result/visualization reproduction package rather than a turnkey rerun of each independent model session.

Rebuild the public charts from the released sanitized summary data, without a browser or model:

~~~sh
node docs/chart-source/recompute-chart.mjs
python docs/chart-source/generate-visuals.py
python docs/chart-source/localize-zh-CN.py
~~~

The source data include the compact [resource, trace and demo measurements](chart-source/visual-source-data.json). The chart scripts reproduce the plotted values; the receipt identities and hashes in the exported data preserve provenance of the recorded observations.
