# TraceGlint for Linux x64 (unpublished development package)

This is an unsigned local development package, not a published release or a
claim that all browsers, distributions or macOS are supported. Verify the
archive SHA-256 against the accompanying manifest from your trusted build,
then extract into an ordinary local folder. The archive preserves the native
executable's run permission. No Rust, Node, or npm installation is needed to
use the portable Linux executable.

```sh
sha256sum traceglint-linux-x64.tar.gz
tar -xzf traceglint-linux-x64.tar.gz -C /your/empty/test-directory
cd /your/empty/test-directory
./traceglint doctor
./traceglint trace-window examples/mini-timeline.json 1 7 1000 1100
```

The included small synthetic timeline should report instrumented wall union
80 microseconds and RunTask self time 45 microseconds. `doctor` checks its own
binary identity and the expected browser executable's presence without
connecting to a browser or checking the Internet. It is **not** a live-browser
qualification.

On a suitable non-root Linux computer with supported system Chromium
(`/usr/bin/google-chrome`, `/usr/bin/google-chrome-stable`, or
`/usr/bin/chromium`) and normal browser sandbox permissions, run
`./traceglint demo` for a real isolated save/verification exercise. A successful
demo observes 409 then 204, verifies an independent persisted record after
reload, and cleans up its own temporary browser. If browser startup is refused,
check the documented browser and ordinary user permissions; do not disable its
sandbox, change system settings, or attach a daily signed-in browser. Check
`liveBrowserSmoke` in the exact package manifest to know whether that particular
build was actually exercised with a live browser.

For your own local test page, `./traceglint help attach`, `help launch`,
`capabilities topics` and `capabilities sources` explain the relevant scope.
The tool observes your own test driver's action; explicit private session and
selected capture permissions apply. Use short observation windows, seal before
reload, and distinguish incomplete observations from business success. Source
and SDK are distributed separately; this native archive is not an npm package.

Dependencies retain the original license notices included here. Verify the
unsigned binary's source and SHA-256 through a trusted distribution channel.
