# TraceGlint

Programmable browser DevTools for AI agents. A lightweight Rust runtime for inspecting, debugging, profiling, and verifying web applications.

**Experimental local Chromium investigation runtime.** The current source includes a Rust CLI, a bounded Glint authoring language, a read-only TypeScript evidence SDK and separately scoped MCP/one-shot investigation adapters. The downloadable v0.1.0-alpha predates these post-alpha features; use a verified build of the current source to try them. [M2: DOM, storage, transport, worker lifetimes and sandbox leases](docs/m2-guide.md) · [M3: pinned source maps, safe one-shot local samples and cross-layer diagnosis](docs/m3-guide.md) · [M4: offline trace and heap investigations](docs/m4-guide.md) · [support matrix](docs/m5-capabilities.md).

Record an action on one explicitly chosen Chromium page. Query what happened from a new process, inspect the same results later, and distinguish an HTTP error from a cancelled request or missing evidence. Playwright owns the browser and drives the UI.

## Start here

Using the portable Windows package? Follow the [five-minute quick start](docs/portable-windows.md). No installer, Rust or Node is required to run the binary. Building from source? Use PowerShell 7 and `pwsh -File lab/release-build.ps1`; add `-Offline` if the exact locked registry crates are already cached. The release build checks for private compiler paths and the 10 MB executable limit. [Qualification and reproducible tests](docs/release-validation.md).

