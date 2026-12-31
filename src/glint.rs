use crate::{Error, INPUT, Result};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::cmp::Ordering;

const SYNTAX: Error = Error(
    "SYNTAX",
    "Use source | where field op literal | sort field desc | select a,b | take 5. See capabilities.",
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
    "initiator",
    "code",
    "codeState",
    "origin",
    "preflightFor",
    "preflightOrder",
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
];

pub fn capabilities() -> Value {
    json!({"status":"ok","sources":{"network.requests":NETWORK,"console.events":CONSOLE,"transport.messages":crate::streams::FIELDS,"targets.events":crate::generations::FIELDS},
    "inspection":{"accessibility":"role, selected states, accessible-name presence and current box for one node; optional one open shadow host; no text or values","hit-test":"center point on the bound main document, same-origin candidate CSS only","storage-snapshot":"named local/session/visible-cookie/indexed-db/cache/service-worker entry; no raw values","storage-diff":"same key, projection, origin and target; eight fixed snapshots"},
    "controls":{"sandbox-open":"new, expiring, empty Chromium context; never take over bound pages","sandbox":"offline, throttle latencyMs kbps, cache-off, viewport, clear, close or numeric probe-style only on own lease"},
    "debugger":{"source-map":"pinned ordinary v3 map on owned lease, exact position only","debug-arm":"owned one-shot typed local; debug-status and debug-cancel","correlate":"opt-in page ledger; delivery, application and visible paint are distinct"},
    "offlineArtifacts":{"trace-record":"new local raw file in separately launched browser","trace-index":"Chrome Trace Event object with traceEvents","trace-window":"one OS process/thread and bounded microsecond window, nested/CPU/frame data when present","heap-record":"new local raw V8 snapshot only in fresh owned context","heap-inspect":"named constructor counts and rooted strong projected retained graph","heap-compare":"ordered snapshot series; never infers a leak solely from growth"},
    "additional":{"record-snapshot":"one named numeric IDB record or small cached JSON projection","transport.messages":"explicit --stream route and optional --json-id field","targets.events":"--targets defaults to main/frame/direct workers; --nested opts into second-level same-origin dedicated worker lifetimes, no payloads; foreign frames and pre-arm past are excluded"},
    "operators":["where","sort","select","take","count","expect"],"comparisons":["==","!=",">",">=","<","<="],
    "scope":"Isolated loopback page, main frame. Bind by targetId. Start before actions.",
    "omitted":["headers","bodies","URL queries","console arguments","object handles"],
    "optIn":"start 60 --read-code /path reads one small JSON response at stop. Only integer code retained.",
    "limits":{"rowsPerSource":4096,"pageRows":20,"bytes":8192,"runs":4,"views":8,"maxRunChargedBytes":crate::capture::MAX_RUN_BYTES,"maxViewPoolChargedBytes":crate::capture::MAX_VIEW_BYTES},
    "example":"network.requests | where status >= 400 | sort durationMs desc | take 5"})
}

#[derive(Serialize, Deserialize, Debug)]
#[serde(deny_unknown_fields)]
pub struct Plan {
    pub source: String,
    pub steps: Vec<Step>,
}

#[derive(Serialize, Deserialize, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Step {
    Where(String, String, Value),
    Sort(String, String),
    Select(Vec<String>),
    Take(usize),
    Count,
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
pub fn parse(input: &str) -> Result<Plan> {
    let parts = split(input)?;
    let mut steps = vec![];
    for part in &parts[1..] {
        let words: Vec<_> = part.split_whitespace().collect();
        steps.push(match &words[..] {
            ["take", n] => Step::Take(n.parse().map_err(|_| SYNTAX)?),
            ["count"] => Step::Count,
            ["select", ..] => {
                Step::Select(part[6..].split(',').map(|s| s.trim().to_owned()).collect())
            }
            ["sort", key, dir] => Step::Sort(key.to_string(), dir.to_string()),
            [kind @ ("where" | "expect"), key, op, _, ..] => {
                let literal = part[kind.len()..].trim_start()[key.len()..].trim_start()[op.len()..]
                    .trim_start();
                let value = serde_json::from_str(literal).map_err(|_| TYPE)?;
                if *kind == "where" {
                    Step::Where(key.to_string(), op.to_string(), value)
                } else {
                    Step::Expect(key.to_string(), op.to_string(), value)
                }
            }
            _ => return Err(SYNTAX),
        })
    }
    let plan = Plan {
        source: parts[0].to_owned(),
        steps,
    };
    plan.check()?;
    Ok(plan)
}

fn numeric(key: &str) -> bool {
    matches!(
        key,
        "seq"
            | "epoch"
            | "atMs"
            | "hop"
            | "status"
            | "wireStatus"
            | "durationMs"
            | "bytes"
            | "timestamp"
            | "code"
            | "instance"
            | "generation"
            | "channel"
            | "repeatGroup"
    )
}
fn compare(a: &Value, b: &Value) -> Option<Ordering> {
    if let Some(n) = a.as_f64() {
        n.partial_cmp(&b.as_f64()?)
    } else {
        Some(a.as_str()?.cmp(b.as_str()?))
    }
}
fn test(a: &Value, op: &str, b: &Value) -> Option<bool> {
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

pub struct Output {
    pub rows: Vec<Value>,
    pub matched: usize,
    pub unknown: usize,
    pub verdict: Option<&'static str>,
}

impl Plan {
    pub fn check(&self) -> Result<()> {
        let mut fields = match self.source.as_str() {
            "network.requests" => NETWORK.to_vec(),
            "console.events" => CONSOLE.to_vec(),
            "transport.messages" => crate::streams::FIELDS.to_vec(),
            "targets.events" => crate::generations::FIELDS.to_vec(),
            _ => {
                return Err(Error(
                    "UNKNOWN_SOURCE",
                    "Use network.requests or console.events.",
                ));
            }
        };
        if self.steps.len() > 16 {
            return Err(INPUT);
        }
        for (i, step) in self.steps.iter().enumerate() {
            let last = i + 1 == self.steps.len();
            let scalar = |k: &String| {
                fields.contains(&k.as_str())
                    && !matches!(k.as_str(), "initiator" | "source" | "stack")
            };
            match step {
                Step::Select(keys)
                    if !keys.is_empty()
                        && keys.len() <= fields.len()
                        && keys.iter().all(|k| fields.contains(&k.as_str())) =>
                {
                    fields = keys.iter().map(String::as_str).collect()
                }
                Step::Sort(k, d) if scalar(k) && matches!(d.as_str(), "asc" | "desc") => {}
                Step::Take(_) | Step::Count if last => {}
                Step::Where(k, op, v) | Step::Expect(k, op, v)
                    if scalar(k)
                        && (last || matches!(step, Step::Where(..)))
                        && matches!(op.as_str(), "==" | "!=" | ">" | ">=" | "<" | "<=")
                        && (if numeric(k) {
                            v.is_number()
                        } else {
                            v.is_string() && matches!(op.as_str(), "==" | "!=")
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
                None => r.clone(),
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
