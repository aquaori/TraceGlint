# Offline performance artifacts (development preview)

There are two distinct analysis paths. The fine-detail path (`trace-index`, `trace-window`, `heap-inspect`) is bounded at 32 MiB with additional structural limits. Larger is not better if the necessary signal was never recorded; never infer a zero duration, absence of leaks, or an empty call tree from missing evidence.

| Command | What it returns | What it does not establish |
| --- | --- | --- |
| `trace-scan file.trace.json` | Event/thread counts, allowlisted roles, bounded opt-in timing markers, number of profile event records | Frame presentation, sampled stacks or application correctness |
| `trace-slice file.trace.json pid tid fromUs toUs` | On one thread, clipped instrumented wall-time union, inclusive totals by category (may overlap), largest clipped RunTask; supports nested begin/end and simultaneous worker activity | JS CPU time, zero-cost missing data, frame drops or causal attribution |
| `trace-profiles file.trace.json` / `trace-cpu file.trace.json pid tid profileId fromUs toUs --symbol name` | Per-recorded-thread CPU profile discovery; sampled self and inclusive estimates for an explicit symbol; eight hottest leaf stacks (profile-local IDs). Sorts chunks and accounts for nonmonotonic sampling deltas. | Exact execution time, functions not sampled or a full symbol table. Unknown symbols in a damaged stack do not count as zero. |
| `heap-census file.heapsnapshot --class Type` | Exact object-type and constructor label count and shallow bytes, validated data/edge tables and unique object IDs | Retained size, paths, allocation rate or a leak verdict |
| `heap-class-cut file.heapsnapshot --class Type --memory-mib 320` | Ordinary strong reachability before/after removing **all** nodes of that type. Includes one shortest strong path to a reachable matching object (ordinal tail ≤16), shallow bytes lost to that removal, and excluded edges | Individual dominator tree, GC/WeakMap simulation or dominance by a single object. Two matching objects can *jointly* keep a third alive even if neither dominates it alone. |

Read-only local JSON, up to 512 MiB **binary** (536,870,912 bytes). The large timeline reads the entire file sequentially, even for a narrow window; it charges ≤8M events, 512 threads, 128 levels of nested spans and 65,536 disjoint intervals per selected window. No global sorted event vector or per-worker double counting. An empty window has unknown time (null). A partial trace exits 5 with usable evidence, never a fabricated complete run.

CPU windows use two sequential passes, up to 65,536 chunks, 131,072 profile nodes, 32M total sample records in the selected profile and 262,144 sample endpoints in the requested window. Only bounded frame IDs/parents and the selected symbol match are retained. Missing start/owner and unusable stacks are partial, never borrowed from another worker.

The heap census makes two passes over a single handle, allowing up to 8M nodes and 40M edges. Windows denies concurrent writers during those passes. It stores eight bytes per node ID to check duplicates, not all raw numeric tables. The optional class-cut operation additionally holds compact adjacency, node sizes, selection bits and traversal buffers. Its 16–384 MiB budget bounds estimated **analysis payload**, not operating-system RSS, and admits/rejects after reading the schema. Weak edges, non-root shortcuts, and known V8 ephemeron labels are excluded and reported. Results are about that precise projection, not all browser ownership semantics. Structurally valid but unsupported edge types are refused in graph mode. Output does not echo input paths, arbitrary heap strings or object values.

Both readers deliberately bound individual strings (256 KiB), nested JSON records (512 KiB) and nesting depth (96); not every file below 512 MiB is admissible. Read large generated data with fresh CLI processes. These operations do not increase passive daemon retention; import process peak and browser/daemon resident memory are distinct.

Reproduce corpus and checks from the repository root with `node lab/m7-scale.ts` on Windows after building the native release. It generates 100/500 **decimal** MB of actual event/table records, records byte counts/digests, measures native child OS memory, verifies including trace windows at both ends, and removes the generated inputs. The scale datasets are synthetic, not captured application data; Chrome traces/snapshots and a real Playwright/TodoMVC workload are separate checks.

## Reuse one validated timeline for several questions

The current development source includes a separate foreground `trace-workbench` mode, useful when discovering a busy interval and then narrowing it several times. Unlike `trace-slice`, which rereads the complete file each time, it validates the input once and keeps a compact 16-byte projection of each positive instrumented span. Its original-order 256-span block boundaries permit skipping time ranges without reordering event completion or changing the window union/cost semantics. It does **not** retain raw event JSON, arbitrary names/args, CPU stack data or heap contents. No on-disk index, network listener, browser attachment or persistent daemon is created.

The operator selects one explicit file and an index payload budget of 16–128 MiB. The initial JSON line describes the opened immutable snapshot, available thread catalog/opt-in markers (bounded first 24/32), source losses and charged index memory. The owner can then write up to 64 newline-terminated JSON objects (at most 1024 bytes including LF), each with exactly `pid,tid,fromUs,toUs`. Each window is at most 120,000,000 microseconds. Each response is the same `trace-slice` JSON plus sequence and candidate-block/span statistics. EOF or the native 64-query limit returns a final closed receipt and releases all memory. Invalid frame, budget excess or invalid artifact fails closed; there is no fallback to a truncated index. A partial source or empty interval is still partial/unknown. Windows denies concurrent writers during initial read using the existing reader contract; after successful validation the input handle closes. Renaming/replacing the original path after opening does not change this snapshot; re-open explicitly to analyze replacement data. This is not a file-change monitor or hash-based identity across sessions.

For a shell batch of two known windows in PowerShell (use actual local test file/thread/marks):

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
