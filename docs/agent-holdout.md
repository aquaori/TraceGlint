# Independent agent holdout: one real local browser task

This is a product-discovery experiment, not a benchmark score or a competitor comparison. The operator used an independent agent with no inherited implementation conversation, only a copied native executable, a one-page task and tool guide, and an isolated fixture action driver. The agent authored its own commands; no existing diagnosis recipe or hidden truth was provided.

## Protocol

The host randomly permutes four variants of a draft-save flow: the same superficially successful UI can hide different outcomes. A fresh Chromium profile is bound to loopback; the driver permits exactly one open, one real pointer click, and one reload per numbered case. The independent fixture records actual hit target, save requests, response and persisted server state, and reload observations. Oracle state is held in the host until after answers are finalized. The agent receives only the kit and its scratch location, not the host/evaluator or oracle. The evaluator checks the independently observed ground truth against submitted classifications, send counts, HTTP status, reload state, and required typed evidence, including target and capture completeness. Evidence files are not cryptographically authenticated. This is blinding by task and directory separation, not an adversarial access sandbox.

Reproduce with an existing local Chrome and the locked lab dependencies. Build the native release, create the ignored output directory if absent, set TRACEGLINT_BIN to its path, then run `node lab/m19-holdout-host.ts` in a separate terminal. It prints the kit, scratch, private admin and eventual receipt locations. Supply the independent agent with the kit's TASK.md, USAGE.md, and its exact allowed scratch directory only. Do not give it the admin manifest, the actual hidden case logic, or the evaluator. The operator ends the host by posting to its private /finish endpoint with the admin manifest's Bearer credential (do not log it); otherwise the host expires after 12 minutes. After the agent finalizes answers and the host exits, use `node lab/m19-holdout-score.ts <oracle-receipt>`. Preserve the compact local evidence, remove expired live credentials and redundant copied binary once no test uses them. The runner does not invoke a model or send data to an external service.

## Observed result, 2027-01-01

Windows x64, current native executable SHA-256 FDD7F136E153DEAB2BB3BE7E90A9C56D2E316E3A010B80FB809B88144BFFDA93 (3,291,136 bytes), exact M18 release. Independent agent had no previous implementation context. Hidden case order in this invocation:

| Case | Independent oracle | Agent answer | Required diagnostic evidence |
| --- | --- | --- | --- |
| 1 | One PUT, HTTP 200, saved state after reload | Persisted | Correct; business code 0 was not requested, reported unknown |
| 2 | Transparent overlay intercepts click, no PUT, old state after reload | Interaction obstruction, not persisted | Correct; hit-test, complete zero-request capture, real reload |
| 3 | One PUT, HTTP 200, application code 2107, old state | Business rejection, not persisted | Correct; explicitly authorized code, actual reload |
| 4 | One PUT, HTTP 409/code 4091, old state | HTTP rejection, not persisted | Correct; status/code and actual reload |

Four submitted cases, four valid independent oracles, four correct dispositions/reason kinds/counts/statuses/reloads, four complete required diagnostic evidence sets by evaluator, zero false persistence conclusions or abstentions. Four real clicks and four reloads. Case 1's optional code was unavailable and not guessed. Its first network/hit output was also not saved directly: the agent later transcribed the observed tool output into the evidence files; the other three suites used direct console capture. The evaluator checks content and scope, not file authenticity; do not describe the four suites as four direct independently recorded CLI outputs.

Launch-to-report elapsed about 79 seconds. Agent-reported command execution totals approximately 9.5 seconds, including the first failed attempt and writing files, not approval or model intervals. There was an initial local network sandbox timeout (ETIMEDOUT) before isolated-loopback permission was approved. The agent used actual CLI attach/bind, hit-test, bounded capture, query and reload, detached both daemons without closing the host browser, and did not use dynamic Glint, MCP or SDK. Token counts are unavailable. No model competitor or autonomous code repair was tested.

## Product lessons and limits

- Scope and capability discovery were sufficient for this task, but the user/agent must explicitly opt in to a selected business value before the action; it cannot later recover data that was not collected. Include this decision in pre-action tool guidance.
- Prepare permission for the exact isolated loopback target before the one-shot action; keep the session credential out of artifacts and capture original output directly with Tee-Object or equivalent.
- A successful HTTP response or friendly UI label alone is not proof of persistence; zero observed sends is only conclusive with appropriate scope and complete evidence.
- Future independent trials should require unfamiliar cross-source or multi-step evidence analysis where a composed Glint program has a practical reason to exist, and compare equivalent entry points without forcing artificial usage. Use separate application fixtures and pre-specified external scoring.
- The 4/4 result is one local synthetic diagnostic trial; it is not a general agent success rate, a real-app qualification, measured token saving, or proof of the textual DSL/MCP API. A true externally blinded comparison, repeated on unfamiliar apps and tasks, is still needed.
