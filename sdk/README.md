# TraceGlint evidence reader (local SDK preview)

A dependency-free ESM package with TypeScript declarations. The Rust executable and its existing local daemon perform the queries; JavaScript validates a narrow input/output contract. The default `transport: 'ipc'` sends bounded authenticated single-request frames directly to the existing operator-owned loopback daemon. It opens no new listener and launches no CLI child for a read. Choose `transport: 'cli'` explicitly for the prior compatibility route; errors never trigger an automatic fallback. The reader itself does not launch browsers. No copy of the Rust query engine, generic JS evaluation, mutation tool, global install, postinstall script or network download. A separate explicitly owned local launch helper is described below. This is an unpublished developer preview; the package name is local, not an npm registry claim.

```js
import { openEvidenceReader, parseSealedSummary } from 'traceglint-evidence-sdk'
const client = await openEvidenceReader({
  executable: absolutePathToTrustedLocalTraceglint,
  sha256: expectedDigestFromTrustedBuildManifest,
  session: tokenFromYourOwnedRuntime,  // never log or pass to web content
  runs: [baselineRun, candidateRun],  // explicit one to four sealed run IDs
})
try {
  const before = await client.summary(baselineRun)
  const httpErrors = await client.count(candidateRun, {
    source: 'network.requests', where: { field: 'status', op: '>=', value: 400 },
  })
  // No matter how good the counts look, independently check the app postcondition.
  const change = await client.compare(baselineRun, candidateRun)
} finally { client.close() }
```

`parseSealedSummary(jsonText)` accepts a bounded scalar JSON export with schema `traceglint.summary.v1`, preserving partial/unknown states without disclosing extra fields. Parsing does **not** authenticate an artifact. The reader never reopens or creates a browser, never chooses runs dynamically and never forwards raw tool errors to callers; throw conditions use typed `EvidenceError.code`. A closed instance cannot start new reads; already in-flight reads may complete. Count predicates cover the declared subset in evidence.d.mts; separate, optional ad-hoc Glint authorization is described below. Querying creates bounded cached views in the existing daemon; it does not mutate the tested page. Sequential execution can race a different client's eviction, which is reported as an error.

The v0.1.0-alpha executable supports summary/count. Its summary has no extended capture scope flags: `scope.extended` is `null`, not guessed. Cross-run comparison requires the newer Rust `traceglint.bound-scope.v2` response; the SDK rejects earlier responses rather than endorsing unknown worker-depth or correlation-operation equivalence. The executable path and digest are checked on reader creation in both modes. With IPC the operator must also know the supplied session came from that owned runtime; a file digest is not cryptographic attestation of the already-running daemon. The SDK's API restriction is **not** OS-level privilege separation: someone with the original session credential can still invoke other CLI commands. Use trusted local applications with fresh profiles. Provide only an exported, projected summary to an untrusted consumer, never the credential.

**Opt-in projected values:** Rich HTTP values are available only for a runtime-owned fresh loopback lease armed with `response-project` and the operator’s bounded schema. A normal reader rejects `projectedResponse(run)` with `VALUES_NOT_GRANTED`. Construct a separate reader with `allowProjectedValues: true` to receive only the Rust-projected object, coverage and per-field omission reasons (wrong type, missing, redacted, limits). The default sealed-summary parser and offline MCP never return these values. This is not a secret detection or data anonymization service; only select authorized diagnostic fields.

For explicitly tagged console diagnostics in the same fresh-context lease, use `projectedConsole(run)` on the value-enabled reader. Entries have sequence number, console level and bounded projection. `matched` may exceed the number returned; overflow, omitted fields and no matching event are explicit, not evidence of success. Normal summaries never expose message text.

**Programmatic aggregates:** `reader.aggregate(run,{source:'network.requests',group:'statusClass',window:[0,500]})` returns native observed buckets. `{source:'network.requests',summarize:'bytes'}` returns observed/missing denominators and nullable min/max/mean. Both accept the same typed metadata predicates as `count`. Windows are run-relative milliseconds, end exclusive; missing evidence, empty samples and cancellation are not success proofs. No browser action, generic expression, payload or live handle is exposed.

**Frozen programs:** The operator may grant named, immutable recipes to the sealed reader. `reader.runProgram(run, 'SaveOutcome')` returns a structured native result with explicit partial status and tri-state assertions; unregistered names are refused. See [agent recipes](../docs/agent-recipes.md) in the repository. Included in local preview only. Importing an explicitly numeric storage/record boundary ref, or a projected HTTP/Console/WS/SSE value source, also requires `allowProjectedValues:true` both in the named recipe and in the reader configuration. Combined project-capture policies can return selected HTTP/Console/WS/SSE leaves from one run (scope contract v6) with sourceName and source-local eventSeq; every value grant remains independently part of the immutable capture scope. Presence-only storage boundaries do not grant an integer. The reader has no live watch or mutation authority.

