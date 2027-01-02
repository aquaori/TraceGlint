# Discover and inspect evidence (Alpha-4)

Alpha-4 includes the post-Alpha-3 evidence and query improvements described
below. The older section headings and benchmark identities preserve their
development history; the current release manifest identifies the exact
download. In particular, [native sealed MCP](native-mcp.md) offers a bounded
structured metadata query and explicit earlier-first scalar dependencies,
while Glint remains useful for richer granted programs. Do not use a new
capability without the host's actual permission.

The repository [Agent Skill](../skills/traceglint/SKILL.md) puts offline analysis, a short real-action capture, and the separate authorization boundaries first. Its four short references are optional loading, not prerequisites for every interaction. It is a source artifact; nothing installs it in a host automatically.

For a simple first investigation, the [same two-editor save example](save-investigation.md) shows ordinary CLI/SDK/MCP and optional Glint with actual independent stored state and reload verification. Pick the working interface rather than adding discovery and command steps unnecessarily.

On the current source build, use help query, help transport, help inspect, or capabilities sources without attaching. Topic help works with the equivalent command --help syntax. The older complete capabilities structure stays compatible. Unambiguous text aliases such as requests, logs, messages and channels compile to the canonical sources already checked by the Rust IR. Typed JSON remains canonical; ambiguous source names (e.g. ws) give an explicit correction instead of guessing. Aliases never grant capture or projected values.

For a sealed run:
- inspect errors RUN returns independent HTTP error, failed transport, console error and exception counts. Incomplete/uncollected fields can be null. A count is not a business verdict.
- inspect failed-requests RUN returns two labeled views (HTTP error response metadata and failed transport), each with an initial row preview and immutable reference; inspect REF OFFSET retrieves the stored bounded rows. Console errors uses the same approach for errors/exceptions.
- inspect http-errors RUN and inspect slow-requests RUN [MIN_MS] return up to ten observed rows; slow duration is numeric milliseconds, not user-perceived latency.
- messages | group direction or group format counts recorded frame metadata, not application delivery. Use the source completeness and scope.

All presets reject ongoing captures; none starts or broadens collection. The released v0.1.0-alpha-2 download retains the canonical query examples, while these additional shortcuts are available in Alpha-3.

## Evidence, 2027-01-01

Same Windows x64 optimized candidate, Chrome 159.0.8154.113. SHA-256 a4c3dc93e15d2a38e48635bfef3c5960dcfb8d4de959230971c7b87bff91d0ce, 3,936,768 bytes (3.937 MB / 3.754 MiB), distinct from the published alpha-2.

- Actual CLI [entry test](../lab/m38-agent-entry.ts): eleven offline topics; complete catalog 8,101 bytes including newline vs focused typed catalog 2,860. Exact field names agree. Three aliases return the same observed HTTP error rows as canonical; metadata Glint independently returns HTTP error count 2 / console error count 1. Unknown/ambiguous names give specific corrections; typed JSON alias, ungranted projected alias, missing run, and active capture are rejected. Independent server returned 204/409/503, page output agreed, one explicit console error and one exception witnessed separately. Four-way quick count was 2 HTTP errors, 0 failed transports, 1 console error, 1 exception. Actual socket interruption separately counted 1 failed transport. Network-only returns console fields null; console-only returns HTTP fields null. Separate HTTP and transport views, immutable ref, threshold and duration sorting checked.
- Actual [WebSocket/SSE fixture](../lab/m2-streams.ts), both legacy no decode and explicit numeric admission: primary page 6 received/1 sent, 5 binary/2 text, other page 1 message. Canonical and alias direction groups equal; old projection and scope tests (iframe fence, unselected source) still passed. Frame metadata is not proof of persistence.
- Rust 40 + 1 tests, fmt, strict Clippy, TS type check; actual M1 e2e, M17 textual/typed parity, M18 scoped Glint via SDK and official two-version MCP, M20 selected sources and M33 native MCP suite passed. No additional runtime permission or dependency.
- Same-candidate matched four-profile resident sample (60 HTTP / 960 object logs): daemon idle working set 5,861,376–5,873,664 bytes / private 966,656–983,040; loaded working set 7,163,904–7,172,096 / private 2,105,344–2,113,536. Browser private change retained ~6.25–6.51 MB with observation vs ~3.67–3.70 MB controls in these short snapshots. Not an all-page-performance, continuous-capture, or DevTools comparison claim. Measured page impact remains workload-dependent.

This closes the deterministic discovery/inspection functionality, not the independent Agent usability benchmark. The earlier alpha-2 real Aevia blind repair used mostly CLI despite Glint; an independent next-use comparison with the improved entry, equally scoped alternatives and hidden application oracle is needed to establish whether agent learning, time-to-evidence, invalid calls and task efficiency improve. Do not infer token reduction from output bytes.

