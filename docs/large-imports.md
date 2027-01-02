# Offline performance artifacts (development preview)

There are two distinct analysis paths. The fine-detail path (`trace-index`, `trace-window`, `heap-inspect`) is bounded at 32 MiB with additional structural limits. Larger is not better if the necessary signal was never recorded; never infer a zero duration, absence of leaks, or an empty call tree from missing evidence.

| Command | What it returns | What it does not establish |
| --- | --- | --- |
| `trace-scan file.trace.json` | Event/thread counts, allowlisted roles, bounded opt-in timing markers, number of profile event records | Frame presentation, sampled stacks or application correctness |
| `trace-slice file.trace.json pid tid fromUs toUs` | On one thread, clipped instrumented wall-time union, inclusive totals by category (may overlap), largest clipped RunTask; supports nested begin/end and simultaneous worker activity | JS CPU time, zero-cost missing data, frame drops or causal attribution |
| `trace-profiles file.trace.json` / `trace-cpu file.trace.json pid tid profileId fromUs toUs --symbol name` | Per-recorded-thread CPU profile discovery; sampled self and inclusive estimates for an explicit symbol; eight hottest leaf stacks (profile-local IDs). Sorts chunks and accounts for nonmonotonic sampling deltas. | Exact execution time, functions not sampled or a full symbol table. Unknown symbols in a damaged stack do not count as zero. |
| `trace-cpu file.trace.json pid tid profileId fromUs toUs --hotspots` | Explicit opt-in named CPU hotspot discovery for the selected window. Up to eight profile nodes by self and eight by inclusive sampled weight, with identifier-shaped function names and node IDs. | Function uniqueness, source file/line, code values, unsampled work, total wall cost, or the cause of an issue. |
| `heap-census file.heapsnapshot --class Type` | Exact object-type and constructor label count and shallow bytes, validated data/edge tables and unique object IDs | Retained size, paths, allocation rate or a leak verdict |
| `heap-class-cut file.heapsnapshot --class Type --memory-mib 320` | Ordinary strong reachability before/after removing **all** nodes of that type. Includes one shortest strong path to a reachable matching object (ordinal tail ≤16), shallow bytes lost to that removal, and excluded edges | Individual dominator tree, GC/WeakMap simulation or dominance by a single object. Two matching objects can *jointly* keep a third alive even if neither dominates it alone. |

Read-only local JSON, up to 512 MiB **binary** (536,870,912 bytes). The large timeline reads the entire file sequentially, even for a narrow window; it charges ≤8M events, 512 threads, 128 levels of nested spans and 65,536 disjoint intervals per selected window. No global sorted event vector or per-worker double counting. An empty window has unknown time (null). A partial trace exits 5 with usable evidence, never a fabricated complete run.

CPU windows use two sequential passes, up to 65,536 chunks, 131,072 profile nodes, 32M total sample records in the selected profile and 262,144 sample endpoints in the requested window. In the default exact-symbol mode only bounded frame IDs/parents and the selected symbol match are retained. Missing start/owner and unusable stacks are partial, never borrowed from another worker.

For explicit local investigation when the symbol is not yet known, `--hotspots` authorizes a bounded function-name projection from this one selected profile. The optional name pool is at most 8 MiB of identifier-shaped ASCII names (64 bytes per node, conservative sensitive-pattern filtering), with bounded per-node cost maps. It does not output source URLs, file paths, script contents, arguments or arbitrary trace strings. Names may contain sensitive application information even after filtering, so only use on an appropriately authorized local artifact. Names that do not satisfy the filter are withheld; `unlabeledLeafUs` accounts for their sampled leaf weight rather than treating it as zero. The same name can appear on multiple profile nodes; keep their IDs distinct. Inclusive weights overlap along ancestors, and absence from the top eight is not zero. If stack/clock/owner evidence is damaged, ranking fields are null and status partial. If all sampled labels are unavailable, ranking is unknown even when the sampled interval itself is known. This opt-in is a separate transient analysis workload, not passive daemon overhead. Native and independent raw CPU weights/rankings were verified on real upstream [TodoMVC complexity and hotspot tasks](real-performance.md), separate from structural scale tests.

