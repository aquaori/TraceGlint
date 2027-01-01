//! Append-only, bounded subscription to retained metadata. No new browser subscription or action.
//! A finite positive witness is different from a complete negative claim.
use crate::{
    Error, INPUT, MISSING, Result, STALE,
    capture::Run,
    glint::{Plan, Step, test},
};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    collections::VecDeque,
    time::{Duration, Instant},
};
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Spec {
    source: String,
    #[serde(rename = "where", default)]
    filters: Vec<(String, String, Value)>,
    min: usize,
    #[serde(default)]
    select: Vec<String>,
    #[serde(default)]
    retain: usize,
}
fn parse_spec(ttl: u64, text: &str) -> Result<Spec> {
    if !(100..=15000).contains(&ttl) || text.len() > 2048 {
        return Err(INPUT);
    }
    let spec: Spec = serde_json::from_str(text).map_err(|_| INPUT)?;
    if !matches!(
        spec.source.as_str(),
        "network.requests" | "console.events" | "targets.events" | "transport.messages"
    ) || !(1..=64).contains(&spec.min)
        || spec.filters.len() > 4
    {
        return Err(INPUT);
    }
    let mut steps = Vec::new();
    for (k, op, v) in &spec.filters {
        if v.as_str().is_some_and(|x| x.len() > 128) {
            return Err(INPUT);
        }
        steps.push(Step::Where(k.clone(), op.clone(), v.clone()));
    }
    if spec.retain > 4
        || spec.select.len() > 4
        || (spec.retain == 0) != spec.select.is_empty()
        || spec
            .select
            .iter()
            .any(|k| crate::glint::field_kind(k) == "projection")
    {
        return Err(INPUT);
    }
    if !spec.select.is_empty() {
        steps.push(Step::Select(spec.select.clone()))
    }
    Plan {
        source: spec.source.clone(),
        steps,
    }
    .check()?;
    Ok(spec)
}
pub(crate) fn check_spec(ttl: u64, text: &str) -> Result<()> {
    parse_spec(ttl, text).map(|_| ())
}
fn data<'a>(r: &'a Run, source: &str) -> Result<&'a [Value]> {
    match source {
        "network.requests" if r.sources.network() => Ok(&r.requests),
        "console.events" if r.sources.console() => Ok(&r.logs),
        "network.requests" | "console.events" => Err(MISSING),
        "targets.events" => Ok(&r.generations.as_ref().ok_or(MISSING)?.rows),
        "transport.messages" => Ok(&r.topic.as_ref().ok_or(MISSING)?.rows),
        _ => Err(INPUT),
    }
}
struct Watch {
    id: String,
    run: u64,
    spec: Spec,
    cursor: usize,
    base: usize,
    lower: u64,
    upper: u64,
    until: Instant,
    pending: Vec<usize>,
    overflows: usize,
    state: &'static str,
    found: usize,
    unknown: usize,
    first: Option<usize>,
    last: Option<usize>,
    incomplete: bool,
    witnesses: Vec<Value>,
    missing_fields: usize,
}
impl Watch {
    fn status(&self) -> Value {
        json!({"schema":"traceglint.metadata-watch.v1","watch":self.id,"run":self.run,"source":self.spec.source,"state":self.state,"status":if self.state=="lost-run"||self.state=="deadline"||self.state=="sealed-before-match"||self.incomplete||self.unknown>0||self.overflows>0||self.missing_fields>0{"partial"}else{"ok"},"afterRetainedRows":self.base,"fromRunMs":self.lower,"beforeRunMs":self.upper,"min":self.spec.min,"matched":self.found,"firstSeq":self.first,"lastSeq":self.last,"unknownRows":self.unknown,"pendingRows":self.pending.len(),"deferredOverflow":self.overflows,"witnesses":self.witnesses,"missingSelectedFields":self.missing_fields,"proof":if self.state=="matched"{"positive retained witnesses"}else{"no claim of application-level absence"}})
    }
    fn refresh(&mut self, r: Option<&Run>) {
        if self.state != "armed" {
            return;
        }
        let Some(r) = r else {
            self.state = "lost-run";
            return;
        };
        let Ok(rows) = data(r, &self.spec.source) else {
            self.state = "lost-run";
            return;
        };
        if rows.len() < self.cursor {
            self.state = "lost-run";
            return;
        }
        if Instant::now() >= self.until {
            self.state = "deadline";
            self.incomplete = r.partial();
            return;
        }
        let mut pending = std::mem::take(&mut self.pending);
        let start = self.cursor;
        self.cursor = rows.len();
        for i in pending.drain(..).chain(start..rows.len()) {
            let row = &rows[i];
            let Some(ms) = row["atMs"].as_u64() else {
                self.unknown += 1;
                continue;
            };
            if ms < self.lower || ms >= self.upper {
                continue;
            }
            let pending_network = self.spec.source == "network.requests"
                && row["outcome"] == "pending"
                && r.end.is_none();
            let mut unknown = false;
            let mut mismatch = false;
            for (key, op, value) in &self.spec.filters {
                match test(&row[key], op, value) {
                    Some(false) => {
                        mismatch = true;
                        break;
                    }
                    Some(true) => {}
                    None => unknown = true,
                }
            }
            // HTTP status is witnessed at headers; byte count/outcome/duration require terminal evidence.
            // Revisit nonmatching or underspecified pending rows, but never issue a browser action.
            let header_only = self.spec.filters.iter().all(|(k, _, _)| {
                matches!(
                    k.as_str(),
                    "status"
                        | "method"
                        | "id"
                        | "path"
                        | "seq"
                        | "hop"
                        | "epoch"
                        | "origin"
                        | "atMs"
                )
            });
            if pending_network && (unknown || mismatch || !header_only) {
                if self.pending.len() < 64 {
                    self.pending.push(i);
                } else {
                    self.overflows += 1;
                }
                continue;
            }
            if mismatch {
                continue;
            }
            if unknown {
                self.unknown += 1;
                continue;
            }
            if self.witnesses.len() < self.spec.retain {
                let mut fields = json!({});
                for key in &self.spec.select {
                    let v = &row[key];
                    let ok = v.is_boolean()
                        || v.is_number()
                        || v.as_str().is_some_and(|s| s.len() <= 128);
                    if ok {
                        fields[key] = v.clone()
                    } else {
                        fields[key] = Value::Null;
                        self.missing_fields += 1
                    }
                }
                self.witnesses.push(json!({"seq":i+1,"fields":fields}));
            }
            self.found += 1;
            self.first.get_or_insert(i + 1);
            self.last = Some(i + 1);
            if self.found >= self.spec.min {
                self.state = "matched";
                break;
            }
        }
        if self.state == "armed" {
            if r.end.is_some() {
                self.state = "sealed-before-match"
            } else if Instant::now() >= self.until {
                self.state = "deadline"
            }
        }
        if self.state != "armed" {
            self.incomplete = r.partial()
        }
    }
}
#[derive(Default)]
pub struct Watches(VecDeque<Watch>);
impl Watches {
    pub fn refresh(&mut self, active: &Option<Run>, history: &VecDeque<Run>) {
        for w in self.0.iter_mut().filter(|w| w.state == "armed") {
            let r = active
                .as_ref()
                .filter(|r| r.id == w.run)
                .or_else(|| history.iter().find(|r| r.id == w.run));
            w.refresh(r)
        }
    }
    pub fn open(&mut self, r: &Run, ttl: u64, text: &str) -> Result<Value> {
        if r.end.is_some() || r.state != "armed" {
            return Err(INPUT);
        }
        let spec = parse_spec(ttl, text)?;
        let start = data(r, &spec.source)?.len();
        if self.0.iter().filter(|w| w.state == "armed").count() >= 4 {
            return Err(Error(
                "WATCH_BUDGET",
                "Cancel an active watch or let its deadline expire.",
            ));
        }
        if self.0.len() >= 8 {
            let i = self
                .0
                .iter()
                .position(|w| w.state != "armed")
                .ok_or(INPUT)?;
            self.0.remove(i);
        }
        let lower = r.start.elapsed().as_millis() as u64;
        let w = Watch {
            id: format!("w.{}", uuid::Uuid::new_v4().simple()),
            run: r.id,
            spec,
            cursor: start,
            base: start,
            lower,
            upper: lower + ttl,
            until: Instant::now() + Duration::from_millis(ttl),
            pending: Vec::new(),
            overflows: 0,
            state: "armed",
            found: 0,
            unknown: 0,
            first: None,
            last: None,
            incomplete: false,
            witnesses: vec![],
            missing_fields: 0,
        };
        let reply = w.status();
        self.0.push_back(w);
        Ok(reply)
    }
    pub fn get(&mut self, id: &str, cancel: bool) -> Result<Value> {
        let w = self.0.iter_mut().find(|w| w.id == id).ok_or(STALE)?;
        if cancel && w.state == "armed" {
            w.state = "cancelled"
        }
        Ok(w.status())
    }
    pub fn list(&self) -> Value {
        json!({"status":"ok","watches":self.0.iter().map(|w|json!({"watch":w.id,"run":w.run,"source":w.spec.source,"state":w.state})).collect::<Vec<_>>(),"activeLimit":4,"totalRetainedLimit":8})
    }
}