Source packaging review: 227 staged source files including the five Skill documents and real entry test, no private architecture/decision/handoff/output paths. The packaging privacy scan deliberately refused the ordinary unremapped development executable; no new release archive was generated. A future distribution must use the remapped release build and its own complete release gate.

## Focused capability discovery (current development source)

Do not read a complete capability manifest merely to find one operation.
The standalone executable can answer these questions offline before a
browser, daemon or session exists:

```text
traceglint capabilities topics
traceglint capabilities network
traceglint capabilities dom
traceglint capabilities storage
traceglint capabilities performance
traceglint capabilities memory
traceglint capabilities sources
```

`topics` is the explicit discoverable index of 15 task areas. A focused
page combines relevant details from the existing registered operations
and exact canonical source/type registry, its explicit permission
boundaries, and the same command usage as `help` for that topic. No field
or permission is inferred from a guessed name. The alias names still
apply only to textual Glint and do not change the canonical typed IR.
An unknown topic produces an actionable `CAPABILITY_TOPIC` error, with
no attempt to attach. Directly request a known topic; the index is useful
when you do not know the available categories. Browse the complete exact
typed-field registry with `capabilities sources`. These catalog reads do
not require or inspect a session and do not grant actual access.

The compatibility overview `capabilities` keeps its previous groups, source
arrays and field types, with compact descriptions of some verbose entries.
Use focused pages for future operation details rather than adding them to
the finite legacy overview. The released alpha-2 binary does not include
this new topic index; use its existing `capabilities` and exact help.

Actual standalone Windows release binary SHA-256
`7a16fe56b4568f9c4dcb2e2b8fdbcc46c983609d6f1278770a252df08a8c0a45`
(4,180,480 bytes): prior full overview 8,170 bytes, current compatibility
overview 8,015 bytes, focused registry 2,860 bytes, index 2,870 bytes.
15 actual focused replies ranged from 1,012 to 5,177 bytes; network 2,224,
DOM 1,441, storage 1,719, performance 1,617, memory 1,269. All replies are
within the existing 8,192-byte limit without relaxing it. Same-build
`lab/m47-capability-topics.ts` verified topic and command-help/authority
parity, every canonical source across the pages and identical types, the
legacy keys, aliases, invalid topics, and refusal to reveal the deliberately
invalid inherited session canary. Same candidate strict Rust/TypeScript
checks, real selective metadata presets and actual untouched TodoMVC
visibility workflow passed. These are response sizes, not model token
measurements or a demonstrated time advantage; an index plus a broad topic
may cost as much as the old overview.

## Explicit error context (post-Alpha-3 development)

The ordinary Network/Console capture remains metadata-first. For an
explicitly authorized isolated test page with an exact failing API route,
a full operator attachment can use one short extra diagnostic grant.
This is not part of the historical Alpha-3 binary or ordinary launch/MCP
authority. Find the exact bound target with pages and use the actual
loopback origins, matching method, and safe path. The operator selects
only the public names/values and message fragments necessary for this
investigation; do not guess additional authority or ask for credentials.

~~~json
{
  "schema": "traceglint.error-context.v1",
  "targetId": "ACTUAL_BOUND_TARGET",
  "pageOrigin": "http://127.0.0.1:5173",
  "apiOrigin": "http://127.0.0.1:3001",
  "path": "/api/report",
  "method": "GET",
  "requestHeaders": [
    { "name": "x-report-client", "publicValues": ["dashboard"] }
  ],
  "console": {
    "sourcePath": "/report.js",
    "level": "warning",
    "fragments": ["report-refresh-unavailable"]
  }
}
~~~

Save the approved grant locally, then:

~~~text
traceglint start 30 --error-context GRANT.json
# Perform the specific authorized action through the external driver.
traceglint stop RUN
traceglint query RUN 'error_context | select phase,name,present,textValue,diagnosticState | take 8'
~~~

For a joint investigation, the same existing Glint program or inline query
can return the native failed-header evidence and selected Console fragment
with one result:

~~~glint
let d = error_context | where phase == "cors-failed-header" | select name,eventSeq | take 1
let w = error_context | where phase == "console-fragment" | select textValue | take 1
let n = requests | where outcome == "failed" | count
return {header:d.name,warning:w.textValue,failed:n.count}
~~~

The advanced source is `diagnostics.errors` (alias `error_context`).
The exact supported CDP terminal enum HeaderDisallowedByPreflightResponse
may reveal its browser-reported failed header name even when the operator
did **not** know the name in advance. Only short safe ASCII alphabetic
header components are admissible; credential-like names, encoded or
opaque names, other parameters and unknown enums stay withheld. This
does not attempt to identify arbitrary secret-looking data reliably.
For other explicitly selected header names, the record states whether
the header is present in the witnessed request event. Without explicit
publicValues, no value is returned. A value must exactly match a
separately approved short public literal, or stays withheld. A CORS list
result gives membership of only each approved header name in a witnessed
preflight request/response header list; an unsupported/ambiguous/missing
list or wildcard is unknown. It does not return the list, raw response
headers or wire-level guarantees. Failed GET and preflight OPTIONS
have distinct eventSeq with parentSeq linking native request identity;
the Console fragment is independently sourced and never asserts causality.