**Ad-hoc sealed Glint:** For an assistant allowed to author new read-only questions, the operator can add adHocRuns: [candidateRun] (an explicit subset of runs). This is denied by default. Use reader.glintCatalog(candidateRun) for actual scalar fields and the concise grammar, then reader.runGlint(candidateRun, sourceText). Source is at most 4096 UTF-8 bytes, not a path or JS expression; the original Rust daemon compiles and executes the same bounded program IR on the already-sealed run. Named fixed recipes continue to work. Actual selected data, including legacy integer response code filters, requires both allowProjectedValues: true at reader creation and allow projected values at the beginning of the submitted text. Dynamic imports of old view refs, legacy naked queries, watch/project/control forms, active runs and ungranted runs are refused; use an explicitly registered recipe for an authorized snapshot reference. Error locations include line/column for syntax/type errors where available. A catalog is the static supported field set, not confirmation that a particular run captured a source. Use only safe disposable local data; even scalar metadata such as paths may be sensitive. This does not add new browser or capture authority.

**Selective observation:** summaries produced by metadata-only `start N --sources network|console` use scope contract 7. The reader exposes `scope.networkEnabled` and `scope.consoleEnabled` (both true for legacy full summaries), and the disabled domain's counts are null, not zero. Count/aggregate on that source is refused with NOT_CAPTURED; composed programs return unknown values/assertions. Comparison requires the same capture source set; delta for unobserved metrics is null. Older readers that do not understand v7 refuse it, instead of interpreting missing data as absence. No new authority to start capture is granted by opening a reader. Explicit operator CLI stream path metadata with --allow-query-metadata uses contract 8; scope.queryMetadataAllowed is true only for that grant (false in older strict scopes). The optional coverage.transportUrlExcluded is a count of witnessed requested-path channels outside the URL grant; nonzero is partial, not empty. New readers compare only the same scope, older readers fail closed on v8. Query keys or values are not retained or exposed.

**Frozen WebSocket attempts:** On a run explicitly armed with a stream path, `runGlint` or a registered frozen program may query `transport.channels` and select `channel,handshakeStatus,errorCount,closedAtMs,retainedMessages`. This is metadata only; no new capture or value/control grant. Query-bearing URLs remain path-only opt-in. Null handshake/close/error timestamp means no corresponding event observed. An actual WebSocket error count does not reveal the cause, and a zero retained frame count cannot prove rejection. New readers accept the additive source/basis, while still accepting older engines that do not advertise it. This source is frozen-only.

**Known independent metadata in a partial run:** current count/aggregate results include runStatus, sourceComplete, sourceStatus and completenessBasis. The new frozen-program result includes runStatus and metadataSourceBasis (null for older engines). A sealed run with only unrelated pending HTTP may have complete scoped Console or transport metadata; overall status stays partial, and missing/fenced/dropped evidence remains unknown. This is not a general query, recording or causality guarantee. For the precise isolated-pending-http proof and real tests see [source completeness](../docs/source-completeness.md).

## Separately grant a one-shot live investigation

Use only an already-running, isolated loopback Chromium page and an explicitly trusted host. The host attaches the native daemon, gets the exact target ID from its Playwright owner, and keeps the session secret itself. Give the agent a bounded capability object, not the bearer or the entire daemon API:

```ts
const investigation = await openInvestigation({
  executable, sha256, session, targetId,
  origin: "http://127.0.0.1:3000",
  sources: "network",
  maxSeconds: 20,
  allowAdHocProgram: true
})
try {
  const armed = await investigation.arm(10)
  // The separate trusted Playwright/test driver performs the authorized action.
  const sealed = await investigation.stop()
  const result = await investigation.runGlint(
    "let n = network.requests | where status >= 500 | count\nreturn n.count")
} finally {
  await investigation.close()
}
```

`import { openInvestigation } from "traceglint-evidence-sdk"`. The operator supplies the actual trusted executable/digest/session, exact target and loopback origin. Sources are both/network/console and maxSeconds is 1–60. No automatic attach, navigation, click, evaluation, user browser access, projection, debugger, arbitrary commands, mutable binding, or repeated arming. The existing openEvidenceReader remains sealed and read-only. The separate investigation can inspect only its own state/summary, and if the operator explicitly enables ad-hoc metadata Glint, discover the static fields via glintCatalog() and run it on its own sealed run. A frozen program never itself drives a browser action.

