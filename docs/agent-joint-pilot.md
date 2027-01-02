# One unfamiliar joint investigation: worker, page and durable state

This post-alpha-2 independent single-arm pilot used an intentionally authored
TypeScript inventory-transfer fixture running real Chromium (main page plus
new Dedicated Worker, another same-origin isolated warehouse), real local
HTTP and SQLite. It is **not** an Aevia or production defect, not a repeated
model comparison, and not a claim of superiority. Native development binary
SHA-256 `95e3d7a556fa99b81c080361943a065aa07b360d33ed1e0c2a87e933c155aa16`,
4,796,928 bytes, engine checkpoint `370f687`.

The isolated qualification first independently reproduced the defect and
verified a reference repair against five server-response cases. A new
independent agent then received only the separate editable application, CLI,
SDK, regular documentation, neutral actual UI action driver and one task.
It did not see the development checkout, qualification, injected cause,
reference repair or private scorer. It could use CLI, Glint, SDK or MCP as
preferred. Actual business/renderer truth was checked separately by the host,
without depending on TraceGlint's conclusions.

| Actual observation | Before | Agent repair retest |
| --- | --- | --- |
| Selected worker `POST /api/commit` | 204, then 409 | 204 only |
| Main-page availability GET (observed status, terminal incomplete) | 200 | 200 |
| Observed Console warnings | 1 | 0 |
| UI / LocalStorage quantity, revision | 13, 6 (needs review) | 11, 7 (confirmed) |
| Independent SQLite quantity, revision / actual moves | 11, 7 / 1 | 11, 7 / 1 |
| Real reload UI and storage | 11, 7 | 11, 7 |

Selected worker metadata was independently complete only within its witnessed
scope; overall page/Console capture remained partial. The agent correctly
reported observed values without claiming absence of additional page events,
separated the other warehouse and did not substitute the worker bootstrap
wire status for its unknown effective status. Before/after reported values
matched independent facts. Sixteen saved native JSON receipts matched actual
instrumented wrapper output digests, with independent UI driver receipts as
separate evidence.

The independent agent diagnosed that only HTTP 200 was classified as success,
so valid bodyless 204 was retried with the same operation; 409 then left the
UI stale. The actual conflict response body/reason was not observed. It
changed only `app/protocol.ts`: all 2xx succeed; retry only selected transient
5xx responses. No app source outside the allowed file changed. Independent
post-repair public and hidden real-browser/SQLite tests **5/5 passed**:
204, 201, 409 with no durable mutation and no retry, 503 then 204 using one
operation key, and 200. Each included independent peer action, UI/storage,
SQLite state and actual reload. No real upstream checkout was modified.

## Evidence of use, not a latency/token benchmark

The agent **chose separate CLI reports/queries**, not dynamic Glint, SDK or
MCP. There were 31 actual instrumented CLI calls, of which 9 were
capability/help discovery, plus an unused capture probe (no action, safely
detached). Eight exited 5 for honest partial capture/query results, not
invalid commands; no other nonzero exit was recorded. Eight real driver
operations succeeded. The native wrapper recorded 1,212.34 ms of aggregate
command wall time and 35,066 output bytes; this is not total agent task time,
browser time, or model tokens. Model token usage was unavailable. The agent
reported an initial connector issue resolved via the authorized executor,
not a TraceGlint command failure. User-visible friction is still substantial:
several discovery lookups and separate reports, even after the common Glint
source kernel was added. We cannot claim the new composition layer was
naturally adopted or produced a comparative advantage. Improve discovery and
whole-task ergonomics without forcing the DSL.

Reproduction: `lab/m59-joint-holdout.ts --self-test` on the verified local
native binary performs the real qualification and reference repair oracle;
formal run presents a fresh isolated kit. The recorded formal trial is local
compact evidence; original raw private session credentials were not logged.
The independent temporary browser/SQLite host was closed, duplicate kit
removed and small actual evidence/repair provenance retained. The synthetic
fixture source and evaluator now live in the repository for reproducibility,
so a future independent blind trial must use a new hidden defect.

After this trial, the existing CLI `query RUN TEXT` was extended to accept an
inline sealed Glint program (no separate file) through the same compiler as
`run RUN FILE`. This reduces a concrete authoring step; the prior agent did
not have this entry point and its measured behavior is not retroactively
changed. No adoption or efficiency improvement is claimed yet.
