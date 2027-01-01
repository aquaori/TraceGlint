# M2 local investigation guide

These CLI commands assume a dedicated Chromium instance, a successful authenticated TraceGlint attach, and an exact page ID supplied by the owner. Do not attach to a daily profile. Two tabs with the same URL are not the same target. There is no side-effecting API on a borrowed tab.

### Element vs application outcome

```text
hit-test #save --suspect #shield
```

A read-only center-point result can identify the receiving node/descendant and bounded same-origin candidate rules. It does not click or prove persistence. Use Playwright for the actual action. Only the unzoomed desktop main document is presently verified; missing/ambiguous selector, foreign child frame, offscreen center, changing document and incomplete ancestry are not successes. CSS query strings, element text and HTML are not returned.

### Compare stored state without changing it

```text
storage-snapshot local scale --integer
record-snapshot idb prefs settings scale --field value
record-snapshot cache fixture-cache /asset --field code
storage-diff <older-ref> <newer-ref>
```

There are also presence-only named session storage, script-visible cookie (not HttpOnly), IndexedDB database, Cache Storage cache and service worker registration projections. Compare the *same* key, target and mode across two points. Eight references are retained. A 4 KiB cap on cached JSON, absent permissions and a wrong type may produce partial rather than a guessed value. Origins/storage keys are not enumerated for export. For a rollback check, compare the two storage values to the *application's* observed request initiator, emitted value and independently checked UI/server result. One snapshot cannot tell you which source was read.

### Realtime and multi-target lifetimes

```text
start 30 --stream /events --json-id op
stop <run>
query <run> 'transport.messages | select seq,direction,transport,bytes,operations,decode'
start 30 --targets
stop <run>
query <run> 'targets.events | select kind,instance,generation,event,phase'
```

These modes are explicit and separate. An ordinary capture does not silently retain transport data. Omit --json-id for lengths and directions only. By default a channel at the selected same-origin path carrying a query (or other URL component outside the grant) is deliberately excluded; urlScopeExcludedChannels counts those witnessed exclusions and the run is partial, not an observed zero. For an actual app whose WebSocket/SSE needs query parameters, explicitly use `start 30 --stream /events --allow-query-metadata`. This selects exact origin/path and metadata only; no query keys, values, raw URL, body decoding, JSON-ID or value projection. The options are mutually exclusive. Portable contract 8 preserves this authorized scope, and comparisons with the strict path scope are rejected. An already-open socket whose creation was never observed still yields unknown/coverage gaps when frames arrive; there is no backfill or automatic reconnect. An explicitly selected numeric JSON field can distinguish equal-size JSON text, binary UTF-8 JSON and batches, but opaque/nonmatching encodings remain unknown. All earlier history is unknown; a newly attached child frame fences leaf-document socket observation. Worker/iframe target observation is page-scoped (not browser-context-wide) and never pauses workers. Earlier/late/missed intervals are not magically reconstructed. A received operation key **is not** an applied operation or a rendered pixel.

### Controlled changes on a disposable clone only

```text
sandbox-open http://127.0.0.1:<approved-fixture-port>/ 90
sandbox <lease> viewport 390 730
sandbox <lease> probe-style #badge font-size
sandbox <lease> offline
sandbox <lease> clear
sandbox <lease> close
```

Keep lease and session handles private. This creates a **new, empty browser context** for the explicit local fixture; it does not clone another tab's account, document state or route handlers. Do not let any other controller change the owned clone's settings during its lease. A borrowed target or another session cannot be substituted for the lease capability. Offline is acknowledged by the protocol; use an independent real fixture request to establish its effect. Clear restores this clone's settings; on close, TTL and the owner's transport disconnect Chromium disposes the dedicated context. Cleanup uncertainty is reported, not assumed away.

The active layout probe uses up to 12 matched numeric CSS declarations and two temporary sentinel values in an explicitly owned context. It distinguishes active media and inherited numeric sources. It does not report a CSS variable, unsupported cascade or ambiguous source as a winner. Reported indices are zero-based CSSOM rule paths (e.g. [4,0] is the first inner rule of the fifth stylesheet rule), not invented source lines. The second client and the independent fixture verify rollback. The regular hit-test remains passive.

Run `npm run test:m2` for all local validation cards. Passes apply to these declared capabilities, not universal DevTools panel parity. Additional intervention profiles, safe replay policy, portable application adapters and complete CSS/source coverage require separate evidence.
## M5 additions
`start 45 --targets` remains direct lifecycle observation. Opt into `start 45 --targets --nested` to observe the first **two** levels of same-origin dedicated workers of that bound page. Query `targets.events | select kind,instance,parentInstance,depth,event`. It does not pause a worker, read its payload, or claim worker creation time from a pre-existing attachment. Unknown pre-subscription history, third-level workers, foreign-origin content and arbitrary target graphs are not covered. The cumulative recursive-subscription ceiling is 32, with explicit coverage gaps on loss.

