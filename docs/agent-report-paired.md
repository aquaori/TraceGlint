# A stale report after a cross-origin refresh: one paired Agent investigation

A report dashboard kept showing cached data after Refresh. We used a new
synthetic application with an actual separate loopback HTTP API, real
Chromium fetch/preflight, a named numeric localStorage cache, and an
unrelated same-origin page that performed its own successful request.
Neither agent had seen the application or the failure. Both received the
same application source, API contract, UI driver, task, hidden business
states, eight-minute allowance, independently initialized browser, and
the same dispatched model/configuration. They could edit only
`app/report.js`, use ordinary local analysis scripts, and read permitted
browser evidence. The selected page, named cache, and API origin were
explicitly authorized; changing browser protections, CORS server policy,
other apps or the neighboring page was prohibited. Random arm order was
official Chrome DevTools MCP first, TraceGlint second. This is **one**
matched, synthetic live-browser pair, not a real production bug or general
ranking.

The official arm used the actual locally installed Chrome DevTools MCP
1.17.0 with its pinned package integrity, official SDK client and existing
browser connection. The host exposed its real selected-page read/inspect
tools including list/detail Network and Console, snapshots and read-only
evaluation of the authorized cache; its normal raw header/error outputs
were not suppressed. Actual tool discovery and selection occurred before
the task; the list wrapper returned the resulting permitted schemas.
The native arm used the existing TraceGlint CLI with a host-bound page and
an explicitly included API origin, plus explicitly authorized numeric
cache projection; it could choose CLI, SDK or Glint, but voluntarily used
ordinary CLI. Both agents performed the same action via a normal shared
driver, could use their own authorized local analysis scripts or direct
read-only paths, and could inspect the editable source independently.
Neither wrote a separate observed analysis script.

## Actual diagnosis and independent repair

The editable client sent an extra `X-Report-Legacy: enabled` header.
The legitimate API permits only the exact report origin and
`X-Report-Client: dashboard`. In both independent browser reproductions,
OPTIONS returned 204, but the intended GET was blocked by the browser
and the selected dashboard never sent its GET to the API. The neighbor
really obtained its own 200; that was not evidence for the dashboard.
The page logged a warning, and its UI and cache stayed at revision 5,
total 12. The official MCP supplied the actual failing header names and
CORS console message. TraceGlint supplied the typed
`HeaderDisallowedByPreflightResponse` terminal, the correlated GET and
OPTIONS, null effective/wire GET status (no invented HTTP error), the
selected Console metadata and the named cache values. The native agent
read the source to identify the extra header and warning text, rather
than treating the metadata as an arbitrary raw message read.

Both agents independently removed only the extra header, resulting in
**byte-identical** repaired source (SHA-256
`01d1c114d346f5f86cb8ee24315d4ca0dc6f2f1b98f696f54ef19da86d20e070`).
Each fix preserved the required marker and normal failure handling. The
independent live oracle recorded the dashboard GET 200, no warning, UI
and storage revision 6/total 68, and a separate real reload preserving
both numbers. Both repairs subsequently passed an unseen successful
different-data case, an actual 503 retaining the old cache with a visible
failure state, and an unrelated third origin denied by actual preflight
403 with zero GET. Neither changed the server, policy, driver or any other
source. Both completed the action-specific observations before the separate
reload and read back the stored result; native sealed its capture first,
while official MCP remained connected. The host closed its own observers
and browsers after scoring.

The original automated scorer reported every requested evidence category
true except native after-Console: its zero-warning matcher incorrectly
required a row and did not recognize a complete empty selected source.
The raw `after-console.json` was independently matched to an actual
metered query (digest recorded in the original receipt). It returned
`source:"console.events"`, `sourceComplete:true`, `sourceStatus:"ok"`,
`status:"ok"`, selected Console enabled, matched/returned/console count
0 and rows[], pending/gaps/dropped/byteDrops all 0. The independent
browser oracle also recorded exactly zero warnings. Thus the absence is
witnessed, not guessed; the original false flag and raw receipt remain
unchanged. The harness's future matcher now requires the actual metered
complete source and the selected fixture's zero Console count; partial,
unobserved and nonempty sources do not pass an absence check. Both real
query digests and ten explicit negative variants of the corrected matcher
were separately tested; the historical paired receipts were not rerun.

## Measured workflow (one pair, not an efficiency ranking)

| Actual measurement | Official DevTools MCP | TraceGlint CLI |
| --- | ---: | ---: |
| Real repair + hidden behavior/authorization gates | pass | pass |
| Observer wrapper calls (including schema/arm/seal) | 15 | 12 |
| Nonzero/error observer statuses | 0 | 1 (correct partial report) |
| Separate metered script calls | 0 | 0 |
| Successful host driver calls | 6 | 8 |
| Metered response bytes | 14,113 | 11,705 |
| Setup before host ready | 546 ms | 92 ms |
| Sum of metered wrapper/CLI wall | 904.65 ms | 427.40 ms |
| Host ready to actual post-click network query | 63.362 s | 168.096 s |
| Host ready to final actual observer result | 93.643 s | 190.416 s |

The official wrapper included an 8,087-byte cached schema listing; the
remaining 6,026 response bytes were smaller than the native arm's total.
The official's underlying measured call-result sum was 382.89 ms;
native wall includes process startup, the executable and local IPC. These
are not comparable bare-engine timings. Native nonzero was specifically
`inspect failed-requests` exit 5: the HTTP error-status condition was
unknown because GET had no status, while the transport-failure row was
known with the precise CORS enum. A successful direct query then supplied
both request rows. The sealed capture itself was complete, not a failed
operation or a missed observation.

TraceGlint used fewer metered observer calls and smaller total wrapper
output, but was materially slower in both host intervals. Its agent
reported an initial local sandbox loopback ETIMEDOUT and approval latency
as well as possibly unmetered help; the harness does not measure these
separately or attribute the delay. It actually used two successful open
calls. The original scorer's first eligible result for the official arm
was an empty **pre-action** query at 62.892 s; the table instead reports
the post-click query containing the relevant request. No exact model
time, full shell count, output transcription/answer work, model tokens,
or comparable process-tree memory measurements are available. Both
agents were permitted normal source inspection, editing and shell work,
which was unmetered. Neither response bytes nor authored-source size are
model tokens. No claim is made about the optimal workflow, general
efficiency, competitor superiority or universal success rate.

The [reproducible local harness](../lab/m68-report-holdout.ts) requires
the existing isolated browser fixtures, the pinned official client and
MCP package in the lab caches, and an exact local development executable.
Actual qualification separately ran the selected preflight/Console/
storage observations in both tools plus the reference repair and hidden
checks. Test binary SHA-256 was
`4678322f1196fa2d7fd0132d55ae014ff7c47e795e17b45c52e8a126fb649203`.
The exact original trial harness SHA-256 (before the empty-Console
scoring correction) was
`eff7edc37a207785bdc521d1baf170ea769cd9e132d500c860a88245a14ba589`.
Raw results, two independently repaired sources, answers and compact
scoring receipts are retained locally; both temporary kits and admins
were removed after owner/process cleanup. No raw browser sessions or
private credentials are part of a distributed package.
