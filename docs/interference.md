# Page interference: capture is not free

TraceGlint's small native process is not evidence of zero page overhead. Extra Chrome DevTools Protocol (CDP) instrumentation can add browser-side work even when the receiver retains no payload. Use an idle connection and arm a short, targeted capture around a reproduction instead of assuming that a full event stream can run indefinitely without consequences.

## Reproduce

On the Windows test host, select the optimized executable with TRACEGLINT_BIN and run node lab/m16-interference.ts. Set TRACEGLINT_M16_PACED=1 for the second schedule. Neither experiment accesses a daily browser or a real service. Both use headless Chromium, a disposable profile per block, a local no-cache server, deterministic 640×360 Canvas drawing and DOM count updates with separately verified response completion, and the same Playwright driver in each arm.

Four fresh blocks use balanced arm orders and alternate load order. All four modes run the *same fixed operations* in each block:

- off: no additional observer beyond the common driver and metrics connection.
- attached: real TraceGlint daemon attached and bound, no capture.
- CDP sink: separate Node process enables Page, Network and Runtime domains as the ordinary capture does, parses and counts CDP events, retains no payload. Measures a protocol consumer, not pure instrumentation cost.
- capture: actual TraceGlint CLI arms normal bounded metadata capture, then seals after measured action.

Each load has 20 fetches/240 console calls or 120 fetches/4800 console calls. In the burst experiment each is distributed over 60 animation frames (roughly 0.25 s without additional observer); in the paced experiment over 240 frames (roughly 1 s), keeping the total request/log counts fixed. The two schedules have different total drawing work, so compare arms within each schedule only. No repeated large imports, prolonged stress or battery test. Median of four per-arm observations; deltas are within each independent block then summarized, not subtraction of aggregate medians. Frame and fetch metrics come from page performance.now/requestAnimationFrame. Browser CPU and process memory come from matched Chrome process IDs (unknown if the inventory changes); before/after samples, not sustained peaks. The Node sink's separate CPU and memory are reported rather than charged to the server/driver. Browser working-set sums can double-count shared pages. Raw compact receipts retain all frame/response timings and process snapshots locally.

## Observed on one Windows x64 machine, Chrome 159.0.8154.113

Tested 2027-01-01 with the exact M15 local optimized executable (3,103,744 bytes, SHA-256 f3a09a14c910981cf3825d5c5ec1c6bedee20a21682020c5aa04a71b6d5a4c00). These are **local empirical results, not a general "overhead below X%" promise** or comparison of full native DevTools panels. Headless rAF in these runs was approximately 240 Hz, not a typical 60 Hz display.

| Schedule/load | Mode | Page completion median (ms) | Paired change vs off (ms) | Frame gap P95 (ms) | Request latency P95 (ms) |
|---|---|---:|---:|---:|---:|
| burst ordinary | off | 246.30 | — | 4.25 | 2.25 |
| | attached | 247.50 | +0.50 | 4.30 | 1.90 |
| | CDP sink | 248.75 | +1.75 | 4.30 | 1.90 |
| | capture | 246.00 | -0.05 | 4.30 | 1.70 |
| burst high | off | 252.10 | — | 4.30 | 7.85 |
| | attached | 254.45 | +3.65 | 4.30 | 9.25 |
| | CDP sink | 349.50 | +98.70 | 8.40 | 19.70 |
| | capture | 359.45 | +108.45 | 8.40 | 21.60 |
| paced ordinary | off | 996.25 | — | 4.30 | 2.05 |
| | attached | 999.10 | +1.70 | 4.30 | 2.00 |
| | CDP sink | 999.70 | +3.50 | 4.30 | 2.10 |
| | capture | 998.10 | +0.65 | 4.20 | 2.05 |
| paced high | off | 998.35 | — | 4.30 | 2.40 |
| | attached | 999.10 | +0.95 | 4.30 | 2.20 |
| | CDP sink | 998.45 | -0.10 | 4.30 | 3.85 |
| | capture | 999.50 | +0.75 | 4.30 | 2.85 |