If arm's response is lost, **do not re-arm**. Use status to recover the same ticket, or cancel to fence a possibly delayed arm. A cancellation before native arm arrival consumes the ticket; late arming is refused. Concurrent calls to the same object are rejected; await the outstanding call (including its timeout) before recovering. A second investigation cannot take over the daemon's active capture. Stop is idempotent over its own retained run, cancel is partial, expiration is not evidence of absence, and close never detaches the host or closes the tested page. If status says NOT_CAPTURED after a lost reply, cancel before abandoning the grant to fence a late arm. A returned cleanup:false means disarming was not confirmed; the native observer connection was closed on this ticket's failed cleanup, but the host must handle the partial result and explicitly recover or detach the daemon. Ticket IDs are not exposed by the SDK; the native daemon retains up to 64 consumed ticket identities, even after the four-run evidence retention expires; a full registry refuses new tickets until the owner explicitly reattaches.

The API is a capability boundary for a cooperating trusted host, not an isolation barrier against someone already holding the full native session secret. IPC remains local authenticated loopback; verify target/origin and profile ownership before constructing a grant. The user must independently authorize and verify the application's side effects. No autonomous recurring capture is implied.

**Packaging direction:** a native release is currently selected explicitly by absolute path plus digest. A future runtime npm package can select an exact-version optional platform-specific native package and a small CLI launcher; the JS SDK stays thin and can also use a separately verified binary. No automatic downloading, registry publication, prebuilt package availability or stable API promise here.

## Reopenable investigation is not required for offline timeline followups

The host may grant an exact already-existing local artifact and a verified executable to an independent bounded workbench. This uses a foreground child, no Chrome, runtime session secret or arbitrary command. Unlike repeated one-shot trace-slice, the source is validated once. An SDK agent receives a frozen summary/catalog and a typed method for up to the operator-selected number of numeric windows.

```ts
import { openTimelineWorkbench } from 'traceglint-evidence-sdk'
const timeline = await openTimelineWorkbench({ executable, sha256, trace,
  memoryMiB: 32, maxQueries: 8 })
try {
  const marker = timeline.summary.optInMarks.find(m => m.name === 'tg.busy.start')
  if (marker) {
    const first = await timeline.query({ pid: marker.pid, tid: marker.tid,
      fromUs: marker.us, toUs: marker.us + 100_000 })
    // Decide the next window from the prior observation, without reopening the file.
    if (first.window.observedInstrumentedWallUnionUs !== null) {
      const narrowed = await timeline.query({ pid: marker.pid, tid: marker.tid,
        fromUs: marker.us, toUs: marker.us + 10_000 })
    }
  }
} finally { await timeline.close() }
```

The verified native runtime owns all interval semantics and budget enforcement. The host's file choice cannot be changed by a query; concurrent requests, arbitrary fields, invalid windows and exceeding the host's query grant are refused. Source loss and empty-window unknown remain partial, not zero. The SDK verifies the protocol/frame and selected numeric results and rejects inconsistent evidence. Await `close()` (idempotent after successful close); it confirms release of only its own child. Initialization has a bounded timeout and failed protocol kills that child; no process or extra browser authority is shared with an Agent. Index memory is temporary while the workbench is open, distinct from the lightweight observation daemon. See [offline timeline limits and measured repeated windows](../docs/large-imports.md). This is a local development API, not a published npm package.

## Single-document metadata plan

For an Agent granted `allowAdHocProgram: true` on an existing local page, the same [investigation.glint](../examples/investigation.glint) text can unify the one-shot observation, optional positive watch and frozen metadata program. The host still chooses the exact target, loopback origin, maxSeconds and allowed sources, and separately owns the application driver. The plan can only narrow that grant. For example, after creating the same `openInvestigation` object as above:

```ts
try {
  const ready = await investigation.beginPlan(glintText)
  if (!ready.ready) throw new Error('Investigation was not ready')
  // The separate authorized driver acts; the plan does not act on the page.
  const observed = await investigation.planStatus(3000)
  const result = await investigation.finishPlan()
  // result.capture, result.witness, result.analysis (including assertion verdicts)
} finally { await investigation.close() }
```

One plan only per grant. Optional `planStatus(waitMs)` bounded at 5 seconds (underlying individual authenticated IPC still has its own failure timeout); caller timeout leaves the watch alive within its plan. If an actual arm reply is lost, call planStatus or cancel; don't begin again. No values or imported views, no arbitrary browser movement, no raw watch or ticket ID exposed. Watch partial/not matched and sealed program evidence are deliberately separate. Existing arm/status/stop, registered recipes, and sealed readers remain usable. On successful normal finish the host still owns the independent page and daemon; close fences any incomplete arm/observation. Native compiled plan is retained only with its run, subject to the existing bounded run/watch histories.

## Launch your local test page (current development SDK)

For a new explicitly authorized disposable test page, skip the manual
session/bind setup. Provide the verified native executable, its trusted
SHA-256, and the exact local HTTP application URL with a non-default port.
The native foreground launcher creates one isolated browser and binds the
designated page; this SDK simply owns that process and the existing typed
investigation grant.

