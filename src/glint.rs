use crate::{Error, INPUT, Result};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::cmp::Ordering;

const SYNTAX: Error = Error(
    "SYNTAX",
    "Use source | where field op literal [and field op literal] | sort field desc | select a,b | take 5. Conjunctions are separate filters; OR is not supported. See capabilities.",
);
const TYPE: Error = Error(
    "TYPE_ERROR",
    "Check field names, projection order and literal types in capabilities. Quote strings.",
);
const NETWORK: &[&str] = &[
    "seq",
    "id",
    "epoch",
    "atMs",
    "hop",
    "method",
    "path",
    "status",
    "wireStatus",
    "cacheSource",
    "durationMs",
    "bytes",
    "outcome",
    "failureKind",
    "corsError",
    "blockedReason",
    "initiator",
    "code",
    "codeState",
    "responseCheckState",
    "responseValueState",
    "responseProjection",
    "responseMatches",
    "origin",
    "preflightFor",
    "preflightOrder",
];
const COVERAGE: &[&str] = &[
    "sourceName",
    "enabled",
    "observedRows",
    "sourceDrops",
    "sourceGaps",
    "sourceExclusions",
    "sourceComplete",
    "completenessBasis",
    "runGaps",
    "epoch",
    "runState",
];
const CONSOLE: &[&str] = &[
    "seq",
    "epoch",
    "atMs",
    "level",
    "timestamp",
    "source",
    "repeatGroup",
    "stack",
    "stackIncomplete",
    "consoleProjection",
    "consoleValueState",
];

const UNKNOWN_SOURCE: Error = Error(
    "UNKNOWN_SOURCE",
    "Use network.requests (requests, network, http), console.events (logs, console), run.coverage (coverage), transport.messages (messages), transport.channels (channels), targets.events (targets), diagnostics.projected (projected), source.stack_frames (stack_frames), worker.requests (worker_requests), or diagnostics.errors (error_context). Run traceglint capabilities sources. Text aliases select the identical canonical source, never an additional grant; typed JSON uses canonical names.",
);

const TEXT_ALIASES: [(&str, &str); 13] = [
    ("requests", "network.requests"),
    ("network", "network.requests"),
    ("http", "network.requests"),
    ("logs", "console.events"),
    ("console", "console.events"),
    ("coverage", "run.coverage"),
    ("messages", "transport.messages"),
    ("channels", "transport.channels"),
    ("targets", "targets.events"),
    ("projected", crate::projected_rows::SOURCE),
    ("stack_frames", crate::evidence_source::STACK),
    ("worker_requests", crate::evidence_source::WORKER),
    ("error_context", crate::evidence_source::ERRORS),
];

pub(crate) fn canonical_source(source: &str) -> Result<&'static str> {
    if let Some(name) = crate::evidence_source::ALL
        .iter()
        .copied()
        .find(|name| *name == source)
    {
        return Ok(name);
    }
    if let Some((_, name)) = TEXT_ALIASES.iter().find(|(alias, _)| *alias == source) {
        return Ok(name);
    }
    if matches!(source, "transport" | "ws" | "websocket" | "sse") {
        return Err(Error(
            "AMBIGUOUS_SOURCE",
            "Choose transport.messages (messages) for frames or transport.channels (channels) for WebSocket lifecycle. Both require the stream to have been captured. Run traceglint help transport.",
        ));
    }
    Err(UNKNOWN_SOURCE)
}

/// Focused discoverability; unlike the full catalog, this need not return
/// unrelated control/profiling help. All names and fields use the same IR.
pub fn source_capabilities() -> Value {
    json!({"status":"ok","sources":field_catalog(),
        "textAliases":TEXT_ALIASES.into_iter().collect::<std::collections::BTreeMap<_,_>>(),
        "groups":{"network.requests":["statusClass","method","outcome"],"worker.requests":["statusClass","method","outcome"],"console.events":["level"],"transport.messages":["direction","format"]},
        "operators":["where","window","sort","select","take","count","group","summarize","expect"],
        "typedIR":"Uses canonical dotted source names. Text aliases are shorthand only; no capture permission changes.",
        "explicitSealedSources":{"source.stack_frames":"Only selected pinned-script exception frames (source-stack-arm); consoleSeq ties to the exact console row; original location is a segment anchor.","worker.requests":"Only one explicitly selected newly created direct worker (worker-http capture); timestamps are run-relative; sequence is worker-local, not a page request ID. Bootstrap is a separate receipt.","diagnostics.errors":"Explicit start --error-context grant, exact sealed bound page/API route; approved header presence or public literals, CDP failed-header name and approved Console fragments only. No raw values."},
        "examples":["requests | where status >= 400 | count","messages | group direction","logs | where level == \"error\" | take 5"],
        "next":"Run traceglint help query or traceglint help inspect for sealed evidence. Uncollected sources stay unknown."})
}