Burst high capture is slower in all four pairs (+67.8 to +172.9 ms) and roughly doubles frame gaps at P95. The raw sink shows a similar frame-gap change, consistent with substantial CDP collection/transport cost, but this does not prove precisely which browser/client thread caused it. At the lower density of the paced high test, the same number of events fits into the frame schedule: all four paired completion deltas are between -2.2 and +4.7 ms. **CPU is not zero even without visible timing degradation.** Browser CPU paired deltas in high burst were +0.797 cumulative CPU seconds for capture and +0.727 for sink (4 valid pairs); paced high +0.516 and +0.953 respectively. Observer CPU medians were 0.102 s (native) versus 0.594 s (Node sink) for burst high, 0.219 versus 0.766 s for paced high. Sample windows include a 100 ms settling interval and OS measurement, so absolute CPU differences are noisy and are not per-frame timings. Native loaded observer working set in high load about 12.36 MiB/private 7.76 MiB, compared with ordinary roughly 6 MiB and attached idle ~5.52 MiB. No browser CPU/thermal/battery estimate for hours-long observation.

Every ordinary run retained all 240 console and 20 network observations with zero drops. Every high TraceGlint run retained 4096 console records, explicitly dropped 704, and retained 120 network requests; partial/unknown is mandatory. At these rates, memory bounds protect the receiver but do not by themselves stop Chrome from emitting events, and sealed history is not a recorder of everything that happened forever.

## Practical policy

A connected but inactive daemon is preferable for most of an investigation; active scopes should be bounded in time, events and memory. Turn on only the capabilities needed for a question (e.g. a short network/console metadata run rather than compound projections or profiling by habit). Start before the action and seal promptly. Do not infer absence from a disabled domain, retention loss or unarmed interval. Broad continuous collection, autonomous start/stop and live spike response require further explicit scope and interference validation. A page may already have little performance headroom even when the event rate is much lower than this fixture.

## Follow-up: explicit single-domain capture

The January 1 selective-domain fixture reuses the burst workload above, with four fresh profiles and balanced arm orders (off, both domains, Network only, Console only) rather than a separate CDP sink. Reproduce with TRACEGLINT_M20_SELECTIVE=1 and lab/m16-interference.ts using the exact native release. Pixel, completed frame, actual HTTP server hits and page output oracles are unchanged. Page.enable maintains the document fence; only the chosen Network or Runtime domain is enabled. Ordinary load (20 fetches/240 logs) had four valid paired completion deltas of median +0.15 ms for both, +0.10 ms for Network only, -0.45 ms for Console only (ranges near the baseline variation). High burst (120 fetches/4800 logs):

| Scope | Median page ms | Median paired delta vs off, ms | Frame P95 ms | Request P95 ms | Paired browser CPU s | Native WS/private MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| off | 252.65 | baseline | 4.30 | 5.05 | baseline | not running |
| both | 336.65 | +83.20 | 8.40 | 18.80 | +0.680 | 12.38 / 7.79 |
| Network only | 256.50 | +3.05 | 4.30 | 14.20 | +0.328 | 6.15 / 1.40 |
| Console only | 306.50 | +54.05 | 8.40 | 16.55 | +0.469 | 11.89 / 7.38 |

Network-only completed all 120 selected requests with no collection gaps/drops, did not subscribe to console, and explicitly returned null for unobserved console counts. Both and Console-only deliberately reported 704 dropped logs; both retained all requests, while Console-only has no observed network counts. Across four high-burst pairs, Network-only page completion deltas were -1.7 to +10.1 ms; both +59.4 to +155.4 ms; Console-only +51.7 to +70.9 ms. Native CPU medians were 0.016 s, 0.195 s and 0.125 s respectively (Network-only, both, Console-only). Browser CPU and HTTP latency are still appreciable in Network-only; it is not a zero-overhead guarantee. This is a single synthetic headless real-browser workload with console-heavy bursts, not a general benchmark or all-day monitoring experiment. Memory and CPU collection methods have the same limitations as the first experiment.

Choose this mode only when the question does not require the other domain; it preserves accuracy on what is selected rather than silently reducing the evidence. CLI, SDK, MCP and portable case assertions intentionally distinguish unobserved from observed zero. No new automatic background subscription is enabled.
