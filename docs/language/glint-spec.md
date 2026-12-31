# Glint 0.1 · experimental reference

A program is one to four observation queries. Each runs against one explicit run ID. The CLI accepts inline text via `query`, UTF-8 files via `run`, and offline validation via `check`. Separate pipelines by an empty line. A single newline within a pipeline is whitespace. Use ASCII operators and spaces around comparisons.

```text
pipeline   = source ("|" transform)* ("|" terminal)?
source     = "network.requests" | "console.events"
transform  = "where" predicate | "select" field ("," field)* | "sort" field ("asc" | "desc")
terminal   = "take" unsigned | "count" | "expect" predicate
predicate  = scalar operator literal
operator   = "==" | "!=" | "<" | "<=" | ">" | ">="
literal    = JSON string | JSON number
```

- Up to 16 stages after the source. No comments, evaluation, arbitrary JS, loops, implicit data acquisition or effects. File limit 8 KiB. The serialized request including escaped text and framing must fit 16 KiB.
- HTTP numeric fields are `seq epoch atMs hop status durationMs bytes code`. String fields are `id origin path method outcome codeState preflightFor`. `initiator` is a nullable location object. A request ID can span redirects. Use run, ID and hop together. Preflights have their own IDs and may reference the initiating ID.
- Console numbers are `seq epoch atMs timestamp`. `level` is a string including `error` and `exception`. `source` is a nullable location object. Locations are generated positions, line and column starting at 1. Object fields are projection-only.
- Numeric comparisons use binary64. Use milliseconds for duration and elapsed time, bytes for encoded length. No automatic unit conversion. Strings use equality or inequality. Missing, unavailable and redacted fields may be null. Neither equality nor inequality on null is true. A missing comparison contributes to `unknown`, and filtering excludes that row with partial status. A later filter cannot undo this uncertainty. Apply scope filters first.
- Stages execute left to right. Projection restricts later access. Sorting is stable with nulls last. `matched` counts candidates before the terminal. `take` limits the fixed view. `count` produces one row. A zero count reports observations only.
- `expect` checks every selected row. A known counterexample fails even with incomplete coverage. Otherwise empty, active, cancelled, expired, incomplete or indeterminate evidence yields unknown. Only a nonempty complete set can pass. Scope and predicate matter. Checking only successful responses cannot establish that all requests succeeded.
- Each view has a session-specific reference, `viewRows`, `returned`, `truncated` and a nullable next offset. Inspecting a reference never reruns the query. A batch returns the first row and a ref for each pipeline under shared coverage. Inspect each ref for full pages. An observed failure dominates unknown in the batch. Inspect individual verdicts. The batch omits an overall pass verdict.
- All plans are checked before batch evaluation. Typed JSON plans and Glint lower to the same operators. Unknown source, bad syntax, incompatible type or illegal stage order rejects the program. The current diagnostics do not include source spans. Commands return exit 0 for success, 1 for failed expectation, 2 for bad input, 3 for permission/control, 4 for target/reference, 5 for incomplete evidence or timeout, 6 for transport/runtime failure.

Future syntax for events, explicit windows, groups, joins and probes requires separate evidence. The original walkthrough uses proposed syntax that this version rejects.