For the new unified textual workflow, see [Glint in one page](docs/glint-quickstart.md) or run traceglint help glint. Use check/compile offline; explicit run, watch and project forms reuse the existing bounded typed IR. See [measured page interference](docs/interference.md) before enabling broad capture. See the [independent agent holdout](docs/agent-holdout.md) and [second diagnosis-and-repair holdout](docs/agent-repair-holdout.md) for scoped real tool trials and their limitations, and the [optional real Aevia two-client investigation](docs/real-aevia.md) for a separately built local application/backend oracle. A trusted host can also [grant one bounded live metadata investigation](sdk/README.md#separately-grant-a-one-shot-live-investigation) on an explicit existing page without handing the agent the full daemon session; the Playwright driver still owns all UI actions.

## Run a real investigation locally

Tested on Windows x64 with Rust 1.100.1, Node 24.15.0 and Chrome 159. The CLI itself has no Node dependency. The lab uses Playwright Core 1.66.1 and a locally installed Chrome, or the executable in `CHROME_PATH`.

```powershell
cargo build --locked
npm ci --ignore-scripts
npm run probe
npm test
```

The lab starts a temporary browser profile, binds only to loopback, and runs a synthetic save scenario. It checks a conflict, success followed by a reload, and a button that issues no request. See [the test](lab/e2e.ts) for the server-side truth and [qualification](docs/release-validation.md) for scope.

## Use your own isolated fixture

Start Chromium with a fresh user data directory and a loopback CDP port. See [the launcher](lab/browser.ts) and [Chrome's debugging port requirements](https://developer.chrome.com/blog/remote-debugging-port). Use a trusted test instance without real accounts or secrets. A CDP port grants broad browser access. The tool cannot detect whether that profile is safe.

Have Playwright identify the page after navigation. Two tabs can have the same URL.

```ts
const session = await page.context().newCDPSession(page)
const { targetInfo } = await session.send('Target.getTargetInfo')
await session.detach()
console.log(targetInfo.targetId)
```

In PowerShell, use the actual isolated port and target ID. The session string is a bearer credential. Keep it private and pass it only to trusted CLI processes. Do not log it or pass it to the tested page.

```powershell
$tg = (Resolve-Path .\target\debug\traceglint.exe).Path
& $tg capabilities
& $tg check examples/triage.glint
$connection = & $tg attach --port 9222 | ConvertFrom-Json
$env:TRACEGLINT_SESSION = $connection.session
& $tg pages
& $tg bind 'REPLACE_WITH_TARGET_ID'
$capture = & $tg start 60 | ConvertFrom-Json
$capture
```

Replace `REPLACE_WITH_TARGET_ID` before running. Wait for `armed`. Drive the action once in Playwright and wait for its completion signal. For a metadata-only task needing just HTTP or console, use `start 60 --sources network` or `start 60 --sources console` to subscribe only to that domain; choose before the action. Unselected source counts are null, not zero, and queries/watches are refused. A frozen Glint program makes an assertion on a missing source unknown. Then continue in the same session.

```powershell
& $tg stop $capture.run
& $tg run $capture.run examples/triage.glint
$result = & $tg query $capture.run 'network.requests | where status >= 400' | ConvertFrom-Json
$result
if ($null -ne $result.cursor) { & $tg inspect $result.ref $result.cursor }
& $tg status
& $tg detach
Remove-Item Env:TRACEGLINT_SESSION
```

Each invocation prints one JSON object. Inspect `status`, `coverage` and `verdict`. A successful HTTP expectation says nothing about persistence without an independent application check. A globally partial capture remains partial; only narrowly verified independent Console or transport metadata may be complete despite unrelated pending HTTP. Read [source completeness](docs/source-completeness.md) before interpreting a partial program verdict. Use `cancel <run>` for an incomplete stop. Closing the CLI leaves the daemon alive. Detach discards its data and leaves the browser open. A new terminal must receive the original session credential via a trusted parent.

## Limits

- One bound main frame per session. Loopback HTTP(S) only. By default, query parameters, request bodies, headers, console arguments and remote handles are omitted from results. Explicit bounded grants can return selected redacted typed values; see the [Glint guide](docs/glint-quickstart.md). Paths and function names are untrusted metadata and can still contain sensitive data. Only use disposable test data.
- `start 60 --read-code /list` permits reading one small JSON response transiently at stop. Only an integer `code` is retained. `start 60 --include-origin http://127.0.0.1:3001` expands HTTP metadata scope to one test API. These options are mutually exclusive.
- In-memory history only. Four sealed runs, eight fixed views, 4,096 rows per source per run. Budget: 6 MiB logical charges per run and a separate 32 MiB for retained fixed views; these do not cap total process/browser memory. Unterminated captures, dropped rows, unknown fields and missing evidence are never certified as a pass. A source-local known assertion does not upgrade global capture completeness. Ordinary pages contain up to 20 rows and 8 KiB including metadata. A truncated preview can be paged. Dropped events cannot be recovered.
- `export <sealed-run>` returns only scoped aggregate counts, not raw investigation rows. `compare <before> <after>` requires comparable sealed scopes; an HTTP fix is not proof that the application worked. Console `repeatGroup` is opaque, scoped to the single run and epoch, and only available for one string argument. `wireStatus` may differ from effective `status` on a 304; it is unknown when ambiguous (including redirects).
- `hit-test #save --suspect #shield` observes the selected element center without clicking, changing style, collecting DOM text or scrolling. Use one simple selector in one unzoomed desktop main document, with no active capture. Output includes hit relationship, safe computed `opacity`/`pointer-events`, and bounded same-origin stylesheet candidates, **not** a proven cascade winner. Inspect before/after with independent fixture-owned clicks. See `npm run test:dom`.
- `storage-snapshot local counter --integer` and `storage-diff <before-ref> <after-ref>` compare one explicitly named same-origin entry across actions/reloads. Presence-only by default. Supports local/session storage, script-visible cookies, IndexedDB database presence, named cache presence and matching service worker registration. Eight snapshot refs per daemon. Never proves the business action or page paint. Run `npm run test:storage` on a disposable fixture.
- Source-level sampling, trace inspection and heap analysis are supported only within their [M3](docs/m3-guide.md) and [M4](docs/m4-guide.md) contracts. Raw local artifact recording is explicit and distinct from redacted CLI output. The current source has experimental scoped SDK/MCP adapters, not a general CDP proxy, stable production SDK or native DevTools parity claim. The original downloadable alpha has no such adapters. For an actual larger-state application investigation using the current named CPU hotspot mode, see [real TodoMVC performance](docs/real-performance.md) and [existing-owned-page memory investigation](docs/real-memory.md).

[Glint reference](docs/language/glint-spec.md) · [Examples](docs/language/examples.md) · [Support matrix](docs/m5-capabilities.md)

## Real-app and withheld-case qualification
See the [release validation guide](docs/release-validation.md) and [explicit S01–S13 support matrix](docs/m5-capabilities.md). These distinguish unmodified local Vue UI, compiler-generated Preact/TypeScript maps, independent trace/heap checks and abnormal recording shutdown. Windows x64 and the recorded Chromium build were exercised, not all browsers/platforms. The published alpha is not a stable SDK, a signed installer, an MCP server or a replacement for every DevTools panel. The newer source includes separate opt-in adapters and additional evidence tests; see the dated [preview](docs/post-alpha-preview.md).

## Development branch preview

The released alpha and locally tested post-alpha work are not interchangeable. See [the preview guide](docs/post-alpha-preview.md) for the Rust comparison fixes, Glint group/summary/window operators, optional TypeScript/MCP evidence readers and explicitly bounded live investigation grants, selective capture, text Glint and the [unpublished native npm rehearsal](packaging/npm/README.md) (actual Windows offline install; no registry publication). Published alpha users should not rely on cross-run comparisons across different worker depths or correlation-operation selections.

## License

TraceGlint source is [MIT](LICENSE), copyright 2026 Aquaori. Third-party components retain their respective licenses; packets include a generated `THIRD-PARTY-NOTICES.txt`. Chromium and optional lab packages are separate installations.
