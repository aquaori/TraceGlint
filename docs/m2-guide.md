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