pub fn capabilities() -> Value {
    json!({"status":"ok","sources":{"network.requests":NETWORK,"console.events":CONSOLE,"transport.messages":crate::streams::FIELDS,"transport.channels":crate::streams::CHANNEL_FIELDS,"targets.events":crate::generations::FIELDS,"run.coverage":COVERAGE,"diagnostics.projected":crate::projected_rows::FIELDS},
    "fieldTypes":legacy_field_catalog(),"discovery":"capabilities topics; capabilities sources; help query", "importableSnapshots":{"elements.boundary":{"via":"program view ref" ,"fields":crate::boundary::columns(),"maxRetained":8,"maxGapMs":5000,"maxSnapshotMs":2000},"storage.boundary":{"via":"program storage/record view ref; exact doc/side; same-origin reload; integers require allowProjectedValues","fields":crate::storage::boundary_columns(),"maxRetained":8,"maxGapMs":5000,"maxSnapshotMs":2000}}, "inspection":{"accessibility":"role/state/name presence/box; open shadow; no text/values","hit-test":"main document center; local CSS","visibility":"self/ancestor CSS blockers","element-snapshot":"before/after center point; frozen view, single document within 5s, sealed only","storage-snapshot":"named local/session/cookie/IDB/cache/SW entry; no raw values","storage-diff":"same key, projection, origin and target; eight fixed snapshots"},
    "controls":{"sandbox-open":"new expiring Chromium context; no borrowed pages","sandbox":"offline, throttle latencyMs kbps, cache-off, viewport, clear, close or numeric probe-style only on own lease"},
    "debugger":{"source-map":"pinned ordinary v3 map on owned lease, exact position only","debug-arm":"owned one-shot local; status/cancel","correlate":"opt-in page ledger; delivery, application and visible paint are distinct"},
    "watches":{"watch-open":"active run; four watches, 100..15000ms, metadata predicates/witness fields","await":"wait on a watch, not a browser action; cancel, timeout and seal are distinct"},"programs":{"glint":"help glint; check/compile FILE; run RUN FILE; watch ACTIVE_RUN FILE; project OWN_LEASE FILE; investigate PLAN","program":"sealed run, four typed lets/structured return; bounded JSON or program-file; no writes","run.coverage":"enabled/observed/dropped and metadata source completeness; disabled sources are unknown, not empty","diagnostics.projected":"sealed opt-in scalar leaves; sourceName/eventSeq identify event; programs require allowProjectedValues:true; values require explicit select","project-capture":"own lease, atomic 2–3 HTTP/Console/stream grants; missing stays partial"},"offlineArtifacts":{"trace-cpu":"two-pass CPU samples of one file-local profile, 512 MiB; --symbol exact or --hotspots opt-in bounded names","trace-slice":"streaming selected-thread instrumented union, 512 MiB max","trace-workbench":"one-read indexed timeline; foreground JSONL, up to 64 windows","heap-census":"large offline shallow object counts","heap-growth":"class and shallow diffs; --names opts in","heap-class-cut":"budgeted whole-class removal strong-graph size and shortest path","trace-record":"new local raw file in separately launched browser","trace-index":"Chrome Trace Event object with traceEvents","trace-window":"one OS thread/window in µs; nested/CPU/frame data when present","heap-record":"fresh own lease; existing isolated Playwright page via owner adapter and validated heap-store-stdin","heap-inspect":"named constructor counts and rooted strong projected retained graph","heap-compare":"ordered snapshot series; never infers a leak solely from growth"},
    "additional":{"record-snapshot":"one named numeric IDB record or small cached JSON projection","transport":"--stream PATH, explicit projection/query scope; see capabilities transport","targets.events":"--targets main/frame/direct workers; --nested depth2 same-origin dedicated workers; no payloads, foreign frames or pre-arm history"},
    "aggregates":{"group":"network statusClass/method/outcome; console level; transport direction/format; bounded other/unknown","summarize":"network durationMs/bytes: observed/missing/min/max/mean; null if none","window":"run-relative [fromMs,toMs), 0..300000"},"operators":["where","window","sort","select","take","count","group","summarize","expect"],"comparisons":["==","!=",">",">=","<","<="],
    "scope":"Bind exact loopback page/main frame; arm before action. start 60 --sources network|console; unselected unknown. capture-arm grants target/origin/1..60s, one ticket; capture-status/stop/cancel recover.",
    "omitted":["headers","bodies","URL queries","console arguments","object handles"],
    "optIn":"start 60 --read-code /path reads one small JSON response at stop. Only integer code retained.",
    "limits":{"rowsPerSource":4096,"pageRows":20,"bytes":8192,"runs":4,"views":8,"maxRunChargedBytes":crate::capture::MAX_RUN_BYTES,"maxViewPoolChargedBytes":crate::capture::MAX_VIEW_BYTES},
    "example":"network.requests | where status >= 400 | sort durationMs desc | take 5"})
}

