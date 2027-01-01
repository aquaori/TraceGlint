# A small independent browser-repair pilot

On 2027-01-01, three fresh agents with the same selected model/reasoning
configuration and task/time/permission constraints investigated comparable
copies of three unfamiliar local web-app faults on Windows x64 and Chrome
159.0.8154.113. The runs were sequential, not concurrent. Each arm had a
new browser/profile, origin, state, source copy, common UI-action driver,
and a separate scratch directory. Each had up to 12 minutes. None received
the earlier development or answer context. The private evaluator verified
initial faults before resetting the applications, and replayed new cases
against the repaired source after the agents finished.

The three observation arms were direct Chrome DevTools Protocol (bounded
raw event pagination, DOM and request body), actual Google
chrome-devtools-mcp 1.17.0 with the official MCP client, and native
TraceGlint CLI plus an available native MCP investigation entry. The
TraceGlint agent chose the CLI, not MCP or a multi-stage Glint script. The
native candidate was 3,892,736 bytes (SHA-256
a54048cd934b9bc3c7a7a6433a4a7805a8f29e6b66c3eeba86e20abc5f0f2fd0).
No additional API/model service was used by the harness.

## Independent results

| Task | Direct CDP | DevTools MCP | TraceGlint |
| --- | --- | --- | --- |
| Duplicate ledger submission (two POSTs for one action) | Pass | Pass | Pass |
| HTTP 200 but rejected theme save | Pass | Pass | Pass |
| Actual upstream TodoMVC, injected Clear completed predicate defect | Pass | Pass | Pass |
| Repair scope (three permitted client files) | Pass | Pass | Pass |

All nine attempted repairs passed the application oracle, not merely the
agents' own reports. For each ledger repair the evaluator exercised two
new random references, exactly one server record per action, and visible
reload persistence. For theme save it independently checked accepted and
rejected themes, including a server-side rejection of an otherwise valid
input and a previously unseen invalid input; the prior stored theme and
post-reload UI were verified. TodoMVC used two different completed-item
positions and checked both the actual in-memory store and the surviving
visible active items. This distribution is in-memory; no TodoMVC reload
persistence was inferred.

The agents' diagnoses matched the injected causes. Both CDP and DevTools
MCP showed actual duplicate POSTs, rejected HTTP 200 response bodies,
and before/after DOM observations. TraceGlint observed complete sealed
duplicate/repair requests, opted-in integer rejection/success codes,
and bounded button hit/role facts; actual remaining todo names were
witnessed using the common UI-action driver, not a native full DOM tree.
All arms supplied independent visible retests. The TraceGlint agent's
post-fix acceptance check reused a previously accepted theme, so the
fresh evaluator's state-changing/hidden rejection tests are stronger
than that particular agent retest.

## Recorded operations (not model tokens or a speed ranking)

Numbers include discovery, unsuccessful attempts and all observations
through the broker; driver traffic is reported separately.

| Measurement | Direct CDP | DevTools MCP | TraceGlint |
| --- | ---: | ---: | ---: |
| Common driver calls | 10 | 13 | 16 |
| Driver input / output bytes | 2,766 / 1,443 | 2,484 / 6,272 | 3,598 / 4,829 |
| Observation calls | 17 | 24 | 70 |
| Observation input / output bytes | 1,272 / 90,503 | 1,521 / 17,625 | 3,527 / 39,285 |
| Broker-level failed observation calls | 2 | 0 | 0 |
| Additional native CLI error replies | n/a | n/a | 31 |
| Native partial replies (two scopes) | n/a | n/a | 4 |
| Summed observation wrapper execution (ms) | 14.76 | 424.97 | 2,123.18 |
| Summed driver wrapper execution (ms) | 4,306.46 | 7,193.04 | 10,087.98 |
| Host ready-to-score elapsed (s) | 192.72 | 171.31 | 273.31 |

The broker counts JSON payload bytes, not model tokens, source-reading
cost, subprocess/terminal overhead outside its measured region, or agent
time. Host ready-to-score includes orchestration and hidden reruns.
Different observation operations return different detail; these durations
are not comparable intrinsic tool latency. There is one agent per arm
and three tasks, not a statistically reliable benchmark. The raw CDP
results retained more detail; the official MCP returned fewer observation
bytes and required fewer observation calls than TraceGlint in this pilot.

**An important harness defect:** the TraceGlint broker initially omitted
the native CLI's existing capabilities and help glint discovery commands,
although the native UNKNOWN_SOURCE response recommended capabilities.
The agent made 29 UNKNOWN_SOURCE attempts, one invalid selector and one
syntax error (31 real CLI error replies; the broker itself accepted and
recorded those calls). CDP also hit its pagination bound twice.
This was unequal schema discovery, so the exploratory measurements do
not establish any comparative product advantage or fair time ranking.
The original evidence is retained. The subsequent harness exposes real
schema/help and distinguishes CLI errors from broker errors. The product
now names common query sources directly in the error and first-use
instructions, and explains sealing before an independent reload.
The two capture/reload mistakes correctly returned partial rather than
inventing the business code; separate sealed retests obtained the code.
We did not replace the nine original attempts with a tuned rerun.

## Reproduction and limits

Use a local Windows Chromium test machine, the locked development Node
dependencies, an explicitly selected optimized executable (TRACEGLINT_BIN),
the existing pinned upstream TodoMVC Git cache required by
lab/todomvc-resources.ts, and the official independently installed
chrome-devtools-mcp 1.17.0 and MCP client 2.6.0 caches used by
lab/m9-save-comparison.ts and lab/m11-mcp-live.ts. The tool harness checks
the official MCP package integrity and the upstream Git object digests.
No production account, personal browser, external traffic, or model API.
The TodoMVC distribution is MIT and checked at commit
ff43b02e59dfa604386bb382034b2cd07c2bcd8a; its original license is copied
to each temporary test fixture. No upstream distribution or private
raw agent response is included in the source ZIP.

Run lab/m36-agent-pilot.ts with --prepare to generate fresh equivalent
kits. The operator starts --run ID cdp/devtools/traceglint separately,
supplies only that arm's kit and scratch to a fresh agent, and signals
completion using the privately held score-request file. The operator
can run --self-test in a separate rehearsal to qualify routes and oracle;
self-repaired rehearsals are not agent results. The source of the public
harness is available in this archive; prevent agents from reading the
host/evaluator or other arms. This is instruction-based isolation on a
shared machine, not an OS-level proof that hidden source was inaccessible.
The initial pilot intentionally keeps all raw logs and its evaluator local.

The two smaller business fixtures are authored synthetic apps; TodoMVC
is actual pinned upstream code with one deliberately injected defect.
The real isolated Aevia double-client/reconnection tests in
[real application evidence](real-aevia.md) are separate. Aevia has not
been subjected to this independent three-arm blind repair pilot.
Neither this pilot nor those integrations establish broad model
success rates, universal DevTools parity, or savings in tokens.
