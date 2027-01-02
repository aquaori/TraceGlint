//! Read-only native MCP projection of explicitly shared sealed reports.
//! All capture, mapping, request reduction and completeness semantics remain
//! in the authenticated daemon. No arbitrary IPC, paths, values or actions.
use super::mcp_protocol::{fields, tool_def};
use super::*;

// A short structured form for bounded scalar metadata queries. Compile
// into the *same* sealed Glint program; no second evaluator or source grant.
fn short_source(name: &str) -> bool {
    matches!(
        name,
        "network.requests"
            | "console.events"
            | "transport.messages"
            | "transport.channels"
            | "targets.events"
            | "worker.requests"
            | "source.stack_frames"
    )
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ShortQuery {
    key: String,
    source: String,
    #[serde(default, rename = "where")]
    predicates: Vec<(String, String, Value)>,
    mode: String,
    fields: Option<Vec<String>>,
    take: Option<usize>,
    by: Option<String>,
    sort: Option<(String, String)>,
}

fn field_fault(source: &str, location: Value) -> Fault {
    let mut fault: Fault = "TYPE_ERROR".into();
    fault.location = Some(location);
    fault.hint = Some(match source {
        "network.requests" | "worker.requests" => {
            "Use granted scalar request fields e.g. seq, path (sanitized pathname, not url), status, method, outcome. No raw URL, headers or response values."
        }
        "console.events" => {
            "Use granted Console metadata such as level, seq, atMs; no raw message or projected value."
        }
        "transport.channels" => {
            "Use channel, closedAtMs (observed close or null, not closed boolean), handshakeStatus (observed or null), errorCount, retainedMessages and other granted scalar fields. Null does not prove open."
        }
        _ => {
            "Choose a scalar field of this granted source from glint_schema; fields are source-specific."
        }
    });
    fault
}

fn short_program(scope: &traceglint::glint_script::ScopedSources, queries: &Value) -> R<String> {
    let raw = queries.as_array().ok_or("INVALID_INPUT")?;
    if !(1..=4).contains(&raw.len()) {
        return Err("PROGRAM_BUDGET".into());
    }
    let mut queries = Vec::with_capacity(raw.len());
    for (i, value) in raw.iter().enumerate() {
        let mut fault: Fault = "INVALID_INPUT".into();
        fault.location = Some(json!({"query":i+1}));
        fault.hint = Some(
            "Each query needs key, source, mode; where is an array of [field,op,value] triples.",
        );
        if let Some(cols) = value.get("fields").filter(|v| !v.is_null())
            && !cols
                .as_array()
                .is_some_and(|a| a.iter().all(Value::is_string))
        {
            fault.location = Some(json!({"query":i+1,"parameter":"fields"}));
            fault.hint = Some(
                "Fields is an array of exact source field names, for example [\"path\",\"status\"], not a string or object.",
            );
            return Err(fault);
        }
        if let Some(sort) = value.get("sort").filter(|v| !v.is_null())
            && !sort
                .as_array()
                .is_some_and(|a| a.len() == 2 && a.iter().all(Value::is_string))
        {
            fault.location = Some(json!({"query":i+1,"parameter":"sort"}));
            fault.hint = Some(
                "Sort is exactly [field, direction], for example [\"seq\",\"desc\"], not an object.",
            );
            return Err(fault);
        }
        queries.push(serde_json::from_value::<ShortQuery>(value.clone()).map_err(|_| fault)?);
    }
    let catalog = scope.scalar_fields();
    let mut used = std::collections::BTreeSet::new();
    let mut firsts =
        std::collections::BTreeMap::<String, std::collections::BTreeMap<String, String>>::new();
    let mut lines = Vec::new();
    let mut returns = Vec::new();
    for (query_index, q) in queries.into_iter().enumerate() {
        if !scope.names().contains(&q.source) || !short_source(&q.source) {
            return Err("PERMISSION_DENIED".into());
        }
        if !ident(&q.key, 32) || q.key == "from" || !used.insert(q.key.clone()) {
            return Err("INVALID_INPUT".into());
        }
        let permitted = |k: &str| {
            ident(k, 32)
                && catalog[&q.source][k]
                    .as_str()
                    .is_some_and(|x| matches!(x, "string" | "number" | "boolean"))
        };
        let mut plan = format!("let {} = {}", q.key, q.source);
        if q.predicates.len() > 8 {
            return Err("PROGRAM_BUDGET".into());
        }
        for (filter_index, (k, op, v)) in q.predicates.into_iter().enumerate() {
            if !matches!(op.as_str(), "==" | "!=" | ">" | ">=" | "<" | "<=") {
                let mut fault: Fault = "TYPE_ERROR".into();
                fault.location = Some(json!({"query":query_index+1,"filter":filter_index+1}));
                fault.hint =
                    Some("Use == for equality, not =. Allowed operators: ==, !=, >, >=, <, <=.");
                return Err(fault);
            }
            if !permitted(&k) {
                return Err(field_fault(
                    &q.source,
                    json!({"query":query_index+1,"filter":filter_index+1,"parameter":"field"}),
                ));
            }
            let operand = if let Some(object) = v.as_object() {
                // Only this one exact dependency shape, naming an earlier
                // first binding and one explicitly selected scalar. The
                // Glint compiler and evaluator still check type and scope.
                let reference = object
                    .get("ref")
                    .and_then(Value::as_str)
                    .filter(|_| object.len() == 1)
                    .ok_or("TYPE_ERROR")?;
                let ty = reference
                    .split_once('.')
                    .filter(|(name, field)| ident(name, 32) && ident(field, 32))
                    .and_then(|(name, field)| firsts.get(name)?.get(field));
                if ty.is_none() {
                    let mut fault: Fault = "PROGRAM_REF".into();
                    fault.location = Some(json!({"query":query_index+1,"filter":filter_index+1}));
                    fault.hint = Some(
                        "Reference an explicitly selected scalar of an earlier first query as {\"ref\":\"key.field\"}; no forward, self, row-index or other expression.",
                    );
                    return Err(fault);
                }
                if ty.map(String::as_str) != catalog[&q.source][&k].as_str() {
                    let mut fault: Fault = "TYPE_ERROR".into();
                    fault.location = Some(json!({"query":query_index+1,"filter":filter_index+1}));
                    fault.hint = Some(
                        "Reference and destination filter field must have the same scalar type.",
                    );
                    return Err(fault);
                }
                reference.to_owned()
            } else {
                if !(v.is_boolean() || v.is_number() || v.as_str().is_some_and(|s| s.len() <= 128))
                {
                    return Err("TYPE_ERROR".into());
                }
                // JSON serialization quotes scalar data; never interpolate
                // an arbitrary expression, source alias, operator or raw text.
                v.to_string()
            };
            plan.push_str(&format!(" | where {k} {op} {operand}"));
        }
        let take = q.take.unwrap_or(if q.mode == "first" { 1 } else { 8 });
        if !(1..=16).contains(&take) {
            let mut fault: Fault = "PROGRAM_BUDGET".into();
            fault.location = Some(json!({"query":query_index+1,"parameter":"take"}));
            fault.hint = Some(
                "Use take 1-16 for rows/group preview; first is one row. Internal Glint bindings hold at most 32; returned row lists are limited to 16. Filter for the rows needed.",
            );
            return Err(fault);
        }
        let expression = match q.mode.as_str() {
            "count"
                if q.fields.is_none() && q.by.is_none() && q.take.is_none() && q.sort.is_none() =>
            {
                plan.push_str(" | count");
                format!("{}.count", q.key)
            }
            "rows" | "first" if q.by.is_none() && (q.mode != "first" || take == 1) => {
                let cols = q.fields.ok_or("INVALID_INPUT")?;
                if !(1..=8).contains(&cols.len())
                    || cols.iter().collect::<std::collections::BTreeSet<_>>().len() != cols.len()
                {
                    return Err("TYPE_ERROR".into());
                }
                if let Some(field_index) = cols.iter().position(|k| !permitted(k)) {
                    return Err(field_fault(
                        &q.source,
                        json!({"query":query_index+1,"parameter":"fields","field":field_index+1}),
                    ));
                }
                if let Some((k, dir)) = q.sort {
                    if !permitted(&k) {
                        return Err(field_fault(
                            &q.source,
                            json!({"query":query_index+1,"parameter":"sort"}),
                        ));
                    }
                    if !matches!(dir.as_str(), "asc" | "desc") {
                        let mut fault: Fault = "TYPE_ERROR".into();
                        fault.location = Some(json!({"query":query_index+1,"parameter":"sort"}));
                        fault.hint = Some(
                            "Use [field,\"asc\"] or [field,\"desc\"] with an exact source field.",
                        );
                        return Err(fault);
                    }
                    plan.push_str(&format!(" | sort {k} {dir}"));
                }
                if q.mode == "first" {
                    firsts.insert(
                        q.key.clone(),
                        cols.iter()
                            .map(|k| {
                                (
                                    k.clone(),
                                    catalog[&q.source][k]
                                        .as_str()
                                        .expect("validated scalar field")
                                        .to_owned(),
                                )
                            })
                            .collect(),
                    );
                }
                let cols = cols.join(",");
                if q.mode == "first" {
                    plan.push_str(&format!(" | first {cols}"));
                } else {
                    plan.push_str(&format!(" | select {cols} | take {take}"));
                }
                format!("rows({},{take},{cols})", q.key)
            }
            "group" if q.fields.is_none() && q.sort.is_none() => {
                let by = q.by.filter(|k| ident(k, 32)).ok_or("INVALID_INPUT")?;
                // Discover the exact dimensions from the existing validator.
                // Never treat "status" (an exact number) as "statusClass".
                if !scope.group_dimensions(&q.source).contains(&by.as_str()) {
                    let mut fault: Fault = "TYPE_ERROR".into();
                    fault.location = Some(json!({"query":query_index+1,"parameter":"by"}));
                    fault.hint = Some(match q.source.as_str() {
                        "network.requests" | "worker.requests" => {
                            "Group by statusClass (2xx/4xx/5xx), method or outcome; exact status is not a group dimension. For exact status use where."
                        }
                        "console.events" => "Group Console by level.",
                        "transport.messages" => "Group messages by direction or format.",
                        _ => "This source supports count/rows, not group.",
                    });
                    return Err(fault);
                }
                plan.push_str(&format!(" | group {by}"));
                format!("rows({},{take},bucket,count)", q.key)
            }
            _ => return Err("INVALID_INPUT".into()),
        };
        lines.push(plan);
        returns.push(format!("{}:{expression}", q.key));
    }
    lines.push(format!("return {{{}}}", returns.join(",")));
    let program = lines.join("\n");
    if program.len() > 4096 {
        return Err("PROGRAM_BUDGET".into());
    }
    Ok(program)
}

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
                "Discover granted run slots, reports and Glint sources if the host has not supplied the slot. No runtime state change.",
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
            let short_slots: Vec<_> = self
                .grant
                .runs
                .iter()
                .enumerate()
                .filter(|(_, r)| {
                    r.query_sources
                        .as_ref()
                        .is_some_and(|n| n.iter().any(|s| short_source(s)))
                })
                .map(|(i, _)| format!("r{}", i + 1))
                .collect();
            let short_sources: std::collections::BTreeSet<_> = self
                .grant
                .runs
                .iter()
                .filter_map(|r| r.query_sources.as_ref())
                .flatten()
                .filter(|n| short_source(n))
                .collect();
            if !short_slots.is_empty() {
                // Keep discovery local to the advertised tool. Exact per-slot
                // grants and the existing typed parser still govern each item.
                let scalar_catalog = traceglint::glint_script::ScopedSources::new(
                    short_sources.iter().map(|name| (*name).clone()).collect(),
                )
                .expect("validated metadata sources")
                .scalar_fields();
                let scalar_fields: std::collections::BTreeSet<_> = scalar_catalog
                    .as_object()
                    .into_iter()
                    .flat_map(|s| s.values())
                    .filter_map(Value::as_object)
                    .flat_map(|cols| cols.keys())
                    .collect();
                let mut source_description = String::from("Fields by source: ");
                for (source, cols) in scalar_catalog.as_object().expect("scalar sources") {
                    source_description.push_str(source);
                    source_description.push('=');
                    source_description.push_str(
                        &cols
                            .as_object()
                            .expect("scalar fields")
                            .keys()
                            .map(String::as_str)
                            .collect::<Vec<_>>()
                            .join(","),
                    );
                    source_description.push(';');
                }
                if scalar_catalog.get("transport.channels").is_some() {
                    source_description.push_str(" closedAtMs=observed close or null, not a closed boolean; null does not prove open. handshakeStatus=observed status or null.");
                }
                let props = json!({
                    "key":{"type":"string","description":"Unique identifier."},
                    "source":{"type":"string","enum":short_sources,"description":source_description},
                    "where":{"type":"array","maxItems":8,"description":"AND [field,op,value], e.g. [\"method\",\"==\",{\"ref\":\"latest.method\"}]. Ops ==, !=, >, >=, <, <= (not =). HTTP errors status >= 400; outcome finished even 503.","items":{"type":"array","minItems":3,"maxItems":3,"items":{"anyOf":[{"type":"string"},{"type":"number"},{"type":"boolean"},fields(json!({"ref":{"type":"string","description":"Earlier first result key.field."}}),&["ref"])]}}},
                    "mode":{"type":"string","enum":["count","rows","first","group"],"description":"first: one selected row, usable by later filters."},
                    "fields":{"type":"array","items":{"type":"string","enum":scalar_fields},"minItems":1,"maxItems":8,"description":"Rows/first e.g. [\"path\",\"status\"]; source-specific. path not url; level warning/error."},
                    "take":{"type":"integer","minimum":1,"maximum":16,"description":"Returned preview 1-16 (default 8), not internal 32. First=1."},
                    "by":{"type":"string","enum":["statusClass","method","outcome","level","direction","format"],"description":"HTTP statusClass (2xx/4xx/5xx; not status), method/outcome; Console level; message direction/format."},
                    "sort":{"type":"array","minItems":2,"maxItems":2,"items":{"type":"string"},"description":"Rows/first [field,asc|desc], e.g. [\"seq\",\"desc\"]."}
                });
                tools.push(tool_def("query","Query sealed metadata", "Up to four count/rows/first/group queries in one call; later filters may reference earlier first fields. Use supplied slot. Missing dependencies unknown; partial counts observed. Use run_glint for assertions. No raw content/values/actions.", fields(json!({"slot":{"type":"string","enum":short_slots},"queries":{"type":"array","minItems":1,"maxItems":4,"items":fields(props,&["key","source","mode"])}}),&["slot","queries"]), true,true));
            }
            tools.push(tool_def("glint_schema", "Discover scoped Glint sources", "Exact fields, field meanings and example for a sealed slot when needed. Only listed scalar sources; no capture, values or actions.", fields(json!({"slot":{"type":"string","enum":query_slots}}), &["slot"]),true,true));
            let both = self.grant.runs.iter().any(|r| {
                r.query_sources.as_ref().is_some_and(|n| {
                    n.iter().any(|x| x == "network.requests")
                        && n.iter().any(|x| x == "console.events")
                })
            });
            let grammar = if both {
                "1-4 lets. Each starts from a granted source, ends with count/group/first fields or select fields | take N. Refer to earlier scalars, not a binding as a source. Example: let latest = network.requests | sort seq desc | first method; let n = network.requests | where method == latest.method | count; return {method:latest.method,count:n.count}. Console level == \"warning\". HTTP 2xx: status >= 200 and status < 300; outcome is transport (finished even for HTTP 503); null status unknown. Return rows(binding,8,field1,field2) for bounded rows; never a bare binding."
            } else {
                "1-4 lets, each from a granted source with a bounded terminal. Example: let name = granted.source | where field op value [and field op value] | first fields; return {key:name.field}. Refer to earlier scalars, not a binding as a source. Return rows(binding,8,column1,column2) for bounded rows, never a bare binding."
            };
            tools.push(tool_def("run_glint", "Analyze sealed evidence with Glint", "Compose granted sources in one typed program. Use a supplied slot directly, or discover it if unknown. Partial bindings are observed lower bounds, not proof of absence or a business verdict.", fields(json!({"slot":{"type":"string","enum":query_slots},"source":{"type":"string","minLength":1,"maxLength":4096,"description":grammar}}),&["slot","source"]),true,true));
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
            "traceglint_query" if exact(a, &["slot", "queries"]) => {
                let slot = a
                    .get("slot")
                    .and_then(Value::as_str)
                    .ok_or("INVALID_INPUT")?;
                let i = (0..self.grant.runs.len())
                    .find(|i| slot == format!("r{}", i + 1))
                    .ok_or("PERMISSION_DENIED")?;
                let text =
                    short_program(&self.scope(i)?, a.get("queries").ok_or("INVALID_INPUT")?)?;
                let mut result = self.analyze(i, &text)?;
                // Keep complete per-binding coverage, global partial status
                // and unavailable fields. Only omit constants and the full
                // grant inventory, which do not describe this query's evidence.
                let out = result.as_object_mut().ok_or(INVALID)?;
                for k in ["program", "verdict", "assertions", "scopedSources"] {
                    out.remove(k);
                }
                result["schema"] = json!("traceglint.mcp.query.v1");
                Ok(result)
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
    fn short_queries_use_existing_scalar_program_and_honor_grants() {
        let scope = traceglint::glint_script::ScopedSources::new(vec![
            "network.requests".into(),
            "console.events".into(),
        ])
        .unwrap();
        let q = json!([
            {"key":"ok","source":"network.requests","mode":"count","where":[["status",">=",200],["status","<",300]]},
            {"key":"failed","source":"network.requests","mode":"rows","where":[["status",">=",400]],"fields":["path","status"],"sort":["seq","desc"],"take":2},
            {"key":"levels","source":"console.events","mode":"group","by":"level"}
        ]);
        let text = short_program(&scope, &q).unwrap();
        let native = traceglint::glint_script::compile(&text)
            .unwrap()
            .describe(true);
        let direct = traceglint::glint_script::compile("let ok = network.requests | where status >= 200 and status < 300 | count\nlet failed = network.requests | where status >= 400 | sort seq desc | select path,status | take 2\nlet levels = console.events | group level\nreturn {ok:ok.count,failed:rows(failed,2,path,status),levels:rows(levels,8,bucket,count)}").unwrap().describe(true);
        assert_eq!(native["ir"], direct["ir"]);
        for (patch, code) in [
            (json!({"source":"transport.channels"}), "PERMISSION_DENIED"),
            (json!({"key":"from"}), "INVALID_INPUT"),
            (json!({"key":"failed"}), "INVALID_INPUT"),
            (
                json!({"where":[["path","==",{"from":"other","field":"path"}]]}),
                "TYPE_ERROR",
            ),
            (json!({"where":[["code","==",123]]}), "TYPE_ERROR"),
            (json!({"extra":"raw"}), "INVALID_INPUT"),
            (
                json!({"mode":"rows","fields":["initiator"],"take":2}),
                "TYPE_ERROR",
            ),
            (
                json!({"mode":"rows","fields":["path"],"take":17}),
                "PROGRAM_BUDGET",
            ),
        ] {
            let mut bad = q.clone();
            for (k, v) in patch.as_object().unwrap() {
                bad[0][k] = v.clone();
            }
            assert_eq!(short_program(&scope, &bad).unwrap_err().code, code);
        }
        for (parameter, input) in [
            ("fields", json!({"fields":"path,status"})),
            ("sort", json!({"sort":{"field":"seq","direction":"desc"}})),
            ("sort", json!({"sort":["seq"]})),
        ] {
            let mut bad = q.clone();
            for (k, v) in input.as_object().unwrap() {
                bad[1][k] = v.clone();
            }
            let f = short_program(&scope, &bad).unwrap_err();
            assert_eq!(f.code, "INVALID_INPUT");
            assert_eq!(f.location, Some(json!({"query":2,"parameter":parameter})));
            assert!(f.hint.is_some());
        }
        let mut bad_direction = q.clone();
        bad_direction[1]["sort"] = json!(["seq", "descending"]);
        let f = short_program(&scope, &bad_direction).unwrap_err();
        assert_eq!(f.code, "TYPE_ERROR");
        assert_eq!(f.location, Some(json!({"query":2,"parameter":"sort"})));
        let injected = json!([{"key":"test","source":"network.requests","mode":"count","where":[["path","==","/a\"; let q = console.events | count"]]}]);
        let text = short_program(&scope, &injected).unwrap();
        assert!(traceglint::glint_script::compile(&text).is_ok());
        let eq = short_program(&scope,&json!([{"key":"warning","source":"console.events","mode":"count","where":[["level","=","warning"]]}])).unwrap_err();
        assert_eq!(eq.code, "TYPE_ERROR");
        assert_eq!(eq.location, Some(json!({"query":1,"filter":1})));
        assert!(eq.hint.unwrap().contains("Use == for equality, not =."));
        let g = short_program(
            &scope,
            &json!([{"key":"statuses","source":"network.requests","mode":"group","by":"status"}]),
        )
        .unwrap_err();
        assert_eq!(g.code, "TYPE_ERROR");
        assert_eq!(g.location, Some(json!({"query":1,"parameter":"by"})));
        assert!(
            g.hint
                .unwrap()
                .contains("exact status is not a group dimension")
        );
        let f = short_program(
            &scope,
            &json!([{"key":"n","source":"network.requests","mode":"rows","fields":["path","url"]}]),
        )
        .unwrap_err();
        assert_eq!(f.code, "TYPE_ERROR");
        assert_eq!(
            f.location,
            Some(json!({"query":1,"parameter":"fields","field":2}))
        );
        assert!(f.hint.unwrap().contains("sanitized pathname, not url"));
        let cap=short_program(&scope,&json!([{"key":"preview","source":"network.requests","mode":"rows","fields":["path"],"take":32}])).unwrap_err();
        assert_eq!(cap.code, "PROGRAM_BUDGET");
        assert_eq!(cap.location, Some(json!({"query":1,"parameter":"take"})));
        assert!(
            cap.hint
                .unwrap()
                .contains("returned row lists are limited to 16")
        );
        assert_eq!(scope.catalog()["limits"]["rowsPerBinding"], 32);
        assert_eq!(scope.catalog()["limits"]["returnedRowsPerList"], 16);
        let advanced =
            traceglint::glint_script::ScopedSources::new(vec!["diagnostics.errors".into()])
                .unwrap();
        assert_eq!(short_program(&advanced,&json!([{"key":"secret","source":"diagnostics.errors","mode":"rows","fields":["textValue"]}])).unwrap_err().code,"PERMISSION_DENIED");
    }
    #[test]
    fn dependent_short_query_is_existing_first_and_scalar_reference_ir() {
        let scope = traceglint::glint_script::ScopedSources::new(vec![
            "network.requests".into(),
            "console.events".into(),
        ])
        .unwrap();
        let queries = json!([
            {"key":"latest","source":"network.requests","mode":"first","fields":["method","status"],"sort":["seq","desc"]},
            {"key":"same","source":"network.requests","mode":"count","where":[["method","==",{"ref":"latest.method"}],["status",">=",400]]},
            {"key":"warnings","source":"console.events","mode":"count","where":[["level","==","warning"]]}
        ]);
        let got = traceglint::glint_script::compile(&short_program(&scope, &queries).unwrap())
            .unwrap()
            .describe(true);
        let expected=traceglint::glint_script::compile("let latest = network.requests | sort seq desc | first method,status\nlet same = network.requests | where method == latest.method and status >= 400 | count\nlet warnings = console.events | where level == \"warning\" | count\nreturn {latest:rows(latest,1,method,status),same:same.count,warnings:warnings.count}").unwrap().describe(true);
        assert_eq!(got["ir"], expected["ir"]);
        for (reference, code) in [
            (json!({"ref":"same.method"}), "PROGRAM_REF"),
            (json!({"ref":"warnings.count"}), "PROGRAM_REF"),
            (json!({"ref":"latest.path"}), "PROGRAM_REF"),
            (json!({"ref":"latest[0].method"}), "PROGRAM_REF"),
            (json!({"ref":"latest.method | count"}), "PROGRAM_REF"),
            (json!({"ref":"latest.method","extra":1}), "TYPE_ERROR"),
            (json!({"ref":"latest.status"}), "TYPE_ERROR"),
        ] {
            let mut bad = queries.clone();
            bad[1]["where"][0][2] = reference;
            assert_eq!(short_program(&scope, &bad).unwrap_err().code, code);
        }
        let mut not_first = queries.clone();
        not_first[0]["mode"] = json!("rows");
        assert_eq!(
            short_program(&scope, &not_first).unwrap_err().code,
            "PROGRAM_REF"
        );
        let mut too_many = queries.clone();
        too_many[0]["take"] = json!(2);
        assert_eq!(
            short_program(&scope, &too_many).unwrap_err().code,
            "INVALID_INPUT"
        );
    }
    #[test]
    fn short_query_schema_advertises_only_granted_scalar_union_and_stays_bounded() {
        let reader = |sources: Vec<String>| Reader {
            grant: Manifest {
                schema: "traceglint.mcp.sealed-reports.v1".into(),
                executable: String::new(),
                sha256: String::new(),
                runs: vec![Slot {
                    id: 1,
                    reports: Vec::new(),
                    query_sources: Some(sources),
                }],
            },
            token: String::new(),
        };
        let common = reader(vec![
            "network.requests".into(),
            "console.events".into(),
            "diagnostics.errors".into(),
        ])
        .tools();
        let short = common
            .iter()
            .find(|t| t["name"] == "traceglint_query")
            .unwrap();
        let props = &short["inputSchema"]["properties"]["queries"]["items"]["properties"];
        assert_eq!(
            props["source"]["enum"],
            json!(["console.events", "network.requests"])
        );
        let cols = props["fields"]["items"]["enum"].as_array().unwrap();
        assert!(cols.contains(&json!("path")) && cols.contains(&json!("level")));
        let desc = props["source"]["description"].as_str().unwrap();
        assert!(desc.contains("network.requests=") && desc.contains("console.events="));
        assert!(!desc.contains("diagnostics.errors") && !desc.contains("closedAtMs"));
        for forbidden in [
            "url",
            "code",
            "textValue",
            "consoleProjection",
            "responseProjection",
            "handshakeStatus",
        ] {
            assert!(!cols.contains(&json!(forbidden)));
        }
        let broad = reader(
            [
                "network.requests",
                "console.events",
                "transport.messages",
                "transport.channels",
                "targets.events",
                "worker.requests",
                "source.stack_frames",
            ]
            .iter()
            .map(|s| (*s).into())
            .collect(),
        )
        .tools();
        let wide = broad
            .iter()
            .find(|t| t["name"] == "traceglint_query")
            .unwrap();
        let wide_desc = wide["inputSchema"]["properties"]["queries"]["items"]["properties"]["source"]["description"].as_str().unwrap();
        assert!(
            wide_desc.contains("transport.channels=")
                && wide_desc.contains("closedAtMs")
                && wide_desc.contains("not a closed boolean")
        );
        assert!(
            !wide_desc.contains("responseProjection") && !wide_desc.contains("diagnostics.errors=")
        );
        eprintln!(
            "short common schema {} bytes, widest short schema {} bytes, broad list {} bytes, map {} bytes",
            short.to_string().len(),
            wide.to_string().len(),
            json!(&broad).to_string().len(),
            wide_desc.len(),
        );
        assert!(wide.to_string().len() < 4096);
        assert!(json!(&broad).to_string().len() < 8192);
    }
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
