//! One explicitly operator-pinned local timeline, no live session, actions,
//! path-taking tools or raw content. The same native workbench serves every query.
use super::mcp_protocol::{fields, tool_def};
use super::*;
use traceglint::large_trace::{MAX_BATCH_WINDOWS, SESSION_QUERIES, TimelineWorkbench, WindowQuery};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct TraceFile {
    path: String,
    sha256: String,
    bytes: u64,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Manifest {
    schema: String,
    executable: String,
    sha256: String,
    trace: TraceFile,
    #[serde(rename = "memoryMiB")]
    memory_mib: usize,
    max_queries: usize,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct WindowsArgs {
    windows: Vec<WindowQuery>,
}
const PAGE: usize = 6;
fn artifact_fault(e: traceglint::Error) -> Fault {
    match e.0 {
        "ARTIFACT_MISMATCH" => "ARTIFACT_MISMATCH",
        "ARTIFACT_LIMIT" => "ARTIFACT_LIMIT",
        "ARTIFACT_FORMAT" => "ARTIFACT_FORMAT",
        "INVALID_INPUT" => "INVALID_INPUT",
        _ => "ARTIFACT_UNAVAILABLE",
    }
    .into()
}
pub(super) struct Reader {
    workbench: Option<TimelineWorkbench>,
    ready: Value,
    remaining: usize,
}
impl Reader {
    pub(super) fn open(path: &str) -> R<Self> {
        let g: Manifest = serde_json::from_slice(&manifest_bytes(path)?).map_err(|_| CONFIG)?;
        if g.schema != "traceglint.mcp.timeline.v1"
            || !(16..=128).contains(&g.memory_mib)
            || !(1..=SESSION_QUERIES).contains(&g.max_queries)
            || !(1..=512 * 1024 * 1024).contains(&g.trace.bytes)
            || !g.trace.path.to_ascii_lowercase().ends_with(".json")
            || g.trace.sha256.len() != 64
            || !g
                .trace
                .sha256
                .bytes()
                .all(|b| b.is_ascii_digit() || matches!(b, b'a'..=b'f'))
        {
            return Err(CONFIG.into());
        }
        // Ordinary canonical local files only. Reject named Windows streams.
        #[cfg(windows)]
        if g.trace
            .path
            .as_bytes()
            .get(2..)
            .is_some_and(|s| s.contains(&b':'))
        {
            return Err(CONFIG.into());
        }
        canonical(&g.trace.path)?;
        pin_executable(&g.executable, &g.sha256)?;
        // No TRACEGLINT_SESSION read or IPC connection in this mode.
        let workbench = TimelineWorkbench::open_verified(
            &g.trace.path,
            g.memory_mib,
            g.trace.bytes,
            &g.trace.sha256,
        )
        .map_err(artifact_fault)?;
        let mut ready = workbench.ready().map_err(artifact_fault)?;
        ready["index"]["maxQueries"] = json!(g.max_queries);
        Ok(Self {
            workbench: Some(workbench),
            ready,
            remaining: g.max_queries,
        })
    }
    pub(super) fn tools(&self) -> Vec<Value> {
        vec![
            tool_def(
                "trace_catalog",
                "Inspect the granted timeline",
                "Discover the pinned trace, recorded threads, and opt-in markers. Use returned cursors for the next page; a truncated inventory does not establish absence.",
                fields(
                    json!({
                        "threadOffset":{"type":"integer","minimum":0,"maximum":24,"description":"Offset from nextThreads; default 0."},
                        "markOffset":{"type":"integer","minimum":0,"maximum":32,"description":"Offset from nextMarks; default 0."}
                    }),
                    &[],
                ),
                true,
                true,
            ),
            tool_def(
                "trace_window",
                "Query a timeline window",
                "Return instrumented wall-span counts, clipped union, largest RunTask and inclusive costs for an observed process/thread interval, using the same immutable index. Empty or incomplete is partial, not proof of inactivity. Each valid query consumes one granted query; not CPU attribution.",
                fields(
                    json!({
                        "pid":{"type":"integer","minimum":0,"maximum":u32::MAX,"description":"Recorded process ID from catalog."},
                        "tid":{"type":"integer","minimum":0,"maximum":u32::MAX,"description":"Recorded thread ID from catalog."},
                        "fromUs":{"type":"integer","minimum":0,"maximum":SAFE,"description":"Inclusive lower trace timestamp in microseconds."},
                        "toUs":{"type":"integer","minimum":1,"maximum":SAFE,"description":"Exclusive upper timestamp; greater than fromUs by at most 120,000,000 us."}
                    }),
                    &["pid", "tid", "fromUs", "toUs"],
                ),
                true,
                false,
            ),
            tool_def(
                "trace_windows",
                "Compare known timeline windows",
                "Query one to six already-known windows on the same pinned index in one compact reply. Results preserve input order, individual status, and sequence; each window consumes one query. Empty/partial remains unknown. Use individual windows for adaptive questions.",
                fields(
                    json!({"windows":{"type":"array","minItems":1,"maxItems":MAX_BATCH_WINDOWS,"items":{
                        "type":"object","additionalProperties":false,"required":["pid","tid","fromUs","toUs"],"properties":{
                            "pid":{"type":"integer","minimum":0,"maximum":u32::MAX},
                            "tid":{"type":"integer","minimum":0,"maximum":u32::MAX},
                            "fromUs":{"type":"integer","minimum":0,"maximum":SAFE},
                            "toUs":{"type":"integer","minimum":1,"maximum":SAFE}
                        }
                    }}}),
                    &["windows"],
                ),
                true,
                false,
            ),
        ]
    }
    fn section(&self, key: &str, offset: usize) -> R<(Value, Value)> {
        let rows = self.ready[key].as_array().ok_or(INVALID)?;
        if offset > rows.len() {
            return Err("INVALID_INPUT".into());
        }
        let end = (offset + PAGE).min(rows.len());
        Ok((
            json!(&rows[offset..end]),
            json!((end < rows.len()).then_some(end)),
        ))
    }
    pub(super) fn call_timeline(&mut self, name: &str, args: &Value) -> R<Value> {
        let a = args.as_object().ok_or("INVALID_INPUT")?;
        match name {
            "traceglint_trace_catalog" if exact(a, &["threadOffset", "markOffset"]) => {
                let num = |k: &str, max: u64| -> R<usize> {
                    Ok(a.get(k)
                        .map(|v| v.as_u64().filter(|n| *n <= max).ok_or("INVALID_INPUT"))
                        .transpose()?
                        .unwrap_or(0) as usize)
                };
                let (threads, next_threads) = self.section("threads", num("threadOffset", 24)?)?;
                let (marks, next_marks) = self.section("optInMarks", num("markOffset", 32)?)?;
                let mut v = self.ready.clone();
                v["threads"] = threads;
                v["optInMarks"] = marks;
                v["nextThreads"] = next_threads;
                v["nextMarks"] = next_marks;
                v["state"] = json!(if self.workbench.is_some() {
                    "ready"
                } else {
                    "closed"
                });
                v["remainingQueries"] = json!(self.remaining);
                Ok(v)
            }
            "traceglint_trace_window" => {
                let q: WindowQuery =
                    serde_json::from_value(args.clone()).map_err(|_| "INVALID_INPUT")?;
                if !q.bounded() {
                    return Err("INVALID_INPUT".into());
                }
                let w = self.workbench.as_mut().ok_or("WORKBENCH_CLOSED")?;
                let report = w.query(q.pid, q.tid, q.from_us, q.to_us);
                // No repeat of an expensive failing query, no reopening or
                // new grant. Malformed arguments were rejected above.
                self.remaining -= 1;
                let result = match report {
                    Ok(r) => r,
                    Err(e) => {
                        self.close();
                        return Err(artifact_fault(e));
                    }
                };
                if self.remaining == 0 {
                    self.workbench.take();
                }
                Ok(json!({
                    "schema":result["schema"], "status":result["status"],
                    "fileBytes":result["fileBytes"], "recordCount":result["recordCount"],
                    "unusableOrUnpaired":result["unusableOrUnpaired"],
                    "window":result["window"], "workbench":result["workbench"],
                    "verifiedRawSha256":self.ready["verifiedRawSha256"],
                    "remainingQueries":self.remaining,
                    "state":if self.workbench.is_some(){"ready"}else{"closed"},
                    "scope":result["scope"]
                }))
            }
            "traceglint_trace_windows" => {
                let args: WindowsArgs =
                    serde_json::from_value(args.clone()).map_err(|_| "INVALID_INPUT")?;
                if args.windows.is_empty()
                    || args.windows.len() > MAX_BATCH_WINDOWS
                    || args.windows.iter().any(|q| !q.bounded())
                {
                    return Err("INVALID_INPUT".into());
                }
                let w = self.workbench.as_mut().ok_or("WORKBENCH_CLOSED")?;
                if args.windows.len() > self.remaining {
                    return Err("QUERY_LIMIT".into());
                }
                let result = match w.query_batch(&args.windows) {
                    Ok(r) => r,
                    Err(e) => {
                        self.close();
                        return Err(artifact_fault(e));
                    }
                };
                self.remaining -= args.windows.len();
                if self.remaining == 0 {
                    self.workbench.take();
                }
                let mut result = result;
                result["verifiedRawSha256"] = self.ready["verifiedRawSha256"].clone();
                result["remainingQueries"] = json!(self.remaining);
                result["state"] = json!(if self.workbench.is_some() {
                    "ready"
                } else {
                    "closed"
                });
                Ok(result)
            }
            _ => Err("INVALID_INPUT".into()),
        }
    }
    pub(super) fn close(&mut self) {
        self.workbench.take();
        self.remaining = 0;
    }
}
