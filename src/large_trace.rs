//! A bounded streaming projection, not a silently downgraded CPU profile or call tree.
use crate::{INPUT, Result, artifacts::LIMIT, large_input, trace::FORMAT};
use serde::{
    Deserialize, Deserializer,
    de::{self, DeserializeSeed, IgnoredAny, MapAccess, SeqAccess, Visitor},
};
use serde_json::{Value, json};
use std::{collections::BTreeMap, fmt};
const K: [&str; 12] = [
    "other",
    "RunTask",
    "FunctionCall",
    "EvaluateScript",
    "EventDispatch",
    "UpdateLayoutTree",
    "Layout",
    "Paint",
    "PrePaint",
    "RasterTask",
    "V8.Execute",
    "TimerFire",
];
#[derive(Deserialize, Default)]
struct Args {
    #[serde(default)]
    name: Value,
}
#[derive(Deserialize)]
struct E {
    pid: Option<u32>,
    tid: Option<u32>,
    ph: Option<String>,
    name: Option<String>,
    cat: Option<String>,
    ts: Option<f64>,
    dur: Option<f64>,
    args: Option<Args>,
}
#[derive(Default)]
struct T {
    role: &'static str,
    stack: Vec<(u64, Option<usize>)>,
    spans: u64,
    marks: u64,
    gaps: u64,
}
struct Window {
    pid: u32,
    tid: u32,
    a: u64,
    b: u64,
    union: BTreeMap<u64, u64>,
    cost: [u64; 12],
    matched: u64,
    max_piece: u64,
    max_components: usize,
}
impl Window {
    fn add(&mut self, start: u64, end: u64, k: usize) -> Result<()> {
        let (mut a, mut b) = (self.a.max(start), self.b.min(end));
        if a >= b {
            return Ok(());
        }
        self.matched += 1;
        self.cost[k] = self.cost[k].checked_add(b - a).ok_or(LIMIT)?;
        if k == 1 {
            self.max_piece = self.max_piece.max(b - a)
        }
        if let Some((&x, &y)) = self.union.range(..=a).next_back()
            && y >= a
        {
            a = x;
            b = b.max(y);
            self.union.remove(&x);
        }
        while let Some((&x, &y)) = self.union.range(a..=b).next() {
            b = b.max(y);
            self.union.remove(&x);
        }
        self.union.insert(a, b);
        self.max_components = self.max_components.max(self.union.len());
        if self.union.len() > 65536 {
            return Err(LIMIT);
        }
        Ok(())
    }
}
#[derive(Default)]
struct Scan {
    tracks: BTreeMap<(u32, u32), T>,
    rows: u64,
    usable: u64,
    gaps: u64,
    marks: Vec<Value>,
    mark_count: u64,
    profile_rows: u64,
    w: Option<Window>,
}
fn tick(v: f64) -> Option<u64> {
    (v.is_finite() && (0.0..=(1u64 << 53) as f64).contains(&v)).then(|| v.round() as u64)
}
impl Scan {
    fn add(&mut self, v: E) -> Result<()> {
        self.rows += 1;
        if self.rows > 8_000_000 {
            return Err(LIMIT);
        }
        let (Some(pid), Some(tid), Some(ph)) = (v.pid, v.tid, v.ph.as_deref()) else {
            self.gaps += 1;
            return Ok(());
        };
        let name = v.name.as_deref().unwrap_or("");
        if name.is_empty() && ph != "E" {
            self.gaps += 1;
            return Ok(());
        }
        if self.tracks.len() >= 512 && !self.tracks.contains_key(&(pid, tid)) {
            return Err(LIMIT);
        }
        let tr = self.tracks.entry((pid, tid)).or_default();
        if ph == "M" && name == "thread_name" {
            if let Some(s) = v.args.as_ref().and_then(|a| a.name.as_str()) {
                tr.role = match s {
                    "CrRendererMain" => "renderer-main",
                    "CrBrowserMain" => "browser-main",
                    "DedicatedWorker thread" => "dedicated-worker",
                    "Compositor" => "compositor",
                    "CrGpuMain" => "gpu-main",
                    _ => "other",
                };
                self.usable += 1
            } else {
                tr.gaps += 1
            }
            return Ok(());
        }
        let Some(ts) = v.ts.and_then(tick) else {
            tr.gaps += 1;
            return Ok(());
        };
        if ph.len() != 1 {
            tr.gaps += 1;
            return Ok(());
        }
        self.usable += 1;
        let cat = v.cat.as_deref().unwrap_or("");
        if matches!(name, "Profile" | "ProfileChunk") && ph == "P" {
            self.profile_rows += 1;
            return Ok(());
        }
        if name.starts_with("tg.")
            && name.len() <= 48
            && name
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"._$-".contains(&b))
            && cat.split(',').any(|c| c == "blink.user_timing")
            && matches!(ph, "I" | "i" | "R")
        {
            tr.marks += 1;
            self.mark_count += 1;
            if self.marks.len() < 32 {
                self.marks
                    .push(json!({"pid":pid,"tid":tid,"name":name,"us":ts}))
            }
            return Ok(());
        }
        let relevant = cat.split(',').any(|s| {
            matches!(
                s,
                "devtools.timeline" | "disabled-by-default-devtools.timeline" | "v8.execute"
            )
        });
        if !relevant && ph != "B" && ph != "E" {
            return Ok(());
        }
        let k = K.iter().position(|s| *s == name).unwrap_or(0);
        let span = match ph {
            "X" => v
                .dur
                .filter(|d| *d >= 0.)
                .and_then(|d| tick(v.ts.unwrap_or(0.) + d))
                .map(|b| (ts, b, k)),
            "B" => {
                if tr.stack.len() >= 128 {
                    return Err(LIMIT);
                }
                tr.stack.push((ts, relevant.then_some(k)));
                return Ok(());
            }
            "E" => match tr.stack.pop() {
                Some((a, Some(k))) if a <= ts => Some((a, ts, k)),
                Some((_, None)) => return Ok(()),
                None if !relevant && !cat.is_empty() => return Ok(()),
                _ => None,
            },
            _ => return Ok(()),
        };
        if let Some((a, b, k)) = span {
            tr.spans += 1;
            if let Some(w) = &mut self.w
                && w.pid == pid
                && w.tid == tid
            {
                w.add(a, b, k)?
            }
        } else {
            tr.gaps += 1
        }
        Ok(())
    }
}
struct Rows<'a>(&'a mut Scan);
impl<'de> DeserializeSeed<'de> for Rows<'_> {
    type Value = ();
    fn deserialize<D: Deserializer<'de>>(self, d: D) -> std::result::Result<(), D::Error> {
        d.deserialize_seq(self)
    }
}
impl<'de> Visitor<'de> for Rows<'_> {
    type Value = ();
    fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str("Chrome events")
    }
    fn visit_seq<A: SeqAccess<'de>>(self, mut a: A) -> std::result::Result<(), A::Error> {
        while let Some(v) = a.next_element::<E>()? {
            self.0.add(v).map_err(|e| de::Error::custom(e.0))?
        }
        Ok(())
    }
}
struct Root<'a>(&'a mut Scan);
impl<'de> Visitor<'de> for Root<'_> {
    type Value = ();
    fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str("Trace Event document")
    }
    fn visit_map<A: MapAccess<'de>>(self, mut a: A) -> std::result::Result<(), A::Error> {
        let mut seen = false;
        while let Some(k) = a.next_key::<String>()? {
            if k == "traceEvents" {
                if seen {
                    return Err(de::Error::duplicate_field("traceEvents"));
                }
                seen = true;
                a.next_value_seed(Rows(self.0))?
            } else {
                a.next_value::<IgnoredAny>()?;
            }
        }
        if !seen {
            return Err(de::Error::missing_field("traceEvents"));
        }
        Ok(())
    }
}
pub fn inspect(path: &str, window: Option<(u32, u32, u64, u64)>) -> Result<Value> {
    let (mut f, bytes) = large_input::open(path)?;
    let mut s = Scan::default();
    if let Some((pid, tid, a, b)) = window {
        if b <= a || b - a > 120_000_000 {
            return Err(INPUT);
        }
        s.w = Some(Window {
            pid,
            tid,
            a,
            b,
            union: BTreeMap::new(),
            cost: [0; 12],
            matched: 0,
            max_piece: 0,
            max_components: 0,
        })
    }
    let mut d = serde_json::Deserializer::from_reader(large_input::reader(&mut f));
    d.deserialize_map(Root(&mut s))
        .map_err(large_input::error)?;
    d.end().map_err(large_input::error)?;
    if s.usable == 0 {
        return Err(FORMAT);
    }
    let gaps = s.gaps
        + s.tracks
            .values()
            .map(|t| t.gaps + t.stack.len() as u64)
            .sum::<u64>();
    let mut o = json!({"schema":"traceglint.streaming-timeline.v1","status":if gaps==0{"ok"}else{"partial"},"fileBytes":bytes,"recordCount":s.rows,"unusableOrUnpaired":gaps,"threadCount":s.tracks.len(),"optInMarkCount":s.mark_count,"optInMarks":s.marks,"marksTruncated":s.mark_count>32,"cpuProfileEventCount":s.profile_rows,"scope":"streamed chronology and instrumented wall spans only; CPU samples, stack/call trees and frame presentations are not analyzed in this mode"});
    if let Some(w) = s.w {
        o["window"] = json!({"pid":w.pid,"tid":w.tid,"fromUs":w.a,"toUs":w.b,"role":s.tracks.get(&(w.pid,w.tid)).map(|t|t.role),"matchedSpans":w.matched,"observedInstrumentedWallUnionUs":if w.matched>0{Some(w.union.iter().map(|(a,b)|b-a).sum::<u64>())}else{None},"largestClippedRunTaskUs":if w.max_piece>0{Some(w.max_piece)}else{None},"inclusiveUsMayOverlap":K.iter().zip(w.cost).filter(|(_,n)|*n>0).map(|(k,v)|json!({"kind":k,"us":v})).collect::<Vec<_>>(),"peakDisjointIntervals":w.max_components});
        if w.matched == 0 {
            o["status"] = json!("partial")
        }
    } else {
        o["threads"]=json!(s.tracks.iter().take(24).map(|((p,i),t)|json!({"pid":p,"tid":i,"role":t.role,"instrumentedSpans":t.spans,"optInMarks":t.marks})).collect::<Vec<_>>());
        o["threadsTruncated"] = json!(s.tracks.len() > 24)
    }
    Ok(o)
}
