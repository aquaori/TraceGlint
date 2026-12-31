# TraceGlint portable quick start (Windows x64 alpha)

**No TraceGlint installer is required.** This MSVC build imports `VCRUNTIME140.dll` and the Windows Universal CRT. A clean Windows installation may need Microsoft’s official x64 Visual C++ v14 Redistributable first; do not download individual DLLs from third-party sites. No bundled browser, Rust or Node runtime is required for the CLI itself. Compare the ZIP's SHA-256 with the release manifest obtained from a trusted source: `Get-FileHash .\traceglint-windows-x64.zip`. Extract into a dedicated folder (spaces are fine). Do not put it in System32 or add it to PATH. The portable EXE is unsigned; its hash identifies the file, not the author. If your system requires signed software, do not override your policy.

From the folder containing the EXE:

```powershell
$tg = (Resolve-Path .\traceglint.exe).Path
& $tg --version
& $tg help
& $tg check examples/triage.glint
```

**Try a useful result immediately, even without Chrome.** This hand-written educational timeline is not a real recording:

```powershell
& $tg trace-index examples/mini-timeline.json
& $tg trace-window examples/mini-timeline.json 1 7 1000 1100
```

Look for `observedInstrumentedWallUnionUs: 80`. The parent task lasted 80 µs. Its 20 µs layout and 15 µs paint are nested, so the parent’s instrumented self time is 45 µs, not 80 + 20 + 15. The 60 µs event on thread 8 is not part of the selected thread.

**An actual local capture** requires a trusted disposable test app, running on HTTP loopback, and a dedicated Chromium debug instance. Start that instance with a *new empty profile* and a loopback debug port. Do not enable debugging on your personal Chrome profile or a signed-in environment. Use your application's test launcher; the source package includes a Playwright example in `lab/browser.ts`. The program does not download Chromium or launch a public website. Find the intended test tab's target ID via your application's test launcher or `pages`; do not guess between identical URLs.

```powershell
$connection = & $tg attach --port 9222 | ConvertFrom-Json # substitute the fixture's actual port
if ($LASTEXITCODE -ne 0) { throw 'Check the isolated browser and loopback port.' }
$env:TRACEGLINT_SESSION = $connection.session     # secret; do not print/log it
try {
    & $tg pages
    & $tg bind 'REPLACE_WITH_EXPLICIT_TEST_TARGET_ID'
    if ($LASTEXITCODE -ne 0) { throw 'Select exactly one intended test page.' }
    $run = & $tg start 60 | ConvertFrom-Json
    if ($LASTEXITCODE -ne 0 -or $run.state -ne 'armed') { throw 'Capture did not arm.' }
    # Perform ONE action in that test page and wait for its completion.
    & $tg stop $run.run
    & $tg query $run.run 'network.requests | select method,path,status,outcome'
} finally {
    & $tg detach
    Remove-Item Env:TRACEGLINT_SESSION -ErrorAction SilentlyContinue
}
```

Check scope, gaps, pending rows and exit status. Exit 0 is command success, not proof your action succeeded; 1 is a failed expectation, 2 an input/domain error, 3 a denied/unsupported operation, 4 stale/ambiguous/unmapped, 5 partial/unknown or timeout, and 6 transport/cleanup trouble. A lack of network events is not evidence of a rendered pixel or a successful save.

**Cleanup / rollback.** Detach each session; this closes its local daemon, not your original browser. Close your own disposable test browser normally. Delete only the folder you extracted to if you no longer want the tool. No PATH/registry/service change is needed; explicit trace/heap files you saved elsewhere remain until you decide to remove them. Raw artifacts may include private app data: never include them with bug reports by default. To roll back, run an older verified package in a different folder after detaching the newer session.

**Limits.** This alpha is qualified on Windows x64 and one Chromium build, not guaranteed on other engines or OSes. Ordinary capture is a bound page, selected metadata, in memory, not arbitrary code execution, a complete DevTools replacement, or an MCP service. For supported features and exclusions see the guides beside this file.