The heap census makes two passes over a single handle, allowing up to 8M nodes and 40M edges. Windows denies concurrent writers during those passes. It stores eight bytes per node ID to check duplicates, not all raw numeric tables. The optional class-cut operation additionally holds compact adjacency, node sizes, selection bits and traversal buffers. Its 16–384 MiB budget bounds estimated **analysis payload**, not operating-system RSS, and admits/rejects after reading the schema. Weak edges, non-root shortcuts, and known V8 ephemeron labels are excluded and reported. Results are about that precise projection, not all browser ownership semantics. Structurally valid but unsupported edge types are refused in graph mode. Output does not echo input paths, arbitrary heap strings or object values.

All Trace readers use a bounded field projection: unneeded script source and event payloads are streamed past, up to the existing 512 KiB per-event limit. Retained text and keys remain bounded at 256 KiB, heap string tables at 4 MiB, nesting at 96, and file size at 512 MiB (32 MiB for the fine-detail path). Not every file below the size limit is admissible. A valid observed timeline window remains available if CPU-only evidence is invalid, exceeds its separate budget, or cannot be uniquely attributed; trace-focus returns partial with the reason and null CPU estimates, not a false zero or complete diagnosis. Read large generated data with fresh CLI processes. These operations do not increase passive daemon retention; import process peak and browser/daemon resident memory are distinct.

Reproduce corpus and checks from the repository root with `node lab/m7-scale.ts` on Windows after building the native release. It generates 100/500 **decimal** MB of actual event/table records, records byte counts/digests, measures native child OS memory, verifies including trace windows at both ends, and removes the generated inputs. The scale datasets are synthetic, not captured application data; Chrome traces/snapshots and a real Playwright/TodoMVC workload are separate checks.

## Reuse one validated timeline for several questions

Alpha-4 includes a separate foreground `trace-workbench` mode, useful when discovering a busy interval and then narrowing it several times. Unlike `trace-slice`, which rereads the complete file each time, it validates the input once and keeps a compact 16-byte projection of each positive instrumented span. Its original-order 256-span block boundaries permit skipping time ranges without reordering event completion or changing the window union/cost semantics. It does **not** retain raw event JSON, arbitrary names/args, CPU stack data or heap contents. No on-disk index, network listener, browser attachment or persistent daemon is created.

The operator selects one explicit file and an index payload budget of 16–128 MiB. The initial JSON line describes the opened immutable snapshot, available thread catalog/opt-in markers (bounded first 24/32), source losses and charged index memory. The owner can then write up to 64 newline-terminated JSON objects (at most 1024 bytes including LF), each with exactly `pid,tid,fromUs,toUs`. Each window is at most 120,000,000 microseconds. Each response is the same `trace-slice` JSON plus sequence and candidate-block/span statistics. EOF or the native 64-query limit returns a final closed receipt and releases all memory. On Alpha-4, the exact additional JSON line `{"op":"close"}` explicitly requests the same closure and returns `reason:"requested"`; no other close fields or authority are admitted. Use it in interactive Windows terminals rather than relying on Ctrl-Z being translated into EOF. Accumulated partial stays partial (exit 5), even though closure is successful. Invalid frame, budget excess or invalid artifact fails closed; there is no fallback to a truncated index. A partial source or empty interval is still partial/unknown. Windows denies concurrent writers during initial read using the existing reader contract; after successful validation the input handle closes. Renaming/replacing the original path after opening does not change this snapshot; re-open explicitly to analyze replacement data. This is not a file-change monitor or hash-based identity across sessions.

**Alpha-4 compact known-window batch:** if several windows are
already known, send one JSONL frame:

~~~json
{"op":"batch","windows":[{"pid":7,"tid":9,"fromUs":0,"toUs":1000},{"pid":7,"tid":9,"fromUs":200,"toUs":400}]}
~~~

