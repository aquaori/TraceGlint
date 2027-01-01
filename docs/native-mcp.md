# Native MCP investigations

The portable native executable can be an MCP stdio server for **one explicit
metadata investigation of a designated, already-running isolated Chromium
page**. It uses the existing TraceGlint daemon, typed Glint compiler, bounded
capture and one-use investigation ticket. It does not open a browser, navigate,
click, attach to another page, change the active binding, expose raw CDP, read
arbitrary files or allow new value projections. It needs no Node process or
additional local listening port. The host/test driver acts independently.

## Configure an MCP host

1. Start a disposable Chromium/Playwright context with a loopback CDP endpoint.
   Use TraceGlint's existing attach/pages commands to identify the exact target.
   Keep the returned session secret in the trusted host's environment only.
2. Create a local JSON grant with the same schema as the existing Node
   investigation adapter. Replace the example with the exact current
   executable path, a lowercase known SHA-256, your owned target and origin.
   Use canonical absolute local paths (Windows native separators; no UNC,
   device prefix, symlink or traversal). Manifest size is at most 8 KiB.
3. Configure the MCP command to that executable, arguments
   ["mcp","--investigation-manifest","C:\\...\\grant.json"].
   Provide TRACEGLINT_SESSION through the trusted host's private environment,
   never in the JSON, command argument, tool description, chat or evidence.

~~~json
{
  "schema": "traceglint.mcp.investigation.v1",
  "executable": "C:\\Tools\\TraceGlint\\traceglint.exe",
  "sha256": "replace-with-verified-lowercase-sha256",
  "targetId": "replace-with-your-exact-isolated-target",
  "origin": "http://127.0.0.1:3000",
  "sources": "both",
  "maxSeconds": 20,
  "allowAdHocProgram": true
}
~~~

The native server verifies the exact current binary path and digest, not an
arbitrary external executable. The manifest is read once, with unknown
properties rejected. Changing the file after launch does not change the grant.
The session authenticates to a local daemon; a file hash is **not** attestation
of a hostile listening process or a defense against another process with the
same user's permissions.

The host gets four baseline tools: begin, status, finish and summary. Explicit
allowAdHocProgram:true adds the Glint field catalog and sealed program tool
and permits the bounded combined plan in begin. Prefer a plan if granted;
arm before the independent app action, wait for a witness if needed, seal and
analyze. The Node investigation adapter and native transport share the same
native capture semantics, Glint compiler, ownership and scope restrictions;
the native transport restricts wire replies to the compatible bounded evidence
shape and exercises discovery and result parity against the Node implementation.
Unknown is not zero. Complete transport metadata cannot establish that an
application persisted anything. No new actual-value permission is implied.

EOF waits for the one bounded in-flight operation then cancels its own ticket
when needed. A dropped arm reply can be recovered by status of the same grant;
an additional arm is refused. Cancel explicitly for abandoned work. Concurrent
investigation operations are rejected while the current one is in flight.
Abrupt child termination, broken stdout/backpressure or host transport loss
can prevent prompt wrapper cleanup; native TTL still bounds the observation.
Never detach or close the browser to clean up another owner's work.

## What was exercised

Current Windows x64 development candidate tested with actual official MCP
client 2.6.0, negotiated 2025-11-25 and 2026-07-28, actual local Chromium HTTP
and Console activity, typed plan/watch/seal/program, startup hash and scope
refusals, concurrent requests, changed manifest, delayed/lost successful arm
replies, normal EOF, over-limit pipe and abrupt process kill. See the
[reproducible matched lab](../lab/m33-native-mcp.ts) and existing
[m22](../lab/m22-mcp-investigation.ts) / [m26](../lab/m26-investigation-plan.ts)
labs (TRACEGLINT_NATIVE_MCP=1 selects the native transport). Only Windows x64
was exercised. There is no complete MCP protocol compatibility claim; the
transport advertises the granted tools, not prompts, resources, task
subscriptions or browser action tools.

In a four-window balanced Node/native test, same daemon and disposable page
workload, each run observed 20 requests (10 independently verified HTTP 503,
10 HTTP 204) and 240 console warnings; both implementations returned matching
tool constraints and normalized evidence. After workload, combined daemon +
adapter working-set sums were 91.56–96.33 MB (Node) versus 14.43–15.12 MB
(native); combined private memory 112.22–112.75 MB versus 3.08–3.77 MB. Idle
after initialization/negative checks was 89.99–94.92 MB versus 13.47–14.01 MB
working-set sums and 111.13–112.23 MB versus 2.47–3.00 MB private memory.
Four actual samples, not a broad benchmark. Working-set sums may double-count
shared executable pages; Chrome and the official test client are excluded.
This is not an Agent throughput/token comparison or a claim of zero page
impact. Continue to capture selectively for short tasks.

The current native entry point supports investigation mode only. Use the
[existing Node adapter](../adapters/mcp/README.md) for offline export files,
sealed-session grants across runs, named recipes and separately authorized
projected actual values. The old Node entry point remains supported, including
historical releases without the native MCP executable mode. The typed SDK and
ordinary native CLI continue to work without starting any MCP process.

For a new authorized local test page in the development SDK, the
[explicit launchTestPage MCP mode](../sdk/README.md#launch-your-local-test-page-current-development-sdk)
can generate this exact temporary non-secret manifest and hand its private
stdio configuration to the trusted MCP host. The native permissions, session
scope, TTL and tool contracts above are unchanged. Do not copy that private
environment into a conversation or page content. Close the MCP client before
closing the foreground owner.
