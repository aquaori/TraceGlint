//! Bounded JSONL stdio protocol; only tools/list and the investigation tools.
use super::*;
const LEGACY: &str = "2025-11-25";
const MODERN: &str = "2026-07-28";
const VERSION_KEY: &str = "io.modelcontextprotocol/protocolVersion";
const SERVER_KEY: &str = "io.modelcontextprotocol/serverInfo";
pub(super) fn fields(properties: Value, required: &[&str]) -> Value {
    json!({"type":"object","properties":properties,"required":required,"additionalProperties":false})
}
pub(super) fn tool_def(
    name: &str,
    title: &str,
    description: &str,
    input: Value,
    read: bool,
    idempotent: bool,
) -> Value {
    json!({"name":format!("traceglint_{name}"),"title":title,"description":description,"inputSchema":input,"annotations":{"readOnlyHint":read,"destructiveHint":false,"idempotentHint":idempotent,"openWorldHint":false}})
}
fn instructions(g: &Grant) -> String {
    format!(
        "One operator-granted isolated page investigation, {} metadata, at most {} seconds. Arm before the separately authorized application action, then seal and inspect. The tool cannot act on the page. Null unobserved counts are not zero. Never re-arm after a lost reply; inspect the same grant or cancel it.",
        g.sources.label(),
        g.max_seconds
    )
}
fn tools(g: &Grant) -> Vec<Value> {
    // The real official-client conformance lab also compares these admitted
    // names, argument constraints and annotations against the existing adapter.
    let mut begin = json!({"seconds":{"type":"integer","minimum":1,"maximum":g.max_seconds,"description":"Observation duration; defaults to grant maximum. Omit when submitting a plan."}});
    let mut status_props = json!({});
    let secs = g.max_seconds.min(20);
    let wait = (secs * 1000).min(5000);
    let (observe, src, filter, cols) = if g.sources == Sources::Console {
        ("console", "console.events", "level == \"error\"", "level")
    } else {
        (
            "network",
            "network.requests",
            "status >= 500",
            "method,status",
        )
    };
    let example = format!(
        "investigate within {secs}s observe {observe}; watch {src} within {wait}ms | where {filter} | min 1 | select {cols} | retain 1; then let n = {src} | where {filter} | count; return n.count"
    );
    if g.allow_ad_hoc_program {
        begin["plan"] = json!({"type":"string","minLength":1,"maxLength":4096,"description":format!("Metadata Glint plan; optional watch, then a sealed program. Example: {example}. No values, view refs or actions. For older builds, omit s/ms (capture seconds, watch milliseconds).")});
        status_props["waitMs"] = json!({"type":"integer","minimum":0,"maximum":5000,"description":"Optional bounded wait on this plan’s watch, not an action."});
    }
    let mut list = vec![
        tool_def(
            "begin_investigation",
            "Arm the granted investigation",
            &format!(
                "Begin the one permitted observation before the separate test driver acts. {}Returns ready state. No prior history.",
                if g.allow_ad_hoc_program {
                    "Prefer a single Glint plan to observe, optionally watch and automatically analyze when finished. It can narrow but not increase the granted sources/time. "
                } else {
                    ""
                }
            ),
            fields(begin, &[]),
            false,
            false,
        ),
        tool_def(
            "investigation_status",
            "Check the same investigation",
            "Read current state and the plan’s watch, including recovery after a lost arm reply.",
            fields(status_props, &[]),
            true,
            true,
        ),
        tool_def(
            "finish_investigation",
            "Finish or cancel the investigation",
            "Seal after the action; for a submitted plan returns its watch witness and frozen structured analysis together. Cancel incomplete work (also fences delayed arm). Never closes browser or host daemon.",
            fields(
                json!({"mode":{"type":"string","enum":["stop","cancel"],"description":"stop after the action; cancel for incomplete or abandoned observation."}}),
                &["mode"],
            ),
            false,
            true,
        ),
        tool_def(
            "investigation_summary",
            "Read the sealed investigation summary",
            "Counts and coverage for the finished observation. Null counts were not collected; incomplete data is not proof of absence.",
            fields(json!({}), &[]),
            true,
            true,
        ),
    ];
    if g.allow_ad_hoc_program {
        list.push(tool_def("investigation_glint_schema","Discover allowed Glint fields","Read the static metadata field and syntax catalog for the sealed investigation. Check its actual source coverage separately.",fields(json!({}),&[]),true,true));
        list.push(tool_def("investigation_glint","Analyze the sealed investigation with Glint","Compose retained metadata into typed values and tri-state assertions. For example: let n = network.requests | count; return n.count. No new capture, browser action, actual-value projection, or imported view.",fields(json!({"source":{"type":"string","minLength":1,"maxLength":4096,"description":"Bounded Glint program source, not JavaScript or a file path."}}),&["source"]),true,true));
    }
    list
}
fn write_rpc(v: &Value) -> io::Result<()> {
    let mut out = io::stdout().lock();
    serde_json::to_writer(&mut out, v)?;
    out.write_all(b"\n")?;
    out.flush()
}
fn response(id: Value, result: Value, modern: bool) -> Value {
    let mut r = result;
    if modern {
        r["resultType"] = "complete".into();
        r["_meta"] = json!({(SERVER_KEY):{"name":"traceglint-evidence","version":"0.1.0-dev.0"}});
    }
    json!({"jsonrpc":"2.0","id":id,"result":r})
}
fn rpc_error(id: Value, code: i32, message: &str) -> Value {
    json!({"jsonrpc":"2.0","id":id,"error":{"code":code,"message":message}})
}
struct Job {
    id: Value,
    modern: bool,
    name: String,
    args: Value,
}
trait ToolSession: Send + 'static {
    fn call(&mut self, name: &str, args: &Value) -> R<Value>;
    fn close(&mut self) -> R<()>;
}
impl ToolSession for Investigation {
    fn call(&mut self, name: &str, args: &Value) -> R<Value> {
        tool(self, name, args)
    }
    fn close(&mut self) -> R<()> {
        Investigation::close(self)
    }
}
impl ToolSession for super::mcp_reports::Reader {
    fn call(&mut self, name: &str, args: &Value) -> R<Value> {
        self.call_report(name, args)
    }
    fn close(&mut self) -> R<()> {
        Ok(())
    } // a sealed reader never owns capture or daemon
}
impl ToolSession for super::mcp_timeline::Reader {
    fn call(&mut self, name: &str, args: &Value) -> R<Value> {
        self.call_timeline(name, args)
    }
    fn close(&mut self) -> R<()> {
        super::mcp_timeline::Reader::close(self);
        Ok(())
    }
}
pub(super) fn serve_timeline(reader: super::mcp_timeline::Reader) -> R<()> {
    let definitions = reader.tools();
    serve_common(reader, definitions, "Analyze one operator-pinned local trace using the bounded immutable timeline workbench. Inspect the catalog, then query recorded PID/TID windows; timestamps are microseconds. Partial is not zero. Query budget is finite; no browser, arbitrary file, CPU profile or action authority.".into())
}
pub(super) fn serve(grant: Grant, token: String) -> R<()> {
    let definitions = tools(&grant);
    let info = instructions(&grant);
    serve_common(Investigation::new(grant, token), definitions, info)
}
pub(super) fn serve_reports(reader: super::mcp_reports::Reader) -> R<()> {
    let definitions = reader.tools();
    serve_common(reader,definitions,"Read only the explicitly operator-granted, sealed report slots. Use list to choose a slot and report; follow its cursor. Never infer a missing or partial source as zero, and verify actual business state independently. No browser action, capture, arbitrary command or ungranted data.".into())
}
fn serve_common<S: ToolSession>(mut session: S, definitions: Vec<Value>, info: String) -> R<()> {
    let (tx, rx) = mpsc::sync_channel::<Job>(1);
    let busy = Arc::new(AtomicBool::new(false));
    let in_flight = busy.clone();
    let worker = thread::spawn(move || -> R<()> {
        let mut write_failed = false;
        for job in rx {
            let result = reply(session.call(&job.name, &job.args));
            // No queued second operation while an investigation command is
            // executing, including a bounded watch wait. New work may enter
            // only once the operation's side effects have completed.
            in_flight.store(false, Ordering::Release);
            if write_rpc(&response(job.id, result, job.modern)).is_err() {
                write_failed = true;
                break;
            }
        }
        session.close()?;
        if write_failed {
            Err("MCP_IO".into())
        } else {
            Ok(())
        }
    });
    let mut input = io::stdin().lock();
    let mut buf = Vec::new();
    let mut total = 0;
    let mut frames = 0;
    let mut legacy = false;
    let mut initialized = false;
    let read_result = (|| -> R<()> {
        loop {
            buf.clear();
            let n = input
                .by_ref()
                .take(8194)
                .read_until(b'\n', &mut buf)
                .map_err(|_| "MCP_IO")?;
            if n == 0 {
                break;
            }
            total += n;
            frames += 1;
            if n > 8193 || buf.last() != Some(&b'\n') || total > 512 * 1024 || frames > 256 {
                return Err("MCP_INPUT_LIMIT".into());
            }
            let v: Value = match serde_json::from_slice(&buf) {
                Ok(v) => v,
                Err(_) => {
                    write_rpc(&rpc_error(Value::Null, -32700, "Parse error"))
                        .map_err(|_| "MCP_IO")?;
                    continue;
                }
            };
            let id = v.get("id").cloned();
            let method = v["method"].as_str();
            if v["jsonrpc"] != "2.0"
                || method.is_none()
                || id
                    .as_ref()
                    .is_some_and(|v| !v.is_string() && !v.is_i64() && !v.is_u64())
            {
                write_rpc(&rpc_error(Value::Null, -32600, "Invalid request"))
                    .map_err(|_| "MCP_IO")?;
                continue;
            }
            let p = v.get("params").cloned().unwrap_or_else(|| json!({}));
            let version = p["_meta"].get(VERSION_KEY);
            let modern = version.is_some_and(|v| v == MODERN);
            let method = method.unwrap();
            if id.is_none() {
                if method == "notifications/initialized" && legacy {
                    initialized = true
                }
                continue;
            } // Never execute notifications.
            let id = id.unwrap();
            let r = match method {
                _ if version.is_some() && !modern => {
                    rpc_error(id, -32600, "Unsupported modern protocol revision")
                }
                "initialize"
                    if !legacy
                        && !modern
                        && p["protocolVersion"].is_string()
                        && p["clientInfo"].is_object()
                        && p["capabilities"].is_object() =>
                {
                    legacy = true;
                    let offered = p["protocolVersion"].as_str().unwrap();
                    let ver =
                        if matches!(offered, "2024-11-05" | "2025-03-26" | "2025-06-18" | LEGACY) {
                            offered
                        } else {
                            LEGACY
                        };
                    response(
                        id,
                        json!({"protocolVersion":ver,"capabilities":{"tools":{}},"serverInfo":{"name":"traceglint-evidence","version":"0.1.0-dev.0"},"instructions":info}),
                        false,
                    )
                }
                "server/discover" if modern && !legacy => response(
                    id,
                    json!({"supportedVersions":[MODERN],"capabilities":{"tools":{}},"instructions":info,"ttlMs":0,"cacheScope":"private"}),
                    true,
                ),
                _ if !(legacy && initialized && !modern || !legacy && modern) => rpc_error(
                    id,
                    -32600,
                    "Initialize or use the supported modern protocol",
                ),
                "ping" => response(id, json!({}), modern),
                "tools/list" if p.as_object().is_some_and(|o| exact(o, &["_meta"])) => {
                    let mut r = json!({"tools":definitions});
                    if modern {
                        r["ttlMs"] = 0.into();
                        r["cacheScope"] = "private".into();
                    }
                    response(id, r, modern)
                }
                "tools/call"
                    if p.as_object()
                        .is_some_and(|o| exact(o, &["_meta", "name", "arguments"])) =>
                {
                    let Some(name) = p["name"]
                        .as_str()
                        .filter(|n| definitions.iter().any(|x| x["name"] == *n))
                    else {
                        write_rpc(&response(id, reply(Err("INVALID_INPUT".into())), modern))
                            .map_err(|_| "MCP_IO")?;
                        continue;
                    };
                    let args = p.get("arguments").cloned().unwrap_or_else(|| json!({}));
                    if busy.swap(true, Ordering::AcqRel) {
                        response(id, reply(Err("INVESTIGATION_BUSY".into())), modern)
                    } else {
                        tx.try_send(Job {
                            id,
                            modern,
                            name: name.into(),
                            args,
                        })
                        .map_err(|_| "MCP_IO")?;
                        continue;
                    }
                }
                "tools/call" | "tools/list" => rpc_error(id, -32602, "Invalid params"),
                _ => rpc_error(id, -32601, "Method not found"),
            };
            write_rpc(&r).map_err(|_| "MCP_IO")?;
        }
        Ok(())
    })();
    drop(tx);
    // On EOF or over-limit input await the one in-flight operation, then fence
    // only this ticket. As with the Node adapter, a hard kill is bounded by TTL.
    worker
        .join()
        .map_err(|_| Fault::from("CLEANUP_INCOMPLETE"))??;
    read_result
}