One to six windows are accepted, with the same per-window validation and
64-window session quota. The compact ordered reply shares file/index facts
once and retains each window's exact status, evidence, sequence and
candidate-block/span counts. The entire requested batch must fit the
bounded output; narrower groups may be required. Malformed groups are
refused before any result, no partial admission to make a quota fit.
Close/EOF behavior and cumulative partial are unchanged. The Alpha-4
SDK has `queryMany(windows)` and explicit native offline MCP has
`traceglint_trace_windows` for the same known-window operation. These
do not add a file path, browser or automatic query authority. For adaptive
questions whose next bounds depend on earlier evidence, send only the
currently known single window. A normal scalar frame keeps the legacy full
reply; the existing one-element batch returns a compact windows array and
charges exactly one window. Keep the ready catalog rather than repeating
metadata. Both preserve per-window status and bounds; neither can guess the
next question or remove necessary agent reasoning.

To consume one batch as actual structured JSON in PowerShell, prepare the
window list from real observed catalog/marks. These illustrative coordinates
are not a suggested selection for other traces:

~~~powershell
$windows = @(
    @{pid=7;tid=9;fromUs=0;toUs=1000}
    @{pid=7;tid=9;fromUs=200;toUs=400}
)
$lines = @( @{op="batch";windows=$windows} | ConvertTo-Json -Depth 6 -Compress ) + @('{"op":"close"}')
$raw = $lines | & $tg trace-workbench 'recording.trace.json' --memory-mib 32
$batch = @($raw | ForEach-Object { $_ | ConvertFrom-Json } | Where-Object { $null -ne $_.windows })[0]
$batch.windows   # pass the actual structured windows to the next analysis step
~~~

A normal exit5 is possible when a requested window is empty or the source
partial; retain the actual status in the JSON, not a fabricated zero. For a
single already-disclosed adaptive question, the same windows array can
contain exactly one query. A custom or small one-off analysis may be cheaper
as a direct slice or ordinary script.

For a shell sequence of individually returned known windows in PowerShell (compatible with Alpha-3; use actual local test file/thread/marks):

```powershell
$requests = @(
    @{pid=7;tid=9;fromUs=0;toUs=1000},
    @{pid=7;tid=9;fromUs=200;toUs=400}
) | ForEach-Object { $_ | ConvertTo-Json -Compress }
$requests | & $tg trace-workbench 'recording.trace.json' --memory-mib 32
```

For adaptive investigation from TypeScript, the existing SDK's [openTimelineWorkbench](../sdk/README.md) exposes a typed bounded capability: the host selects the file, binary SHA-256, memory and maximum queries **once**. Agent code can query only that opened snapshot and see its discovery catalog. Close the object to release its child. Ordinary read-only `trace-slice` remains preferable for a single question on a very large trace or tight memory. Index budget is charged for allocated block/record payload only; parser metadata, the existing bounded interval union (max 65,536 components), allocator/OS overhead and any SDK process are separate.

### Same-file local validation (2027-01-01)

Actual saved independent Chromium fixture: one workbench opening discovered the marker/thread, queried the full interval and then chose the two narrower windows from the observed result; every value matched direct `trace-slice`. Independent interval oracle and adversarial fixture covered 512 tracks, cross-block interval overlap, deliberately unordered records, high timestamps, nested begin/end, an empty window, malformed/partial input, explicit grant and oversize/duplicate/extra fields, and the 64-query limit. Replacement of the test file after opening independently confirmed the retained snapshot is not reread. Installed SDK and source CLI tests preserve partial results and confirmed the child exits.

Synthetic actual event records, not whitespace padding or recorded production data:

| File bytes | Three direct scans | One indexed open + three queries | Hot queries | Index payload | Native peak working set |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 100,362,905 | 2,921.84 ms | 975.50 ms | 0.23–0.68 ms | 17,485,432 B | 21,856,256 B |
| 500,394,841 | 14,250.39 ms | 4,763.51 ms | 0.26–0.72 ms | 81,448,568 B | 87,465,984 B |

