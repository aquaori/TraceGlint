# One independent six-round large-trace investigation

Independent single-arm development pilot, **not a competitor benchmark** or
production performance incident. A fresh agent with no prior implementation
context received an ordinary standard Chrome-format trace and six sequentially
disclosed questions, the previous visible answer, the candidate executable and
short neutral documentation. It could choose the CLI/workbench, SDK or write
its own analysis. The workbench and Glint were not mandatory. The hidden
evaluator was hosted separately; the raw trace was synthetic, not a capture of
a real application or real CPU profile.

Exact local M60 packaged Windows executable: 4,797,440 bytes, SHA-256
`114e6b0bc0639e594df7b992ebe78f3f4774cb74cce90a2d215b5e29d06bd2cb`.
The formal randomized trace was 500,209,520 bytes (500.210 MB / 477.04 MiB),
5,079,340 records, SHA-256
`798384ed5372eb72a62b8e2eb99a68b3343b4f53c8faf1ac96db94b700d7ec00`.
A private streaming rehash at scoring confirmed the input was unchanged.
A smaller independent SDK and ordinary JSON-count qualification preceded
the trial; it was not included in the formal workflow.

## Results

The agent voluntarily chose a single native `trace-workbench FILE --memory-mib
128` invocation for all six questions. The independently generated interval
clipping/union oracle matched all six submitted answers exactly:

| Round | Recorded window | Intersecting spans | Instrumented wall union (us) | Largest RunTask (us) |
| --- | --- | ---: | ---: | ---: |
| 1 | First named renderer action | 216 | 38,727 | 1,420 |
| 2 | Narrowed renderer interval | 128 | 23,159 | 1,420 |
| 3 | Same-process dedicated Worker | 69 | 38,401 | unavailable |
| 4 | Late named renderer action | 156 | 28,392 | 1,420 |
| 5 | Further narrowed window | 33 | 6,350 | 1,420 |
| 6 | Empty outside recorded data | 0 | unavailable | unavailable |

The last answer was correctly partial, not a claim of zero activity. These
are instrumented trace spans, not CPU attribution or proof of causality.
The meter independently observed one process/invocation, eight output lines
(ready, six reports, closed), 7,323 stdout bytes, no stderr or spawn error.
The agent reported one source read, sequential query IDs 1–6, an 82,570,872B
payload/index, and EOF closure. Submitted answers were transcribed from its
actual observations; full raw workbench output was not retained. The native
exit code 5 reflects the last partial question.

- Time to native ready stdout: **4.381 s** (including construction/open).
- Peak observed working set 92,848,128B (**88.55 MiB**); sampled private
  bytes 87,506,944B (**83.45 MiB**); 661 samples about every 150 ms, one
  native process; the wrapper's own PID and native PID were not double-counted.
- Workbench process lifetime 113.14s includes the agent's pauses.
  Host-ready to first submitted answer was 78.245s; all six answers took
  161.110s. Disclosure-to-answer times were 35.216, 16.929, 17.167, 15.223,
  17.081 and 16.465s, including the agent, host and tool work. These are not
  isolated query execution times. The meter inherited stdin, and did not
  measure per-query send/receive latency independently.
- One metered native invocation; no self-authored analysis script reported.
  Uninstrumented host-driver, documentation and shell calls, actual model
  tokens and model-only elapsed times are unavailable. Output bytes are
  not tokens. Initial wrong help-topic lookup was reported separately.

All owned native processes were confirmed gone. The original 500 MB file
and temporary kit were removed, leaving only compact receipts/answers.
The reproducible randomized synthetic experiment and independent evaluator
live in `lab/m61-trace-holdout.ts` (Windows test meter).
`node lab/m61-trace-holdout.ts --self-test` performs the small qualification
using an explicit trusted TRACEGLINT_BIN and does not establish an independent
formal result. The full trial requires a separately dispatched unfamiliar
agent; the evaluator must not be revealed until answers are submitted.

This shows that the workbench was discoverable and useful to **one** agent
on a genuinely multi-question task. It does not show a general agent success
rate, advantage over DevTools MCP or CDP scripts, model-token reduction, or
real-world performance improvement. Existing deterministic same-file timing
evidence in [large imports](large-imports.md) is a separate experiment.