~~~ts
import { launchTestPage } from 'traceglint-evidence-sdk'
const owner = await launchTestPage({
  executable, sha256, url: 'http://127.0.0.1:3000/',
  sources: 'network', maxSeconds: 15, ttlSeconds: 60,
})
try {
  // Connect your authorized test driver to owner.page.browserEndpoint.
  // Verify owner.page.targetId before acting; the SDK does not click.
  await owner.investigation.arm()
  // Perform the actual authorized UI action with your existing test driver.
  await owner.investigation.stop()
  const summary = await owner.investigation.summary()
  // Independently validate the application outcome.
} finally {
  const receipt = await owner.close()
  // Check receipt.browserClosed and captureCleanupConfirmed.
}
~~~

Run the [same local two-editor note-save/reload example](../docs/save-investigation.md) in ordinary SDK, CLI, optional Glint or MCP mode. It tests one-use scopes and independent stored state; the SDK does not need the user to assemble separate ticket, target or session steps for a new page.

For a trusted MCP host instead, explicitly set mode: 'mcp'. The same native
owner prepares a temporary non-secret investigation manifest with exact
scope and verified executable identity, and provides a one-use private
stdio configuration:

~~~ts
const owner = await launchTestPage({
  executable, sha256, url: 'http://127.0.0.1:3000/',
  sources: 'both', maxSeconds: 20, ttlSeconds: 90,
  allowAdHocProgram: true, mode: 'mcp',
})
try {
  const privateConfig = owner.takeMcpConfiguration()
  // Pass command, args and env ONLY to your trusted MCP client transport.
  // Do not print, serialize, expose in conversation, or pass to page content.
  // Connect your independent authorized page driver to owner.page.
  // Close your MCP client before closing the page owner.
} finally { await owner.close() }
~~~

These modes are intentionally mutually exclusive on one wrapper grant. A trusted caller can copy credentials, so this is not adversarial privilege isolation. Default SDK
mode never returns the bearer; explicit MCP configuration contains the
private TRACEGLINT_SESSION environment credential and is not an agent-visible
tool result. The generated manifest contains no bearer, is read once by the
existing native MCP, and is removed on owner cleanup/exit if still the
original unchanged file. A replaced manifest is never deleted. This API
does not authorize arbitrary Page objects/Playwright WebSocket endpoints,
other origins, production or personal browsers, actual-value projections,
or raw profiling. It is not a network firewall and not OS-level isolation.
The exact native launch authorization and TTL remain authoritative. Native
expiry bounds abandoned work; an unconfirmed closure is explicitly partial,
not a proof the browser closed. Finish the MCP transport or investigation
and close the owner in a finally block. Older alpha-2 executables do not
implement the new native launch command; no fallback to arbitrary attachment.


## Explicitly share selected sealed sources (current development source)

For an existing owned sealed run, the trusted host may configure a per-run
`sourceGrants` list on the existing evidence reader rather than register a
new recipe for each investigation:

```ts
const reader = await openEvidenceReader({
  executable, sha256, session, runs: [run],
  sourceGrants: [{run, sources: ['network.requests','console.events','source.stack_frames']}]
})
try {
  const catalog = await reader.glintCatalog(run) // exact allowed scalar fields
  const result = await reader.runGlint(run, programText) // same Glint as CLI/MCP
  // Inspect result.bindings and assertions; partial counts are observations.
} finally { reader.close() }
```

The explicit source grant substitutes for `adHocRuns` on that run, narrows
it to those listed canonical scalar data sources, and refuses other reader
methods (summary/count/registered recipe/snapshot comparisons) for that run.
It never enables capture, projected application values, raw stacks or arbitrary
view imports. The run must already be explicitly captured. Other runs in an
ordinary reader retain their existing grants. The catalog and result have
`scopedSources`; queried `bindings` include precise state and source proof,
with no ungranted legacy source inventory. `businessVerdict` stays unknown.
See [the same cross-source program](../docs/glint-quickstart.md#one-query-across-authorized-sources-current-development-source)
and the [native MCP grant](../docs/native-mcp.md#optional-scalar-glint-queries-in-the-same-sealed-reader-development).

For post-Alpha-3 development, `sourceGrants` can separately include
`diagnostics.errors` on a specifically granted sealed error-context run.
Ordinary metadata grants do not include this source. No raw request headers,
credentials or log content is returned. See [the capture grant and exact
query](../docs/agent-entry.md#explicit-error-context-post-alpha-3-development).

Post-Alpha-3 `openTimelineWorkbench` also returns `queryMany(windows)` for one to
six already-known exact windows. The compact reply contains `status`,
`sourceReads:1` and ordered `windows` equivalent to individual query results.
Each still consumes one grant from `maxQueries`; malformed/over-budget groups
are rejected before sending, and close retains accumulated partial status. Use
`query` for a result-dependent next question; no new browser or file authority.