// Keep the old compatibility overview and typed source registry. New
// functionality belongs to focused pages rather than an ever-growing
// single tool reply. Topic discovery does not connect to a runtime.
struct CapabilityTopic {
    name: &'static str,
    purpose: &'static str,
    authority: &'static str,
    help: &'static str,
    sources: &'static [&'static str],
    sections: &'static [&'static str],
}
const RUN_COVERAGE: &str = "run.coverage";
const TOPICS: &[CapabilityTopic] = &[
    CapabilityTopic {
        name: "attach",
        purpose: "Connect to an already-owned browser and bind the exact page",
        authority: "Explicit isolated local browser; metadata observation only",
        help: "attach",
        sources: &[],
        sections: &["scope", "limits"],
    },
    CapabilityTopic {
        name: "launch",
        purpose: "Start one fresh private test browser and obtain a ready handoff",
        authority: "Explicit loopback URL and bounded owner TTL; never a personal profile",
        help: "launch",
        sources: &[],
        sections: &["scope"],
    },
    CapabilityTopic {
        name: "capture",
        purpose: "Arm only needed sources, observe action, stop or cancel",
        authority: "Exact bound page; explicitly grant projections separately",
        help: "capture",
        sources: &[RUN_COVERAGE],
        sections: &[
            "scope",
            "limits",
            "omitted",
            "optIn",
            "programs.project-capture",
            "watches",
        ],
    },
    CapabilityTopic {
        name: "query",
        purpose: "Inspect a sealed run with typed queries, grouping and paging",
        authority: "Existing scoped run; no new capture or value permissions",
        help: "query",
        sources: &[],
        sections: &[
            "operators",
            "comparisons",
            "aggregates",
            "limits",
            "example",
        ],
    },
    CapabilityTopic {
        name: "inspect",
        purpose: "Find observed HTTP, failed/slow requests and console errors quickly",
        authority: "Sealed run, no implicit observation",
        help: "inspect",
        sources: &[RUN_COVERAGE],
        sections: &["limits"],
    },
    CapabilityTopic {
        name: "network",
        purpose: "Request lifecycle, status vs transport failure and sender attribution",
        authority: "Bound page metadata; separate explicit named error-context or response grants",
        help: "network",
        sources: &[
            "network.requests",
            crate::evidence_source::ERRORS,
            RUN_COVERAGE,
        ],
        sections: &["optIn", "omitted", "scope", "aggregates"],
    },
    CapabilityTopic {
        name: "console",
        purpose: "Error/exception metadata and authorized projected values",
        authority: "Bound page metadata; approved error fragments or argument values require independent grants",
        help: "console",
        sources: &[
            "console.events",
            crate::evidence_source::ERRORS,
            RUN_COVERAGE,
        ],
        sections: &["omitted", "scope", "programs.diagnostics.projected"],
    },
    CapabilityTopic {
        name: "transport",
        purpose: "WebSocket/SSE channels, message metadata, target lifetimes",
        authority: "Explicit selected path and optional target/projection grants",
        help: "transport",
        sources: &[
            "transport.messages",
            "transport.channels",
            "targets.events",
            RUN_COVERAGE,
        ],
        sections: &["additional.targets.events", "scope", "limits"],
    },
    CapabilityTopic {
        name: "worker",
        purpose: "Observe one new explicitly selected direct main-frame worker's HTTP metadata and bootstrap terminal",
        authority: "Exact full operator-bound local page and named worker path; metadata discovery, no arbitrary attach/pause or borrowed personal browser",
        help: "worker",
        sources: &[crate::evidence_source::WORKER],
        sections: &[],
    },
    CapabilityTopic {
        name: "dom",
        purpose: "CSS hidden-control diagnosis, hit test and node accessibility",
        authority: "Read-only, exact bound main document; no caller scripts",
        help: "dom",
        sources: &[],
        sections: &[
            "inspection.visibility",
            "inspection.hit-test",
            "inspection.accessibility",
            "inspection.element-snapshot",
            "importableSnapshots.elements.boundary",
        ],
    },
    CapabilityTopic {
        name: "issues",
        purpose: "Review bounded CSP notifications even when no Network request row exists",
        authority: "Explicit fresh policy-issues launcher, sole main frame and no other target throughout",
        help: "issues",
        sources: &[],
        sections: &[],
    },
    CapabilityTopic {
        name: "coverage",
        purpose: "One selected script's precise V8 source-offset use during a short isolated test",
        authority: "Explicit fresh --js-coverage owner, no additional application targets/frames or second document; no other profiler",
        help: "coverage",
        sources: &[],
        sections: &[],
    },
    CapabilityTopic {
        name: "storage",
        purpose: "Named storage and record state, compare scoped snapshots",
        authority: "Explicit key/field and separate JSON value grant; no arbitrary dump/write or default launch/MCP authority",
        help: "storage",
        sources: &[],
        sections: &[
            "inspection.storage-snapshot",
            "inspection.storage-diff",
            "additional.record-snapshot",
            "importableSnapshots.storage.boundary",
        ],
    },
    CapabilityTopic {
        name: "debugging",
        purpose: "Pinned source and passive exception mapping, bounded local probe and controlled simulation",
        authority: "Explicit exclusive fresh owned lease; never seize a borrowed debugger",
        help: "debugging",
        sources: &[crate::evidence_source::STACK],
        sections: &["debugger", "controls"],
    },
    CapabilityTopic {
        name: "performance",
        purpose: "Analyze real trace windows, CPU samples and repeated timeline questions",
        authority: "Authorized local artifact or explicit owned raw recording",
        help: "performance",
        sources: &[],
        sections: &[
            "offlineArtifacts.trace-cpu",
            "offlineArtifacts.trace-slice",
            "offlineArtifacts.trace-workbench",
            "offlineArtifacts.trace-record",
            "offlineArtifacts.trace-index",
            "offlineArtifacts.trace-window",
        ],
    },
    CapabilityTopic {
        name: "memory",
        purpose: "Discover growing objects, confirm counts and retaining graph",
        authority: "Authorized local raw heaps; label names are opt-in",
        help: "memory",
        sources: &[],
        sections: &[
            "offlineArtifacts.heap-census",
            "offlineArtifacts.heap-growth",
            "offlineArtifacts.heap-class-cut",
            "offlineArtifacts.heap-record",
            "offlineArtifacts.heap-inspect",
            "offlineArtifacts.heap-compare",
        ],
    },
    CapabilityTopic {
        name: "glint",
        purpose: "Compose structured read-only investigation and bounded watches",
        authority: "Explicit run/lease permissions; no implicit actual values or browser actions",
        help: "glint",
        sources: &[RUN_COVERAGE, "diagnostics.projected"],
        sections: &[
            "programs",
            "watches",
            "importableSnapshots",
            "operators",
            "scope",
        ],
    },
    CapabilityTopic {
        name: "mcp",
        purpose: "Connect an agent to the native entry or authorized SDK adapter",
        authority: "Owner-issued exact manifest and private authenticated session",
        help: "mcp",
        sources: &[],
        sections: &["scope", "limits"],
    },
];

pub fn capability_topics() -> Value {
    let rows: Vec<_> = TOPICS
        .iter()
        .map(|t| json!({"topic":t.name,"purpose":t.purpose,"authority":t.authority}))
        .collect();
    json!({"schema":"traceglint.capability-index.v1","status":"ok","open":"traceglint capabilities TOPIC","fieldCatalog":"traceglint capabilities sources","legacyOverview":"traceglint capabilities","topics":rows,"scope":"Offline discovery only; listed capabilities do not authorize browser access, mutation, raw capture or value disclosure."})
}

