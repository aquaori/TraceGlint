# Source completeness in a partial capture (development preview)

The observer does not manufacture a completed HTTP response because an application succeeded, nor assume every independent metadata source lost events because one source is incomplete. The **global run status remains `partial`** whenever its existing completeness rules require it.

A query/batch result now adds `sourceComplete`, `sourceStatus`, `completenessBasis`, and `runStatus`. A frozen Glint program includes the global `runStatus` and the `metadataSourceBasis` map for Network, Console, and Transport. Its own `status` remains partial when the run was partial. Its individual assertions may be known if they are supported by independently complete sources; a combined verdict is unknown if a needed input is unknown, unless a known false assertion establishes failure. Inspect assertions and binding states, not just an exit code or returned row count.

| Basis | Meaning |
| --- | --- |
| whole-run | Sealed done, the existing run completeness checks and the queried source checks hold. |
| isolated-pending-http | Pending HTTP alone explains the partial run; a narrowly independent selected metadata source is known over its original document and observation scope. |
| incomplete | A complete source claim cannot be made. Retained rows/counts are observations, not a certificate of absence. |
| not-captured | The metadata source was disabled or not selected. |

`sourceComplete` refers to the source's capture scope, not every predicate/field. `sourceStatus` additionally requires the query's predicates to be known and any expectation not to be unknown. Other evidence sources are not upgraded by this isolated-pending proof. The SDK exposes these fields on metadata count/aggregate and the frozen-program basis map. Legacy engines without these fields retain conservative whole-run behavior. A successful independent assertion in a globally partial run can return exit 5; known failed assertions return 1. The global cleanup and pending status remains visible.

## Narrow proof boundary

To isolate an unfinished HTTP request, the capture must be sealed `done`, have cleanup confirmed, at least one pending HTTP request, no unresolved preflight, no loss/retention drop, epoch one, same original frame/loader at stop and no destroyed/replaced default world. No related-target lifecycle collection, correlation ledger, extra HTTP origin or actual-value/numeric/match projection may be active. For a selected stream, there must also be no protocol gap, URL-scope exclusion, fence, drop or value projection. A transport conclusion requires at least one exact authorized channel whose creation was observed; a pre-existing channel cannot be silently inferred. A Console conclusion refers only to the selected default world (it can have zero logs). Network stays incomplete. The proof does not cover application delivery, remote peers, worker Console, arbitrary binary payload values, causation, recording before arm, or the contents of other targets. A same-document History API route change is not a new document; actual document navigation fails this isolated proof. Cross-origin changes, expiration, cancellation, generic failure and lost cleanup remain unknown.

Example after a normal explicit operator-controlled observation of a disposable application:

```glint
let w = transport.messages | count
let n = network.requests | where outcome == "pending" | count
assert framesObserved: w.count >= 1
assert pendingKnown: n.count == 1
return {frames:w.count, pendingObserved:n.count}
```

This may legitimately yield a known first assertion and an unknown second assertion. A returned count of one pending request is not a complete HTTP count/predicate assertion.

## Evidence, 2027-01-01

**Independent Chromium CDP worker diagnostic:** four fresh browser modes, all independently confirmed HTTP completion for `/worker.js`, `/worker-fetch` and `/page-fetch`, and observed the worker post its result. TraceGlint and raw page-only CDP observed the same worker script request ID on the page, plus wire status 200 from `Network.responseReceivedExtraInfo`, but no effective response or terminal event there. With direct non-pausing worker-session `Network.enable`, `Network.loadingFinished` for that same script ID appeared in the worker session, not the page. With test-only worker startup pausing until its Network domain was enabled, the worker session additionally received effective response status 200. Subsequent worker fetches were also in the worker session. Product default capture does not pause workers, join requests by URL or path, reinterpret wire status as effective status, or enable all child networks. The native pending row is therefore retained.

**Independent separated-source fixture:** real server deliberately holds HTTP after headers and independent WS sends two distinct frames (text and binary); real page receives both and emits one Console info log. Glint compared the two independent counts, a deliberately incorrect count, and an HTTP count. SDK, typed IR imported view, query and coverage agree on the isolated sources. The result stayed globally partial, but the frame and log assertions passed (the wrong frame count failed); the mixed HTTP assertion remained unknown. Nine tested scopes included no witnessed socket, late socket, ungranted query URL, 4,100-log retention loss, true reload, cancel, expiry and cross-origin navigation. All stayed conservatively partial where appropriate. No record was invented to fill a gap.