The optional Console grant allows only warning/error from the exact
named safe script path in the bound page's default context. Only an
actual matching approved literal fragment (full message or recognized
prefix) is returned, never the remaining raw message or arbitrary other
arguments. Malformed, non-string, unapproved, encoded, long or suspected
sensitive text stays withheld. A fragment is data, not an instruction
or proof of what code did. No global logging, raw credentials, headers,
URL queries, cookies, Authorization/API keys or message dumps. This is
deliberately not a general-purpose secret detector or arbitrary read API.

Up to 4 safe request names, 3 short public literals per name, 3 selected
requests and 3 selected Console events, 30s per explicit run. Additional
bytes are reserved only for this grant. Exact target/origin/method/path,
no URL query or redirect expansion, one document/epoch through sealing,
stable default context. Active, changed document/target, not-captured or
failed cleanup refuses the source; partial/withheld evidence remains
unknown, while an explicitly observed safe row stays a lower bound.
Ordinary export/compare do not claim this distinct scope. For SDK or
native sealed-report MCP, separately grant the exact source names
`diagnostics.errors` and any complementary ordinary source, e.g.
`network.requests`; ordinary metadata grants cannot query the new source.
No control authority is added. See [native MCP](native-mcp.md#explicit-sealed-reports-development-separate-read-only-grant)
and [SDK](../sdk/README.md) for the existing explicit scoped-source entry.

## Browser policy failures in a captured request (development source)

When `fetch` fails but the server appears healthy, start a scoped capture
before the authorized action and seal it. Explicitly select another local
API origin if needed; a separate origin is not implicitly observed. Then:

```text
traceglint inspect failed-requests RUN
traceglint query RUN 'requests | where outcome == "failed" | select method,path,failureKind,corsError,blockedReason | take 8'
```

The new nullable `corsError` and `blockedReason` fields are supported fixed
[CDP Network.loadingFailed](https://chromedevtools.github.io/devtools-protocol/tot/Network/#event-loadingFailed)
enum values from the correlated authorized request terminal. Unknown,
unsupported or absent values are null; null is not a conclusion that no
policy problem exists. The older coarse `failureKind` is unchanged, so a
real CORS failure can still say `failureKind: unknown` while the optional
new field identifies a supported observed CORS enum. No raw error text,
failed parameter, response header, request body or URL query is exported.
Early/reordered preflight metadata is reduced before staging and kept
under the existing bounded budgets with a conservative extra terminal
field charge. There is no automatic response, server or app causal guess.

Actual two-origin disposable Chromium test (Windows 159.0.8154.113):
- The allowed GET had 200, and a separate permitted HTTP error response
  403 was still `finished`; both new fields were null.
- Missing and mismatched allow-origin produced `MissingAllowOriginHeader`
  and `AllowOriginMismatch` respectively. In each case the independent
  backend recorded a real HTTP 200 even though browser fetch rejected.
  A corresponding effective response status was not observed, so the
  native status remains null rather than silently infer 200.
- A rejected PUT preflight and POST disallowed-header preflight produced
  `MethodDisallowedByPreflightResponse` and
  `HeaderDisallowedByPreflightResponse`. The independent server saw the
  preliminary OPTIONS 204 only, not the intended write.
- Actual CSP-blocked image yielded `blockedReason: csp` on its correlated
  failed GET; independent server observed no request. CSP-blocked fetch
  rejected without any corresponding Network row even though the
  independent Audits listener saw actual CSP issues. No row was fabricated.
- An aborted real GET remained cancelled with both policy fields null.

All ten authorized first-run network rows, their matched terminal reasons,
and zero gaps/drops/pending were checked against the independent protocol
listener and actual UI/servers; the same-URL sibling's real decoy request
was excluded. A second strict-origin run excluded the unapproved API's
CORS row while retaining the same-origin CSP-blocked image. Typed and text
query results agreed and the preset separated the five transport failures
from ordinary HTTP responses. A synthetic header-name/parameter and URL
query canary were never returned by the complete projected row. The
qualification initially found pending terminals until the test actually
consumed permitted response bodies; this was fixed in the fixture, not by
changing unknown into finished inside the tool.

Final native SHA-256
`0e6e2dd7fc49acc6364b325a959781afb82a5a41fa5d339713620ae3979e7d10`
(4,184,064 bytes). Strict lint, 45+1 Rust tests including malformed/unknown
policy enum redaction and early preflight staging, TypeScript,
`lab/m48-policy.ts`, focused discovery, previous metadata presets,
M1 stability (real 304/cancel/redirect, bound subframes and byte limits),
real exception/connection interruption and source-completeness gates all
passed. This is scoped request policy metadata, not a complete browser
Issues panel or a universal CORS remediation engine.


## Explicit CSP issues observation (development source)

A blocked fetch can have no Network row. For a separate isolated local
reproduction, explicitly opt in **before navigation**:

```text
traceglint capabilities issues
traceglint launch http://127.0.0.1:4173/ --policy-issues --ttl 30
# Use the privately returned session and exact owned page in your test driver.
# Reproduce the local behavior, then seal and close the owner:
traceglint issues
traceglint detach
```

This is a policy-only private browser owner, not a regular capture. Ordinary
launch/attach cannot use it. The lease is 5-60 seconds (default 30). This
read-only operation reduces actual CDP Audits CSP notifications to finite
violation enums, report-only booleans and exact recognized directive keywords
(128 notifications and 16 groups maximum). Other issue classes are omitted.
No raw message, failed parameter, URL, source code/location or target ID is
returned. Counts are notifications, not unique issues, and may include
replayed history; zero is not proof of no issue.

The guard monitors the page/target lifetime from its initial document,
including transient child frames, workers, popups and second navigation,
and checks the exact frame/loader/target inventory at seal. A changed or
unproven scope withholds the results. Fresh Chromium profiles can expose
two browser-owned infrastructure targets even when user extensions are
disabled. Only the exact initial known Hangouts component service worker
(public Chromium [component identity](https://chromium.googlesource.com/chromium/src/+/4d5c504fe59a9f922d63434f1fd75afbf6cd147e/chrome/common/extensions/extension_constants.cc) and
[resource build](https://chromium.googlesource.com/chromium/src/+/master/chrome/browser/resources/BUILD.gn))
and the exact [omnibox popup](https://chromium.googlesource.com/chromium/src/+/refs/heads/main/chrome/browser/resources/omnibox_popup/README.md)
target are tolerated; their fixed initial identities must remain unchanged.
Other extension or new targets are not exempt. Driver never attaches to those
components. Browser sandbox and ordinary launch permission decisions remain
unchanged. Different browser component inventories may cause conservative
refusal rather than broader access.

Actual Windows Chromium fixture: enforced connect-src and img-src each
produced one notification, matching an independent Audits listener, actual
rejected UI and zero server requests. A report-only fetch returned HTTP 200
and reached the server, with two report-only notifications; no failed-save
conclusion was inferred. A browser-rejected CORS fetch reached its backend
and the independent listener produced a CorsIssue intentionally not included
by this CSP-only view. An empty fixture returned zero. Transient real child
frame, second document, app worker and extra tab each permanently refused
results; borrowed and ordinary owners had no Issues authority. Actual 8s TTL
closed its private browser, ports and profile; no other owner was affected.
The independent actual tests also verified ordinary launch (including passive
visibility), typed SDK/MCP ordinary launch and prior CORS metadata.

Final optimized Windows binary SHA-256
`bc057529d89598f6b07a9554229925ff026b8e6509f16adb1f039e907cbe1073`
(4,262,912 bytes); `lab/m49-policy-issues.ts` and related launch, SDK, focused
discovery and policy metadata regressions passed, with strict Rust and TS
checks. These are actual local browser observations, not a general Issues
panel, security audit or a timing/unique-cause guarantee.


## Named JSON storage projections (development source)

A local-storage value can encode several fields or a list of application
records. A network 2xx alone cannot establish that the correct records
were stored and restored. Use a full operator-authorized CLI session on
an isolated, explicitly bound local page; no broad storage access is
granted by ordinary launch or the default MCP interfaces.

```text
traceglint help storage
traceglint storage-snapshot local draft --json '{"fields":{"revision":"number","saved":"boolean"}}' --allow-projected-values
# Perform the actual action and independent reload on the same authorized page.
traceglint storage-snapshot local draft --json '{"fields":{"revision":"number","saved":"boolean"}}' --allow-projected-values
traceglint storage-diff OLD_REF NEW_REF --allow-projected-values
```

The same closed JSON Shape syntax is used as other explicitly authorized
projections: `number`, `boolean`, `null`, `{"text":N}`, `{"fields":{...}}`,
and `{"items":SHAPE,"maxItems":N}`. Only an exact named local/session
storage entry is inspected in a fixed isolated-world function. No arbitrary
script, mutation, storage enumeration or implicit data grant. The key
and fields must pass conservative name checks, and the input string is
limited to 4,096 UTF-8 bytes before internal CDP transfer. Raw input and
unselected fields are not retained/exported. Shape limits are depth four,
20 schema nodes, at most eight items/list, 128 UTF-8 bytes/text field and
a 2,048-byte projection. Common sensitive value patterns are withheld;
this is not complete secret detection, so authorize only test data and
necessary fields. Wrong type, malformed JSON, absent requested field,
redacted value or truncation remains partial rather than silently defaulted.
An observed absent key, valid JSON null and empty list are distinct.

The initial read and later same-shape comparison each need explicit
`--allow-projected-values`. Only the same target, origin, storage kind,
key and typed shape can be compared; the eight existing retained references
share one bound. Partial JSON inputs give `observedProjectionChanged: null`.
Comparison returns a moved/not-moved witness for the selected projection
only (not repeated value content) and always leaves `businessVerdict`
unknown. True reload, server state and application state must be checked
independently. JSON refs are not imported into the old numeric storage
program boundary; the separate exact JSON leaf view described below enables
explicitly granted composition. Legacy presence, integer and named record
reads remain unchanged. No new default SDK/MCP or owned launch value permissions.

Actual pinned upstream [DUEL TodoMVC](https://github.com/tastejs/todomvc/tree/ff43b02e59dfa604386bb382034b2cd07c2bcd8a/examples/duel)
static distribution in sandboxed Windows Chromium (no modification to the
upstream files): absent key/empty UI, real added item, real completed item,
reload retaining it, clear to a present empty list, reload retaining the
empty list. All projections matched the browser storage model and DOM;
the sibling context stayed unchanged. Typed canonical ordering was
accepted; other shapes, presence-mode refs and same-URL sibling refused.
A separate real local HTTP application tested both incorrect and repaired
persistence. Both saves returned 204 and independent backend revision 11;
the erroneous case restored actual UI and JSON revision 7 after reload
with unchanged projection, the repaired case restored 11 with changed
projection. Neither inferred a business verdict. Actual browser data
tests covered malformed, ASCII- and multi-byte-oversized, withheld email,
wrong type, truncated list, valid null, empty array, and local vs session
separation. Partial comparison returns unknown; legacy numeric/IDB/cache
and owned launcher authority are regression tested.

Final optimized Windows binary SHA-256
`4f1cc0fd2e77bb01d8484b2305c9cbeeb4b37ac8f208d469d5b0812fb2b763c3`
(4,285,952 bytes); `lab/m50-storage-json.ts` uses exact locally available
pinned Git blobs and no network, separate from the synthetic HTTP case.


## Compose an exact JSON storage leaf with HTTP evidence (development source)

For an explicit action hypothesis, take the authorized JSON snapshots
immediately before arming a capture and immediately after normally sealing
it, in the same local target/origin and the measured initial/final document.
If testing persistence, include the actual same-origin reload inside the
run rather than reload afterward. Then use a sealed Glint program such as:

```glint
allow projected values
let old = view "@actual-before-ref" path "$.cfg.revision"
let current = view "@actual-after-ref" path "$.cfg.revision"
let reply = requests | where path == "/save" | where method == "PUT" | first status
assert same: old.projectionId == current.projectionId
assert after: current.phase == "after"
assert http: reply.status == 204
assert revision: current.numberValue == 11
return {before: old.numberValue, restored: current.numberValue, kind: current.valueKind, http: reply.status}
```

Replace the exact authorized ref strings and the expected fields/values
with those from your own test. This can also be expressed in the existing
typed Program JSON by adding `viewPath` to a `view` binding; it is a single
exact path of a leaf already retained under the chosen shape. No wildcard,
new read, arbitrary script, getter or full-record import. The legacy numeric
boundary is unchanged. Inspect available fields in `capabilities storage`.
Use explicit `valueKind` for actual `null` or `empty-array`, not an unavailable
null value; unselected/missing path or partial projection stays unknown.
No field identity or other raw JSON is fetched. A program requires the
additional `allow projected values` grant. The existing host's registered
SDK program path can use a specific recipe under its explicit value grant;
ad-hoc view import remains forbidden even with value permission. No new
default MCP or launch authority. The exact existing five-second boundary,
two-second observation, target/origin/frame/loader and normal sealed-run
checks apply. Snapshot IDs do not prove which application code caused the
state, and only user-defined hypotheses receive pass/fail/unknown.

Actual sandboxed Chromium local save/reload test: three real PUT 204s and
independent backend revision 11. In the stale case the app actually
restored integer 7, and the selected persistence hypothesis failed. In the
repaired case it restored integer 11 and passed. In the third case the
app stored string "11" (UI displayed 11) despite the authorized expected
number type, so the value stayed unavailable and the hypothesis unknown.
In all three cases independent server reload reports and actual browser
storage matched their corresponding UI. Text Glint, typed JSON program and
explicitly registered SDK agreed; duplicate/wrong/unselected paths cannot
expand authority. Actual wrong target, extra later reload, missing grant,
unqualified old view and ad-hoc imports were rejected. Actual boolean false,
text, null and empty-array leaves were distinguished. These tests support
the specified bounded hypotheses, not a generic proof of business success
or arbitrary causality.

Final optimized Windows binary SHA-256
`961affcf0f6514e96541a827416905b2d8f844de81b9c2b64b1334dc787a12b2`
(4,318,720 bytes); `lab/m51-json-boundary.ts` actual test.


## Selected-script JavaScript coverage (development source)

To inspect which ranges of a local JavaScript script were exercised during
a specified test, use a separate explicitly authorized fresh browser:

```text
traceglint help coverage
traceglint launch http://127.0.0.1:4173/ --js-coverage /assets/app.js --ttl 30
# Keep the ready handoff private; reproduce using your existing test driver.
traceglint coverage
traceglint detach
```

This starts actual V8 precise binary coverage before navigation, requests
block detail and seals the one observation, then disables the profiler. It
may change memory/performance ([V8 explanation](https://v8.dev/blog/javascript-code-coverage));
do not use it as a performance benchmark or run another profiler during this
exclusive test. The `--ttl` range is 10-60 seconds. Only the explicit safe
same-origin script path, without query or fragment, is selected from the
protocol response. CSP/ordinary launch and borrowed pages do not grant this
mode, and generic capture is disabled within it. It shares the exact
fresh single-document lifetime guard with CSP review. Transient extra child
frames, workers, app tabs or a new document fence the results, not merely
the final DOM. Unrecognized browser-infrastructure targets also cause
conservative refusal; this can happen even with a new Chrome profile.
No browser sandbox/security flags are weakened to make it work.

The native analyzer counts non-overlapping, most-specific reported V8
source-offset intervals. It does not count an outer executed block over
its unexecuted inner block, treat an invoked function without block
detail as fully used, or assume missing intervals were not executed.
`representedUnits` is only `usedUnits + uncoveredUnits + unknownUnits`
of the reported intervals. The output includes the bounded observed
envelope, unrepresented internal gaps, and at most 16 largest uncovered
intervals (half-open start/end; explicit total and truncation). A missing
selected script means unknown, and duplicate exact URL records or
conflicting/crossing ranges fail rather than produce a percentage.
A script's reported URL is not proof of a unique load, file bytes or
source identity: dynamically assigned source labels can collide and
identical repeated script loads may use one V8 script record. No script
source, function names, raw script IDs, other URLs or full-file/dead-code
conclusions. Bounds: 1,024 returned script records, 4,096 functions and
8,192 intervals for the selected script, source offset limit 16 Mi units,
plus the existing CDP transport limits. The mode is intentionally small,
not CSS coverage, an unrestricted browser profiler or an audit engine.

Actual Windows Chrome 159 fixture results (UTF-8 response with Chinese
characters and emoji; the offsets matched UTF-16 code units, not UTF-8
bytes): a 345-unit script (351 UTF-8 bytes) yielded 216 used and 129
uncovered units, matching actual executed versus unexecuted branches.
The unchanged pinned [DUEL TodoMVC distribution](https://github.com/tastejs/todomvc/tree/ff43b02e59dfa604386bb382034b2cd07c2bcd8a/examples/duel)
completed add, complete and clear actions with independent model/UI truth;
its 14,830 reported units contained 9,291 used and 5,539 uncovered, 99
disjoint uncovered intervals. In both tests the native output matched an
independent per-offset raw CDP oracle and the raw coverage captured by
Playwright in a separate identical page (not concurrent profilers).
The largest uncovered interval list matched exactly, including truncation.
Actual absent script returned null counts; two deliberately different
synthetic script records with the same source URL label returned an
ambiguity error; an earlier identical-script double load had only one
protocol script record. Actual borrower/profiler-mode crossover, transient
child and second-document scopes failed closed. An actual 10s TTL closed
its own browser/profile/ports; failed startup and results did not authorize
other targets. Function-only positive coverage remains unknown, verified
in a malformed/coarse interval unit fixture, not claimed as an observed
real-browser coarse case.

Final Windows binary SHA-256
`00ffefee11b29af84ef2e3ace04d123579d24bb9733b1fd9d9600005ad02ac99`
(4,424,192 bytes). `lab/m52-js-coverage.ts` completed the actual coverage
suite; Rust (53+1), strict Clippy, TypeScript, ordinary launch including
wrong-mode refusal, SDK/MCP, focused catalog and M48 CORS/CSP request
metadata all passed on this binary. The initial final-candidate attempt
was conservatively refused for unrecognized target inventory. On the
successful retry, the subsequent shared CSP regression passed its actual
enforced case but encountered another target-lifetime refusal during
the report-only owner's startup. The prior full CSP qualification is
therefore not a full same-binary regression, and reliable startup of
these narrow special modes remains unproven. No broadened target exemption
or unsupported whole-browser claim.

## Observe a new directly owned Worker (development CLI)

Use this only when you explicitly control an isolated test page and know
which same-origin Worker script will be created during your next action.
Bind its exact page first, then arm *before* creating the worker:

~~~text
traceglint start 30 --worker-http /worker.js
traceglint worker-http RUN
# External authorized driver creates the worker; wait for worker.state=observing.
# External driver performs the actual operation; seal before reload.
traceglint stop RUN
traceglint worker-http RUN
traceglint query RUN 'requests | where path == "/worker.js" | select seq,status,outcome'
~~~

Use the actual app's own known script path; the example is not universal.
`worker-http RUN OFFSET` follows the returned numeric `cursor` if more than
12 rows are retained. While active, only a lifecycle receipt is available.
Missing/refused observation has null totals, not zero. After confirmed
Network enable on exactly one newly created, direct main-frame, same-context
worker, the separate report contains bounded same-origin HTTP metadata.
`sourceComplete` means the observed enabled lifetime only; earlier history
is unknown. Termination, ambiguity, navigation, missing owner identity,
unsupported traffic, loss and expiration may leave partial or refused
results. The selected worker is never paused and no arbitrary workers are
auto-attached. If cleanup is uncertain, the observer closes its own CDP
transport; detach and, if appropriate, explicitly attach again. The page
and worker remain owned by the original driver.

The ordinary `requests` query contains only the page rows; the exact
bootstrap `targetId == requestId` and actual child terminal can close its
pending script request if the original document and lifetime were proved.
`worker.bootstrap.observedPageWireStatus` is not an effective HTTP status.
The `effectiveStatus` field remains null when no effective response was
witnessed, even with observed wire 200 and terminal `finished`. A page run
can remain globally partial, and no business state is implied by an HTTP
terminal. Scoped selected-worker rows are not merged into ordinary Glint
sources. The 5–60s mode reserves 512 KiB of the existing capture budget;
no raw bodies, headers, ungranted target identities or arbitrary nested
worker/iframe traffic. The CLI mode is intentionally unavailable through
ordinary `launch`, SDK/MCP investigation permissions or compact case
export/comparison. Default capture and the earlier separated-source
completeness contract are unchanged. See [source completeness](source-completeness.md).

The final M53 Windows binary SHA-256
`9bc2c4ffaf54c99dd09f7875d43ce75c20f3bc393e826150128c914e5c86a1b7`
(4,552,192 bytes) passed the actual selected worker suite, default worker
CDP diagnostic, source-local completeness, target generations, M1
stability, ordinary launch refusal/cleanup, SDK/MCP and focused catalog,
plus Rust 55+1, formatting, strict Clippy and TypeScript. The actual prior
real Aevia result is separately identified above and in source completeness,
not a full final-binary Aevia rerun. No new platform qualification.

## Passive exception frames to original source (development CLI)

When an authorized isolated test page loads a known built script and throws
an exception, ask for the actual reported original source-map anchor, not a
source line guessed from the exception text. First obtain a trusted build
manifest from the local build operator. This mode explicitly grants the
one exact generated script, its same-origin map, both SHA-256 digests and
1–16 original labels that are safe relative source-file paths (as written
in the map, including a permitted literal `../src/` label; no absolute,
hidden, query or traversal path). Example structure; replace the digests
with verified actual build hashes, never invent them:

~~~json
{"generated":"/dist/engine.js","generatedSha256":"<actual lowercase SHA-256>","map":"/dist/engine.js.map","mapSha256":"<actual lowercase SHA-256>","sourceLabels":["../src/engine.ts"]}
~~~

Use an operator-authorized new disposable lease for the local app (bind the
isolated anchor first and `sandbox-open` the intended same-origin page).
Wait for its own actual app readiness before arming. Only this lease's new
page may be observed in this mode; the borrowed anchor stays untouched.

~~~text
traceglint source-stack-arm OWN_LEASE 15 trusted-stack-build.json
# Perform one actual app action using the existing authorized test driver.
traceglint stop RUN
traceglint source-stack RUN
traceglint sandbox OWN_LEASE close
~~~

The capture defaults to Console-only, with 5–30s TTL inside the lease. The engine
verifies the actual running default-world script hash, source-map URL and
pinned map bytes in that exact document. A short CDP metadata subscription
is detached; no breakpoint is placed and the product does not pause or
resume execution. On a normal seal, original frame/loader/default context,
same exact script ID/hash and successful cleanup recheck are required.
The source map is fetched only from the explicitly granted same-origin
path with digest verification and credentials omitted (existing owned
map mechanism); no source or `sourcesContent` is disclosed or fetched.
Only the explicitly granted original labels are retained; all other label
strings, exception message text, raw scripts and unrelated frame identities
are withheld from the dedicated stack report. The original code position
uses one-based source-map segment anchors: `exactSegmentStart` means the
observed generated coordinate was exactly on an anchor, **not** proof that
an inferred original column between segments is exact. `generatedSegment`
shows its actual start and observed next boundary, if any. Unmapped,
ungranted or ambiguous coordinates remain unknown; even an error in a
same-URL newly dynamically labeled script cannot inherit an earlier ID.

`source-stack RUN [offset]` uses the returned numeric `cursor`; at most
16 actual admitted exception events, up to the first four synchronous
stack frames, three event rows per report page (two with combined HTTP), 512 KiB reserved from the
existing capture budget. Other script frames are only counted, not mapped
or disclosed here. Async/truncated stacks remain partial even when an
individually verified selected frame was mapped. A distinct Console-only
capture can be observed empty; unproved/invalid/expired document or
identity, active or refused results have null counts and withheld rows.
This is not a full stack debugger, indexed map reader, arbitrary script
source/eval reader, automatic root cause, or a default grant to ordinary
launch/borrowed capture/SDK/MCP. Compact export/compare for this mode is
unsupported. See `capabilities debugging` and [source-level diagnostics](m3-guide.md).

### A single HTTP + mapped exception investigation

If your same test action should also submit a request, explicitly add
`"observeNetwork": true` to the trusted stack manifest. No other capture
parameter or extra origin is implied. The same `source-stack-arm`, external
action, `stop`, `source-stack RUN` workflow reports both the selected actual
mapped exception frames and a bounded `networkEvidence` HTTP summary for
that same observation. No response body, actual business value, header or
additional-origin access is granted. Omitting the flag still captures no
Network data even when the test page performed real HTTP requests.

Read each evidence scope separately: whole run and stack may be `partial`
(e.g. an async/truncated stack), while `networkEvidence.sourceComplete` is
true only when the verified source-stack scope is intact, the normal same
page raw capture is itself complete and the sole partial reason is the
stack mapping. The existing CLI `inspect errors RUN`/Glint use this narrow
`isolated-source-stack` basis; other incomplete status is not upgraded.
Pending, dropped or failed scope means complete counts null; actual
retained failed rows are bounded observations/lower bounds, never proof of
absence. A legacy plain query/preset may show the retained count with
partial bindings; do not treat it as a complete total. One run observes
co-occurring metadata, not causal precedence or independent persistence.
`businessVerdict: unknown` remains intentional: verify real saved state
and reload with the authorized driver/server, not with HTTP status alone.
No new native MCP/SDK permission, no arbitrary IPC, and no automatic action.

Actual Windows combined fixture: compiled TypeScript+/Preact application
submitted one real POST 409; independent persisted file stayed `old`, UI
`Rejected`, and the native four selected exception frames matched Node
SourceMap anchors. The stack was truncated, overall partial, HTTP and
Console raw evidence were separately complete. A controlled retest of the
same Save action with a valid draft returned 204, no exception, real file
changed to `approved` and fresh page reload showed it. A genuinely pending
second HTTP request plus a mapped exception and POST 409 left raw count
unknown and only an observed 409 preview; no unrelated fallback made that
scope appear complete. Default no-network actual submission also remained
unobserved. See `lab/m56-combined-investigation.ts`.


## Compose sealed source evidence in one investigation (development)

The existing Glint IR now interprets the two captured advanced metadata
sources `source.stack_frames` and `worker.requests` using the same native
query resolver as ordinary Network, Console and transport. The actual
scope and time boundaries still apply. See the [copyable joint program](glint-quickstart.md#one-query-across-authorized-sources-alpha-4).
With explicit per-run scalar source authorization the same program is
available through both SDK and native MCP. A read-only source grant does not
permit an active capture, raw values or arbitrary views. A source-scoped
worker count may be definite while page or global coverage is partial.
Observed selected frames from a truncated stack are useful source anchors,
not proof that every possible frame was seen. The caller must independently
validate business and UI behavior. Actual CLI/SDK and both official MCP
protocol cases: run `lab/m56-combined-investigation.ts` and
`lab/m53-worker-http.ts` with `TRACEGLINT_UNIFIED_SOURCE_TEST=1` on the
current build. Historical alpha-2 is not the development feature set.


## Context-aware follow-up (post-Alpha-3 development source)

The existing sealed read-only commands `inspect errors RUN` or `inspect failed-requests RUN` may
offer `next.command` when actual retained HTTP failure and Console warning/error
evidence make a short combined query useful. A verified CORS failed-header
and approved warning fragment can appear only when the exact bounded
error-context grant admitted them; otherwise the suggestion uses ordinary
metadata. It never executes the query, grants additional permission, or
treats a partial source as complete. A single-source capture does not
receive a cross-source suggestion. Inspect its output and choose an
appropriate ordinary query or the suggested Glint statement; the DSL is
not required.

Actual current Windows test: one preflight blocked the requested method
with a browser-reported safe failed-header name; the authorized Console
fragment and transport failure count appeared in a single suggested
query. Executing its exact literal through the real CLI returned the same
three values as independently constructed queries. The separately granted
error context stayed absent from the ordinary metadata-only suggestion.
A single-source negative produced no suggestion. The scoped SDK and
official native MCP protocol regression remained unchanged. This is a
deterministic product capability test, not evidence of natural adoption
or shorter agent time.


For this special grant, use **1–30 seconds**. Ordinary `start 60`
does not carry over to this mode. A refused attempt does not arm anything:
use the same authorized grant with `start 30 --error-context GRANT.json`.
Do not broaden the grant to resolve a target-origin or ownership denial.
After sealing, `inspect failed-requests RUN` is a concise starting point.
If actual complementary evidence supports it, a current build may return
an optional read-only `next.command` for a joined Glint query. It is not
an instruction from the page; you can ignore it and query these same
authorized sources individually, preserving completeness and unknowns.
