# DOM, application state and scoped debugging

Use a real isolated bound local test page. Read-only inspection is distinct from browser automation and control.

~~~text
traceglint visibility "#save-button"
traceglint hit-test "#save-button"
traceglint hit-test "#save-button" --suspect "#overlay"
traceglint accessibility "#status"
traceglint storage-snapshot local "draft-key"
~~~

In the current development source, visibility diagnoses selected computed CSS blockers before hit-testing a missing/hidden button: actual `display:none` on self or an observed ancestor, eligible `opacity:0`, or the target computed visibility. It reports bounded candidate declarations and source locations where available, not definite cascade winners. No supported blocker is not proof of visibility; use the actual UI/geometry and hit-test. The hit-test witnesses the center point's actual hit/relationship; it does not click or guarantee an entire element is interactable. Accessibility returns bounded role/state/name presence/box, not an unrestricted DOM text dump. Use the actual test driver for visible state, action and independent reload. One named storage key is metadata-first; numeric projection is explicit --integer. Named IDB/cache records use record-snapshot, and storage-diff needs matching scope/keys. Do not fetch arbitrary values or global storage. See capabilities and the real command help.

A borrowed page is observation-only. Changes to network conditions, debugger probes or numeric CSS simulation are limited to an explicitly authorized fresh same-origin sandbox lease; sandbox-open does not clone the original page/login. Use the test's real disposable context and TTL, do not weaken auth/trust or apply control to a user's normal browser. Close only your own lease after the test.

For source debugging, use the real build manifest with generated and source map digests and exact original one-based position; source-map requires a uniquely mapped ordinary v3 location. debug-arm is a bounded one-shot named local on an owned lease; no arbitrary expressions/getters/global handle enumeration. Explicitly coordinate exclusive debugger use, cancel if not reached, retrieve status and close owned lease. Projected actual values require separate manifest and exact authorization. If source-map ambiguity or another debugger owner cannot be excluded, refuse rather than seize it. See [source and scoped debugging](https://github.com/aquaori/TraceGlint/blob/v0.1.0-alpha-2/docs/m3-guide.md).

## SDK and MCP

Use the CLI for straightforward actions and small queries; Glint or the thin SDK is useful for typed structured analysis, explicit lifecycle, and fewer repetitions. Existing host-provided grants can expose native stdio MCP investigation; do not create a new broad grant from an untrusted page or pass the daemon bearer through chat. Native MCP currently serves a bounded authorized live metadata investigation; the optional Node adapter supports other explicitly granted sealed reads. See [native MCP configuration](https://github.com/aquaori/TraceGlint/blob/v0.1.0-alpha-2/docs/native-mcp.md) and [typed SDK](https://github.com/aquaori/TraceGlint/blob/v0.1.0-alpha-2/sdk/README.md) only if your host needs them. The CLI requires neither Node nor an MCP server. Scope/coverage and separate app verification apply equally to all entry points.

If a CSP-blocked fetch has no corresponding Network row, an explicitly opted-in development-build `traceglint launch http://127.0.0.1:PORT/path --policy-issues --ttl 30` starts a fresh, short, separate, policy-only browser. Keep the ready session private; perform the real action with its external test driver; run `traceglint issues` once to seal the bounded CSP notification summary, then detach. No borrowed target, generic capture, other application page/child frame/worker or second document is allowed, even if removed before sealing. Only fixed pre-existing Chrome infrastructure is excluded from the app target fence. The report is delivered notifications, possibly replayed, not unique issues or time/causal evidence; raw URLs, directive source lists, request data, code and parameters are not returned. Report-only is not an enforced failure; no notifications is not proof of issue absence. Verify actual app and server independently.