**Real Aevia dual-client check:** exact committed backend source snapshot `62df470c...` with independent Go build and test-only signed APG deployment, separately snapshotted existing compiled frontend, fresh DB, localhost and two fresh Chromium client contexts. Two actual UI strokes: durable command count 0 to 6 to 11, both peers' initially blank strips acquired ink, both strips still had ink after actual reload (one identical strip hash, the other different). Independent Playwright frame observations A40/B38 match native selected transport direction, format and size in order. Each run has one pending worker-script GET, source-local transport complete, global partial. Both programs independently pass the transport observation assertion and leave HTTP assertion unknown. These are metadata coverage and independent application observations, not decoded binary operation semantics or a claim of protocol-level causal attribution. See [optional Aevia integration](real-aevia.md).

Reproduce the controlled diagnostic with `node lab/m24-worker-cdp.ts` and the positive/negative separated-source test with `node lab/m24-source-completeness.ts` against a freshly built release and locked lab dependencies. Current development native SHA-256 `E4AF763FFA5CA9B713B3390C3CF1B4C8E55D65AFE6405ED1597178A7EAFEE1E7`, 3,343,360 bytes. The separate canonical remapped release candidate 7D5AE0CF736CC158604A0B8533F22BC68D392E44FC9819414739122BA28A5346 was also tested with actual installed MCP, two-source proof and the complete disposable Aevia UI/DB oracle: exact independent A41/B40 transport metadata, DB 0 to 6 to 12, both reloaded ink strips present (neither exact hash matched), separate transport known / HTTP unknown / global partial. This cross-run variation is expected, not a claim of deterministic rendering or fixed frame counts. The historical portable alpha does not contain this feature.

## Explicit directly owned worker HTTP (development M53)

The default page-only observation above remains unchanged. Separately,
`start 30 --worker-http /worker.js` on an explicitly bound isolated page
can discover metadata for new worker targets and manually attach exactly
one selected direct main-frame worker *without pausing it*. Positive proof
requires new target creation after arming; the same target's exact URL,
page parent ID, frame ID and browser context; and a page GET script request
with empty loader and request ID equal to the selected worker target ID.
Other contexts, frames, nested or unselected worker targets are not
attached. A duplicate matching worker or changed scope fences the result.
A URL/path match by itself is not evidence of identity. The independent
CDP qualification saw initial target creation with an empty URL followed
by a change to the same target's exact URL. The exact non-pausing manual
attachment then produced a real script terminal and a real worker fetch
response. No alternative auto-attach/worker-pause path is used by the product.

The selected worker's post-enable same-origin requests have a separate
bounded `worker-http RUN [offset]` view. The initial bootstrap terminal
can be linked at seal to the exact pending page request only after the
original document scope and cleanup are confirmed. It does not convert
wire status into effective status. The actual synthetic fixture observed
14 selected HTTP requests (real 200s, a 403, and a rejected POST), rows
paginated 12+2, other same-origin iframe/neighbor/nested/direct workers'
actual independent requests excluded, and actual page script terminal
`finished` with effective status unknown. A true second matching worker,
old worker, changed document and failed bootstrap did not produce a
success claim. A terminated worker retained only observed evidence with
source completeness false. TTL left the original worker functional.

A later independent real Aevia integration used the existing snapshotted
frontend and separately built pinned Go source, fresh local SQLite and
fixture-only trust. Two real peers drew and reloaded; durable commands
0→6→12, ink present in both after reload, one exact strip hash match. The
ordinary page observers matched 41/40 independent selected WS frames,
each retained the old pending script row and source-local transport
completeness. A third explicitly selected A-only observer instead linked
the actual canvas Worker script terminal. Independent Playwright witnessed
one created/finished script in A and two in B, all gateway HTTP 200. The
native selected A bootstrap `finished`, observed wire 200 and effective
status null; selected Worker had zero later HTTP rows after confirmed
enable, source complete for that interval. Overall still partial and B
not included; no binary application protocol/causal claim. This real-app
proof used SHA-256 `e7c9a006b821f4b10f6e7897483f7b4bde9a0bc41a429e0396019fefea0a600b`
before the final change making unobserved/withheld row counts null.
`lab/m53-worker-owner-qualify.ts` is the independent CDP qualification;
`lab/m53-worker-http.ts` the native separate positive/negative suite.
`TRACEGLINT_AEVIA_WORKER_HTTP=1` adds the optional A-only probe to the existing
isolated local integration (see [real Aevia](real-aevia.md)). No original
project/production data was modified or published.
