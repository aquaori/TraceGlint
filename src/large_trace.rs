//! A bounded streaming projection, not a silently downgraded CPU profile or call tree.
use crate::{INPUT, Result, artifacts::LIMIT, large_input, trace::FORMAT};
use serde::{
    Deserialize, Deserializer,
    de::{self, DeserializeSeed, IgnoredAny, MapAccess, SeqAccess, Visitor},
};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, BTreeSet},
    fmt,
    fs::File,
    io::{BufRead, Read, Write},
    mem::size_of,
};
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
    #[serde(default, deserialize_with = "crate::trace_input::scalar")]
    name: Value,
}
#[derive(Deserialize)]
struct E {
    pid: Option<u32>,
    tid: Option<u32>,
    #[serde(default, deserialize_with = "crate::trace_input::optional_text")]
    ph: Option<String>,
    #[serde(default, deserialize_with = "crate::trace_input::optional_text")]
    name: Option<String>,
    #[serde(default, deserialize_with = "crate::trace_input::optional_text")]
    cat: Option<String>,
    ts: Option<f64>,
    dur: Option<f64>,
    #[serde(default, deserialize_with = "crate::trace_input::optional_scalar")]
    id: Option<Value>,
    args: Option<Args>,
}
#[derive(Default)]
struct T {
    slot: u16,
    role: &'static str,
    role_conflict: bool,
    ever_main: bool,
    longest_task: Option<(u64, u64)>,
    longest_ties: u64,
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
// Packed allowlisted metadata. Ticks <= 2^53 inclusive use 54 bits;
// four category bits and nine track bits fit in the respective words.
// Original event/closure order is preserved (including intermediate union peak).
#[derive(Clone, Copy)]
struct Span {
    start_kind: u64,
    end_slot: u64,
}
impl Span {
    fn new(start: u64, end: u64, kind: usize, slot: u16) -> Self {
        Self {
            start_kind: (start << 4) | kind as u64,
            end_slot: (end << 9) | slot as u64,
        }
    }
    fn start(self) -> u64 {
        self.start_kind >> 4
    }
    fn end(self) -> u64 {
        self.end_slot >> 9
    }
    fn kind(self) -> usize {
        (self.start_kind & 15) as usize
    }
    fn slot(self) -> u16 {
        (self.end_slot & 511) as u16
    }
}
const BLOCK: usize = 256;
struct SpanBlock {
    min: u64,
    max: u64,
    spans: Vec<Span>,
}
struct Index {
    budget: usize,
    charged: usize,
    spans: u64,
    blocks: Vec<SpanBlock>,
}
impl Index {
    fn new(mib: usize) -> Result<Self> {
        if !(16..=128).contains(&mib) {
            return Err(INPUT);
        }
        let budget = mib << 20;
        let limit = budget / (size_of::<SpanBlock>() + BLOCK * size_of::<Span>());
        let mut blocks = Vec::new();
        blocks.try_reserve_exact(limit).map_err(|_| LIMIT)?;
        let charged = blocks.capacity() * size_of::<SpanBlock>();
        if charged > budget {
            return Err(LIMIT);
        }
        Ok(Self {
            budget,
            charged,
            spans: 0,
            blocks,
        })
    }
    fn push(&mut self, start: u64, end: u64, kind: usize, slot: u16) -> Result<()> {
        // Zero/reversed intervals never overlap any legal window.
        if end <= start {
            return Ok(());
        }
        if self.blocks.last().is_none_or(|b| b.spans.len() == BLOCK) {
            if self.blocks.len() == self.blocks.capacity()
                || self.charged + BLOCK * size_of::<Span>() > self.budget
            {
                return Err(LIMIT);
            }
            let mut spans = Vec::new();
            spans.try_reserve_exact(BLOCK).map_err(|_| LIMIT)?;
            let charge = spans.capacity() * size_of::<Span>();
            if self.charged + charge > self.budget {
                return Err(LIMIT);
            }
            self.charged += charge;
            self.blocks.push(SpanBlock {
                min: start,
                max: end,
                spans,
            });
        }
        let block = self.blocks.last_mut().ok_or(LIMIT)?;
        block.min = block.min.min(start);
        block.max = block.max.max(end);
        block.spans.push(Span::new(start, end, kind, slot));
        self.spans += 1;
        Ok(())
    }
    fn window(&self, slot: Option<u16>, w: &mut Window) -> Result<(usize, u64)> {
        let mut blocks = 0;
        let mut inspected = 0;
        if let Some(slot) = slot {
            for block in &self.blocks {
                if block.min >= w.b || block.max <= w.a {
                    continue;
                }
                blocks += 1;
                inspected += block.spans.len() as u64;
                for &span in &block.spans {
                    if span.slot() == slot {
                        w.add(span.start(), span.end(), span.kind())?;
                    }
                }
            }
        }
        Ok((blocks, inspected))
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
    profile_catalog: Option<crate::trace_cpu_stream::Catalog>,
    profile_catalog_limited: bool,
    w: Option<Window>,
    index: Option<Index>,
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
        if !self.profile_catalog_limited
            && let Some(catalog) = &mut self.profile_catalog
            && v.ph.as_deref() == Some("P")
            && matches!(v.name.as_deref(), Some("Profile" | "ProfileChunk"))
        {
            match catalog.record(v.pid, v.tid, v.name.as_deref().unwrap(), v.id.as_ref()) {
                Ok(()) => {}
                Err(e) if e.0 == LIMIT.0 => self.profile_catalog_limited = true,
                Err(e) => return Err(e),
            }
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
        let slot = self.tracks.len() as u16;
        let tr = self.tracks.entry((pid, tid)).or_insert_with(|| T {
            slot,
            ..T::default()
        });
        if ph == "M" && name == "thread_name" {
            if let Some(s) = v.args.as_ref().and_then(|a| a.name.as_str()) {
                let role = match s {
                    "CrRendererMain" => "renderer-main",
                    "CrBrowserMain" => "browser-main",
                    "DedicatedWorker thread" => "dedicated-worker",
                    "Compositor" => "compositor",
                    "CrGpuMain" => "gpu-main",
                    _ => "other",
                };
                if !tr.role.is_empty() && tr.role != role {
                    tr.role_conflict = true;
                }
                tr.ever_main |= role == "renderer-main";
                tr.role = role;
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
            if self.profile_catalog.is_some() && k == 1 && b > a {
                match tr.longest_task {
                    Some((x, y)) if y - x == b - a => tr.longest_ties += 1,
                    Some((x, y)) if y - x > b - a => (),
                    _ => {
                        tr.longest_task = Some((a, b));
                        tr.longest_ties = 1;
                    }
                }
            }
            if let Some(index) = &mut self.index {
                index.push(a, b, k, tr.slot)?;
            }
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
impl Window {
    fn new(pid: u32, tid: u32, a: u64, b: u64) -> Result<Self> {
        if b <= a || b - a > 120_000_000 {
            return Err(INPUT);
        }
        Ok(Self {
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
}
fn scan(path: &str, s: Scan) -> Result<(Scan, u64)> {
    let (mut f, bytes) = large_input::open(path)?;
    Ok((scan_file(&mut f, s)?, bytes))
}
fn scan_file(f: &mut File, s: Scan) -> Result<Scan> {
    large_input::rewind(f)?;
    scan_reader(large_input::trace_reader(f), s)
}
fn scan_reader(reader: impl Read, mut s: Scan) -> Result<Scan> {
    let mut d = serde_json::Deserializer::from_reader(reader);
    d.deserialize_map(Root(&mut s))
        .map_err(large_input::error)?;
    d.end().map_err(large_input::error)?;
    if s.usable == 0 {
        return Err(FORMAT);
    }
    Ok(s)
}
fn base(s: &Scan, bytes: u64) -> Value {
    let gaps = s.gaps
        + s.tracks
            .values()
            .map(|t| t.gaps + t.stack.len() as u64)
            .sum::<u64>();
    json!({"schema":"traceglint.streaming-timeline.v1","status":if gaps==0{"ok"}else{"partial"},"fileBytes":bytes,"recordCount":s.rows,"unusableOrUnpaired":gaps,"threadCount":s.tracks.len(),"optInMarkCount":s.mark_count,"optInMarks":s.marks,"marksTruncated":s.mark_count>32,"cpuProfileEventCount":s.profile_rows,"scope":"streamed chronology and instrumented wall spans only; CPU samples, stack/call trees and frame presentations are not analyzed in this mode"})
}
fn window_result(s: &Scan, w: &Window, o: &mut Value) {
    o["window"] = json!({"pid":w.pid,"tid":w.tid,"fromUs":w.a,"toUs":w.b,"role":s.tracks.get(&(w.pid,w.tid)).map(|t|t.role),"matchedSpans":w.matched,"observedInstrumentedWallUnionUs":if w.matched>0{Some(w.union.iter().map(|(a,b)|b-a).sum::<u64>())}else{None},"largestClippedRunTaskUs":if w.max_piece>0{Some(w.max_piece)}else{None},"inclusiveUsMayOverlap":K.iter().zip(w.cost).filter(|(_,n)|*n>0).map(|(k,v)|json!({"kind":k,"us":v})).collect::<Vec<_>>(),"peakDisjointIntervals":w.max_components});
    if w.matched == 0 {
        o["status"] = json!("partial")
    }
}
fn threads(s: &Scan, o: &mut Value) {
    o["threads"]=json!(s.tracks.iter().take(24).map(|((p,i),t)|json!({"pid":p,"tid":i,"role":t.role,"instrumentedSpans":t.spans,"optInMarks":t.marks})).collect::<Vec<_>>());
    o["threadsTruncated"] = json!(s.tracks.len() > 24);
}
pub fn inspect(path: &str, window: Option<(u32, u32, u64, u64)>) -> Result<Value> {
    let w = window
        .map(|(pid, tid, a, b)| Window::new(pid, tid, a, b))
        .transpose()?;
    let (s, bytes) = scan(
        path,
        Scan {
            w,
            ..Scan::default()
        },
    )?;
    let mut o = base(&s, bytes);
    if let Some(w) = &s.w {
        window_result(&s, w, &mut o)
    } else {
        threads(&s, &mut o)
    }
    Ok(o)
}
/// Product entry point: choose an observed renderer-main window before the
/// caller needs to know raw pids, tids or profile IDs. Longest means longest
/// observed RunTask, not page attribution, a CPU cost or a causal conclusion.
/// An optional explicit mark pair selects the user's action; no silent tie or
/// missing-profile fallback. All passes reuse the original admitted handle.
pub fn focus(path: &str, mark: Option<&str>, hotspots: bool) -> Result<Value> {
    focus_impl(path, mark, hotspots, None)
}
/// Explicit provenance gate for a just-captured or otherwise pinned artifact.
/// Hash the same opened file handle before and after native analysis, keeping
/// the normal (potentially very large) unpinned offline path unchanged.
pub fn focus_verified(
    path: &str,
    mark: Option<&str>,
    hotspots: bool,
    expected: &str,
) -> Result<Value> {
    if expected.len() != 64
        || !expected
            .bytes()
            .all(|b| b.is_ascii_digit() || matches!(b, b'a'..=b'f'))
    {
        return Err(INPUT);
    }
    focus_impl(path, mark, hotspots, Some(expected))
}
const ARTIFACT_MISMATCH: crate::Error = crate::Error(
    "ARTIFACT_MISMATCH",
    "The trace bytes differ from the explicitly expected SHA-256. Use the exact captured artifact; do not substitute another file.",
);
fn same_digest(f: &mut File, bytes: u64, expected: &str) -> Result<()> {
    large_input::rewind(f)?;
    let mut hasher = Sha256::new();
    let mut remaining = bytes;
    let mut buf = [0u8; 65536];
    while remaining > 0 {
        let take = remaining.min(buf.len() as u64) as usize;
        let n = f.read(&mut buf[..take]).map_err(|_| FORMAT)?;
        if n == 0 {
            return Err(ARTIFACT_MISMATCH);
        }
        hasher.update(&buf[..n]);
        remaining -= n as u64;
    }
    if f.read(&mut buf[..1]).map_err(|_| FORMAT)? != 0
        || data_encoding::HEXLOWER.encode(&hasher.finalize()) != expected
    {
        return Err(ARTIFACT_MISMATCH);
    }
    large_input::rewind(f)
}
fn focus_impl(
    path: &str,
    mark: Option<&str>,
    hotspots: bool,
    expected: Option<&str>,
) -> Result<Value> {
    if mark.is_some_and(|s| {
        s.is_empty()
            || s.len() > 32
            || !s
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"._$-".contains(&b))
    }) {
        return Err(INPUT);
    }
    let (mut file, bytes) = large_input::open(path)?;
    let before = file
        .metadata()
        .map_err(|_| FORMAT)?
        .modified()
        .map_err(|_| FORMAT)?;
    if let Some(expected) = expected {
        same_digest(&mut file, bytes, expected)?;
    }
    let mut result = focus_file(&mut file, bytes, mark, hotspots)?;
    if let Some(expected) = expected {
        same_digest(&mut file, bytes, expected)?;
        result["verifiedRawSha256"] = json!(expected);
        result["digestReads"] = json!(2);
    }
    let after = file.metadata().map_err(|_| FORMAT)?;
    if after.len() != bytes || after.modified().map_err(|_| FORMAT)? != before {
        return Err(FORMAT);
    }
    Ok(result)
}
// Suggestions describe only actually observed, unique, ordered marker pairs
// on a known renderer-main track. They never select or retry on behalf of
// the caller, nor turn a missing/ambiguous requested interval into a result.
fn observed_mark_labels(scan: &Scan) -> Vec<String> {
    if scan.mark_count > 32 {
        return vec![];
    }
    let labels: BTreeSet<_> = scan
        .marks
        .iter()
        .filter_map(|m| {
            m["name"]
                .as_str()?
                .strip_prefix("tg.")?
                .strip_suffix(".start")
        })
        .filter(|s| !s.is_empty() && s.len() <= 32)
        .collect();
    labels
        .into_iter()
        .filter(|label| {
            let start = format!("tg.{label}.start");
            let end = format!("tg.{label}.end");
            let mut a = scan.marks.iter().filter(|m| m["name"] == start);
            let mut b = scan.marks.iter().filter(|m| m["name"] == end);
            let (Some(first), Some(last)) = (a.next(), b.next()) else {
                return false;
            };
            if a.next().is_some()
                || b.next().is_some()
                || first["pid"] != last["pid"]
                || first["tid"] != last["tid"]
            {
                return false;
            }
            let (Some(pid), Some(tid), Some(lo), Some(hi)) = (
                first["pid"].as_u64(),
                first["tid"].as_u64(),
                first["us"].as_u64(),
                last["us"].as_u64(),
            ) else {
                return false;
            };
            hi > lo
                && scan
                    .tracks
                    .get(&(pid as u32, tid as u32))
                    .is_some_and(|tr| tr.role == "renderer-main" && !tr.role_conflict)
        })
        .map(str::to_owned)
        .collect()
}
fn focus_file(file: &mut File, bytes: u64, mark: Option<&str>, hotspots: bool) -> Result<Value> {
    let scan = scan_file(
        file,
        Scan {
            profile_catalog: Some(crate::trace_cpu_stream::Catalog::default()),
            ..Scan::default()
        },
    )?;
    let main = scan
        .tracks
        .iter()
        .filter(|(_, t)| t.role == "renderer-main" && !t.role_conflict)
        .collect::<Vec<_>>();
    let ambiguous = scan
        .tracks
        .values()
        .filter(|t| t.ever_main && t.role_conflict)
        .count();
    let source = if mark.is_some() {
        "explicit-user-mark-pair"
    } else {
        "largest-observed-renderer-main-RunTask"
    };
    let initial = base(&scan, bytes);
    let mut result = json!({"schema":"traceglint.trace-focus.v1","status":"partial","selection":source,"selectionState":"unknown","reason":null,"fileBytes":bytes,"rendererMainTracks":main.len(),"conflictingRendererRoles":ambiguous,"timelineStatus":initial["status"],"unusableOrUnpaired":initial["unusableOrUnpaired"],"candidateCount":0,"candidates":[],"window":null,"profileSelection":null,"hotspots":null,"hotspotsRequested":hotspots,"sourceReads":1,"meaning":"A time window over observed instrumentation, not attribution to a selected tab, proof of cause, or equivalent to CPU samples. Missing evidence remains unknown."});
    let selected = if let Some(label) = mark {
        if scan.mark_count > 32 {
            result["reason"] = "mark-list-truncated".into();
            result["next"] = json!(
                "Record a narrower action with a unique tg.LABEL.start/end pair. The marker inventory is truncated; no label can be safely suggested."
            );
            return Ok(result);
        }
        let start_name = format!("tg.{label}.start");
        let end_name = format!("tg.{label}.end");
        let start = scan
            .marks
            .iter()
            .filter(|m| m["name"] == start_name)
            .collect::<Vec<_>>();
        let end = scan
            .marks
            .iter()
            .filter(|m| m["name"] == end_name)
            .collect::<Vec<_>>();
        if start.len() != 1 || end.len() != 1 {
            result["reason"] = "missing-or-ambiguous-mark-pair".into();
            let labels = observed_mark_labels(&scan);
            result["observedUniqueMarkLabels"] = json!(labels);
            result["next"] = json!(
                "Use --mark LABEL for unique User Timing marks tg.LABEL.start and tg.LABEL.end in the same renderer-main track. Run traceglint trace-index FILE to inspect observed markers. No window selected."
            );
            if start.is_empty()
                && end.is_empty()
                && let Some(stripped) = label.strip_prefix("tg.")
                && labels.iter().any(|name| name == stripped)
            {
                result["suggestedMarkLabel"] = json!(stripped);
                result["next"] = json!(format!(
                    "The exact requested pair was not observed, but tg.{stripped}.start/end is a unique observed pair. Retry with --mark {stripped} (omit the tg. prefix). No window selected yet."
                ));
            }
            return Ok(result);
        }
        let (a, b) = (start[0], end[0]);
        let pid = a["pid"].as_u64().ok_or(FORMAT)? as u32;
        let tid = a["tid"].as_u64().ok_or(FORMAT)? as u32;
        let from = a["us"].as_u64().ok_or(FORMAT)?;
        let to = b["us"].as_u64().ok_or(FORMAT)?;
        if a["pid"] != b["pid"]
            || a["tid"] != b["tid"]
            || !main.iter().any(|(k, _)| **k == (pid, tid))
            || to <= from
        {
            result["reason"] = "mark-pair-not-on-one-known-renderer-main".into();
            result["observedUniqueMarkLabels"] = json!(observed_mark_labels(&scan));
            result["next"] = json!(
                "Record start/end marks on the same renderer-main thread in increasing time, or inspect another explicitly selected observed window. No automatic selection."
            );
            return Ok(result);
        }
        result["candidateCount"] = 1.into();
        result["candidates"] =
            json!([{"pid":pid,"tid":tid,"fromUs":from,"toUs":to,"durationUs":to-from}]);
        (pid, tid, from, to)
    } else {
        if ambiguous > 0 {
            result["reason"] = "conflicting-renderer-role-metadata".into();
            return Ok(result);
        }
        let longest = main
            .iter()
            .filter_map(|(_, t)| t.longest_task.map(|(a, b)| b - a))
            .max();
        let Some(longest) = longest else {
            result["reason"] = "no-observed-renderer-main-RunTask".into();
            return Ok(result);
        };
        let mut count = 0u64;
        let mut candidates = Vec::new();
        let mut first = None;
        for ((pid, tid), t) in main {
            let Some((a, b)) = t.longest_task else {
                continue;
            };
            if b - a != longest {
                continue;
            }
            count += t.longest_ties;
            if first.is_none() {
                first = Some((*pid, *tid, a, b))
            }
            if candidates.len() < 8 {
                candidates.push(json!({"pid":pid,"tid":tid,"fromUs":a,"toUs":b,"durationUs":b-a,"equalTasksOnTrack":t.longest_ties}))
            }
        }
        result["candidateCount"] = count.into();
        result["candidates"] = json!(candidates);
        if count != 1 {
            result["reason"] = "equal-longest-observed-tasks".into();
            return Ok(result);
        }
        first.ok_or(FORMAT)?
    };
    let (pid, tid, lo, hi) = selected;
    if hi - lo > 120_000_000 {
        result["reason"] = "selected-window-exceeds-120s".into();
        return Ok(result);
    }
    let catalog = scan.profile_catalog.as_ref().ok_or(FORMAT)?;
    let profile = if scan.profile_catalog_limited {
        json!({"status":"partial","reason":"profile-catalog-limit","profile":null})
    } else {
        catalog.select(pid, tid)
    };
    let w = Window::new(pid, tid, lo, hi)?;
    let second = scan_file(
        file,
        Scan {
            w: Some(w),
            ..Scan::default()
        },
    )?;
    let w = second.w.as_ref().ok_or(FORMAT)?;
    let second_base = base(&second, bytes);
    result["sourceReads"] = 2.into();
    result["selectionState"] = "selected-observed-window".into();
    result["profileSelection"] = profile.clone();
    if initial["status"] == "ok" && second_base["status"] == "ok" && profile["status"] == "ok" {
        result["status"] = "ok".into()
    }
    window_result(&second, w, &mut result);
    if hotspots && let Some(id) = profile["profile"].as_str() {
        let mut cpu_reads = 0;
        match crate::trace_cpu_stream::analyze_file_counted(
            file,
            bytes,
            (pid, tid, id),
            (lo, hi),
            None,
            &mut cpu_reads,
        ) {
            Ok(h) => {
                if h["status"] != "ok" {
                    result["status"] = "partial".into();
                    result["reason"] = "cpu-evidence-incomplete".into();
                    result["next"] = json!(
                        "The observed timeline window remains available. Inspect the reported profile reason or record a narrower action with CPU sampling; do not infer CPU costs from instrumented wall spans."
                    );
                }
                result["hotspots"] = h;
            }
            Err(e) if matches!(e.0, "ARTIFACT_LIMIT" | "ARTIFACT_FORMAT") => {
                // Both timeline passes have already succeeded on this same
                // handle. A CPU-only schema or resource refusal must not
                // erase that observed window or invent sample-weighted data.
                result["status"] = "partial".into();
                result["reason"] = "cpu-profile-unavailable".into();
                result["hotspots"] = json!({"status":"partial","reason":"cpu-profile-unavailable","errorCode":e.0,"weightedIntervalUs":null,"topSelf":null,"topInclusive":null});
                result["next"] = json!(
                    "Use the supported observed timeline window. For CPU attribution, inspect trace-profiles or record a narrower action with a valid bounded CPU profile; no sample costs were established."
                );
            }
            Err(e) => return Err(e),
        }
        result["sourceReads"] = (2 + cpu_reads).into();
    } else if profile["status"] != "ok" {
        result["next"] = json!(
            "The timeline window is observed, but no unique bounded CPU profile is available. Use trace-window for wall spans or record the action with CPU sampling and inspect trace-profiles separately."
        );
    }
    if result["status"] == "partial" && result["reason"].is_null() {
        result["reason"] = "timeline-or-profile-evidence-incomplete".into()
    }
    Ok(result)
}

#[derive(Clone, Copy, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct WindowQuery {
    pub pid: u32,
    pub tid: u32,
    pub from_us: u64,
    pub to_us: u64,
}
impl WindowQuery {
    pub fn bounded(&self) -> bool {
        self.to_us <= 9_007_199_254_740_991
            && self.to_us > self.from_us
            && self.to_us - self.from_us <= 120_000_000
    }
}
/// A foreground workbench on a pseudo-terminal may not receive an ordinary
/// pipe EOF. Close and bounded known-window batch add no file, browser,
/// command or capture authority; their framing is strictly typed.
#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum WorkbenchOp {
    Close,
}
#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum BatchOp {
    Batch,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct BatchFrame {
    op: BatchOp,
    windows: Vec<WindowQuery>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct CloseFrame {
    op: WorkbenchOp,
}
#[derive(Deserialize)]
#[serde(untagged)]
enum WorkbenchFrame {
    Query(WindowQuery),
    Close(CloseFrame),
    Batch(BatchFrame),
}
const SESSION_IO: crate::Error = crate::Error(
    "ARTIFACT_SESSION_IO",
    "Use one local stdin/stdout session. Start a new session after an invalid or interrupted request.",
);
const SESSION_LINE: u64 = 1024;
pub const SESSION_QUERIES: usize = 64;
pub const MAX_BATCH_WINDOWS: usize = 6;
// Leave room for the MCP structured + text envelope and transport fields.
// A bounded batch never evicts old evidence or returns a partial batch due
// to output framing; use smaller batches if the complete output cannot fit.
const BATCH_BYTES: usize = 3500;
fn write_frame(out: &mut impl Write, v: &Value) -> Result<()> {
    let text = v.to_string();
    if text.len() >= 8192 {
        return Err(LIMIT);
    }
    writeln!(out, "{text}")
        .and_then(|_| out.flush())
        .map_err(|_| SESSION_IO)
}
/// Reusable immutable, bounded index. The foreground CLI and the separately
/// authorized native MCP transport both use the same interval reducer.
pub struct TimelineWorkbench {
    scan: Scan,
    bytes: u64,
    served: usize,
    partial: bool,
    digest: Option<String>,
}
impl TimelineWorkbench {
    pub fn open(path: &str, mib: usize) -> Result<Self> {
        let (s, bytes) = scan(path, Self::scan_with_index(mib)?)?;
        Self::finish_open(s, bytes, None)
    }
    fn scan_with_index(mib: usize) -> Result<Scan> {
        Ok(Scan {
            index: Some(Index::new(mib)?),
            ..Scan::default()
        })
    }
    fn finish_open(s: Scan, bytes: u64, digest: Option<String>) -> Result<Self> {
        if s.index.is_none() {
            return Err(LIMIT);
        }
        let partial = base(&s, bytes)["status"] == "partial";
        Ok(Self {
            scan: s,
            bytes,
            served: 0,
            partial,
            digest,
        })
    }
    /// Hash exactly the bounded bytes passed to the parser, from one opened
    /// handle. No output/available index until the expected SHA-256, size
    /// and observed file metadata agree. The index never reopens the file.
    pub fn open_verified(
        path: &str,
        mib: usize,
        expected_bytes: u64,
        expected: &str,
    ) -> Result<Self> {
        if !(1..=large_input::BYTES).contains(&expected_bytes)
            || expected.len() != 64
            || !expected
                .bytes()
                .all(|b| b.is_ascii_digit() || matches!(b, b'a'..=b'f'))
        {
            return Err(INPUT);
        }
        let state = Self::scan_with_index(mib)?;
        let (mut file, bytes) = large_input::open(path)?;
        if bytes != expected_bytes {
            return Err(ARTIFACT_MISMATCH);
        }
        let before = file
            .metadata()
            .map_err(|_| FORMAT)?
            .modified()
            .map_err(|_| FORMAT)?;
        // One additional byte is sufficient to fence growth beyond the grant.
        // If parsing stops early, finish hashing the bounded stream before
        // classifying a malformed exactly-authorized artifact.
        let mut pinned = DigestStream {
            file: &mut file,
            hash: Sha256::new(),
            seen: 0,
            limit: bytes + 1,
        };
        let parsed = scan_reader(large_input::timeline_reader(&mut pinned), state);
        let mut tail = [0u8; 65536];
        while pinned.read(&mut tail).map_err(|_| FORMAT)? != 0 {}
        if pinned.seen != bytes
            || data_encoding::HEXLOWER.encode(&pinned.hash.finalize()) != expected
        {
            return Err(ARTIFACT_MISMATCH);
        }
        let after = file.metadata().map_err(|_| FORMAT)?;
        if after.len() != bytes || after.modified().map_err(|_| FORMAT)? != before {
            return Err(ARTIFACT_MISMATCH);
        }
        Self::finish_open(parsed?, bytes, Some(expected.to_owned()))
    }
    pub fn ready(&self) -> Result<Value> {
        let s = &self.scan;
        let index = s.index.as_ref().ok_or(LIMIT)?;
        let mut opened = base(s, self.bytes);
        threads(s, &mut opened);
        opened["schema"] = json!("traceglint.timeline-workbench.v1");
        opened["state"] = json!("ready");
        opened["index"] = json!({"sourceReads":1,"spans":index.spans,"blocks":index.blocks.len(),"payloadBytes":index.charged,"budgetBytes":index.budget,"maxQueries":SESSION_QUERIES,"immutableSnapshot":true,"blockOrder":"original"});
        if let Some(digest) = &self.digest {
            opened["verifiedRawSha256"] = json!(digest);
            opened["digestSource"] = json!("same-parse-stream");
        }
        Ok(opened)
    }
    fn window_evidence(&self, q: WindowQuery, sequence: usize, status: &Value) -> Result<Value> {
        let s = &self.scan;
        let mut w = Window::new(q.pid, q.tid, q.from_us, q.to_us)?;
        let (blocks, inspected) = s
            .index
            .as_ref()
            .ok_or(LIMIT)?
            .window(s.tracks.get(&(q.pid, q.tid)).map(|t| t.slot), &mut w)?;
        let mut o = json!({"status":status});
        window_result(s, &w, &mut o);
        o["workbench"] = json!({"sequence":sequence,"sourceReads":1,"candidateBlocks":blocks,"candidateSpans":inspected});
        Ok(o)
    }
    pub fn query(&mut self, pid: u32, tid: u32, from: u64, to: u64) -> Result<Value> {
        if self.served == SESSION_QUERIES {
            return Err(LIMIT);
        }
        let mut o = base(&self.scan, self.bytes);
        let window = self.window_evidence(
            WindowQuery {
                pid,
                tid,
                from_us: from,
                to_us: to,
            },
            self.served + 1,
            &o["status"],
        )?;
        for k in ["status", "window", "workbench"] {
            o[k] = window[k].clone();
        }
        self.served += 1;
        self.partial |= o["status"] == "partial";
        Ok(o)
    }
    /// Answer already-known windows with one compact response. All windows
    /// use the same immutable index and exactly the existing interval reducer;
    /// validate/deliver the batch as a unit, charging every individual window.
    pub fn query_batch(&mut self, windows: &[WindowQuery]) -> Result<Value> {
        if windows.is_empty()
            || windows.len() > MAX_BATCH_WINDOWS
            || windows.iter().any(|q| !q.bounded())
        {
            return Err(INPUT);
        }
        if self.served + windows.len() > SESSION_QUERIES {
            return Err(LIMIT);
        }
        let b = base(&self.scan, self.bytes);
        let mut results = Vec::with_capacity(windows.len());
        let mut partial = false;
        for (i, q) in windows.iter().enumerate() {
            let evidence = self.window_evidence(*q, self.served + i + 1, &b["status"])?;
            partial |= evidence["status"] == "partial";
            results.push(evidence);
        }
        let o = json!({"schema":"traceglint.timeline-batch.v1",
            "status":if partial{"partial"}else{"ok"},"fileBytes":b["fileBytes"],"recordCount":b["recordCount"],
            "unusableOrUnpaired":b["unusableOrUnpaired"],"threadCount":b["threadCount"],
            "sourceReads":1,"windows":results,
            "scope":b["scope"]});
        if o.to_string().len() > BATCH_BYTES {
            return Err(LIMIT);
        }
        if let Some(digest) = &self.digest {
            // Exact envelope bound for the verified/native MCP path too. Do
            // not consume a batch whose complete result cannot be returned.
            let mut wire = o.clone();
            wire["verifiedRawSha256"] = json!(digest);
            wire["remainingQueries"] = json!(SESSION_QUERIES);
            wire["state"] = json!("closed");
            let response = json!({"content":[{"type":"text","text":wire.to_string()}],"structuredContent":wire});
            if response.to_string().len() > 8192 {
                return Err(LIMIT);
            }
        }
        self.served += windows.len();
        self.partial |= partial;
        Ok(o)
    }
    pub fn closed(&self, reason: &str) -> Value {
        json!({"schema":"traceglint.timeline-workbench.v1","state":"closed","status":if self.partial{"partial"}else{"ok"},"queries":self.served,"reason":reason})
    }
}
struct DigestStream<'a> {
    file: &'a mut File,
    hash: Sha256,
    seen: u64,
    limit: u64,
}
impl Read for DigestStream<'_> {
    fn read(&mut self, b: &mut [u8]) -> std::io::Result<usize> {
        let limit = b.len().min((self.limit - self.seen) as usize);
        let n = self.file.read(&mut b[..limit])?;
        self.seen += n as u64;
        self.hash.update(&b[..n]);
        Ok(n)
    }
}
// Foreground, input/output only. Query messages have no path, browser,
// evaluator or capture authority. EOF or the query limit drops all memory.
pub fn workbench(
    path: &str,
    mib: usize,
    mut input: impl BufRead,
    mut output: impl Write,
) -> Result<Value> {
    let mut workbench = TimelineWorkbench::open(path, mib)?;
    write_frame(&mut output, &workbench.ready()?)?;
    let mut closed = "eof";
    while workbench.served < SESSION_QUERIES {
        let mut line = Vec::new();
        let n = input
            .by_ref()
            .take(SESSION_LINE + 1)
            .read_until(b'\n', &mut line)
            .map_err(|_| SESSION_IO)?;
        if n == 0 {
            break;
        }
        if n as u64 > SESSION_LINE || line.last() != Some(&b'\n') {
            return Err(INPUT);
        }
        let frame: WorkbenchFrame = serde_json::from_slice(&line).map_err(|_| INPUT)?;
        match frame {
            WorkbenchFrame::Query(q) => {
                let report = workbench.query(q.pid, q.tid, q.from_us, q.to_us)?;
                write_frame(&mut output, &report)?;
            }
            WorkbenchFrame::Batch(BatchFrame {
                op: BatchOp::Batch,
                windows,
            }) => {
                let report = workbench.query_batch(&windows)?;
                write_frame(&mut output, &report)?;
            }
            WorkbenchFrame::Close(CloseFrame {
                op: WorkbenchOp::Close,
            }) => {
                closed = "requested";
                break;
            }
        }
        if workbench.served == SESSION_QUERIES {
            closed = "query-limit"
        }
    }
    Ok(workbench.closed(closed))
}

#[cfg(test)]
mod reader_tests {
    use super::*;

    fn rundown(n: usize) -> String {
        format!(
            r#"{{"traceEvents":[{{"pid":1,"tid":2,"ph":"X","name":"RunTask","cat":"devtools.timeline","ts":10,"dur":20}},{{"pid":1,"tid":2,"ph":"I","name":"ScriptCatchup","cat":"disabled-by-default-devtools.v8-source-rundown-sources","ts":40,"args":{{"data":{{"source":"{}"}}}}}}]}}"#,
            "s".repeat(n)
        )
    }

    #[test]
    fn timeline_and_focus_catalog_ignore_bounded_source_rundown() {
        let text = rundown(348_874);
        let state = Scan {
            w: Some(Window::new(1, 2, 0, 80).unwrap()),
            ..Scan::default()
        };
        let s = scan_reader(large_input::timeline_reader(text.as_bytes()), state).unwrap();
        let w = s.w.as_ref().unwrap();
        let mut result = base(&s, text.len() as u64);
        window_result(&s, w, &mut result);
        assert_eq!(s.rows, 2);
        assert_eq!(w.max_piece, 20);
        assert!(!result.to_string().contains(&"s".repeat(80)));
        let catalog = Scan {
            profile_catalog: Some(crate::trace_cpu_stream::Catalog::default()),
            ..Scan::default()
        };
        assert_eq!(
            scan_reader(large_input::trace_reader(text.as_bytes()), catalog)
                .unwrap()
                .rows,
            2
        );
        let large_needed_field = text.replace("RunTask", &"q".repeat(256 * 1024 + 1));
        assert_eq!(
            scan_reader(
                large_input::trace_reader(large_needed_field.as_bytes()),
                Scan::default()
            )
            .err()
            .map(|e| e.0),
            Some(LIMIT.0)
        );
        // The original nested-record cap also rejects individually smaller
        // tokens that exceed one 512 KiB event in aggregate.
        let combined = text.replace(
            "\"data\":{",
            &format!("\"data\":{{\"other\":\"{}\",", "t".repeat(200_000)),
        );
        for bad in [rundown(512 * 1024), combined] {
            assert_eq!(
                scan_reader(
                    large_input::timeline_reader(bad.as_bytes()),
                    Scan::default()
                )
                .err()
                .map(|e| e.0),
                Some(LIMIT.0)
            );
        }
        for malformed in [
            text.replace("RunTask", "\\uD800"),
            text.replace("\"source\":", "\"source\" "),
        ] {
            assert_eq!(
                scan_reader(
                    large_input::timeline_reader(malformed.as_bytes()),
                    Scan::default()
                )
                .err()
                .map(|e| e.0),
                Some(FORMAT.0)
            );
        }
    }
}
