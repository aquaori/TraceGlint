# Launch a local test page with one command (development preview)

If you already have an isolated test browser, the existing attach workflow is unchanged. If you have **a new local application to test** but no browser or port, the current development CLI can create its own instead:

~~~text
traceglint launch http://127.0.0.1:5173/ --ttl 120
~~~

The app server should already be running at the exact explicitly authorized local HTTP address. A new sandboxed headless Chrome profile is created with a random loopback debugging port and a fresh exact bound page. The foreground process emits one JSON line when ready: state, browserPort, targetId, origin, ttlSeconds, pid and private session. Keep the session in your test runner's memory. Do not paste it into shared logs, chat, screenshots or evidence files. The process remains alive until detach or expiry; a subsequent final JSON line confirms browser cleanup. This command is newer than the released alpha-2 binary. For alpha-2, use attach and bind.

## Existing JavaScript test runner

There's no launch SDK dependency: start the native executable as an ordinary child, parse its first private ready line and connect your already-authorized Playwright/CDP test driver to that new disposable endpoint. For example (your app and own test driver choose the actual page/action; raw session is never printed):

~~~js
const host = spawn(executable, ['launch', localTestUrl, '--ttl', '120'], {
  stdio: ['ignore', 'pipe', 'inherit']
});
const lines = readline.createInterface({ input: host.stdout })[Symbol.asyncIterator]();
const ready = JSON.parse((await lines.next()).value);
if (ready.state !== 'ready') throw Error('Check local app / Chromium');
const browser = await chromium.connectOverCDP('http://127.0.0.1:' + ready.browserPort);
const observe = async (...args) => JSON.parse((await execFileAsync(executable, args, {
  env: { ...process.env, TRACEGLINT_SESSION: ready.session }
})).stdout);
try {
  const armed = await observe('start', '30');
  if (armed.state !== 'armed') throw Error('No capture armed');
  // Existing test driver performs its explicitly authorized action
  // on ready.targetId; it verifies application state independently.
  await observe('stop', String(armed.run));
  const evidence = await observe('inspect', 'errors', String(armed.run));
  // Use evidence, not ready/session, in a report.
} finally {
  try {
    await observe('detach');
    const closed = JSON.parse((await lines.next()).value);
    if (closed.browserClosed !== true) throw Error('Check cleanup');
  } finally {
    await browser.close().catch(() => {});
  }
}
~~~

This snippet assumes your runner has already imported spawn, readline, chromium, and promisified execFile to execFileAsync; in real code securely handle nonzero status (including partial evidence), timeout/error/cancellation of the child, and distinct ready/final receipts. If startup fails there is no private session. The existing thin SDK openInvestigation also accepts the exact ready target, origin and session with its usual explicit source/time budget; the proof model does not change. No new API wrapper is required.

## Scope and cleanup

- Only explicit non-default-port http://127.0.0.1:PORT/path URLs, no URL credentials. Same-origin local redirects can succeed. A different origin never receives an observation grant, including another loopback port. Local pages may naturally load external resources; this is not a network sandbox or an outbound firewall.
- Only the exact new target is reported. A driver may create or navigate other test pages but this never expands the observer's scope; moving the chosen page to a different origin prevents new capture. Rebinding, cross-origin inclusion, projected actual values, raw recording and sandbox mutation are outside this entry. Choose a separately explicitly authorized workflow for those. The external driver is responsible for its own actions, not a new TraceGlint remote-control API.
- TTL is 2–600 seconds (default 120), starts when ready, and is separate from bounded startup/cleanup. Capture/grant durations must fit the remaining lifetime. The independent guardian also has a fallback limit (TTL + 20 seconds from the private browser handoff) and notices EOF if the foreground owner exits unexpectedly. Do not assume an in-flight command always ends exactly at the TTL boundary.
- Detach returns the runtime reply before the owner closes its browser. Wait for the final closed receipt with browserClosed=true; the ordinary independently attached daemon continues to report browserClosed=false. On TTL expiry the owner attempts to cancel/disarm any active capture before closing. Forced termination has no final CLI receipt but the independently held guardian pipe closes only the new profile. Do not terminate other browser processes or delete arbitrary paths for cleanup.
- Captures are on-demand. Low resident native memory does not prove negligible CDP/page overhead.

## Real verification

The current Windows x64 optimized candidate is not the published alpha-2 binary: SHA-256 3792dda8dbccd008e9f2c4f024df5909a763fdf1e1c5fef99087209b51c8becb, 3,990,016 bytes (3.990 MB / 3.805 MiB).

The real user-entry [test](../lab/m39-launch.ts) ran from a unique executable path with a system-only child PATH (no Rust/Node). Two successful rounds had private ready after 358/367 ms. The test driver connected over real CDP, used the exact auto-bound target, and performed 409 rejected Save and 204 successful Save; independent service had two writes and one stored record. Reload observed 1. A second page's actual 503 was excluded, the M38 quick inspection reported one HTTP error and one independent console error, and the unchanged SDK read the subsequent authorized 204. Target rebind, different origin, capture values, sandbox, oversize TTL and local redirect refusal tests passed. The ready session never entered retained reports.

Actual detach, 3-second TTL (3.73–3.77 seconds including cleanup), and abrupt termination of the real owner with active capture left zero test-owned browser/guardian processes, zero owned open endpoint, no disposable profile; existing profile inventory was unchanged. One same-binary two-process resource snapshot: foreground/guardian idle 6.435/5.878 MB working set, combined 12.313 MB (11.74 MiB) / 2.228 MB private (2.13 MiB). After the small test workload retained combined 12.894 MB working set / 2.228 MB private. This includes the ephemeral guardian but excludes Chrome and the external driver. Existing attach remains a separate one-daemon workflow. Neither startup snapshot proves a broader Agent efficiency or real-page performance claim. Windows local verification only.

The separate actual [guardian fallback](../lab/m39-guardian.ts) kept its private owner pipe open and sent no termination signal: with TTL=2 and independent 20-second grace, the guardian closed at 22.713 s, exited normally, and independently left no owned Chrome process, listening endpoint or temporary profile. The earlier interrupted combined test was retained as an incomplete attempt, then split into these successful foreground and idle-fallback runs.

Compatibility: Rust 41 + 1 tests, fmt, strict Clippy, TS typecheck; original M1 attach, M21 one-use SDK lost-reply/cleanup, M35 standalone demo and old guardian, M38 entry/inspect, and M33 official MCP client legacy/modern tests passed on the same candidate. The existing one-daemon ordinary attach baseline in that M33 run was 5,894,144 B working set / 962,560 B private. This does not imply the additional guardian is free.
