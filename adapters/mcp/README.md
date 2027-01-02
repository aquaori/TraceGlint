# TraceGlint sealed-evidence MCP (local development preview)

For new builds, a lightweight native stdio entry point supports the same one-use investigation grant without Node, plus a separate
operator-granted read-only mode for fixed sealed reports. See [native MCP investigations](../../docs/native-mcp.md) for its configuration, measured scope and known limitations. This adapter still supports offline exports, sealed-session grants, and investigations.

Optional Node 22+ stdio process, separate from the Rust daemon. No HTTP server, browser action, generic path, shell or arbitrary program submitted by an agent. The host chooses **one** of two modes.

## 1. Offline exports (unchanged)

Start with command `node`, args `[absolute/server.mjs, absolute/summary-a.json, absolute/summary-b.json]`. Each file must be a complete UTF-8 **export envelope**, from `traceglint export RUN` on a sealed run, not raw browser data. Supply 1–4 distinct canonical local paths, one summary ≤8 KiB. Files are read once at startup and projected to known scalars. The sole tool is `traceglint_read_summary`, with opaque slots `r1`–`r4` in argument order. No running daemon or browser is required. Exports are not signed; validate their provenance.

## 2. Operator-owned sealed runtime

Use the local SDK-backed session manifest mode if a permitted TraceGlint daemon is still running, **after** the relevant runs are sealed. The operator may grant a 1–4 run list with separate per-run metadata, named-recipe and optional ad-hoc-program permissions. The adapter never attaches to a browser, selects a replacement run, starts a capture, or changes a page. All execution remains in the original native engine; the Node adapter does not duplicate evidence analysis or spawn a CLI process on each read.

Create a canonical local JSON manifest (max 32 KiB), for example:

```json
{
  "schema": "traceglint.mcp.sealed-session.v1",
  "executable": "C:/replace/traceglint.exe",
  "sha256": "replace-with-the-trusted-build-sha256",
  "runs": [
    {"id": 1, "metadataQuery": true, "programs": ["VerifySave"], "adHocProgram": true},
    {"id": 2, "programs": []}
  ],
  "programs": {
    "VerifySave": {
      "let": [
        {"name":"request","query":{"source":"network.requests","steps":[
          {"where":["method","==","PUT"]},
          {"select":["status"]},{"take":1}]}}
      ],
      "return":{"http":{"from":"request","row":0,"field":"status"}},
      "assert":[{"name":"expected","left":{"from":"request","row":0,"field":"status"},"op":"==","right":{"literal":204}}]
    }
  }
}
```

Replace the binary path/hash with a known local release and the IDs with actual sealed runs from **your** daemon. Set the daemon's session in the trusted MCP host's private environment variable `TRACEGLINT_SESSION` and use command `node`, args `[absolute/server.mjs, "--session-manifest", absolute/grant.json]`. Do **not** include the session token in the manifest, process arguments, chat or tool calls. This starts a local client of an existing authorized daemon; file SHA-256 is not cryptographic attestation of the listening process. No service automatically reads current browser state on startup.

The manifest and recipes are read once; replacing the file does not escalate a running reader. The adapter validates the binary, session and all sealed runs at startup. A lost/evicted run returns an error rather than silently replacing it or returning empty evidence. No automatic fallback or recapture.

| Tool | What it can read |
| --- | --- |
| `traceglint_read_summary` | Any explicitly granted sealed run's counts, scope and coverage; opaque slot `r1`, `r2`, etc. |
| `traceglint_query_metadata` | Only slots with `metadataQuery:true`. Typed count, group or numeric statistic of retained network/console metadata, with single bounded scalar filter; no URL/path filter, bodies, log messages or arbitrary plan. Optional half-open run-relative window for aggregates. |
| traceglint_run_program | Only named recipes and exact slot/program pairs granted in the manifest. Immutable, bounded native programs and structured tri-state assertions. No caller-supplied recipe JSON, shell expression or raw query. |
| traceglint_glint_schema | Only slots with adHocProgram:true. Discover the real scalar field types and concise text grammar/limits; static catalog, not source capture evidence. |
| traceglint_run_glint | Only slots with adHocProgram:true. Submit a newly authored bounded read-only Glint program (up to 4096 UTF-8 bytes) on its existing sealed run. No named recipe needed. |

Only available tools/refs are advertised. If the manifest intentionally has no metadata, named-program or ad-hoc grants, the corresponding tools are not registered. Ad-hoc remains separately disabled by default: it cannot open a run or watch, project data, read an ungranted frozen view, perform CDP or issue a browser action. The Rust compiler returns typed syntax/error locations and runs exactly the existing sealed program engine. Actual data (including legacy numeric response code) needs both the host allowProjectedValues:true permission and explicit allow projected values in the program, in addition to prior capture authorization. The summary and narrow metadata tools never implicitly acquire this authority. See [agent recipes](../../docs/agent-recipes.md) and [structured observations](../../docs/structured-observations.md) in the repository. Actual selected diagnostic values (including storage-boundary integers) require three independent steps: a previously schema-granted HTTP/Console/WS/SSE capture or explicit numeric storage/record projection, the named recipe's `allowProjectedValues:true`, and the manifest's `allowProjectedValues:true`. Do not grant an artificial or sensitive run to an agent. An operator can also grant a named recipe over a multi-source project-capture run (scope contract v6); one explicit sourceName plus its own eventSeq identifies a leaf's original event. Default summaries and metadata tools never export projected values. A passing assertion is about its declared predicate, not necessarily the app's business result; independently verify the postcondition.

