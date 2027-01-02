# Why did my note fail to save?

Start with an ordinary web developer's task: a note is open in two editors.
The other editor saves first. Your stale version is rejected, but a reload
and a new save should work. HTTP success alone does not prove the note
persisted.

The [copyable example](../examples/save-investigation.mjs) runs a small real
local HTML app and HTTP server with a temporary JSON data file. It opens only
a disposable sandboxed Chromium profile. Playwright, not TraceGlint, performs
the actual editing/click/reload. The server independently checks the revision
and writes the file only on a valid save. This is a deliberately controlled
concurrency scenario, not a bug report against a real production app.

## Run it

If you only want to try the published Windows CLI without Node, run
`traceglint.exe doctor` and `traceglint.exe demo`: that built-in example shows
the same observe/retest principle with a controlled 409 and 204.

For the more realistic same-example paths below use the current development
source checkout, its existing locked Playwright development dependency and a
verified development native executable supporting `launch`. This runs
locally, without installing anything or contacting a public service. Example
PowerShell (choose the exact extracted development executable and the
matching SHA256SUMS.json you already trust):

~~~powershell
$exe = 'C:\Tools\TraceGlint\traceglint.exe'
$m = Get-Content -Raw -Encoding UTF8 'C:\Tools\TraceGlint\SHA256SUMS.json' | ConvertFrom-Json
node examples/save-investigation.mjs --exe $exe --sha256 $m.exe.sha256
~~~

The default is the SDK for ordinary Playwright-driven testing. Try the same
business flow through the native CLI or optional Glint plan without changing
the application or oracle:

~~~powershell
node examples/save-investigation.mjs --exe $exe --sha256 $m.exe.sha256 --mode cli
node examples/save-investigation.mjs --exe $exe --sha256 $m.exe.sha256 --mode glint
~~~

When an MCP host is preferred, the same example supports `--mode mcp` using
an already available trusted official MCP client
(`@modelcontextprotocol/client`, tested 2.6.0). If this dependency is in a
separate local project rather than here, supply its project root with
`--mcp-root PATH`. No installing or downloading is performed by the example.
The default CLI/SDK/Glint cases do not require this additional client.
For your own host, use the SDK's `mode:"mcp"` and
`takeMcpConfiguration()` private one-use handoff rather than putting session
bearers in chat or example files. [Native MCP configuration](native-mcp.md).

## What you should see

| Step | Actual HTTP response | Independent stored note | New page after reload |
| --- | ---: | --- | --- |
| Other editor saves first | 204 | revision 2, Other editor update | previous editor is now stale |
| Stale editor tries to save | 409 | still revision 2, Other editor update | Other editor update |
| Reload and retry with current revision | 204 | revision 3, My revised note | My revised note |

The observer sees exactly one request per observed action. The other
editor's earlier successful update is deliberately not included in the
selected capture. Network-only is sufficient; there is no need to log the
request body, response body, cookies or console. A normal SDK or MCP
summary returns HTTP error counts, not a detailed HTTP status row.
The driver independently observes 409/204, and CLI/Glint also retrieve the
status from the sealed native evidence. The separate stored file and reload
establish the actual outcome. No inference of persistence from status alone.

## Which interface should I use?

- **CLI** for a quick local debugging session. If an isolated browser is
  already yours, attach and bind its exact target. Otherwise, current
  development `launch` makes and binds a fresh page. Start a short Network
  capture, perform the action, stop, then query the sealed request
  (`requests | where method == "POST" | select status | take 1`).
  Keep the returned private session in the trusted caller.
- **SDK** if you already have a Playwright/test runner. Use
  `launchTestPage({executable,sha256,url,sources:"network",maxSeconds:15,ttlSeconds:60})`.
  Connect the authorized driver to its returned endpoint and verify the exact
  target. Arm, perform the action, stop, summary. No manual target bind,
  ticket generation, or secret handoff. Then independently verify reload.
- **Glint** only when the result benefits from a watch, several questions,
  a condition or structured output. Explicitly allow the metadata program.
  The example uses one `beginPlan` and one `finishPlan` instead of manually
  orchestrating the arming/watch/query steps. The plan can only narrow the
  existing authority. It never clicks Save.
- **MCP** if the agent already uses an MCP host. The trusted host chooses
  the disposable page and creates the one-use investigation grant. Discover
  its provided tools, begin, let the separate driver act, finish and read
  the summary. No Glint required and no arbitrary CDP or file access.

In every mode, wait for armed/ready before the action. **Seal before
reloading**. A reload during capture can invalidate the document boundary.
The example verifies reload after sealing, and uses a fresh one-use
authorized page for the second save rather than rearming a spent grant.
The real server state carries over; the browser profile does not. For an **ordinary existing-page CLI attachment**, if an authorized reload preserves the exact target and same origin and status still shows a connected runtime, stop and seal the first run, perform that reload, then start a new capture on the existing binding. No second attach or bind is required. Never reuse an old sealed run to observe a new action, or rearm a spent one-use SDK/MCP grant. Close
each owned page and check the cleanup receipt. Partial, missing or expired
evidence is not zero or success. For a different task, load just one
relevant focused help topic with `traceglint capabilities TOPIC`; don't
search every topic or invent fields. See the [Agent Skill](../skills/traceglint/SKILL.md).

The [independent unfamiliar catalog-filter repair](agent-filter-pilot.md) used this guide on a different real local browser task: one focused discovery, no invalid calls, two correct native Network evidence results and three hidden UI cases. It chose ordinary CLI. Two separate attaches also showed a remaining discoverability issue; the existing ordinary same-target reuse option was independently qualified. This is one different-task pilot, not a matched improvement claim.

## Actual qualification

The exact public example was invoked through four modes on Windows x64,
native development binary SHA-256
`b5410aba2aba771979cf73c9d5b576a2c502ec389af0e64ceec339b38d21afeb`.
All four independently checked the 409/204 statuses, correct file versions,
reload values and actual browser cleanup. This was one deterministic
developer-workflow run per mode, not an unfamiliar Agent evaluation.

| Mode | Top-level observer operations to sealed result (each round) | Wall time to first sealed evidence, first/retest |
| --- | ---: | ---: |
| CLI | 4 | 1.83 / 1.19 s |
| SDK | 4 | 1.22 / 1.31 s |
| MCP | 6 | 1.31 / 1.26 s |
| Glint plan | 3 | 1.22 / 1.20 s |

Those counts include launch; MCP also includes connecting and tool
discovery. They are **top-level calls in the example**, not low-level
IPC/CDP packets or Agent tool calls. Elapsed wall time includes browser
launch, driver, operation and actual local protocol. These single samples
are not a speed ranking, model-token result or general superiority claim.
The default copyable SDK mode also ran successfully against the previous verified M62 local Windows trial package (native SHA 1f5f3ad3...), with both real save/reload and cleanup checks.

Reproduce with [the verification harness](../lab/m64-save-example.ts),
using the exact tested executable and an already available official client.