// Select an existing actual catalog section, including dotted keys such as
// elements.boundary. No selector or externally supplied JSON path is evaluated.
fn copy_section(target: &mut Value, overview: &Value, path: &str) {
    if let Some((group, key)) = path.split_once('.') {
        if target[group].is_null() {
            target[group] = json!({});
        }
        target[group][key] = overview[group][key].clone();
    } else {
        target[path] = overview[path].clone();
    }
}
pub fn capability_topic(name: &str) -> Result<Value> {
    let topic=TOPICS.iter().find(|t|t.name==name).ok_or(Error("CAPABILITY_TOPIC","Use traceglint capabilities topics for the exact available topic names; capabilities sources for canonical fields."))?;
    let overview = capabilities();
    let actual_types = field_catalog();
    let mut sections = json!({});
    for key in topic.sections {
        copy_section(&mut sections, &overview, key);
    }
    if name == "storage" {
        sections["jsonBoundary"] = json!({"source":"storage.json.boundary","fields":crate::storage::json_boundary_columns(),"form":"operator-authorized sealed program view ref + exact viewPath; Glint view REF path PATH; allow projected values required","maxRetained":8,"maxGapMs":5000,"maxSnapshotMs":2000,"scope":"same bound target/origin and observed first/final document; absent/unavailable distinguished; no event time or causal guarantee"});
    }
    if name == "debugging" {
        sections["sourceStack"] = json!({"arm":"source-stack-arm OWN_LEASE SECONDS STACK_MANIFEST (5..30; exclusive disposable test page)","manifest":"generated, generatedSha256, map, mapSha256, sourceLabels (1..16 explicitly granted safe relative source-file labels); optional observeNetwork:true explicitly adds same-run HTTP metadata (default false); same-origin exact script/map", "read":"stop RUN; source-stack RUN [offset] (up to three exception rows/page (two with HTTP summary); no data before valid seal)", "proof":"actual default context, identical frame/loader and exact script ID/hash at arm and seal; Runtime.exceptionThrown top4 actual frames; no breakpoints/pauses/user evaluation", "scope":"only selected script; original segment anchor, not inferred exact column; missing/unmapped/unauthorized/ambiguous labels unknown; max16 observed exception rows, 512 KiB reserve; not default MCP/SDK/launch or compact export/compare"});
    }
    if name == "mcp" {
        sections["sealedReports"] = json!({"mode":"mcp --sealed-report-manifest ABSOLUTE_GRANT_JSON; distinct read-only native mode","grant":"schema traceglint.mcp.sealed-reports.v1, pinned executable SHA, 1..4 actual sealed run IDs with permitted errors/source-stack/worker-http report kinds; private host session","tools":"traceglint_list_reports, traceglint_read_report (opaque slot plus exact pair and bounded next cursor)","scope":"fixed existing native reports; no capture/control/arbitrary query or additional actual-value grant; active/evicted/ungranted refused; counts vs observedCounts"});
    }
    if name == "worker" {
        sections["workerHttp"] = json!({"arm":"start SECONDS --worker-http /script.js (5..60)","read":"worker-http RUN [offset], active lifecycle only or sealed separate safe row preview","owner":"observed new direct worker parentId=bound page, parentFrameId=main frame, browser context same, exact URL after creation and targetId=observed page bootstrap requestId","scope":"one worker lifecycle; no worker autoattach or pause; outside targets ignored; same selected path duplicate or lost identity fences","bounds":"512 KiB reserved from existing byte budget; up to 16 pending direct creation/bootstrap candidates, 12 rows per page","terminal":"exact selected worker terminal can close the page bootstrap pending row; missing effective status stays null/partial, wire not effective","forbidden":"broad worker observation, raw payloads/URLs/target IDs, default launch/MCP, compact case compare/export"});
    }
    if name == "coverage" {
        sections["jsCoverage"] = json!({"scope":"single explicit same-origin exact script path; fresh owner, sole unchanged document","window":"from initial navigation to one seal; 10..60s","bounds":{"scripts":1024,"functions":4096,"ranges":8192,"offsetLimit":16777216,"outputUncoveredRanges":16},"metric":"most-specific nested V8 source-offset use only; executed function-only detail unknown; not UTF-8 bytes, whole-file proportion, dead code or causal proof","performance":"precise collection may alter memory/performance; no performance measurement or default profiling","privacy":"no source or names/raw IDs/other URLs; missing/ambiguous or lost scope unknown/refused"});
    }
    if name == "issues" {
        sections["policyObservation"] = json!({"scope":"one fresh owned document, policy mode only","supported":"ContentSecurityPolicyIssue fixed violation enum/report-only and exact safe directive keyword (otherwise null)","maxNotifications":128,"maxGroups":16,"timing":"may replay; no exact event time, action correlation, unique issue count or missing-issue proof","forbidden":"borrowed page, additional target/frame, second document, raw URL/source/details, arbitrary audit"});
    }
    if name == "transport" {
        sections["transportScope"] = json!(
            "--stream PATH; optional --json-id or --allow-query-metadata (path only). Frozen WS channels: null handshake/close/error time unobserved; errorCount is event count, retainedMessages counts rows. Own lease stream-project for bounded JSON."
        );
    }
    let fields: serde_json::Map<_, _> = topic
        .sources
        .iter()
        .map(|s| ((*s).to_owned(), actual_types[*s].clone()))
        .collect();
    let aliases: serde_json::Map<_, _> = TEXT_ALIASES
        .iter()
        .filter(|(_, source)| topic.sources.contains(source))
        .map(|(a, s)| ((*a).to_owned(), json!(s)))
        .collect();
    Ok(
        json!({"schema":"traceglint.capability-topic.v1","status":"ok","topic":topic.name,"purpose":topic.purpose,"authority":topic.authority,"helpTopic":topic.help,"sources":fields,"textAliases":aliases,"details":sections,"seeAlso":"traceglint capabilities topics; traceglint capabilities sources"}),
    )
}

#[cfg(test)]
#[test]
fn capability_catalog_fits_wire_limit() {
    let bytes = capabilities().to_string().len();
    assert!(bytes < 8192, "capabilities {bytes} bytes");
    assert!(capability_topics().to_string().len() < 8192);
    for topic in TOPICS {
        let page = capability_topic(topic.name).unwrap();
        assert!(page.to_string().len() < 8192, "topic {}", topic.name);
        for key in topic.sections {
            let item = key.split_once('.').map_or_else(
                || &page["details"][*key],
                |(group, child)| &page["details"][group][child],
            );
            assert!(!item.is_null(), "missing topic section {key}");
        }
        for source in topic.sources {
            assert_eq!(page["sources"][*source], field_catalog()[*source]);
        }
    }
    assert!(capability_topic("unknown-topic").is_err());
}
#[derive(Serialize, Deserialize, Debug)]
#[serde(deny_unknown_fields)]
pub struct Plan {
    pub source: String,
    pub steps: Vec<Step>,
}

