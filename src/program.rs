//! Frozen evidence composition. Local bindings are values, never code and never access tokens.
//! No application action, new capture, file read, remote call, incident report or view installation.
use crate::{
    Error, INPUT, Result,
    glint::{Plan, Step, field_kind},
};
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::BTreeMap;
const REF: Error = Error(
    "PROGRAM_REF",
    "Only reference an earlier binding and an explicitly selected scalar column.",
);
const BUDGET: Error = Error(
    "PROGRAM_BUDGET",
    "Use at most four small lets and a smaller return shape.",
);
fn ident(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 32
        && s.as_bytes()[0].is_ascii_alphabetic()
        && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
        && !matches!(s, "constructor" | "prototype" | "__proto__")
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Program {
    #[serde(rename = "let")]
    bindings: Vec<Decl>,
    #[serde(rename = "return")]
    ret: Value,
    #[serde(default, rename = "assert")]
    checks: Vec<Check>,
    #[serde(default, rename = "allowProjectedValues")]
    allow_values: bool,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Check {
    name: String,
    left: Ref,
    op: String,
    right: Value,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Decl {
    name: String,
    query: Option<Plan>,
    view: Option<String>,
    #[serde(rename = "viewPath")]
    view_path: Option<String>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Ref {
    from: String,
    row: usize,
    field: String,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct List {
    from: String,
    columns: Vec<String>,
    take: usize,
}
struct Bound {
    cols: BTreeMap<String, &'static str>,
    rows: Vec<Value>,
    known: bool,
    skipped: bool,
}
type Env = BTreeMap<String, Bound>;
pub fn coverage(r: &crate::capture::Run) -> Vec<Value> {
    let run = r.summary();
    let c = &run["coverage"];
    ["network.requests","console.events","transport.messages","transport.channels","targets.events",crate::projected_rows::SOURCE].into_iter().map(|source|{
let (enabled,obs,drop,gaps)=match source{"network.requests"=>(c["sourceEnabled"]["network"]!=false,&c["requests"],&c["sourceDrops"]["network"],&Value::Null),"console.events"=>(c["sourceEnabled"]["console"]!=false,&c["console"],&c["sourceDrops"]["console"],&Value::Null),"transport.messages"=>(c["transport"].is_object(),&c["transport"]["rows"],&c["sourceDrops"]["transport"],&c["transport"]["gaps"]),"transport.channels"=>(c["transport"].is_object(),&c["transport"]["webSocketChannels"],&c["transport"]["channelDrops"],&c["transport"]["channelGaps"]),crate::projected_rows::SOURCE=>(c["responseValueRequested"]==true||c["consoleValueRequested"]==true||c["transport"]["valueProjection"]==true,&Value::Null,&Value::Null,&Value::Null),_=>(c["generations"].is_object(),&c["generations"]["rows"],&Value::Null,&c["generations"]["gaps"])};
json!({"sourceName":source,"enabled":enabled,"observedRows":if enabled{obs}else{&Value::Null},"sourceDrops":if enabled{drop}else{&Value::Null},"sourceGaps":if enabled{gaps}else{&Value::Null},"sourceExclusions":if matches!(source,"transport.messages"|"transport.channels")&&enabled {&c["transport"]["urlScopeExcludedChannels"]}else{&Value::Null},"sourceComplete":if matches!(source,"network.requests"|"console.events"|"transport.messages"|"transport.channels"){Some(enabled&&r.evidence_basis(source)!="incomplete")}else{None},"completenessBasis":if !enabled{Some("not-captured")}else if matches!(source,"network.requests"|"console.events"|"transport.messages"|"transport.channels"){Some(r.evidence_basis(source))}else{None},"runGaps":c["gaps"],"epoch":run["epoch"],"runState":run["state"]})}).collect()
}
pub type Columns = BTreeMap<String, &'static str>;
pub struct Imported {
    pub source: String,
    pub cols: Columns,
    pub rows: Vec<Value>,
    pub known: bool,
    pub requires_values: bool,
}
pub fn shape(plan: &Plan) -> Result<Columns> {
    let cols = match plan.steps.last() {
        Some(Step::Count) => vec![("count", "number")],
        Some(Step::Group(_)) => vec![("bucket", "string"), ("count", "number")],
        Some(Step::Summarize(_)) => vec![
            ("field", "string"),
            ("observed", "number"),
            ("missing", "number"),
            ("min", "number"),
            ("max", "number"),
            ("mean", "number"),
        ],
        Some(Step::Take(n)) if (1..=32).contains(n) => {
            let keys = plan
                .steps
                .iter()
                .rev()
                .find_map(|s| {
                    if let Step::Select(k) = s {
                        Some(k)
                    } else {
                        None
                    }
                })
                .ok_or(REF)?;
            if keys.len() > 8 {
                return Err(BUDGET);
            }
            keys.iter().map(|k| (k.as_str(), field_kind(k))).collect()
        }
        _ => return Err(BUDGET),
    };
    if cols.iter().any(|(_, k)| *k == "projection") {
        return Err(REF);
    }
    Ok(cols.into_iter().map(|(s, t)| (s.to_owned(), t)).collect())
}
fn read<'a>(env: &'a Env, r: &Ref) -> Result<(Option<&'a Value>, &'static str)> {
    let b = env.get(&r.from).ok_or(REF)?;
    let ty = *b.cols.get(&r.field).ok_or(REF)?;
    if r.row >= 32 {
        return Err(BUDGET);
    }
    let v = b
        .rows
        .get(r.row)
        .and_then(|row| row.get(&r.field))
        .filter(|x| !x.is_null());
    Ok((v, ty))
}
fn sample(ty: &str) -> Value {
    match ty {
        "number" => json!(0),
        "boolean" => json!(false),
        _ => json!(""),
    }
}
fn resolve(
    v: &Value,
    env: &Env,
    depth: usize,
    remaining: &mut u32,
    missing: &mut usize,
) -> Result<Value> {
    if depth > 5 || *remaining == 0 {
        return Err(BUDGET);
    }
    *remaining -= 1;
    if let Some(map) = v.as_object() {
        if map.contains_key("from") {
            if map.contains_key("columns") {
                let r: List = serde_json::from_value(v.clone()).map_err(|_| REF)?;
                if !(1..=16).contains(&r.take) || !(1..=8).contains(&r.columns.len()) {
                    return Err(BUDGET);
                }
                let b = env.get(&r.from).ok_or(REF)?;
                if r.columns.iter().any(|k| !b.cols.contains_key(k)) {
                    return Err(REF);
                }
                if b.skipped {
                    *missing += 1;
                    return Ok(Value::Null);
                }
                // Return explicit completeness metadata for list truncation; short lists are not proof of absence.
                let rows = b
                    .rows
                    .iter()
                    .take(r.take)
                    .map(|r0| {
                        let mut x = json!({});
                        for k in &r.columns {
                            x[k] = r0.get(k).cloned().unwrap_or(Value::Null);
                            if x[k].is_null() {
                                *missing += 1;
                            }
                        }
                        x
                    })
                    .collect::<Vec<_>>();
                return Ok(
                    json!({"rows":rows,"bindingRows":b.rows.len(),"truncated":b.rows.len()>r.take,"sourceComplete":b.known}),
                );
            }
            let r: Ref = serde_json::from_value(v.clone()).map_err(|_| REF)?;
            let (val, _) = read(env, &r)?;
            if let Some(x) = val {
                return Ok(x.clone());
            }
            *missing += 1;
            return Ok(Value::Null);
        }
        if map.is_empty() || map.len() > 8 {
            return Err(BUDGET);
        }
        let mut out = json!({});
        for (k, x) in map {
            if !ident(k) {
                return Err(INPUT);
            }
            out[k] = resolve(x, env, depth + 1, remaining, missing)?
        }
        return Ok(out);
    }
    if let Some(a) = v.as_array() {
        if a.is_empty() || a.len() > 8 {
            return Err(BUDGET);
        }
        return Ok(Value::Array(
            a.iter()
                .map(|x| resolve(x, env, depth + 1, remaining, missing))
                .collect::<Result<Vec<_>>>()?,
        ));
    }
    Err(REF)
}
pub fn execute(
    run: u64,
    text: &str,
    limit: usize,
    mut eval: impl FnMut(Plan) -> Result<(Vec<Value>, bool, String)>,
    mut import: impl FnMut(&str) -> Result<Imported>,
) -> Result<Value> {
    if text.len() > 8192 {
        return Err(BUDGET);
    }
    let p: Program = serde_json::from_str(text).map_err(|_| INPUT)?;
    if !(1..=4).contains(&p.bindings.len()) {
        return Err(BUDGET);
    }
    let mut env = Env::new();
    let mut stages = Vec::new();
    let mut bytes = 0;
    let mut partial = false;
    for d in p.bindings {
        if !ident(&d.name) || env.contains_key(&d.name) {
            return Err(REF);
        }
        if let Some(key) = d.view {
            if d.query.is_some() || key.len() > 96 {
                return Err(REF);
            }
            let mut b = import(&key)?;
            if b.requires_values && !p.allow_values {
                return Err(crate::projected_rows::NO_GRANT);
            }
            if b.source == crate::storage::JSON_BOUNDARY_SOURCE {
                let path=d.view_path.as_deref().filter(|s|crate::storage::valid_leaf_path(s)).ok_or(Error("PROGRAM_REF","Select one exact already-projected JSON leaf with viewPath (Glint: view REF path \"$.field\")."))?;
                b.rows.retain(|r| r["valuePath"].as_str() == Some(path));
                if b.rows.len() > 1 {
                    return Err(REF);
                }
                b.known &= b.rows.len() == 1;
            } else if d.view_path.is_some() {
                return Err(REF);
            }
            bytes += b
                .rows
                .iter()
                .map(|r| r.to_string().len() + 64)
                .sum::<usize>();
            if b.rows.len() > 32 || bytes > limit.min(32768) {
                return Err(BUDGET);
            }
            partial |= !b.known;
            stages.push(json!({"name":d.name,"source":b.source,"rows":b.rows.len(),"state":if b.known{"observed"}else{"partial"},"origin":if b.source==crate::boundary::SOURCE||b.source==crate::storage::BOUNDARY_SOURCE||b.source==crate::storage::JSON_BOUNDARY_SOURCE{"boundary-snapshot"}else{"frozen-view"}}));
            env.insert(
                d.name,
                Bound {
                    cols: b.cols,
                    rows: b.rows,
                    known: b.known,
                    skipped: false,
                },
            );
            continue;
        }
        if d.view_path.is_some() {
            return Err(REF);
        }
        let mut q = d.query.ok_or(REF)?;
        if q.source == crate::projected_rows::SOURCE && !p.allow_values {
            return Err(crate::projected_rows::NO_GRANT);
        }
        let mut skipped = false;
        let mut upstream_partial = false;
        for step in &mut q.steps {
            if let Step::Where(field, _, v) | Step::Expect(field, _, v) = step
                && v.is_object()
            {
                let r: Ref = serde_json::from_value(v.clone()).map_err(|_| REF)?;
                let (val, ty) = read(&env, &r)?;
                upstream_partial |= !env.get(&r.from).ok_or(REF)?.known;
                if field_kind(field) != ty {
                    return Err(REF);
                }
                if let Some(x) = val {
                    *v = x.clone()
                } else {
                    skipped = true;
                    *v = sample(ty)
                }
            }
        }
        q.check()?;
        let cols = shape(&q)?;
        let source = q.source.clone();
        let (rows, known, unobserved, basis) = if skipped {
            (vec![], false, false, "dependency-unknown".to_owned())
        } else {
            match eval(q) {
                Ok((rows, known, basis)) => (rows, known, false, basis),
                Err(e)
                    if e.0 == crate::MISSING.0
                        && (matches!(
                            source.as_str(),
                            "network.requests"
                                | "console.events"
                                | "transport.channels"
                                | "transport.messages"
                                | "targets.events"
                        ) || crate::evidence_source::advanced(&source)) =>
                {
                    (vec![], false, true, "not-captured".to_owned())
                }
                Err(e) => return Err(e),
            }
        };
        let known = known && !upstream_partial;
        bytes += rows.iter().map(|r| r.to_string().len() + 64).sum::<usize>();
        if bytes > limit.min(32768) {
            return Err(BUDGET);
        }
        partial |= !known || skipped;
        stages.push(json!({"name":d.name,"source":source,"completenessBasis":basis,"rows":if skipped||unobserved{None}else{Some(rows.len())},"state":if skipped{"dependency-unknown"}else if unobserved{"not-captured"}else if known{"observed"}else{"partial"}}));
        env.insert(
            d.name,
            Bound {
                cols,
                rows,
                known,
                skipped,
            },
        );
    }
    if p.checks.len() > 4 {
        return Err(BUDGET);
    }
    let mut checks = Vec::new();
    let mut verdict = None;
    let mut check_names = std::collections::BTreeSet::new();
    for c in p.checks {
        if !ident(&c.name)
            || !check_names.insert(c.name.clone())
            || !matches!(c.op.as_str(), "==" | "!=" | "<" | "<=" | ">" | ">=")
        {
            return Err(INPUT);
        }
        let (left, lt) = read(&env, &c.left)?;
        let mut known = env.get(&c.left.from).ok_or(REF)?.known;
        let (right, rt) = if c.right.get("from").is_some() {
            let rr: Ref = serde_json::from_value(c.right).map_err(|_| REF)?;
            let (v, t) = read(&env, &rr)?;
            known &= env.get(&rr.from).ok_or(REF)?.known;
            (v.cloned(), t)
        } else {
            let m = c.right.as_object().filter(|m| m.len() == 1).ok_or(INPUT)?;
            let v = m.get("literal").ok_or(INPUT)?;
            let t = if v.is_number() {
                "number"
            } else if v.is_boolean() {
                "boolean"
            } else if v.as_str().is_some_and(|s| s.len() <= 128) {
                "string"
            } else {
                return Err(INPUT);
            };
            (Some(v.clone()), t)
        };
        if lt != rt || lt == "boolean" && !matches!(c.op.as_str(), "==" | "!=") {
            return Err(REF);
        }
        let observed = if known {
            left.zip(right.as_ref())
                .and_then(|(a, b)| crate::glint::test(a, &c.op, b))
        } else {
            None
        };
        let result = match observed {
            Some(true) => "pass",
            Some(false) => "fail",
            None => "unknown",
        };
        if result == "unknown" {
            partial = true
        }
        if verdict.is_none() || result == "fail" || result == "unknown" && verdict != Some("fail") {
            verdict = Some(result)
        }
        checks.push(json!({"name":c.name,"verdict":result}));
    }
    let mut missing = 0;
    let result = resolve(&p.ret, &env, 0, &mut 64, &mut missing)?;
    let report = json!({"schema":"traceglint.frozen-program.v1","status":if partial||missing>0{"partial"}else{"ok"},"run":run,"bindings":stages,"unavailableReturnedFields":missing,"assertions":checks,"verdict":verdict,"result":result});
    if report.to_string().len() >= 7800 {
        return Err(BUDGET);
    }
    Ok(report)
}
