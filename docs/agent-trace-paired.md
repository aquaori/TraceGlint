# Six questions, one 500 MB trace: an independent matched workflow

A developer rarely knows every question before inspecting a trace. We asked
two independent agents, with the same dispatched model/configuration and
time allowance, six progressively disclosed, unfamiliar questions about
one actual synthetic standard Chrome Trace Event JSON file (500,209,419
bytes; SHA-256 cb640edeba80bbfc86c008e81dc974d34caa59a9955bf69062a16502160f5f7c).
Both received the same raw input, prompts and mathematical oracle, could
write ordinary Node/Python analysis scripts, build their own index/cache or
keep a persistent process. Only one arm also received TraceGlint, its SDK
and public documentation. That agent was free to use generic scripts
instead; a native query was not imposed. This was **one** randomized
sequential pair (generic first, TraceGlint second), not a population
benchmark. The same full streaming file-hash check preceded each arm and
may warm OS cache; we did not flush global caches. No production trace,
paid service, personal data or official DevTools MCP trial is involved.

The generic agent wrote a 3,590-byte Python streaming JSON decoder with
SQLite storage and an interval index. It read the raw file once for the
full parse/index (plus an earlier 4 KB schema sample), then made six
separate Python query invocations against its own cached SQLite index;
it did **not** rescan the raw file for each question. The TraceGlint
agent independently chose one persistent native trace-workbench (128 MiB
index budget), no authored analysis script or durable cache. Both agents
answered all six questions exactly according to independent interval,
overlap, per-kind and largest-task arithmetic, including a worker without
RunTask and an empty partial window. Neither answer set established
CPU time or causality.

| Measured result | Agent's generic Python + SQLite | Agent's TraceGlint workbench |
| --- | ---: | ---: |
| Independently exact answers | 6 / 6 | 6 / 6 |
| Metered analysis process invocations | 8 | 1 |
| Full index build / initial ready | 53.279 s | 4.606 s |
| Existing index query response | 0.182–0.984 s per Python invocation | 0.139–0.456 ms per interactive line exchange |
| Authored analysis-script file | 3,590 B (plus 53 B inline schema sample) | 0 B |
| Derived index disk file | 243,232,768 B | none |
| Sampled combined private bytes (analysis process tree, peak) | 769,015,808 B | 88,793,088 B |
| Largest individual observed OS working-set peak | 775,704,576 B | 93,499,392 B |
| Host ready to first submitted answer | 146.069 s | 78.088 s |
| Host ready to all six submitted answers | 187.208 s | 168.847 s |
| Time between first and final submitted answers | 41.139 s | 90.759 s |
| Metered stdout bytes | 6,276 B | 7,303 B |

The process startup/query numbers are deliberately labeled differently:
generic includes the startup and shutdown of its selected separate Python
query command; native has a live index and six actual sequential stdin/
stdout exchanges. These are useful workflow observations, not a claim
about the optimal query algorithm or a sweep of implementations. The
native workbench's index payload was 82,570,872B (agent's native ready
receipt reported one source read); it had no durable cache and no extra
raw analysis scripts. The meter recorded the real invocation and line
timing, and the hidden scorer independently matched all submitted
answers. Native raw output was not all retained; the agent transcribed
the exact answer fields. The generic script and answer files were
retained. Windows process-tree sampling is not an exact unsampled peak;
shared working sets can double count and the very short invocations can
have no useful memory sample.

There were real tradeoffs: TraceGlint got past initial setup materially
sooner, used a much smaller observed memory footprint, removed the need
to author the general parser/index script and made repeated native
windows very cheap on this workload. However, its later answer submissions
took **longer**, likely including manual result transcription and agent
interaction; the whole paired host interval was only about 10% shorter.
It also emitted more stdout, not less. The generic agent reported an
initial local sandbox/tunnel interruption before succeeding. The native
agent's Windows pseudo-terminal forwarded Ctrl-Z as a literal invalid
JSON frame during teardown after all six answers; it reported
INVALID_INPUT and exit 1, whereas the independent native process meter
actually recorded exit **2**, not a normal partial-session close. All
prior answers were correct and all associated analysis processes exited.
The native workbench's entire 121.733s process lifetime included the
agent's pauses, not computation alone.

Actual model tokens, model-only time and all uninstrumented tool calls are
unavailable. Script bytes and command output bytes are not token counts.
The first and last host times include delivery, agent work, driver and
actual local commands. The two arms' approaches were chosen by their
agents; a more sophisticated generic script may yield different results.
This one large-file matched case is evidence for the **practical utility
of a reusable bounded timeline workbench**, not for universal speed,
general superiority, unique analysis capability or a competitor-product
ranking. Both agents solved the task.

The exact tested Windows native binary SHA-256 was
`b5410aba2aba771979cf73c9d5b576a2c502ec389af0e64ceec339b38d21afeb`.
The [matched experiment harness](../lab/m66-trace-matched.ts) constructs
the standard synthetic file, measures ordinary tool processes and scores
both arms with the same independent interval oracle. The small prior
qualification (8 MB) verified native/Node/Python meter, actual sequential
stdin/out and answer transport, separately from the formal pair. One
short qualification process exited before memory sampling began; the
meter reports that as unavailable, not zero. The completed trial's shared
500 MB source and temporary kits were removed after process exit; the
reconstructible 243 MB SQLite cache was also removed after recording its
SHA-256. Compact answer/summary/analysis script, independent oracle,
generator parameters and metering receipts were kept. No second formal
pair or additional performance claim is implied.

A later development fix, separately verified, permits the exact JSON
stdin frame `{"op":"close"}` instead of relying on Windows PTY Ctrl-Z
translation. Real direct PTY and proxy PTY closed with reason=requested;
the latter preserved the actual native exit5 for partial evidence. The
old paired result above retains its original failure and exact binary,
not a new measured outcome.
