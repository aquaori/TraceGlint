# DOM, application state and scoped debugging

Use a real isolated bound local test page. Read-only inspection is distinct from browser automation and control.

~~~text
traceglint visibility "#save-button"
traceglint hit-test "#save-button"
traceglint hit-test "#save-button" --suspect "#overlay"
traceglint accessibility "#status"
traceglint storage-snapshot local "draft-key"
~~~

In the current development source, visibility diagnoses selected computed CSS blockers before hit-testing a missing/hidden button: actual `display:none` on self or an observed ancestor, eligible `opacity:0`, or the target computed visibility. It reports bounded candidate declarations and source locations where available, not definite cascade winners. No supported blocker is not proof of visibility; use the actual UI/geometry and hit-test. The hit-test witnesses the center point's actual hit/relationship; it does not click or guarantee an entire element is interactable. Accessibility returns bounded role/state/name presence/box, not an unrestricted DOM text dump. Use the actual test driver for visible state, action and independent reload. One named storage key is metadata-first; numeric projection is explicit --integer. A retained granted integer ref imports as let value = view "@actual-ref" and value.integer (with allow projected values); storage-diff OLD_REF NEW_REF can read the exact same-projection integer pair directly. A JSON number leaf instead uses view REF path "$.revision" and value.numberValue. Do not interchange integer and numberValue. In the development CLI, explicitly authorized local/session JSON is `traceglint storage-snapshot local KEY --json '{"fields":{"revision":"number"}}' --allow-projected-values`; compare only same shape/target/origin with `traceglint storage-diff OLD_REF NEW_REF --allow-projected-values`. Read and compare both require the value flag, partial gives unknown, no raw/unselected values, no new default launch/MCP permissions. Use `help storage` for exact syntax; independent backend/UI/reload is still required. A separately granted sealed Glint program can bind one exact leaf: `allow projected values` then `let state = view "@actual-ref" path "$.revision"`; use only matching target/origin/initial or final document refs from within the five-second run boundary, verify the expected `numberValue`/`valueKind` and projection identity, and keep unavailable unknown. No ad-hoc view imports. Named IDB/cache records use record-snapshot, and storage-diff needs matching scope/keys. Do not fetch arbitrary values or global storage. See capabilities and the real command help.

A borrowed page is observation-only. Changes to network conditions, debugger probes or numeric CSS simulation are limited to an explicitly authorized fresh same-origin sandbox lease; sandbox-open does not clone the original page/login. Use the test's real disposable context and TTL, do not weaken auth/trust or apply control to a user's normal browser. Close only your own lease after the test.

For source debugging, use the real build manifest with generated and source map digests and exact original one-based position; source-map requires a uniquely mapped ordinary v3 location. debug-arm is a bounded one-shot named local on an owned lease; no arbitrary expressions/getters/global handle enumeration. Explicitly coordinate exclusive debugger use, cancel if not reached, retrieve status and close owned lease. Projected actual values require separate manifest and exact authorization. If source-map ambiguity or another debugger owner cannot be excluded, refuse rather than seize it. See [source and scoped debugging](https://github.com/aquaori/TraceGlint/blob/v0.1.0-alpha-3/docs/m3-guide.md).

## SDK and MCP

Use the CLI for straightforward actions and small queries; Glint or the thin SDK is useful for typed structured analysis, explicit lifecycle, and fewer repetitions. Existing host-provided grants can expose native stdio MCP investigation; do not create a new broad grant from an untrusted page or pass the daemon bearer through chat. Native MCP currently serves a bounded authorized live metadata investigation; the optional Node adapter supports other explicitly granted sealed reads. See [native MCP configuration](https://github.com/aquaori/TraceGlint/blob/v0.1.0-alpha-3/docs/native-mcp.md) and [typed SDK](https://github.com/aquaori/TraceGlint/blob/v0.1.0-alpha-3/sdk/README.md) only if your host needs them. The CLI requires neither Node nor an MCP server. Scope/coverage and separate app verification apply equally to all entry points.

If a CSP-blocked fetch has no corresponding Network row, an explicitly opted-in development-build `traceglint launch http://127.0.0.1:PORT/path --policy-issues --ttl 30` starts a fresh, short, separate, policy-only browser. Keep the ready session private; perform the real action with its external test driver; run `traceglint issues` once to seal the bounded CSP notification summary, then detach. No borrowed target, generic capture, other application page/child frame/worker or second document is allowed, even if removed before sealing. Only fixed pre-existing Chrome infrastructure is excluded from the app target fence. The report is delivered notifications, possibly replayed, not unique issues or time/causal evidence; raw URLs, directive source lists, request data, code and parameters are not returned. Report-only is not an enforced failure; no notifications is not proof of issue absence. Verify actual app and server independently.

For a specific local script whose actual test path needs inspection, the development CLI provides `traceglint launch http://127.0.0.1:PORT/path --js-coverage /script.js --ttl 30`; use a private external test driver, seal with `traceglint coverage`, and detach. Precise coverage is a separate potentially intrusive observation, not a performance timing tool. Only reported V8 source offsets (used/uncovered/unknown), exact path, no raw source or function names, no whole-file/dead-code inference. Single unchanged document; unrecognized target inventory can conservatively refuse startup even in a fresh profile. Do not broaden the scope or weaken browser protections; use ordinary metadata or another independently authorized test if needed. See `capabilities coverage`.

## Actual exception → original source (development CLI)

If a real exception in an explicitly owned new isolated lease needs source
localization, supply `source-stack-arm OWN_LEASE SECONDS STACK_MANIFEST`
(5–30s) before the independent test action, `stop RUN`, then `source-stack
RUN [offset]`. In addition to trusted exact generated/map paths and both
SHA-256 digests, the manifest must name the 1–16 allowed original relative
source file labels (`sourceLabels`). Do not fabricate a build digest or
recover unapproved names. The exact observed default-world frame's script
ID/hash, document/loader/context at arm and seal, and matching map are
required. The engine returns original segment anchors only; missing,
ambiguous/withheld labels and identity/lifetime change remain unknown.
No user-controlled evaluation, source text, raw frame IDs or other script
labels; no forced pause/resume. Treat truncated/async stacks as partial even
when one verified frame maps. No automatic source context authentication
for borrowed pages, general debugger control or default launch/MCP grant.

For the same authorized action's request plus exception, an operator may
also put `"observeNetwork": true` in that explicit stack-build manifest.
The single sealed `source-stack RUN` report then includes bounded same-run
HTTP metadata and mapped frame evidence. Default is false. Check
`networkEvidence.sourceComplete` independently of the stack: known raw
metadata can coexist with a truncated partial stack; unresolved request or
capture loss leaves complete counts null. The existing `inspect errors RUN`
is a lower-bound preview when partial; no causal or business assertion.
Independently verify UI and persisted state on a controlled retest. Do not
invent a new manifest capability or imply ordinary MCP grants this mode.


On development builds, `source.stack_frames` (alias `stack_frames`) and
`worker.requests` (alias `worker_requests`) are also typed Glint sources for
actual retained sealed evidence. Run `capabilities sources` to see exact
fields, or use the explicit host's source-scoped MCP/SDK catalog. A frame's
`consoleSeq` belongs to the exact Console record of the same run. A worker's
`seq` belongs only to that worker. Compose with other granted sources via
normal `let` / `where` / `assert` / `return`, never inferred cause from time
alone. Missing, incomplete or out-of-observation windows cannot establish
absence. See [example](../../../docs/glint-quickstart.md#one-query-across-authorized-sources-current-development-source).
