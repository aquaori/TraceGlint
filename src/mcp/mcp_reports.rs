//! Read-only native MCP projection of explicitly shared sealed reports.
//! All capture, mapping, request reduction and completeness semantics remain
//! in the authenticated daemon. No arbitrary IPC, paths, values or actions.
use super::mcp_protocol::{fields, tool_def};
use super::*;

#[derive(Clone, Copy, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
enum Report {
    Errors,
    SourceStack,
    WorkerHttp,
}
impl Report {
    fn label(self) -> &'static str {
        match self {
            Self::Errors => "errors",
            Self::SourceStack => "source-stack",
            Self::WorkerHttp => "worker-http",
        }
    }
    fn parse(s: &str) -> R<Self> {
        match s {
            "errors" => Ok(Self::Errors),
            "source-stack" => Ok(Self::SourceStack),
            "worker-http" => Ok(Self::WorkerHttp),
            _ => Err("INVALID_INPUT".into()),
        }
    }
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Slot {
    id: u64,
    reports: Vec<Report>,
    #[serde(default)]
    query_sources: Option<Vec<String>>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Manifest {
    schema: String,
    executable: String,
    sha256: String,
    runs: Vec<Slot>,
}
pub(super) struct Reader {
    grant: Manifest,
    token: String,
}
impl Reader {
    pub(super) fn open(path: &str) -> R<Self> {
        let grant: Manifest = serde_json::from_slice(&manifest_bytes(path)?).map_err(|_| CONFIG)?;
        if grant.schema != "traceglint.mcp.sealed-reports.v1"
            || !(1..=4).contains(&grant.runs.len())
        {
            return Err(CONFIG.into());
        }
        for (i, r) in grant.runs.iter().enumerate() {
            if !(1..=SAFE).contains(&r.id)
                || grant.runs[..i].iter().any(|x| x.id == r.id)
                || r.reports.len() > 3
                || r.reports.is_empty() && r.query_sources.is_none()
                || r.query_sources.as_ref().is_some_and(|s| {
                    traceglint::glint_script::ScopedSources::new(s.clone()).is_err()
                })
                || r.reports
                    .iter()
                    .enumerate()
                    .any(|(j, k)| r.reports[..j].contains(k))
            {
                return Err(CONFIG.into());
            }
        }
        pin_executable(&grant.executable, &grant.sha256)?;
        let reader = Self {
            grant,
            token: session_token()?,
        };
        // Validate every fixed pair in the grant at startup, including actual
        // sealed/retained state, before advertising anything to an agent.
        for (i, r) in reader.grant.runs.iter().enumerate() {
            for &kind in &r.reports {
                reader.read(i, kind, 0, 0)?;
            }
            if let Some(names) = &r.query_sources {
                reader.analyze(
                    i,
                    &format!("let observed = {} | count\nreturn observed.count", names[0]),
                )?;
            }
        }
        Ok(reader)
    }
    pub(super) fn tools(&self) -> Vec<Value> {
        let slots: Vec<_> = (1..=self.grant.runs.len())
            .map(|n| format!("r{n}"))
            .collect();
        let kinds: Vec<_> = [Report::Errors, Report::SourceStack, Report::WorkerHttp]
            .into_iter()
            .filter(|k| self.grant.runs.iter().any(|r| r.reports.contains(k)))
            .map(Report::label)
            .collect();
        let mut tools = vec![
            tool_def(
                "list_reports",
                "List granted sealed reports",
                "Discover opaque run slots, the granted reports and any explicit Glint query sources. No runtime state change. Use this first.",
                fields(json!({}), &[]),
                true,
                true,
            ),
            tool_def(
                "read_report",
                "Read one granted sealed report",
                "Return bounded evidence, not an app verdict. errors = observed vs complete error counts; source-stack = explicitly granted original mapped anchors plus any separately authorized same-run HTTP metadata; worker-http = selected direct worker HTTP metadata and startup terminal evidence. Follow next cursor exactly, using frame only for source-stack. Unobserved is not zero.",
                fields(
                    json!({"slot":{"type":"string","enum":slots},"report":{"type":"string","enum":kinds},"offset":{"type":"integer","minimum":0,"maximum":4096,"description":"Next offset from this same slot/report; defaults to zero."},"frame":{"type":"integer","minimum":0,"maximum":3,"description":"Only for source-stack, when the returned next cursor has a frame index."}}),
                    &["slot", "report"],
                ),
                true,
                true,
            ),
        ];
        if !self.grant.runs.iter().any(|r| !r.reports.is_empty()) {
            tools.remove(1);
        }
        let query_slots: Vec<_> = self
            .grant
            .runs
            .iter()
            .enumerate()
            .filter(|(_, r)| r.query_sources.is_some())
            .map(|(i, _)| format!("r{}", i + 1))
            .collect();
        if !query_slots.is_empty() {
            tools.push(tool_def("glint_schema", "Discover scoped Glint sources", "Get exact fields and example for this sealed slot. Only listed scalar sources are readable; no capture, values or actions.", fields(json!({"slot":{"type":"string","enum":query_slots}}), &["slot"]),true,true));
            tools.push(tool_def("run_glint", "Analyze sealed evidence with Glint", "Compose explicitly granted sources in one typed program; use traceglint_glint_schema for fields. Partial bindings are observed lower bounds, not proof of absence or a business verdict.", fields(json!({"slot":{"type":"string","enum":query_slots},"source":{"type":"string","minLength":1,"maxLength":4096,"description":"Glint program text (let, assert, return), not a file or JavaScript."}}),&["slot","source"]),true,true));
        }
        tools
    }
    pub(super) fn call_report(&self, name: &str, args: &Value) -> R<Value> {
        let a = args.as_object().ok_or("INVALID_INPUT")?;
        match name {
            "traceglint_list_reports" if a.is_empty() => {
                let slots:Vec<_>=self.grant.runs.iter().enumerate().map(|(i,r)|{let mut row=json!({"slot":format!("r{}",i+1),"reports":r.reports.iter().map(|k|k.label()).collect::<Vec<_>>()}); if let Some(names)=&r.query_sources{row["querySources"]=json!(names);}row}).collect();
                Ok(
                    json!({"status":"ok","schema":"traceglint.mcp.sealed-report-slots.v1","slots":slots,"readOnly":true,"meaning":"Only explicitly listed report pairs or query sources are permitted; the host performs capture and test actions."}),
                )
            }
            "traceglint_read_report" if exact(a, &["slot", "report", "offset", "frame"]) => {
                let slot = a
                    .get("slot")
                    .and_then(Value::as_str)
                    .ok_or("INVALID_INPUT")?;
                let i = (0..self.grant.runs.len())
                    .find(|i| slot == format!("r{}", i + 1))
                    .ok_or("PERMISSION_DENIED")?;
                let kind = Report::parse(
                    a.get("report")
                        .and_then(Value::as_str)
                        .ok_or("INVALID_INPUT")?,
                )?;
                let number = |k: &str, max: u64| -> R<usize> {
                    Ok(a.get(k)
                        .map(|v| v.as_u64().filter(|n| *n <= max).ok_or("INVALID_INPUT"))
                        .transpose()?
                        .unwrap_or(0) as usize)
                };
                let offset = number("offset", 4096)?;
                let frame = number("frame", 3)?;
                if kind != Report::SourceStack && a.contains_key("frame") {
                    return Err("INVALID_INPUT".into());
                }
                self.read(i, kind, offset, frame)
            }
            "traceglint_glint_schema" | "traceglint_run_glint"
                if exact(
                    a,
                    if name == "traceglint_glint_schema" {
                        &["slot"]
                    } else {
                        &["slot", "source"]
                    },
                ) =>
            {
                let slot = a
                    .get("slot")
                    .and_then(Value::as_str)
                    .ok_or("INVALID_INPUT")?;
                let i = (0..self.grant.runs.len())
                    .find(|i| slot == format!("r{}", i + 1))
                    .ok_or("PERMISSION_DENIED")?;
                let scope = self.scope(i)?;
                if name == "traceglint_glint_schema" {
                    let mut catalog = scope.catalog();
                    catalog["slot"] = json!(slot);
                    Ok(catalog)
                } else {
                    self.analyze(i, text_field(a.get("source").ok_or("INVALID_INPUT")?)?)
                }
            }
            _ => Err("INVALID_INPUT".into()),
        }
    }
    fn scope(&self, i: usize) -> R<traceglint::glint_script::ScopedSources> {
        let names = self
            .grant
            .runs
            .get(i)
            .and_then(|r| r.query_sources.clone())
            .ok_or("PERMISSION_DENIED")?;
        traceglint::glint_script::ScopedSources::new(names).map_err(|_| CONFIG.into())
    }
    fn send(&self, args: &[&str]) -> R<Value> {
        let args = args.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        let raw = super::super::send_session(
            &self.token,
            &args,
            Some(Instant::now() + Duration::from_millis(6500)),
        )
        .map_err(|e| native_error(&e.json()["error"]))?;
        if raw["error"].is_object() {
            return Err(native_error(&raw["error"]));
        }
        Ok(raw)
    }
    fn analyze(&self, i: usize, text: &str) -> R<Value> {
        let scope = self.scope(i)?;
        let id = self.grant.runs.get(i).ok_or("PERMISSION_DENIED")?.id;
        let raw = self.send(&["glint-program", &id.to_string(), &scope.policy(), text])?;
        let mut result = super::mcp_evidence::scoped_program(raw, id, scope.names())?;
        result.as_object_mut().ok_or(INVALID)?.remove("run");
        result["slot"] = json!(format!("r{}", i + 1));
        Ok(result)
    }
    fn read(&self, i: usize, kind: Report, offset: usize, frame: usize) -> R<Value> {
        let slot = self.grant.runs.get(i).ok_or("PERMISSION_DENIED")?;
        if !slot.reports.contains(&kind) {
            return Err("PERMISSION_DENIED".into());
        }
        if kind == Report::Errors && (offset != 0 || frame != 0)
            || kind == Report::SourceStack && offset > 16
        {
            return Err("INVALID_INPUT".into());
        }
        let id = slot.id.to_string();
        let off = offset.to_string();
        let args = match kind {
            Report::Errors => vec!["inspect", "errors", &id],
            Report::SourceStack => vec!["source-stack", &id, &off],
            Report::WorkerHttp => vec!["worker-http", &id, &off],
        };
        let raw = self.send(&args)?;
        let state = status(&raw)?;
        if raw["run"] != slot.id {
            return Err(INVALID.into());
        }
        let payload = match kind {
            Report::Errors => errors(&raw)?,
            Report::SourceStack => source_stack(&raw, offset, frame)?,
            Report::WorkerHttp => worker_http(&raw, offset)?,
        };
        Ok(
            json!({"status":state,"schema":"traceglint.mcp.sealed-report.v1","slot":format!("r{}",i+1),"report":kind.label(),"evidence":payload,"businessVerdict":"unknown"}),
        )
    }
}
fn get<'a>(v: &'a Value, k: &str) -> R<&'a Value> {
    v.get(k).ok_or(INVALID.into())
}
fn maybe_uint(v: &Value) -> R<Value> {
    if v.is_null() {
        Ok(Value::Null)
    } else {
        Ok(uint(v)?.into())
    }
}
fn maybe_bool(v: &Value) -> R<Value> {
    if v.is_null() {
        Ok(Value::Null)
    } else {
        Ok(boolean(v)?.into())
    }
}
fn counts(v: &Value, keys: &[&str]) -> R<Value> {
    let mut map = Map::new();
    for &k in keys {
        map.insert(k.into(), maybe_uint(get(v, k)?)?);
    }
    Ok(Value::Object(map))
}
fn qualified_counts(observed: &Value, complete: bool) -> Value {
    if complete {
        return observed.clone();
    }
    observed
        .as_object()
        .map(|m| Value::Object(m.keys().map(|k| (k.clone(), Value::Null)).collect()))
        .unwrap_or(Value::Null)
}
fn choice<'a>(v: &'a Value, choices: &[&str]) -> R<&'a str> {
    v.as_str()
        .filter(|s| choices.contains(s))
        .ok_or(INVALID.into())
}
fn safe_path(v: &Value) -> R<Value> {
    if v.is_null() {
        return Ok(Value::Null);
    }
    let s = v
        .as_str()
        .filter(|s| {
            s.len() <= 256
                && s.starts_with('/')
                && !s.starts_with("//")
                && !s.contains(['?', '#', '%', '\\'])
                && s.bytes().all(|b| b.is_ascii_graphic())
        })
        .ok_or(INVALID)?;
    Ok(s.into())
}
fn source_label(v: &Value) -> R<Value> {
    let s = v.as_str().filter(|s| s.len() <= 160).ok_or(INVALID)?;
    let p = s.strip_prefix("../").unwrap_or(s);
    if !p.split('/').all(|part| {
        !part.is_empty()
            && !part.starts_with('.')
            && part
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
    }) {
        return Err(INVALID.into());
    }
    Ok(s.into())
}
fn digest(v: &Value) -> R<Value> {
    let s = v
        .as_str()
        .filter(|s| {
            s.len() == 64
                && s.bytes()
                    .all(|b| b.is_ascii_digit() || matches!(b, b'a'..=b'f'))
        })
        .ok_or(INVALID)?;
    Ok(s.into())
}
fn reason(v: &Value) -> R<Value> {
    if v.is_null() {
        return Ok(Value::Null);
    }
    let s = v
        .as_str()
        .filter(|s| {
            !s.is_empty()
                && s.len() <= 96
                && s.bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"_-".contains(&b))
        })
        .ok_or(INVALID)?;
    Ok(s.into())
}
fn http_status(v: &Value) -> R<Value> {
    if v.is_null() {
        Ok(Value::Null)
    } else {
        let n = uint(v)?;
        if !(100..=599).contains(&n) {
            return Err(INVALID.into());
        }
        Ok(n.into())
    }
}
fn request(v: &Value, worker: bool) -> R<Value> {
    let method = v["method"]
        .as_str()
        .filter(|s| {
            s.len() <= 16 && !s.is_empty() && s.bytes().all(|b| b.is_ascii_uppercase() || b == b'-')
        })
        .ok_or(INVALID)?;
    let outcome = choice(
        &v["outcome"],
        &["pending", "finished", "redirect", "cancelled", "failed"],
    )?;
    let mut out = json!({"seq":positive(&v["seq"])?,"method":method,"path":safe_path(get(v,"path")?)?,"status":http_status(get(v,"status")?)?,"outcome":outcome});
    if worker {
        out["wireStatus"] = http_status(get(v, "wireStatus")?)?;
        out["durationMs"] = if v["durationMs"].is_null() {
            Value::Null
        } else {
            let n = v["durationMs"]
                .as_f64()
                .filter(|n| n.is_finite() && *n >= 0. && *n <= 300_000.)
                .ok_or(INVALID)?;
            json!(n)
        };
        for k in ["failureKind", "corsError", "blockedReason"] {
            out[k] = reason(get(v, k)?)?;
        }
    }
    Ok(out)
}
// The underlying preset returns lower-bound observations for a partial run.
// Distinguish them explicitly from complete metadata counts, never infer 0.
fn errors(v: &Value) -> R<Value> {
    if v["schema"] != "traceglint.frozen-program.v1" || v["preset"] != "errors" {
        return Err(INVALID.into());
    }
    let run_state = choice(&v["runStatus"], &["ok", "partial"])?;
    let basis = &v["metadataSourceBasis"];
    let network = choice(
        &basis["network.requests"],
        &[
            "whole-run",
            "isolated-source-stack",
            "not-captured",
            "incomplete",
        ],
    )?;
    let console = choice(
        &basis["console.events"],
        &[
            "whole-run",
            "isolated-source-stack",
            "isolated-pending-http",
            "not-captured",
            "incomplete",
        ],
    )?;
    if run_state == "partial" && (network == "whole-run" || console == "whole-run")
        || run_state == "ok"
            && [network, console]
                .iter()
                .any(|x| x.starts_with("isolated-"))
    {
        return Err(INVALID.into());
    }
    let mut complete = Map::new();
    let mut observed = Map::new();
    for (k, b) in [
        ("httpErrors", network),
        ("transportFailures", network),
        ("consoleErrors", console),
        ("consoleExceptions", console),
    ] {
        let n = maybe_uint(get(&v["result"], k)?)?;
        if n.as_u64().is_some_and(|n| n > 4096) || b == "not-captured" && !n.is_null() {
            return Err(INVALID.into());
        }
        let known = matches!(
            b,
            "whole-run" | "isolated-source-stack" | "isolated-pending-http"
        );
        if known && n.is_null() {
            return Err(INVALID.into());
        }
        complete.insert(k.into(), if known { n.clone() } else { Value::Null });
        observed.insert(k.into(), n);
    }
    Ok(
        json!({"kind":"errors","runStatus":run_state,"counts":complete,"observedCounts":observed,"metadataBasis":{"network":network,"console":console},"next":null,"meaning":"Only complete-source counts are totals; other numeric observations are lower bounds."}),
    )
}
struct Page<'a> {
    total: Option<usize>,
    rows: &'a [Value],
}
fn page(v: &Value, offset: usize, cap: usize, max: usize) -> R<Page<'_>> {
    if v["offset"] != offset {
        return Err(INVALID.into());
    }
    let rows = v["rows"].as_array().ok_or(INVALID)?;
    let total = if get(v, "totalRows")?.is_null() {
        None
    } else {
        Some(uint(&v["totalRows"])?.try_into().map_err(|_| INVALID)?)
    };
    if let Some(total) = total {
        if total > max
            || offset > total
            || rows.len() != (total - offset).min(cap) && rows.len() > (total - offset).min(cap)
            || rows.is_empty() && offset < total
        {
            return Err(INVALID.into());
        }
        if rows.len() > cap {
            return Err(INVALID.into());
        }
        let next = (offset + rows.len() < total).then_some(offset + rows.len());
        if v["cursor"] != json!(next) {
            return Err(INVALID.into());
        }
    } else if offset != 0 || !rows.is_empty() || !v["cursor"].is_null() {
        return Err(INVALID.into());
    }
    Ok(Page { total, rows })
}
fn mapped_frame(f: &Value) -> R<Value> {
    let ordinal = positive(&f["frameOrdinal"])?;
    if ordinal > 4 {
        return Err(INVALID.into());
    }
    let g = &f["generated"];
    let generated = json!({"path":safe_path(get(g,"path")?)?,"line":maybe_uint(get(g,"line")?)?,"column":maybe_uint(get(g,"column")?)?});
    let state = choice(
        &f["state"],
        &[
            "mapped",
            "script-identity-mismatch",
            "unmapped",
            "source-not-granted",
            "ambiguous-source-label",
            "invalid-generated-position",
        ],
    )?;
    let original = if state == "mapped" {
        let o = &f["original"];
        if o["position"] != "mapped-segment-anchor" {
            return Err(INVALID.into());
        }
        json!({"source":source_label(&o["source"])?,"line":positive(&o["line"])?,"column":positive(&o["column"])?,"position":"mapped-segment-anchor","exactSegmentStart":boolean(&o["exactSegmentStart"])?})
    } else {
        if !get(f, "original")?.is_null() {
            return Err(INVALID.into());
        }
        Value::Null
    };
    Ok(json!({"frameOrdinal":ordinal,"state":state,"generated":generated,"original":original}))
}
fn stack_network(v: &Value) -> R<Value> {
    let enabled = boolean(&v["enabled"])?;
    let state = choice(
        &v["state"],
        &["not-authorized", "complete", "partial", "refused"],
    )?;
    let source_complete = maybe_bool(get(v, "sourceComplete")?)?;
    let total = if get(v, "counts")?.is_null() {
        Value::Null
    } else {
        counts(
            &v["counts"],
            &["requests", "httpErrors", "transportFailures", "cancelled"],
        )?
    };
    let raw = v["observedFailures"]
        .as_array()
        .filter(|r| r.len() <= 3)
        .ok_or(INVALID)?;
    if !enabled
        && (state != "not-authorized"
            || !total.is_null()
            || !raw.is_empty()
            || !source_complete.is_null())
    {
        return Err(INVALID.into());
    }
    if enabled
        && (state == "not-authorized"
            || source_complete.is_null()
            || (state == "complete") != (source_complete == true))
        || state == "complete"
            && total
                .as_object()
                .is_none_or(|o| o.values().any(Value::is_null))
        || source_complete == false
            && total
                .as_object()
                .is_some_and(|o| o.values().any(|v| !v.is_null()))
    {
        return Err(INVALID.into());
    }
    let preview = raw
        .iter()
        .take(1)
        .map(|r| request(r, false))
        .collect::<R<Vec<_>>>()?;
    Ok(
        json!({"enabled":enabled,"state":state,"sourceComplete":source_complete,"counts":total,"observedFailureRows":maybe_uint(get(v,"observedFailureRows")?)?,"observedFailurePreview":preview}),
    )
}
fn source_stack(v: &Value, offset: usize, frame: usize) -> R<Value> {
    if v["schema"] != "traceglint.source-stack.v1" {
        return Err(INVALID.into());
    }
    let s = &v["sourceStack"];
    if s["scriptHashVerifiedAtSeal"].is_null() {
        return Err("SEAL_FIRST".into());
    }
    let state = choice(&s["state"], &["sealed", "refused"])?;
    if s["scriptHashVerifiedAtArm"] != true
        || boolean(&s["scriptHashVerifiedAtSeal"])? != (state == "sealed")
    {
        return Err(INVALID.into());
    }
    let p = page(v, offset, 3, 16)?;
    let count = counts(
        s,
        &[
            "exceptions",
            "selectedFrames",
            "mappedFrames",
            "droppedExceptions",
        ],
    )?;
    if (state == "refused") != p.total.is_none() {
        return Err(INVALID.into());
    }
    let stack_complete = boolean(&v["sourceComplete"])?;
    let verified = &v["verifiedBuild"];
    let summary = json!({"state":state,"reason":reason(get(s,"reason")?)?,"scriptPath":safe_path(&s["scriptPath"])?,"counts":qualified_counts(&count,stack_complete),"observedCounts":count,"verifiedAtSeal":s["scriptHashVerifiedAtSeal"],"generatedSha256":digest(&verified["generatedSha256"])?,"mapSha256":digest(&verified["mapSha256"])?});
    let (event, next) = if let Some(row) = p.rows.first() {
        let frames = row["selectedFrames"]
            .as_array()
            .filter(|a| a.len() <= 4)
            .ok_or(INVALID)?;
        if frame > frames.len()
            || frame == frames.len() && !frames.is_empty()
            || frames.is_empty() && frame > 0
        {
            return Err("INVALID_INPUT".into());
        }
        let items = frames
            .iter()
            .skip(frame)
            .take(2)
            .map(mapped_frame)
            .collect::<R<Vec<_>>>()?;
        let next = if frame + items.len() < frames.len() {
            json!({"offset":offset,"frame":frame+items.len()})
        } else if offset + 1 < p.total.unwrap_or(0) {
            json!({"offset":offset+1})
        } else {
            Value::Null
        };
        (
            json!({"consoleSeq":positive(&row["consoleSeq"])?,"stackTruncatedOrAsync":boolean(&row["stackTruncatedOrAsync"])?,"unselectedTopFrames":uint(&row["unselectedTopFrames"])?,"selectedFrameCount":frames.len(),"frames":items}),
            next,
        )
    } else {
        if frame != 0 {
            return Err("INVALID_INPUT".into());
        }
        (Value::Null, Value::Null)
    };
    let n = stack_network(&v["networkEvidence"])?;
    if n["enabled"] != s["networkAuthorized"] {
        return Err(INVALID.into());
    }
    Ok(
        json!({"kind":"source-stack","sourceComplete":stack_complete,"stack":summary,"network":n,"event":event,"retainedRows":p.total,"next":next,"meaning":"Verified mapped segment anchors only; same-run network metadata does not establish causality."}),
    )
}
fn worker_http(v: &Value, offset: usize) -> R<Value> {
    if v["schema"] != "traceglint.worker-http.v1" {
        return Err(INVALID.into());
    }
    let w = &v["worker"];
    if get(w, "cleanup")?.is_null() {
        return Err("SEAL_FIRST".into());
    }
    let state = choice(
        &w["state"],
        &["sealed", "refused", "closed", "not-captured"],
    )?;
    let p = page(v, offset, 12, 4096)?;
    let b = get(w, "bootstrap")?;
    let bootstrap = if b.is_null() {
        Value::Null
    } else {
        let effective = http_status(get(b, "effectiveStatus")?)?;
        if boolean(&b["effectiveStatusKnown"])? == effective.is_null() {
            return Err(INVALID.into());
        }
        json!({"state":choice(&b["state"],&["terminal-linked","already-page-terminal"] )?,"pageSeq":positive(&b["pageSeq"])?,"outcome":choice(&b["outcome"],&["pending","finished","redirect","cancelled","failed"] )?,"effectiveStatus":effective,"pageWireStatus":b.get("observedPageWireStatus").map(http_status).transpose()?.unwrap_or(Value::Null)})
    };
    let rows = p
        .rows
        .iter()
        .take(3)
        .map(|r| request(r, true))
        .collect::<R<Vec<_>>>()?;
    let complete = boolean(&w["sourceComplete"])?;
    let observed = counts(w, &["requests", "pending", "gaps", "dropped"])?;
    let next = if offset + rows.len() < p.total.unwrap_or(0) {
        json!({"offset":offset+rows.len()})
    } else {
        Value::Null
    };
    Ok(
        json!({"kind":"worker-http","sourceComplete":complete,"worker":{"state":state,"reason":reason(get(w,"reason")?)?,"scriptPath":safe_path(&w["scriptPath"])?,"cleanup":boolean(&w["cleanup"])?,"counts":qualified_counts(&observed,complete),"observedCounts":observed,"bootstrap":bootstrap},"rows":rows,"retainedRows":p.total,"next":next,"meaning":"Only one explicitly selected new direct-worker lifetime. Wire status is not effective status; earlier/unobserved history is unknown."}),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn projected_partial_counts_never_certify_observed_lower_bound() {
        let v = json!({"schema":"traceglint.frozen-program.v1","preset":"errors","status":"partial","runStatus":"partial","metadataSourceBasis":{"network.requests":"incomplete","console.events":"isolated-pending-http"},"result":{"httpErrors":1,"transportFailures":0,"consoleErrors":2,"consoleExceptions":0},"raw":"PRIVATE_IGNORED_CANARY"});
        let r = errors(&v).unwrap();
        assert_eq!(r["counts"]["httpErrors"], Value::Null);
        assert_eq!(r["observedCounts"]["httpErrors"], 1);
        assert_eq!(r["counts"]["consoleErrors"], 2);
        assert!(!r.to_string().contains("PRIVATE_IGNORED_CANARY"));
        let mut forged = v;
        forged["metadataSourceBasis"]["network.requests"] = json!("whole-run");
        assert!(errors(&forged).is_err());
    }
    #[test]
    fn reader_requires_seal_and_well_formed_pages() {
        assert_eq!(source_stack(&json!({"schema":"traceglint.source-stack.v1","sourceStack":{"scriptHashVerifiedAtSeal":null}}),0,0).unwrap_err().code,"SEAL_FIRST");
        assert_eq!(
            worker_http(
                &json!({"schema":"traceglint.worker-http.v1","worker":{"cleanup":null}}),
                0
            )
            .unwrap_err()
            .code,
            "SEAL_FIRST"
        );
        assert!(
            page(
                &json!({"offset":0,"totalRows":null,"rows":[{}],"cursor":null}),
                0,
                3,
                16
            )
            .is_err()
        );
        assert!(
            page(
                &json!({"offset":0,"totalRows":2,"rows":[{}],"cursor":null}),
                0,
                3,
                16
            )
            .is_err()
        );
        assert!(
            page(
                &json!({"offset":0,"totalRows":2,"rows":[{}],"cursor":1}),
                0,
                3,
                16
            )
            .is_ok()
        );
    }
}