One trial per size, direct-first for 100 MB and indexed-first for 500 MB, OS cache and machine workload not controlled. Full opening+CLI latency includes process startup; individual hot latency is round-trip from sending each line; sampled own native process private commit at the larger trial was 86,409,216 bytes. Explicit 16 MiB index budget rejected the 500 MB dataset before becoming ready. Each of these three windows agreed exactly with streamed analysis and independent generated interval/count expectations. This deliberately trades temporary analysis memory for repeated-query time; it is not a resident-memory, universal speed, DevTools, CPU or heap benchmark. Scale test native SHA-256 `3B47372D1B470B7A77BA87C83DB908956E34F3A0EE6702BB370400F9C6C587D2`. The final native SHA-256 `285742EF430B5F48D7991290FDDBBB8C70006A8A80CBCEADDDA28032F856056E` (3,376,640 bytes) only adds catalog discovery to that native workbench implementation, and reran the short adversarial/real Chrome CLI, installed SDK and seven existing import edges, not the two large stress inputs. Reproduce short checks with `node lab/m25-timeline-workbench.ts` and opt into the synthetic scale test with environment `TRACEGLINT_M25_SCALE=1` (temporary ~500 MB file, automatically removed).

## Discover a growing object class before choosing a constructor

In Alpha-4, `traceglint heap-growth BEFORE AFTER
--names [--limit 1..10]` provides a compact starting point when the name is
not known. It requires two explicitly selected, caller-ordered local V8
heap snapshots; it neither attaches to a browser nor creates a new capture.
The default ranking returns anonymous rows. `--names` opts into eligible
identifier-like object labels (up to 64 ASCII bytes); sensitive and
nonidentifier labels are counted and withheld, never matched or emitted.
Such a result remains partial, and a truncated top list is explicitly
reported. The two rankings compare positive object-count and shallow-size
changes separately, not retained-size estimates. Only object-typed nodes
are counted, and equal eligible text labels are merged even if string-table
indexes differ. The exact-name grouping is not constructor function or
individual object identity; same labels can denote different classes.

This uses the same strict streaming schema/width/index/edge/duplicate-ID
validation and file caps as `heap-census` (512 MiB, 8M nodes, 40M edges),
plus a third bounded pass to resolve at most 4,096 distinct object-name
indexes per file. It discards the compact duplicate-ID array before name
resolution; the graph and complete string table are not retained. Oversize
or invalid artifacts and counts outside exact JSON integer precision
are refused. Input snapshots should be stable and representative of a
matched action, GC choice and teardown; the tool cannot prove their app
identity or temporal ordering. Raw heaps contain potentially sensitive
strings; keep them private and use `--names` only when label disclosure is
authorized. No raw values, retained bytes, paths, or leak verdict are
returned; exit code 5 reflects the deliberately unknown leak verdict even
when numeric analysis is valid. Follow candidates with `heap-census`,
`heap-inspect`, `heap-compare` and independent application/retaining-path
checks. No additional resident process or mandatory JavaScript engine.

Same-file replay of the actual synthetic lifecycle defect from the
independent memory pilot (see agent-memory-pilot.md): 6,517,628 and
7,014,571 byte V8 snapshots from the original app after zero/three cycles,
verified against the recorded raw hashes. The unknown-class ranking
found `ResponsiveHint` in first place (21 to 93 objects, +72; 504 to
2,232 shallow bytes). An independent raw V8 table reader checked all 20
returned ranking rows (the same class can occur in both lists), and exact
census confirmed 93. 91 eligible class labels were compared, 16 grew by
count; withheld-name aggregates made the result partial, with leak verdict
unknown. This was a replay of already qualified synthetic browser data, not
a new independent blind task or a competitor efficiency comparison.
Reproduce structural controls with `node lab/m45-heap-growth.ts`; optional
actual snapshot paths are explicitly supplied by the test owner (the
private pilot's raw artifacts are not part of the source distribution).

Final integrated native Windows release build SHA-256
`5134ede27863fba394b719fc46600d0ccbb266af5874b18b3c05d6ba65b991a2`
(4,086,272 bytes). Structural controls and that actual snapshot replay
passed, including anonymous/sensitive names, duplicate/reordered string
indexes and wrong-type nodes, truncation, malformed/over-budget options
and artifacts. Same-version strict Rust lint/43+1 tests, TypeScript,
eight existing import checks, actual metadata-only diagnostic presets
and current discovery catalog (8,158 bytes within the existing wire cap),
owned-page real heap lifecycle (0/16/32/0 and cancellation) and 4 MiB
heap-specific lexical boundary tests passed. No new page-impact or
large-file speed benchmark is claimed.