#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Step {
    Where(String, String, Value),
    Sort(String, String),
    Select(Vec<String>),
    Take(usize),
    Count,
    Window(u64, u64),
    Group(String),
    Summarize(String),
    Expect(String, String, Value),
}

fn split(input: &str) -> Result<Vec<&str>> {
    let (mut quoted, mut escaped, mut from) = (false, false, 0);
    let mut out = vec![];
    for (i, c) in input.char_indices() {
        if escaped {
            escaped = false;
            continue;
        }
        match c {
            '\\' if quoted => escaped = true,
            '"' => quoted = !quoted,
            '|' if !quoted => {
                out.push(input[from..i].trim());
                from = i + 1
            }
            _ => {}
        }
    }
    if quoted {
        return Err(SYNTAX);
    }
    out.push(input[from..].trim());
    Ok(out)
}

pub fn program(input: &str) -> Result<Vec<Plan>> {
    let text = input.replace("\r\n", "\n");
    let plans = text
        .split("\n\n")
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(parse)
        .collect::<Result<Vec<_>>>()?;
    validate(&plans)?;
    Ok(plans)
}
pub fn validate(plans: &[Plan]) -> Result<()> {
    if !(1..=4).contains(&plans.len()) {
        return Err(Error(
            "PROGRAM_SIZE",
            "Submit one to four pipelines separated by blank lines.",
        ));
    }
    plans.iter().try_for_each(Plan::check)
}
// A textual conjunction is just consecutive existing Where steps. Scan only
// outside JSON strings; the old plan validation/count/authorization still
// applies to every conjunct independently. There is no implicit OR/grouping.
fn where_conjuncts(input: &str) -> Result<Vec<&str>> {
    let mut quoted = false;
    let mut escaped = false;
    let mut from = 0;
    let mut out = Vec::new();
    for (i, c) in input.char_indices() {
        if escaped {
            escaped = false;
            continue;
        }
        match c {
            '\\' if quoted => escaped = true,
            '"' => quoted = !quoted,
            'a' if !quoted
                && input[i..].starts_with("and")
                && input[..i]
                    .chars()
                    .next_back()
                    .is_some_and(char::is_whitespace)
                && input[i + 3..]
                    .chars()
                    .next()
                    .is_some_and(char::is_whitespace) =>
            {
                out.push(input[from..i].trim());
                from = i + 3;
            }
            _ => {}
        }
    }
    if quoted {
        return Err(SYNTAX);
    }
    out.push(input[from..].trim());
    Ok(out)
}

pub fn parse(input: &str) -> Result<Plan> {
    let parts = split(input)?;
    let mut steps = vec![];
    for part in &parts[1..] {
        let words: Vec<_> = part.split_whitespace().collect();
        if words.first() == Some(&"where") {
            for predicate in where_conjuncts(part[5..].trim_start())? {
                let words: Vec<_> = predicate.split_whitespace().collect();
                let [key, op, _, ..] = &words[..] else {
                    return Err(SYNTAX);
                };
                let literal = predicate[key.len()..].trim_start()[op.len()..].trim_start();
                let value = serde_json::from_str(literal).map_err(|_| TYPE)?;
                steps.push(Step::Where(key.to_string(), op.to_string(), value));
                if steps.len() > 16 {
                    return Err(INPUT);
                }
            }
            continue;
        }
        steps.push(match &words[..] {
            ["take", n] => Step::Take(n.parse().map_err(|_| SYNTAX)?),
            ["count"] => Step::Count,
            ["window", a, b] => Step::Window(
                a.parse().map_err(|_| SYNTAX)?,
                b.parse().map_err(|_| SYNTAX)?,
            ),
            ["group", k] => Step::Group((*k).into()),
            ["summarize", k] => Step::Summarize((*k).into()),
            ["select", ..] => {
                Step::Select(part[6..].split(',').map(|s| s.trim().to_owned()).collect())
            }
            ["sort", key, dir] => Step::Sort(key.to_string(), dir.to_string()),
            ["expect", key, op, _, ..] => {
                let literal =
                    part[6..].trim_start()[key.len()..].trim_start()[op.len()..].trim_start();
                let value = serde_json::from_str(literal).map_err(|_| TYPE)?;
                Step::Expect(key.to_string(), op.to_string(), value)
            }
            _ => return Err(SYNTAX),
        })
    }
    let plan = Plan {
        source: canonical_source(parts[0])?.to_owned(),
        steps,
    };
    plan.check()?;
    Ok(plan)
}

