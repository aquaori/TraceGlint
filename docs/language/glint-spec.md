# Glint 0.1 · experimental reference

A program is one to four observation queries. Each runs against one explicit run ID. The CLI accepts inline text via `query`, UTF-8 files via `run`, and offline validation via `check`. Separate pipelines by an empty line. A single newline within a pipeline is whitespace. Use ASCII operators and spaces around comparisons.

```text
pipeline   = source ("|" transform)* ("|" terminal)?
source     = "network.requests" | "console.events" | "transport.messages" | "targets.events"
transform  = "where" predicate | "window" startMs endMs | "select" field ("," field)* | "sort" field ("asc" | "desc")
terminal   = "take" unsigned | "count" | "group" dimension | "summarize" measure | "expect" predicate
predicate  = scalar operator literal
operator   = "==" | "!=" | "<" | "<=" | ">" | ">="
literal    = JSON string | JSON number | JSON boolean
```

- Up to 16 stages after the source. No comments, evaluation, arbitrary JS, loops, implicit data acquisition or effects. File limit 8 KiB. The serialized request including escaped text and framing must fit 16 KiB.
- Run `traceglint capabilities` for `fieldTypes`, derived from the same type classification as the query checker. HTTP numeric fields are `seq epoch atMs hop status wireStatus durationMs bytes code`. String fields are `id origin path method outcome failureKind cacheSource codeState preflightFor preflightOrder`. `initiator` is a nullable location object. A request ID can span redirects. Use run, ID and hop together. Preflights have their own IDs and may reference the initiating ID.
- Console numbers are `seq epoch atMs timestamp repeatGroup`; `stackIncomplete` is nullable boolean and `stack` is projection-only. `level` is a string including `error` and `exception`. `source` is a nullable location object. Locations are generated positions, line and column starting at 1. Object fields are projection-only.
- Optional sources: `targets.events` requires `--targets`, and supports numeric instance/generation/depth/parentInstance. `transport.messages` requires `--stream`; `operations` is a bounded array and can only be selected, not sorted or compared. Boolean predicates use ==/!= with literal true/false. On nullable booleans, missing does not equal false.
- Numeric comparisons use binary64. Use milliseconds for duration and elapsed time, bytes for encoded length. No automatic unit conversion. Strings use equality or inequality. Missing, unavailable and redacted fields may be null. Neither equality nor inequality on null is true. A missing comparison contributes to `unknown`, and filtering excludes that row with partial status. A later filter cannot undo this uncertainty. Apply scope filters first.
- Stages execute left to right. Projection restricts later access. Sorting is stable with nulls last. `matched` counts candidates before the terminal. `take` limits the fixed view. `count` produces one row. A zero count reports observations only.
- `expect` checks every selected row. A known counterexample fails even with incomplete coverage. Otherwise empty, active, cancelled, expired, incomplete or indeterminate evidence yields unknown. Only a nonempty complete set can pass. Scope and predicate matter. Checking only successful responses cannot establish that all requests succeeded.
- A group is terminal and counts finite categories only (network statusClass, method or outcome; console level). A numerical summary supports network durationMs and bytes; reports observed/missing, min/max/mean with null for no observations. The contiguous half-open window `[fromMs,toMs)` uses run-relative atMs and 0..300000 ms integer endpoints. See [the examples and limitations](../post-alpha-preview.md).
- Each view has a session-specific reference, `viewRows`, `returned`, `truncated` and a nullable next offset. Inspecting a reference never reruns the query. A batch returns the first row and a ref for each pipeline under shared coverage. Inspect each ref for full pages. An observed failure dominates unknown in the batch. Inspect individual verdicts. The batch omits an overall pass verdict.
- All plans are checked before batch evaluation. All views in a successful batch must fit simultaneously; a batch that cannot fit rejects with VIEW_BUDGET, installs no partial results and retains prior views. Later successful queries can evict older views. Typed JSON plans and Glint lower to the same operators. Unknown source, bad syntax, incompatible type or illegal stage order rejects the program. The current diagnostics do not include source spans. Commands return exit 0 for success, 1 for failed expectation, 2 for bad input, 3 for permission/control, 4 for target/reference, 5 for incomplete evidence or timeout, 6 for transport/runtime failure.

The published v0.1.0-alpha predates group/summarize/window, typed capabilities and batch-atomic retention. General joins, unrestricted streaming and general probes are not implemented. The original walkthrough uses proposed syntax that this version rejects.

## Current typed text forms

The original bare numeric forms remain accepted. Prefer explicit duration units:

    investigate within 20s observe network,console
    watch network.requests within 5000ms | where status >= 500 | min 1
    then let n = network.requests | count
    return n.count

Capture/project durations are whole seconds (1–60 / 1–30); ms suffixes must be
an exact number of seconds. Watches accept integer ms or s and convert to
100–15000 ms, bounded by the enclosing observation. Bare numbers are seconds
for capture/project, milliseconds for watch. There is no rounding, fractional
time, overflow, or permission expansion. GLINT_DURATION identifies invalid
duration, GLINT_SOURCE identifies duplicate/unsupported investigation source.
The comma list accepts network,console or console,network, both equivalent to
the legacy both. It does not subscribe workers or other domains. New and old
text compile to identical typed IR for equivalent requests; all runtime grant,
watch and program checks still apply. See [Glint quickstart](../glint-quickstart.md).
