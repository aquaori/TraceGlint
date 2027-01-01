# Independent memory investigation pilot

Memory analysis is not a unique TraceGlint capability. The pinned official
Chrome DevTools MCP 1.17.0 exposes actual heap snapshot recording, summary,
class/instance diffs, retainer paths, dominators, object filters and cache
closure with its explicit memoryDebugging flag. A local script can also
analyze the authorized raw V8 format. This pilot compares real use without
withholding those normal alternatives.

## Qualification (not independent Agent results)

A pinned genuine MIT TodoMVC ES5 distribution receives a small responsive
full-title hint feature in an isolated copy. A deliberately faulty lifecycle
retains previously rendered view objects during route changes. This is a
plausible injected application defect, not an allegation about upstream
TodoMVC. Actual app data and visible state are the oracle, not a synthetic
allocation loop. The original store is in-memory; no reload persistence claim
is made.

On a dedicated same Chromium page, actual filter cycles (Active, Completed,
All) with 12 mixed items yielded independent Window resize-subscription
and exact raw V8 object counts **21 → 45 → 69 → 93**. A private reference
repair retained the intended 12 instances across all four snapshots.
The independently checked viewport hints, editing and individual removal
remained correct. Existing owned-page capture used explicit local raw consent,
explicit GC, 16 MiB raw cap and exact target/loader. Native census and projected
root reachability agreed with actual raw counts. The graph estimate is not
Chrome's full retained-size/dominator policy.

The actual installed official MCP's browserless
compare_heapsnapshots read the *same* two TG-recorded local files; its output
reported 93 versus 21, delta 72. Its broad first diff took 669 ms and a later
cached diff 42.5 ms on this run. Its own Node process had 81.08 MB working set
after connection, 279.80 MB after analysis, and 317.24 MB OS peak. Those are
not browser or whole-process-tree sums. The analysis scope includes more
graph/cache functionality than TraceGlint's exact-class count.

Separately the actual direct Chromium CDP and official take_heapsnapshot
tools each collected a before/after pair on the same existing page, with
explicit GC and no reload; both independently observed 21 → 93. Direct
capture took 223/235 ms and official 231/237 ms on this one case. The files
were different actual captures. The following analysis comparison instead
uses the exact same two direct raw files for each method (7,289,526 and
7,809,713 bytes), after closing the owned browser. Four sequential query
rounds, with alternating order, all return exact counts 21 and 93/delta 72.

| Method | Round times (ms) | Process memory evidence |
| --- | --- | --- |
| TraceGlint two native streaming exact-class census calls | 227, 216, 211, 211 | Separately measured after-file census OS peak WS 5,738,496 B, sampled private 1,961,984 B |
| Ordinary Node local JSON exact-count script on the pair | 126, 121, 113, 112 | Node max RSS 103.52–106.51 MB for the pair |
| Official MCP broad class-diff, cached after initial load | 516, 48, 45, 44 | Single official Node server OS peak WS 330,739,712 B after real attachment and graph analysis; excludes Chrome |

These are task-specific observations, not a performance leaderboard or
perfectly equivalent memory footprint: native validates structure and IDs
with bounded streaming; the simple script performs less validation and
temporarily materializes JSON; official MCP retains a broader parsed graph
and richer functionality. The official cached query is faster; the ordinary
script is faster than the two native invocations here. The native route has
a concrete small-memory result for exact-class census, not a universal speed
or heap analysis advantage. Peak memory metrics vary across the methods and
are not resident browser overhead. No Agent tokens are available.

Qualification artifacts were local synthetic user-safe raw files only; all
eight initial plus four matched files were deleted after hashing and compact
evidence retention (53,981,879 + 30,167,976 bytes). The reproducible tests
are lab/m42-memory-qualify.ts and lab/m42-memory-matched.ts. Windows x64
current native executable SHA-256
05a680f147d5c63cc6f634e5fa71f61b384ce3ff7bec6b7e1b33aba6ddddf004
(4,032,000 bytes), local development candidate not a new release.

## Independent pilot protocol

Three fresh independent Agents receive equivalent isolated copies, the same
public task, model and twelve-minute window, and ordinary source editing and
raw file analysis rights. Each receives only its tool-specific guide and
assigned kit, not the private scorer, known constructor, reference patch,
other agents or project source. This is instruction isolation, not an OS
sandbox claim. Browser modes are the normally supported dedicated Playwright
BrowserServer pipe (TraceGlint/direct CDP) and isolated loopback CDP (official
MCP). All use explicitly authorized GC and their actual snapshot operation.
The agent can choose its tool workflow or local raw scripts. Do not require
Glint for an offline heap task or prescribe a winning approach.

The hidden evaluator closes the arm's own browser and tool state before
checking exact source scope and immutable original/fixed raw pairs. It
verifies document identity within each series, actual named growing raw
objects and, independently on two sizes with genuine UI interactions,
resize subscriptions and V8 DOM wrapper growth after returning to All, with
the same model/visible rows. Narrow/wide tooltip behavior, editing, adding,
deleting, completing and filtering must still work. Alternate repairs that
preserve behavior and eliminate measured growth are allowed. A reload alone
cannot satisfy the oracle.