pub(crate) fn field_kind(key: &str) -> &'static str {
    match key {
        "seq" | "epoch" | "atMs" | "hop" | "status" | "wireStatus" | "durationMs" | "bytes"
        | "timestamp" | "code" | "instance" | "generation" | "channel" | "repeatGroup"
        | "depth" | "parentInstance" | "observedRows" | "sourceDrops" | "sourceGaps"
        | "sourceExclusions" | "runGaps" | "eventSeq" | "numberValue" | "handshakeAtMs"
        | "handshakeStatus" | "closedAtMs" | "errorAtMs" | "errorCount" | "retainedMessages"
        | "consoleSeq" | "frameOrdinal" | "generatedLine" | "generatedColumn" | "originalLine"
        | "originalColumn" | "parentSeq" => "number",
        "stackIncomplete"
        | "responseMatches"
        | "enabled"
        | "booleanValue"
        | "sourceComplete"
        | "projectionComplete"
        | "exactSegmentStart"
        | "stackTruncatedOrAsync"
        | "present" => "boolean",
        "id" | "origin" | "path" | "method" | "outcome" | "failureKind" | "corsError"
        | "blockedReason" | "cacheSource" | "codeState" | "consoleValueState"
        | "responseCheckState" | "responseValueState" | "preflightFor" | "preflightOrder"
        | "level" | "transport" | "direction" | "format" | "decode" | "kind" | "event"
        | "phase" | "sourceName" | "runState" | "valuePath" | "completenessBasis" | "valueKind"
        | "textValue" | "unavailableReason" | "generatedPath" | "mappingState"
        | "originalSource" | "name" | "diagnosticState" => "string",
        _ => "projection",
    }
}
fn fields_for(source: &str) -> Option<&'static [&'static str]> {
    match source {
        "network.requests" => Some(NETWORK),
        crate::evidence_source::ERRORS => Some(crate::error_context::FIELDS),
        "console.events" => Some(CONSOLE),
        "run.coverage" => Some(COVERAGE),
        "transport.messages" => Some(crate::streams::FIELDS),
        "transport.channels" => Some(crate::streams::CHANNEL_FIELDS),
        crate::projected_rows::SOURCE => Some(crate::projected_rows::FIELDS),
        "targets.events" => Some(crate::generations::FIELDS),
        crate::evidence_source::STACK => Some(crate::source_stack::FIELDS),
        crate::evidence_source::WORKER => Some(crate::worker_http::FIELDS),
        _ => None,
    }
}
fn catalog(sources: &[&str]) -> Value {
    let mut all = json!({});
    for &src in sources {
        let mut fields = json!({});
        for k in fields_for(src).unwrap_or_default() {
            fields[*k] = json!(field_kind(k));
        }
        all[src] = fields;
    }
    all
}
fn legacy_field_catalog() -> Value {
    catalog(&crate::evidence_source::LEGACY)
}
pub(crate) fn field_catalog() -> Value {
    catalog(&crate::evidence_source::ALL)
}
fn compare(a: &Value, b: &Value) -> Option<Ordering> {
    if a.is_number() && b.is_number() {
        let integer = |x: &Value| {
            x.as_i64()
                .map(i128::from)
                .or_else(|| x.as_u64().map(i128::from))
        };
        match (integer(a), integer(b)) {
            (Some(x), Some(y)) => Some(x.cmp(&y)),
            (Some(x), None) | (None, Some(x)) if x.unsigned_abs() > (1u128 << 53) => None,
            _ => a.as_f64()?.partial_cmp(&b.as_f64()?),
        }
    } else if let Some(v) = a.as_bool() {
        Some(v.cmp(&b.as_bool()?))
    } else {
        Some(a.as_str()?.cmp(b.as_str()?))
    }
}
pub(crate) fn test(a: &Value, op: &str, b: &Value) -> Option<bool> {
    let c = compare(a, b)?;
    Some(match op {
        "==" => c.is_eq(),
        "!=" => c.is_ne(),
        ">" => c.is_gt(),
        ">=" => c.is_ge(),
        "<" => c.is_lt(),
        _ => c.is_le(),
    })
}

fn group_field(source: &str, dimension: &str) -> Option<&'static str> {
    match (source, dimension) {
        ("network.requests" | crate::evidence_source::WORKER, "statusClass") => Some("status"),
        ("network.requests" | crate::evidence_source::WORKER, "method") => Some("method"),
        ("network.requests" | crate::evidence_source::WORKER, "outcome") => Some("outcome"),
        ("console.events", "level") => Some("level"),
        ("transport.messages", "direction") => Some("direction"),
        ("transport.messages", "format") => Some("format"),
        _ => None,
    }
}
pub(crate) fn group_dimensions(source: &str) -> Vec<&'static str> {
    [
        "statusClass",
        "method",
        "outcome",
        "level",
        "direction",
        "format",
    ]
    .into_iter()
    .filter(|dimension| group_field(source, dimension).is_some())
    .collect()
}
fn category(dimension: &str, v: &Value) -> &'static str {
    if v.is_null() {
        return "unknown";
    }
    if dimension == "statusClass" {
        return match v.as_u64() {
            Some(100..=199) => "1xx",
            Some(200..=299) => "2xx",
            Some(300..=399) => "3xx",
            Some(400..=499) => "4xx",
            Some(500..=599) => "5xx",
            _ => "unknown",
        };
    }
    let allowed: &[&'static str] = match dimension {
        "level" => &["log", "info", "warning", "error", "debug", "exception"],
        "outcome" => &["finished", "failed", "cancelled", "redirect", "pending"],
        "method" => &["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"],
        "direction" => &["sent", "received"],
        "format" => &["text", "binary"],
        _ => &[],
    };
    v.as_str()
        .map(|s| allowed.iter().copied().find(|k| *k == s).unwrap_or("other"))
        .unwrap_or("unknown")
}

pub struct Output {
    pub rows: Vec<Value>,
    pub matched: usize,
    pub unknown: usize,
    pub verdict: Option<&'static str>,
}

impl Plan {
    pub fn check(&self) -> Result<()> {
        let mut fields = fields_for(&self.source).ok_or(UNKNOWN_SOURCE)?.to_vec();
        if self.steps.len() > 16 {
            return Err(INPUT);
        }
        for (i, step) in self.steps.iter().enumerate() {
            let last = i + 1 == self.steps.len();
            let scalar = |k: &String| fields.contains(&k.as_str()) && field_kind(k) != "projection";
            match step {
                Step::Select(keys)
                    if !keys.is_empty()
                        && keys.len() <= fields.len()
                        && keys.iter().all(|k| fields.contains(&k.as_str())) =>
                {
                    fields = keys.iter().map(String::as_str).collect()
                }
                Step::Window(a, b) if fields.contains(&"atMs") && a < b && *b <= 300000 => {}
                Step::Group(k)
                    if last
                        && group_field(&self.source, k).is_some_and(|f| fields.contains(&f)) => {}
                Step::Summarize(k)
                    if last
                        && matches!(
                            self.source.as_str(),
                            "network.requests" | crate::evidence_source::WORKER
                        )
                        && matches!(k.as_str(), "durationMs" | "bytes")
                        && scalar(k) => {}
                Step::Sort(k, d) if scalar(k) && matches!(d.as_str(), "asc" | "desc") => {}
                Step::Take(_) | Step::Count if last => {}
                Step::Where(k, op, v) | Step::Expect(k, op, v)
                    if scalar(k)
                        && (last || matches!(step, Step::Where(..)))
                        && matches!(op.as_str(), "==" | "!=" | ">" | ">=" | "<" | "<=")
                        && (match field_kind(k) {
                            "number" => v.is_number(),
                            "boolean" => v.is_boolean() && matches!(op.as_str(), "==" | "!="),
                            "string" => v.is_string() && matches!(op.as_str(), "==" | "!="),
                            _ => false,
                        }) => {}
                _ => return Err(TYPE),
            }
        }
        Ok(())
    }