The optional stdio process uses the official MCP server library; no install/download or registry publishing at runtime. Maximum 8 KiB input frame/256 lines/512 KiB lifetime input and 8 KiB serialized tool result (including compatibility text plus structured result). Output exceeding that limit returns `MCP_OUTPUT_LIMIT` without partial values; narrow the operator-approved recipe. The existing SDK has four concurrent read slots. Closing the adapter does not detach or close the user's daemon/browser. Resource accounting distinguishes this optional Node process from the native resident daemon.

For local offline-package testing with the independent official MCP client, run `pwsh -NoProfile -File lab/m6-mcp.ps1 -Offline -Live` from the repository after building the selected preview executable and caching the explicit test dependencies. Real tests use disposable Chromium, strictly synthetic backend/data and both legacy and modern MCP negotiation. No arbitrary remote access or OS-level privilege isolation is claimed; don't give an untrusted process the original token. The adapter and SDK remain a local preview, not npm publication; official dependencies carry their own licenses.

## Separately configured one-shot live investigation

This is an additional opt-in launch mode, not an upgrade to the privileges of the sealed-session or offline modes. The trusted host first attaches TraceGlint to an existing isolated loopback Chromium test profile and obtains the exact target ID from its Playwright/test owner. Save a private local manifest, for example:

```json
{
  "schema": "traceglint.mcp.investigation.v1",
  "executable": "C:/test-tools/traceglint.exe",
  "sha256": "<actual 64-digit lowercase release SHA-256>",
  "targetId": "<actual page target ID>",
  "origin": "http://127.0.0.1:3000",
  "sources": "network",
  "maxSeconds": 20,
  "allowAdHocProgram": true
}
```

Set TRACEGLINT_SESSION only in the trusted MCP process environment. Launch the installed adapter with `--investigation-manifest ABSOLUTE-CANONICAL-MANIFEST.json`. Never put the bearer in the manifest or tool arguments. The profile and exact target/origin must be explicitly owned/authorized by the host. Choose sources both/network/console and a 1–60 s maximum. The agent cannot choose another target, widen the source set, or gain value projections in this mode.

- `traceglint_begin_investigation` arms the one permitted window, optionally with a shorter duration.
- `traceglint_investigation_status` reads the same ticket, including recovery after a lost arm reply.
- `traceglint_finish_investigation` (stop or cancel) closes only that observation. Trigger the application action separately through the authorized Playwright/test driver.
- `traceglint_investigation_summary` reads the sealed counts/coverage; null is not collected, not zero.
- If explicitly enabled, `traceglint_investigation_glint_schema` and `traceglint_investigation_glint` discover static metadata fields and compose a bounded read-only program over the same sealed run. No imported views, actual-value projection, or new observation from Glint.

The one-use grant is not a browser controller or a persistent background recorder. On a lost reply, do not call begin again; inspect status or cancel, which fences a late arm. A normal stdin EOF cancels the adapter's own active window, leaving the host daemon and browser open; an abrupt process termination is bounded by the native capture TTL. Cleanup unconfirmed is signaled as a partial receipt/error, not optimistic success. Another holder of the full native session credential is already trusted with its broader native interface. Keep the session in the host and do not expose it to model-generated arbitrary commands.

The real local holdout for this adapter is lab/m22-mcp-investigation.ts. It uses both official protocol versions, independent application server/Playwright evidence, a normal stdin EOF while armed, another EOF while an already-successful native arm's reply is delayed, a hard termination of the fixture's own adapter process followed by native expiry, and an overlapping foreign capture. These are tool integration tests, not autonomous Agent or production safety scores.

### Preferred planned workflow with the same tools

When the owner grants ad-hoc metadata programs, the existing begin tool additionally accepts a single Glint text plan (omit seconds). See [one-page planned Glint](../../docs/glint-quickstart.md#one-planned-investigation-preferred-when-an-agent-already-knows-its-question) and [example](../../examples/investigation.glint). The Agent chooses only a subset of the host-granted sources/time, optionally declares a bounded positive watch and final metadata assertions. The begin tool provides a concise grant-compatible example in its schema. The model only needs begin(plan), separately authorized UI action, optional status(waitMs max 5000), and finish(stop), which returns the sealed capture, separate witness, and frozen program analysis in one result. Keeps the existing six names or four if no ad-hoc plan grant. Status recovers the original ticket if begin's reply is lost; cancel fences any delayed begin. No raw ticket/watch ID, arbitrary app action, value projection, source expansion or new context is available. For a no-event assertion omit the positive watch and rely on a complete scoped sealed program; an untriggered watch is not proof of absence. Individual assertions, capture and witness statuses remain separate. The existing 8KiB MCP reply limit still applies to the combined output; narrow selected evidence/program if needed.
