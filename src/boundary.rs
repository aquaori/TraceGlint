//! A point-in-time DOM observation, intentionally outside active capture.
//! Composition grants a temporal/document boundary, never a cause or proof of a click.
use crate::{
    Error, INPUT, Result, STALE,
    capture::Run,
    program::{Columns, Imported},
};
use serde_json::{Value, json};
use std::{
    collections::VecDeque,
    time::{Duration, Instant},
};
pub const SOURCE: &str = "elements.boundary";
const MAX: usize = 8;
const GAP: Duration = Duration::from_secs(5);
const SNAPSHOT_LIMIT: Duration = Duration::from_secs(2);
const SCOPE: Error = Error(
    "SCOPE_MISMATCH",
    "Use a retained boundary snapshot of the same target/document within 5 seconds before arming or after sealing; no capture-time inspection.",
);
const EXPIRED: Error = Error(
    "EVICTED",
    "Use a retained boundary snapshot or inspect again.",
);
const KEYS: &[(&str, &str)] = &[
    ("label", "string"),
    ("phase", "string"),
    ("gapMs", "number"),
    ("snapshotMs", "number"),
    ("relation", "string"),
    ("hitTag", "string"),
    ("suspectIsHit", "boolean"),
    ("pointX", "number"),
    ("pointY", "number"),
    ("opacity", "number"),
    ("pointerEvents", "string"),
];
pub fn columns() -> Columns {
    KEYS.iter().map(|(k, t)| ((*k).into(), *t)).collect()
}
pub fn valid_label(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 32
        && s.as_bytes()[0].is_ascii_alphabetic()
        && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
}
#[derive(Default)]
pub struct Snapshots {
    next: u64,
    rows: VecDeque<Snapshot>,
}
struct Snapshot {
    serial: u64,
    target: String,
    origin: String,
    frame: String,
    loader: String,
    begin: Instant,
    end: Instant,
    fields: Value,
    known: bool,
}
pub struct Evidence {
    pub target: String,
    pub origin: String,
    pub frame: String,
    pub loader: String,
    pub begin: Instant,
    pub end: Instant,
    pub observation: Value,
}
fn duration(begin: Instant, end: Instant) -> Result<Duration> {
    end.checked_duration_since(begin).ok_or(SCOPE)
}
pub fn phase_gap(begin: Instant, end: Instant, r: &Run) -> Result<(&'static str, u128, u128)> {
    let elapsed = duration(begin, end)?;
    if elapsed > SNAPSHOT_LIMIT {
        return Err(SCOPE);
    }
    let stop = r.start.checked_add(r.end.ok_or(SCOPE)?).ok_or(SCOPE)?;
    let (phase, gap) = if end <= r.start {
        ("before", duration(end, r.start)?)
    } else if begin >= stop {
        ("after", duration(stop, begin)?)
    } else {
        return Err(SCOPE);
    };
    if gap > GAP {
        return Err(SCOPE);
    }
    Ok((phase, gap.as_millis(), elapsed.as_millis()))
}
fn safe_stamp(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 128
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
}
impl Snapshots {
    pub fn store(&mut self, prefix: &str, label: &str, e: Evidence) -> Result<Value> {
        if !valid_label(label)
            || !safe_stamp(&e.frame)
            || !safe_stamp(&e.loader)
            || !safe_stamp(&e.target)
            || e.origin.len() > 256
        {
            return Err(INPUT);
        }
        let elapsed = duration(e.begin, e.end)?;
        if elapsed > SNAPSHOT_LIMIT {
            return Err(Error(
                "STALE_REF",
                "The inspection exceeded the two-second boundary observation window.",
            ));
        }
        let o = e.observation;
        if !matches!(o["status"].as_str(), Some("ok" | "partial"))
            || !matches!(
                o["relation"].as_str(),
                Some("self" | "descendant" | "other" | "unknown")
            )
        {
            return Err(INPUT);
        }
        let known = o["status"] == "ok";
        let row = json!({"label":label,"snapshotMs":elapsed.as_millis(),"relation":o["relation"],"hitTag":o["hitTag"],
   "suspectIsHit":o["suspectIsHit"],"pointX":o["point"]["x"],"pointY":o["point"]["y"],
   "opacity":o["computed"]["opacity"],"pointerEvents":o["computed"]["pointer-events"]});
        // Only scalar metadata from our own bounded inspector. No selector, document ID,
        // candidate-rule URLs or arbitrary node content are retained in a boundary response.
        if row.to_string().len() > 1024 {
            return Err(INPUT);
        }
        self.next = self.next.checked_add(1).ok_or(INPUT)?;
        if self.rows.len() == MAX {
            self.rows.pop_front();
        }
        self.rows.push_back(Snapshot {
            serial: self.next,
            target: e.target,
            origin: e.origin,
            frame: e.frame,
            loader: e.loader,
            begin: e.begin,
            end: e.end,
            fields: row.clone(),
            known,
        });
        Ok(
            json!({"schema":"traceglint.element-boundary.v1","status":if known{"ok"}else{"partial"},"ref":format!("{prefix}element-{}",self.next),"observation":row,"cleanup":true,"scope":"point-in-time, outside active capture; not a click or causal verdict"}),
        )
    }
    pub fn import(&self, prefix: &str, key: &str, r: &Run) -> Option<Result<Imported>> {
        let pre = key.strip_prefix(prefix)?.strip_prefix("element-")?;
        Some((|| {
            let n = pre.parse::<u64>().map_err(|_| STALE)?;
            if n == 0 || n > self.next {
                return Err(STALE);
            }
            let v = self.rows.iter().find(|s| s.serial == n).ok_or(EXPIRED)?;
            if r.epoch != 1
                || !r.same_document_stop
                || r.state != "done"
                || !r.cleanup
                || v.target != r.target
                || v.origin != r.origin
                || v.frame != r.frame
                || Some(v.loader.as_str()) != r.initial_loader.as_deref()
            {
                return Err(SCOPE);
            }
            let (phase, gap, _elapsed) = phase_gap(v.begin, v.end, r)?;
            let mut row = v.fields.clone();
            row["phase"] = json!(phase);
            row["gapMs"] = json!(gap);
            let cols = columns();
            Ok(Imported {
                source: SOURCE.into(),
                cols,
                rows: vec![row],
                known: v.known && !r.partial(),
                requires_values: false,
            })
        })())
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    fn run(start: Instant) -> Run {
        let mut r = Run::new(
            1,
            "target".into(),
            "session".into(),
            "http://127.0.0.1".into(),
            "frame".into(),
            Duration::from_secs(5),
        );
        r.start = start;
        r.end = Some(Duration::from_millis(100));
        r.initial_loader = Some("loader".into());
        r.same_document_stop = true;
        r.cleanup = true;
        r.state = "done";
        r
    }
    fn store(s: &mut Snapshots, start: Instant, stop: Instant) -> String {
        s.store("@prefix-","sample",Evidence{target:"target".into(),origin:"http://127.0.0.1".into(),frame:"frame".into(),loader:"loader".into(),begin:start,end:stop,observation:json!({"status":"ok","relation":"other","hitTag":"div","suspectIsHit":true,"point":{"x":1,"y":2},"computed":{"opacity":0,"pointer-events":"auto"}})}).unwrap()["ref"].as_str().unwrap().into()
    }
    #[test]
    fn precise_window_document_and_capacity() {
        let now = Instant::now();
        let r = run(now);
        let mut s = Snapshots::default();
        let a = store(
            &mut s,
            now - Duration::from_millis(200),
            now - Duration::from_millis(50),
        );
        let b = store(
            &mut s,
            now + Duration::from_millis(200),
            now + Duration::from_millis(250),
        );
        let old = store(
            &mut s,
            now - Duration::from_secs(7),
            now - Duration::from_secs(6),
        );
        let inside = store(
            &mut s,
            now - Duration::from_millis(5),
            now + Duration::from_millis(10),
        );
        assert_eq!(
            s.import("@prefix-", &a, &r).unwrap().unwrap().rows[0]["phase"],
            "before"
        );
        assert_eq!(
            s.import("@prefix-", &b, &r).unwrap().unwrap().rows[0]["gapMs"],
            100
        );
        assert_eq!(
            s.import("@prefix-", &old, &r).unwrap().err().unwrap().0,
            "SCOPE_MISMATCH"
        );
        assert_eq!(
            s.import("@prefix-", &inside, &r).unwrap().err().unwrap().0,
            "SCOPE_MISMATCH"
        );
        let mut wrong = run(now);
        wrong.initial_loader = Some("other".into());
        assert_eq!(
            s.import("@prefix-", &a, &wrong).unwrap().err().unwrap().0,
            "SCOPE_MISMATCH"
        );
        wrong.initial_loader = Some("loader".into());
        wrong.same_document_stop = false;
        assert!(s.import("@prefix-", &a, &wrong).unwrap().is_err());
        for _ in 0..MAX {
            store(
                &mut s,
                now - Duration::from_millis(20),
                now - Duration::from_millis(10),
            );
        }
        assert_eq!(s.rows.len(), MAX);
        assert_eq!(
            s.import("@prefix-", &a, &r).unwrap().err().unwrap().0,
            "EVICTED"
        );
        assert!(s.import("@another-", &a, &r).is_none())
    }
}