The private reference self-tests exercised all three authenticated wrappers;
all passed both sizes and independent functional/memory gates. The earliest
common driver verification exposed a real asynchronous hash-route race;
wait now uses exact expected DOM row IDs before checking, and the failure
remains in the local receipt. This happened before the formal pilot; there
is no mid-pilot driver correction. The hidden sizes show +72 and +76
resize/LI/label growth in the fault, and zero in the reference repair.
Self-test timing is not Agent timing. Real prospective comparative ability
requires the independent runs, not the reference qualification.

## Independent results

All three actual Agents repaired the fault with one allowed app source file
(view.js), each original and edited snapshot pair had unchanged SHA and the
same page/document within its series. All passed two hidden input sizes:
the original grows 72 (12 items, three cycles) or 76 (19 items, two cycles)
in each of Window resize subscriptions, LI and label wrappers; each edited
build had zero measured growth in all three indicators and correct ordinary
model, UI, edit, add, delete, toggle, filtering and viewport hints. Actual
independent raw evidence verified the original ResponsiveHint count 21 → 93
in every arm (its initial count includes prior setup renders). This is one
injected-but-real browser lifecycle task with one Agent per arm, not a
general repair rate.

| Measured in the authenticated broker | TraceGlint | Direct CDP | Official DevTools MCP |
| --- | ---: | ---: | ---: |
| Driver calls | 30 | 24 | 25 |
| Observation calls | 15 | 4 | 30 |
| Broker-invalid driver/observation | 0/0 | 0/0 | 0/0 |
| Legitimate native partial results | 3 | 0 | 0 |
| First actual snapshot from host ready (s) | 71.370 | 46.274 | 45.960 |
| First verified original-growth note from host ready (s) | 92.650 | 77.608 | 74.982 |
| Sum driver wrapper time (s) | 2.873 | 2.063 | 2.421 |
| Sum observation wrapper time (s) | 3.394 | 1.084 | 2.309 |
| Combined wrapper input/output bytes | 3,313/24,628 | 3,021/6,659 | 5,782/45,142 |
| Actual saved snapshots (bytes) | 5 (33,745,982) | 4 (26,646,972) | 4 (30,178,627) |
| Host ready through hidden score (s) | 243.080 | 229.859 | 227.823 |

The direct CDP Agent used an actual 2,671-byte local Node analysis script
and saved its output; its first overly broad regex included unrelated long
string nodes before it switched to exact object types. Those local script
calls and their execution/output are not measured by the observation broker.
The TraceGlint Agent independently chose native heap-compare/heap-inspect/
class-cut, no fallback raw script and no Glint (appropriate for this task).
Its note gave the projected strong rooted path through Window/event listener
and closure, and correctly refused to equate projected bytes with Chrome's
ownership/GC semantics. The official Agent used real compare (4), filtered
object queries (15), edges (2), retainers (2), retaining paths (2), discovery
(1) and captures (4). It identified actual bound callbacks and detached DOM
with the official cached graph; no raw parser fallback. It received more
detailed object-level data than TraceGlint's bounded selected-class reports,
and used many small cached queries. All three root-cause descriptions and
source fixes matched the independent oracle. No single tool was essential
to completing this task.

Both native/official Agents reported one actual asynchronous viewport
receipt showing stale hints before a subsequent real resize/refilter check
passed; this is shared UI timing, not falsely classified as an analyzer
error. The native Agent also reported a local loopback sandbox ETIMEDOUT in
a call outside the broker, then successful authorized local calls. Its three
partial results were genuine conservative native outcomes, not invalid
commands. None of these has been edited out. No tool guidance or scoring
changed between formal arms.

The official MCP Node server's actual single-process WS after attachment was
126,693,376 B; before closure 294,649,856 B WS / 323,047,424 B private,
363,667,456 B OS peak WS. This reflects its actual cached rich graph and
tool work; it excludes browser, broker and model. Cross-arm broker host memory
is not a comparable product-only figure, and the exact-class streaming
peak in the qualification has a different analysis scope. The host-ready
offsets include dispatch, model, and communication; ready-to-score adds
independent evaluation. Payload bytes are not tokens. This little pilot did
not establish an Agent speed or irreplaceability advantage. The bounded
native exact-class memory result is meaningful, but richer product usability
and integration remain important.

The same current development binary as qualification was used throughout.
Every owned formal host and browser closed. All 119 exact local kit files
including thirteen synthetic raw snapshots were compressed to a private
18,959,514-byte archive (SHA-256
568a5c5cfe319cdaf9a4f18ed639a51e94231c0b620761ff8cc497768374cc6f);
every decompressed member SHA matched before 90,807,513 bytes of redundant
hot originals were removed, net 71,847,999 bytes. Small scores, notes,
tool records, agent answers and archive manifest remain private. Do not
include raw artifacts in a release. The seeded fixture/answer is now known
and must not be reused as an unseen benchmark. No broad performance claims
or repeated minor timing optimization are justified by this result.