    pub fn execute(&self, source: &[Value], complete: bool) -> Result<Output> {
        self.check()?;
        let mut rows = source.iter().collect::<Vec<_>>();
        let mut projection = None;
        let mut unknown = 0;
        let mut verdict = None;
        let mut matched = rows.len();
        for step in &self.steps {
            match step {
                Step::Where(k, op, v) => {
                    rows.retain(|r| {
                        test(&r[k], op, v).unwrap_or_else(|| {
                            unknown += 1;
                            false
                        })
                    });
                    matched = rows.len();
                }
                Step::Sort(k, d) => rows.sort_by(|a, b| match (a[k].is_null(), b[k].is_null()) {
                    (true, false) => Ordering::Greater,
                    (false, true) => Ordering::Less,
                    _ => {
                        let c = compare(&a[k], &b[k]).unwrap_or(Ordering::Equal);
                        if d == "desc" { c.reverse() } else { c }
                    }
                }),
                Step::Window(a, b) => {
                    rows.retain(|r| {
                        r["atMs"]
                            .as_f64()
                            .map(|t| t >= *a as f64 && t < *b as f64)
                            .unwrap_or_else(|| {
                                unknown += 1;
                                false
                            })
                    });
                    matched = rows.len();
                }
                Step::Group(k) => {
                    let field = group_field(&self.source, k).ok_or(TYPE)?;
                    let mut buckets = std::collections::BTreeMap::new();
                    for row in rows {
                        let key = category(k, &row[field]);
                        if key == "unknown" {
                            unknown += 1
                        }
                        *buckets.entry(key).or_insert(0_usize) += 1;
                    }
                    return Ok(Output {
                        rows: buckets
                            .into_iter()
                            .map(|(bucket, count)| json!({"bucket":bucket,"count":count}))
                            .collect(),
                        matched,
                        unknown,
                        verdict,
                    });
                }
                Step::Summarize(k) => {
                    let total = rows.len();
                    let mut n = 0;
                    let mut lo = f64::INFINITY;
                    let mut hi = f64::NEG_INFINITY;
                    let mut mean = 0.0;
                    for r in rows {
                        if let Some(x) = r[k].as_f64().filter(|x| x.is_finite() && *x >= 0.0) {
                            n += 1;
                            lo = lo.min(x);
                            hi = hi.max(x);
                            mean += (x - mean) / (n as f64);
                        }
                    }
                    let missing = total - n;
                    unknown += missing;
                    return Ok(Output {
                        rows: vec![
                            json!({"field":k,"observed":n,"missing":missing,"min":(n>0).then_some(lo),"max":(n>0).then_some(hi),"mean":(n>0).then_some(mean)}),
                        ],
                        matched,
                        unknown,
                        verdict,
                    });
                }
                Step::Select(keys) => projection = Some(keys),
                Step::Take(n) => rows.truncate(*n),
                Step::Count => {
                    return Ok(Output {
                        rows: vec![json!({"count":rows.len()})],
                        matched,
                        unknown,
                        verdict,
                    });
                }
                Step::Expect(k, op, v) => {
                    let mut fail = false;
                    for r in &rows {
                        match test(&r[k], op, v) {
                            Some(false) => fail = true,
                            None => unknown += 1,
                            _ => {}
                        }
                    }
                    verdict = Some(if fail {
                        "fail"
                    } else if !complete || rows.is_empty() || unknown > 0 {
                        "unknown"
                    } else {
                        "pass"
                    })
                }
            }
        }
        let rows = rows
            .into_iter()
            .map(|r| match projection {
                // A granted capture is not an instruction to print values in every
                // generic query, batch preview, or cached page. Require explicit select.
                None => {
                    let mut row = r.clone();
                    if let Some(obj) = row.as_object_mut() {
                        obj.remove("responseProjection");
                        obj.remove("consoleProjection");
                        obj.remove("streamProjection");
                        obj.remove("textValue");
                        obj.remove("numberValue");
                        obj.remove("booleanValue");
                    }
                    row
                }
                Some(keys) => Value::Object(
                    keys.iter()
                        .map(|key| (key.clone(), r[key].clone()))
                        .collect(),
                ),
            })
            .collect();
        Ok(Output {
            rows,
            matched,
            unknown,
            verdict,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn errors() {
        for input in [
            "console.events | sort status desc",
            "network.requests | select id | where status > 200",
            "network.requests | where status > \"2\"",
            "network.requests | take 1 | count",
            "console.events | where level == null",
        ] {
            assert!(parse(input).is_err(), "{input}")
        }
    }
    #[test]
    fn three_values() {
        let q = parse("network.requests | expect status == 200").unwrap();
        for (v, complete, expected) in [
            (vec![], true, "unknown"),
            (vec![200], false, "unknown"),
            (vec![200], true, "pass"),
            (vec![409], false, "fail"),
        ] {
            let rows = v.iter().map(|n| json!({"status":n})).collect::<Vec<_>>();
            assert_eq!(q.execute(&rows, complete).unwrap().verdict, Some(expected))
        }
        let q = parse("network.requests | where path == \"/a|b\" | expect status == 200").unwrap();
        let rows = [json!({"path":"/a|b","status":200}), json!({"path":null})];
        assert_eq!(q.execute(&rows, true).unwrap().verdict, Some("unknown"))
    }
    #[test]
    fn registered_types_are_machine_checkable() {
        let c = capabilities();
        for src in crate::evidence_source::LEGACY {
            for k in fields_for(src).unwrap() {
                assert_eq!(c["fieldTypes"][src][k], field_kind(k));
            }
        }
        for good in [
            "targets.events | where depth >= 2",
            "targets.events | where parentInstance == 3",
            "console.events | where stackIncomplete == true",
            "transport.messages | select operations",
        ] {
            assert!(parse(good).is_ok(), "{good}")
        }
        for bad in [
            "targets.events | where parentInstance == \"3\"",
            "console.events | where stackIncomplete == \"true\"",
            "console.events | where stackIncomplete > true",
            "transport.messages | sort operations asc",
            "transport.messages | where operations == \"[]\"",
        ] {
            assert!(parse(bad).is_err(), "{bad}")
        }
        let got = parse("console.events | where stackIncomplete == false | count")
            .unwrap()
            .execute(
                &[
                    json!({"stackIncomplete":false}),
                    json!({"stackIncomplete":true}),
                    json!({}),
                ],
                true,
            )
            .unwrap();
        assert_eq!(got.rows[0]["count"], 1);
        assert_eq!(got.unknown, 1);
    }
    #[test]
    fn aggregate_boundaries() {
        let r = [
            json!({"atMs":0.25,"status":503,"bytes":8}),
            json!({"atMs":2,"status":200,"bytes":4}),
            json!({"atMs":2.5,"bytes":null}),
            json!({"atMs":3,"status":204,"bytes":5}),
            json!({}),
        ];
        let q = parse("network.requests | window 0 3 | group statusClass")
            .unwrap()
            .execute(&r, false)
            .unwrap();
        assert_eq!((q.matched, q.unknown), (3, 2));
        assert_eq!(
            q.rows,
            [
                json!({"bucket":"2xx","count":1}),
                json!({"bucket":"5xx","count":1}),
                json!({"bucket":"unknown","count":1})
            ]
        );
        let s = parse("network.requests | summarize bytes")
            .unwrap()
            .execute(&r, true)
            .unwrap();
        assert_eq!(s.rows[0]["observed"], 3);
        assert_eq!(s.rows[0]["missing"], 2);
        assert_eq!(s.rows[0]["mean"].as_f64(), Some(17.0 / 3.0));
        assert_eq!(
            parse("network.requests | summarize bytes")
                .unwrap()
                .execute(&[], true)
                .unwrap()
                .rows[0]["mean"],
            Value::Null
        );
        assert_eq!(category("method", &json!("PRIVATE-METHOD")), "other");
        for bad in [
            "network.requests | group path",
            "network.requests | select id | group statusClass",
            "console.events | summarize bytes",
            "network.requests | window 0 300001",
            "network.requests | window 1 1",
        ] {
            assert!(parse(bad).is_err());
        }
    }
    #[test]
    fn stable_sort() {
        let q = parse("network.requests | sort status desc | select seq | take 2").unwrap();
        let rows = [
            json!({"seq":1}),
            json!({"status":404,"seq":2}),
            json!({"status":404,"seq":3}),
        ];
        let out = q.execute(&rows, true).unwrap();
        assert_eq!(out.matched, 3);
        assert_eq!(out.rows, [json!({"seq":2}), json!({"seq":3})])
    }
}

#[cfg(test)]
#[test]
fn aliases_are_canonical_and_ambiguous_sources_are_not_guessed() {
    for (short, full) in TEXT_ALIASES {
        let plan = parse(&format!("{short} | count")).unwrap();
        assert_eq!(plan.source, full);
    }
    assert_eq!(
        parse("transport | count").unwrap_err().0,
        "AMBIGUOUS_SOURCE"
    );
    assert_eq!(parse("errors | count").unwrap_err().0, "UNKNOWN_SOURCE");
    assert!(source_capabilities().to_string().len() < 8192);
    let values = [
        json!({"direction":"sent","format":"binary"}),
        json!({"direction":"received","format":"text"}),
        json!({"direction":"unrecognized","format":"unexpected"}),
        json!({"direction":null,"format":null}),
    ];
    let q = parse("messages | group direction").unwrap();
    let grouped = q.execute(&values, false).unwrap();
    assert_eq!(
        grouped.rows,
        vec![
            json!({"bucket":"other","count":1}),
            json!({"bucket":"received","count":1}),
            json!({"bucket":"sent","count":1}),
            json!({"bucket":"unknown","count":1})
        ]
    );
    assert_eq!(grouped.unknown, 1);
    let f = parse("transport.messages | group format")
        .unwrap()
        .execute(&values, true)
        .unwrap();
    assert_eq!(
        f.rows,
        vec![
            json!({"bucket":"binary","count":1}),
            json!({"bucket":"other","count":1}),
            json!({"bucket":"text","count":1}),
            json!({"bucket":"unknown","count":1})
        ]
    );
    assert!(parse("channels | group direction").is_err());
}

#[cfg(test)]
#[test]
fn textual_and_is_bounded_existing_filters_and_preserves_quoted_text() {
    let plain = parse("requests | where status >= 200 and status < 300 | count").unwrap();
    let repeat = parse("requests | where status >= 200 | where status < 300 | count").unwrap();
    assert_eq!(
        serde_json::to_value(&plain).unwrap(),
        serde_json::to_value(&repeat).unwrap()
    );
    let rows = [
        json!({"status":200}),
        json!({"status":204}),
        json!({"status":503}),
        json!({"status":null}),
    ];
    let left = plain.execute(&rows, false).unwrap();
    let right = repeat.execute(&rows, false).unwrap();
    assert_eq!(left.rows, right.rows);
    assert_eq!(left.unknown, right.unknown);
    let quoted =
        parse(r#"requests | where path == "/this and that" and method == "GET" | count"#).unwrap();
    assert_eq!(quoted.steps.len(), 3);
    for invalid in [
        "requests | where status >= 200 and | count",
        "requests | where status >= 200 or status >= 400 | count",
        "requests | where status >= 200 and nonexistent == 1 | count",
        "requests | where status >= 200 and status == \"bad\" | count",
        "requests | where status >= 200 and requestHeaders == \"x\" | count",
    ] {
        assert!(parse(invalid).is_err(), "{invalid}");
    }
    let expanded = format!(
        "requests | where {} | count",
        ["status >= 200"; 16].join(" and ")
    );
    assert!(parse(&expanded).is_err());
}