In a fresh, exclusively owned lease only, `sandbox <lease> cache-off` disables cache use and `sandbox <lease> throttle 240 1024` models 240ms latency and 1024 **kilobits per second** each way. `clear` restores known fresh defaults. Do not use a protocol acknowledgement as a performance measurement; verify the action by timing/counters on the test app.

## Passive diagnosis of a hidden control (development source)

After attaching and binding the exact isolated local test page, ask:

```text
visibility .toggle-all-label
hit-test .toggle-all-label
```

The first command can be useful even when a hidden element has no box and
center hit testing is not possible. It reads bounded computed `display`,
`visibility`, `opacity` and `content-visibility` on the selected main-document
node and up to 11 DOM ancestors. It identifies a witnessed `display:none` on
self or a verified ancestor, eligible zero opacity on a box-generating
style, and the **selected element's** computed hidden/collapsed visibility.
That distinction matters: a child can explicitly override an ancestor's
`visibility:hidden`. Zero opacity on a `display:contents` ancestor is not
reported as a blocker. Content visibility is shown as observation only, not
diagnosed. No supported blocker observed is not proof of visibility, paint,
actionability or correct rendering. Use the real application and hit-test
for those conclusions. Clipping, occlusion, masks, transforms, composed
shadow ancestry, and foreign child documents are outside this classifier.

The output is point-in-time metadata only: standard tags, enumerated/numeric
computed values, relation and depth, at most eight distinct candidate-rule
projections from four relevant chain nodes. Inline style candidates and
matched same-origin external stylesheet paths with one-based declaration
lines may be identified; unlocated or sensitive paths are withheld.
Matched declarations are not definite cascade winners, and zero candidates
is not evidence that no CSS rule exists. No HTML, CSS selector text, names,
attribute values or arbitrary rules are exported. The inspector does not
scroll, click, evaluate caller scripts, modify CSS, start capture or take
ownership. It verifies selected node/backend identity, the observed chain
and computed values twice within a bounded inspection; a detected document
change, mutation, differing sample or active capture is refused, and
missing/deep ancestry or missing properties produces partial. This is not
an atomic browser snapshot; it cannot prove every interleaved mutation was
detected. The existing exact bind and detach contracts
apply, with no additional perpetual observer.

Actual untouched pinned TodoMVC JavaScript-ES5 distribution
(ff43b02e59dfa604386bb382034b2cd07c2bcd8a), with ordinary independent UI
actions and model checks: empty list, toggle-all label itself computes flex
and visible, but ancestor `main` at depth two has display none and label
has no rects. An inline candidate is identified. Adding one actual item
removes that observed ancestor blocker. Without completed items, the clear
button itself computes display none; completing the item makes it visible.
While editing the row, the actual `.view` element computes display none,
with a matched `/index.css` line 178 candidate verified against the pinned
source. Clicking clear-completed then returns to the original empty state,
with the hidden ancestor observed again. The independent store/UI counts
are 0/0, 1/0, 1/1, 0/0 (all/completed), and sibling unaffected. Additional
separate synthetic controls cover opacity, visibility inheritance and
override, display:contents, offscreen/no scrolling, privacy, depth cap,
closed shadow/subframe, active capture, and mutation followed by stable
lookup. Not a claim of universal visibility or complete DevTools CSS.
Reproduce with `node lab/m46-visibility.ts` on the configured pinned local
TodoMVC checkout; no upstream app changes or third-party fixture source
redistribution.

Final integrated Windows native release build SHA-256
`16c3e296f8b9ba043678e07193a884f464953b9c001d277edf17c2e0bc524f83`
(4,141,056 bytes) passed these actual UI/scoped tests, strict Clippy, 43+1
Rust tests, TypeScript, existing hit-test and accessibility, before/after
DOM/network boundary with real clicks and independent server state, metadata
presets/discovery (8,170-byte full catalog within its wire cap), and heap
structural negatives. The asynchronous mutation test does not fake a
rejection: an initial background timing attempt on the final binary
returned a legitimate stable sample; the improved foreground test observed
16 timer ticks over the first complete command with an accepted sample and
15 over the second with actual `STALE_REF`, followed by a valid stable
lookup after stopping the timer. Those tick counts include CLI overhead;
not every tick is known to fall within the native two-sample window.
