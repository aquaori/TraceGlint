//! Streaming Chrome Trace Event import. Explicit thread + absolute microsecond
//! window; a renderer, worker, compositor and CPU sampler are not interchangeable.
use crate::{
    Error, INPUT, Result,
    artifacts::{FILE, LIMIT},
};
use serde::{
    Deserializer,
    de::{self, DeserializeSeed, IgnoredAny, MapAccess, SeqAccess, Visitor},
};
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, HashMap},
    fmt,
    fs::File,
    io::{BufReader, Read},
    path::Path,
};
pub(crate) const FORMAT: Error = Error(
    "ARTIFACT_FORMAT",
    "The local artifact is malformed, incomplete, or exceeds this version's schema/record limits.",
);
type Thread = (u32, u32);
#[derive(Clone, Copy)]
struct Span {
    a: u64,
    b: u64,
    k: usize,
}
const KINDS: [&str; 18] = [
    "other-instrumented",
    "RunTask",
    "FunctionCall",
    "FireAnimationFrame",
    "EvaluateScript",
    "RunMicrotasks",
    "EventDispatch",
    "UpdateLayoutTree",
    "Layout",
    "Paint",
    "PrePaint",
    "RasterTask",
    "V8.Execute",
    "V8.GC",
    "TimerFire",
    "CompileScript",
    "ParseHTML",
    "MinorGC",
];
const MAX: usize = 200_000;
fn kind(n: &str) -> usize {
    KINDS.iter().position(|x| *x == n).unwrap_or(0)
}
#[derive(Default)]
struct Track {
    role: &'static str,
    spans: Vec<Span>,
    open: Vec<(u64, usize)>,
    gaps: u32,
    present: Vec<u64>,
    draw: Vec<u64>,
    callbacks: Vec<u64>,
    marks: Vec<(String, u64)>,
}
#[derive(Default)]
struct Cpu {
    tid: Option<u32>,
    start: Option<u64>,
    chunks: Vec<(u64, Vec<(u32, i64)>)>,
    nodes: HashMap<u32, (u32, String)>,
    gap: bool,
}
#[derive(Default)]
struct Trace {
    tracks: BTreeMap<Thread, Track>,
    cpu: BTreeMap<(u32, String), Cpu>,
    rows: usize,
    usable_rows: usize,
    invalid_rows: usize,
    stored: usize,
    samples: usize,
    cpu_nodes: usize,
}
fn safe(s: &str, n: usize) -> bool {
    !s.is_empty()
        && s.len() <= n
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._$-".contains(&b))
}
fn n(v: &Value) -> Option<u32> {
    v.as_u64().and_then(|x| u32::try_from(x).ok())
}
fn micros(v: &Value) -> Option<f64> {
    v.as_f64()
        .filter(|n| n.is_finite() && (0.0..=(1u64 << 53) as f64).contains(n))
}
fn tick(v: &Value) -> Option<u64> {
    micros(v).map(|v| v.round() as u64)
}
fn interval_end(start: &Value, duration: &Value) -> Option<u64> {
    let end = micros(start)? + micros(duration)?;
    (end <= (1u64 << 53) as f64).then(|| end.round() as u64)
}
impl Trace {
    fn add(&mut self, v: Value) -> Result<()> {
        self.rows += 1;
        if self.rows > MAX || self.stored > MAX || self.samples > MAX || self.cpu_nodes > 32_768 {
            return Err(LIMIT);
        }
        let name = v["name"].as_str().unwrap_or("");
        let ph = v["ph"].as_str().unwrap_or("");
        let cat = v["cat"].as_str().unwrap_or("");
        let (Some(pid), Some(tid)) = (n(&v["pid"]), n(&v["tid"])) else {
            self.invalid_rows += 1;
            return Ok(());
        };
        if self.tracks.len() >= 512 && !self.tracks.contains_key(&(pid, tid)) {
            return Err(LIMIT);
        }
        let t = self.tracks.entry((pid, tid)).or_default();
        if ph == "M"
            && name == "thread_name"
            && let Some(a) = v["args"]["name"].as_str()
        {
            self.usable_rows += 1;
            t.role = match a {
                "CrRendererMain" => "renderer-main",
                "CrBrowserMain" => "browser-main",
                "DedicatedWorker thread" => "dedicated-worker",
                "Compositor" => "compositor",
                "CrGpuMain" => "gpu-main",
                _ => "other",
            };
            return Ok(());
        }
        if ph.len() != 1 {
            self.invalid_rows += 1;
            t.gaps += 1;
            return Ok(());
        }
        let Some(ts) = tick(&v["ts"]) else {
            self.invalid_rows += 1;
            t.gaps += 1;
            return Ok(());
        };
        self.usable_rows += 1;
        if name.starts_with("tg.")
            && safe(name, 48)
            && cat.contains("blink.user_timing")
            && matches!(ph, "I" | "R" | "i")
        {
            if t.marks.len() < 512 {
                t.marks.push((name.into(), ts))
            } else {
                t.gaps += 1
            }
            return Ok(());
        }
        if name == "AnimationFrame::Presentation" && matches!(ph, "n" | "I") {
            t.present.push(ts);
            self.stored += 1;
            return Ok(());
        }
        if name == "DrawFrame" && ph == "I" {
            t.draw.push(ts);
            self.stored += 1;
            return Ok(());
        }
        if matches!(name, "Profile" | "ProfileChunk") && ph == "P" {
            let Some(id) = v["id"].as_str().filter(|s| safe(s, 32)) else {
                return Ok(());
            };
            if self.cpu.len() > 128 {
                return Err(LIMIT);
            }
            let c = self.cpu.entry((pid, id.into())).or_default();
            let d = &v["args"]["data"];
            if name == "Profile" {
                if c.start.is_some() {
                    c.gap = true
                }
                c.start = tick(&d["startTime"]);
                c.tid = Some(tid);
                return Ok(());
            }
            if let Some(nodes) = d["cpuProfile"]["nodes"].as_array() {
                for x in nodes {
                    let Some(id) = n(&x["id"]) else {
                        c.gap = true;
                        continue;
                    };
                    let p = n(&x["parent"]).unwrap_or(0);
                    let name = x["callFrame"]["functionName"]
                        .as_str()
                        .filter(|x| safe(x, 64))
                        .unwrap_or("");
                    if c.nodes.insert(id, (p, name.to_owned())).is_some() {
                        c.gap = true
                    }
                    self.cpu_nodes += 1;
                    if self.cpu_nodes > 32_768 {
                        return Err(LIMIT);
                    }
                }
            }
            let Some(samples) = d["cpuProfile"]["samples"].as_array() else {
                return Ok(());
            };
            let Some(delta) = d["timeDeltas"].as_array() else {
                if !samples.is_empty() {
                    c.gap = true
                }
                return Ok(());
            };
            if samples.len() != delta.len() {
                c.gap = true;
                return Ok(());
            }
            self.samples += samples.len();
            if self.samples > MAX {
                return Err(LIMIT);
            }
            let mut rows = Vec::with_capacity(samples.len());
            for (s, d) in samples.iter().zip(delta) {
                if let (Some(a), Some(b)) = (n(s), d.as_i64()) {
                    rows.push((a, b))
                } else {
                    c.gap = true
                }
            }
            c.chunks.push((ts, rows));
            return Ok(());
        }
        // Only timeline-instrumented nested spans participate in tree accounting.
        if !cat.split(',').any(|s| {
            matches!(
                s,
                "devtools.timeline" | "disabled-by-default-devtools.timeline" | "v8.execute"
            )
        }) {
            return Ok(());
        }
        let k = kind(name);
        match ph {
            "X" => {
                if let Some(e) = interval_end(&v["ts"], &v["dur"]) {
                    if name == "FireAnimationFrame" {
                        t.callbacks.push(ts)
                    }
                    t.spans.push(Span { a: ts, b: e, k });
                    self.stored += 1
                } else {
                    t.gaps += 1
                }
            }
            "B" => {
                if t.open.len() >= 128 {
                    return Err(LIMIT);
                }
                t.open.push((ts, k))
            }
            "E" => {
                if let Some((a, k)) = t.open.pop()
                    && ts >= a
                {
                    t.spans.push(Span { a, b: ts, k });
                    self.stored += 1
                } else {
                    t.gaps += 1
                }
            }
            _ => {}
        }
        Ok(())
    }
}
struct Rows<'a>(&'a mut Trace);
impl<'de> DeserializeSeed<'de> for Rows<'_> {
    type Value = ();
    fn deserialize<D: Deserializer<'de>>(self, d: D) -> std::result::Result<(), D::Error> {
        d.deserialize_seq(self)
    }
}
impl<'de> Visitor<'de> for Rows<'_> {
    type Value = ();
    fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str("traceEvents array")
    }
    fn visit_seq<A: SeqAccess<'de>>(self, mut a: A) -> std::result::Result<(), A::Error> {
        while let Some(event) =
            a.next_element_seed(crate::trace_input::Project::Event { cpu: true })?
        {
            self.0.add(event).map_err(|e| de::Error::custom(e.0))?
        }
        Ok(())
    }
}
struct Root;
impl<'de> Visitor<'de> for Root {
    type Value = Trace;
    fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str("Trace Event JSON")
    }
    fn visit_map<A: MapAccess<'de>>(self, mut a: A) -> std::result::Result<Trace, A::Error> {
        let mut t = Trace::default();
        let mut seen = false;
        while let Some(k) = a.next_key::<String>()? {
            if k == "traceEvents" {
                if seen {
                    return Err(de::Error::duplicate_field("traceEvents"));
                }
                a.next_value_seed(Rows(&mut t))?;
                seen = true
            } else {
                a.next_value::<IgnoredAny>()?;
            }
        }
        if !seen || t.usable_rows == 0 {
            return Err(de::Error::custom("missing events"));
        }
        Ok(t)
    }
}
pub(crate) fn open_bounded(path: &str) -> Result<BufReader<std::io::Take<File>>> {
    let p = Path::new(path);
    let file = File::open(p).map_err(|_| FILE)?;
    let m = file.metadata().map_err(|_| FILE)?;
    if !m.is_file() {
        return Err(FILE);
    }
    if m.len() > 32 << 20 {
        return Err(LIMIT);
    }
    Ok(BufReader::new(file.take((32 << 20) + 1)))
}
fn read(path: &str) -> Result<Trace> {
    // Keep the detailed import's 32 MiB file cap, while sharing the bounded
    // trace record reader and skipping irrelevant event fields in Rows.
    let mut d = serde_json::Deserializer::from_reader(crate::large_input::trace_reader(
        open_bounded(path)?,
    ));
    let x = d.deserialize_map(Root).map_err(|e| {
        if e.to_string().contains("ARTIFACT_LIMIT") {
            LIMIT
        } else {
            FORMAT
        }
    })?;
    d.end().map_err(|_| FORMAT)?;
    Ok(x)
}
pub fn index(path: &str) -> Result<Value> {
    let t = read(path)?;
    let mut items = Vec::new();
    let mut marks = Vec::new();
    let mut total = 0;
    let mut total_marks = 0;
    for ((pid, tid), tr) in &t.tracks {
        if !matches!(tr.role, "renderer-main" | "dedicated-worker" | "compositor")
            && tr.marks.is_empty()
            && tr.spans.is_empty()
            && tr.present.is_empty()
            && tr.draw.is_empty()
            && !t
                .cpu
                .iter()
                .any(|((p, _), v)| p == pid && v.tid == Some(*tid))
        {
            continue;
        }
        total += 1;
        if items.len() < 24 {
            items.push(json!({"pid":pid,"tid":tid,"role":tr.role,"instrumentedSpans":tr.spans.len(),"presentationEvents":tr.present.len(),"drawEvents":tr.draw.len(),"callbackEvents":tr.callbacks.len()}))
        }
        for (name, ts) in &tr.marks {
            total_marks += 1;
            if marks.len() < 32 {
                marks.push(json!({"pid":pid,"tid":tid,"name":name,"us":ts}))
            }
        }
    }
    Ok(
        json!({"status":if total==0||t.invalid_rows>0{"partial"}else{"ok"},"unusableRecordCount":t.invalid_rows,"format":"Chrome Trace Event JSON","timeUnit":"absolute microseconds; endpoints rounded to nearest 1 us","recordCount":t.rows,"listedThreads":items,"eligibleThreadCount":total,"threadsTruncated":total>24,"optInMarks":marks,"marksTruncated":total_marks>32,"markScope":"bounded tg.* User Timing names; no URLs or raw JS output","cpuProfileStreams":t.cpu.len()}),
    )
}
#[derive(Clone)]
struct Item {
    a: u64,
    b: u64,
    k: usize,
    child: u64,
    parent: Option<usize>,
}
fn gap(xs: &[u64], lo: u64, hi: u64) -> Value {
    let mut v: Vec<_> = xs
        .iter()
        .copied()
        .filter(|x| *x >= lo && *x <= hi)
        .collect();
    v.sort_unstable();
    v.dedup();
    let best = v.windows(2).max_by_key(|w| w[1] - w[0]);
    best.map_or(
        Value::Null,
        |w| json!({"fromUs":w[0],"toUs":w[1],"intervalUs":w[1]-w[0],"pointsInWindow":v.len()}),
    )
}
pub fn window(
    path: &str,
    pid: u32,
    tid: u32,
    lo: u64,
    hi: u64,
    symbol: Option<&str>,
) -> Result<Value> {
    if hi <= lo || hi - lo > 120_000_000 || symbol.is_some_and(|s| !safe(s, 64)) {
        return Err(INPUT);
    }
    let t = read(path)?;
    let tr = t.tracks.get(&(pid, tid)).ok_or(FORMAT)?;
    let mut spans = tr
        .spans
        .iter()
        .filter(|v| v.a < hi && v.b > lo && v.b > v.a)
        .copied()
        .collect::<Vec<_>>();
    // Preserve original containment at clipping boundaries.
    spans.sort_unstable_by_key(|s| (s.a, std::cmp::Reverse(s.b), s.k));
    let mut stack = Vec::<usize>::new();
    let mut tree = Vec::<Item>::new();
    let mut crossing = 0;
    let mut busiest = 0;
    let mut longest = None;
    // Interval union is independent of nested call-tree recovery. Crossing spans
    // still contribute their observed time even when self-time is not assignable.
    let mut union = 0u64;
    let mut frontier = lo;
    let boundary_gaps = tr.gaps + tr.open.iter().filter(|(a, _)| *a < hi).count() as u32;
    let mut skipped_kinds = [(0u64, 0u32); 18];
    for s in spans {
        let a = s.a.max(lo);
        let b = s.b.min(hi);
        union += b.saturating_sub(frontier.max(a));
        frontier = frontier.max(b);
        if s.k == 1 && b - a > busiest {
            busiest = b - a;
            longest = Some((a, b))
        }
        while stack.last().is_some_and(|i| tree[*i].b <= a) {
            stack.pop();
        }
        let parent = stack.last().copied();
        if parent.is_some_and(|i| tree[i].b < b) {
            crossing += 1;
            skipped_kinds[s.k].0 += b - a;
            skipped_kinds[s.k].1 += 1;
            continue;
        }
        if let Some(i) = parent {
            tree[i].child += b - a
        }
        if stack.len() > 256 {
            return Err(LIMIT);
        }
        stack.push(tree.len());
        tree.push(Item {
            a,
            b,
            k: s.k,
            child: 0,
            parent,
        })
    }
    let mut stats = [(0u64, 0u64, 0u32); 18];
    let mut calls = HashMap::<(usize, usize), (u64, u64, u32)>::new();
    for x in &tree {
        let d = x.b - x.a;
        let own = d.saturating_sub(x.child);
        let st = &mut stats[x.k];
        st.0 += d;
        st.1 += own;
        st.2 += 1;
        if let Some(i) = x.parent {
            let e = calls.entry((tree[i].k, x.k)).or_default();
            e.0 += d;
            e.1 += own;
            e.2 += 1
        }
    }
    for (s, (duration, count)) in stats.iter_mut().zip(skipped_kinds) {
        s.0 += duration;
        s.2 += count;
    }
    let complete_tree = crossing == 0 && boundary_gaps == 0;
    let mut order = (0..KINDS.len())
        .filter(|i| stats[*i].2 > 0)
        .collect::<Vec<_>>();
    order.sort_by_key(|i| std::cmp::Reverse(stats[*i].1));
    let cost=order.into_iter().take(8).map(|i|json!({"type":KINDS[i],"inclusiveUs":stats[i].0,"instrumentedSelfUs":if complete_tree{Some(stats[i].1)}else{None},"calls":stats[i].2})).collect::<Vec<_>>();
    let mut edges = calls.into_iter().collect::<Vec<_>>();
    edges.sort_by_key(|v| std::cmp::Reverse(v.1.0));
    let order = |x: &((usize, usize), (u64, u64, u32))| json!({"caller":KINDS[x.0.0],"callee":KINDS[x.0.1],"inclusiveUs":x.1.0,"selfUs":if complete_tree{Some(x.1.1)}else{None},"calls":x.1.2});
    let down = edges.iter().take(8).map(order).collect::<Vec<_>>();
    edges.sort_by_key(|v| std::cmp::Reverse(v.1.1));
    let up = edges.iter().take(8).map(order).collect::<Vec<_>>();
    let mut profiles = Vec::new();
    for ((p, id), c) in t
        .cpu
        .iter()
        .filter(|((p, _), c)| *p == pid && c.tid == Some(tid))
    {
        let mut gap = c.gap;
        let mut clock = c.start.unwrap_or(0);
        let mut chunks = c.chunks.iter().collect::<Vec<_>>();
        chunks.sort_by_key(|r| r.0);
        let mut bins = HashMap::<u32, u64>::new();
        let mut leaf_sum = 0;
        let mut symbol_leaf = 0;
        let mut symbol_inc = 0;
        let mut points = 0;
        let mut samples = Vec::new();
        let mut negative = 0;
        for (_, rows) in chunks {
            for &(leaf, delta) in rows {
                if delta < 0 {
                    negative += 1
                }
                clock = clock.checked_add_signed(delta).ok_or(FORMAT)?;
                samples.push((clock, leaf));
            }
        }
        samples.sort_by_key(|v| v.0);
        clock = c.start.unwrap_or(0);
        for (end, leaf) in samples {
            if end < clock {
                gap = true;
                continue;
            }
            let d = end.min(hi).saturating_sub(clock.max(lo));
            clock = end;
            if d == 0 {
                continue;
            }
            points += 1;
            leaf_sum += d;
            *bins.entry(leaf).or_default() += d;
            let mut node = leaf;
            let mut matched = false;
            let mut depth = 0;
            while node != 0 && depth < 256 {
                depth += 1;
                let Some((parent, name)) = c.nodes.get(&node) else {
                    gap = true;
                    break;
                };
                if symbol == Some(name.as_str()) {
                    if node == leaf {
                        symbol_leaf += d
                    }
                    matched = true
                }
                node = *parent;
            }
            if depth >= 256 {
                gap = true
            }
            if matched {
                symbol_inc += d
            }
        }
        let mut sorted = bins.into_iter().collect::<Vec<_>>();
        sorted.sort_by_key(|r| std::cmp::Reverse(r.1));
        let hot = sorted
            .into_iter()
            .take(5)
            .map(|(id, us)| {
                let mut n = id;
                let mut path = vec![];
                for _ in 0..12 {
                    if n == 0 {
                        break;
                    }
                    path.push(n);
                    let Some(v) = c.nodes.get(&n) else { break };
                    n = v.0
                }
                json!({"leafNode":id,"leafToRoot":path,"stackTruncated":n!=0,"estimateUs":us})
            })
            .collect::<Vec<_>>();
        profiles.push(json!({"profile":id,"pid":p,"samplesInWindow":points,"weightedIntervalUs":leaf_sum,"sampleTimingOrStackGap":gap,"nonmonotonicSampleDeltas":negative,"selectedSymbol":symbol,"symbolSelfEstimatedUs":symbol.map(|_|symbol_leaf),"symbolInclusiveEstimatedUs":symbol.map(|_|symbol_inc),"hottestSampledStacks":hot}));
    }
    // The line sweep above includes every clipped known span.
    let data = !tree.is_empty()
        || profiles
            .iter()
            .any(|v| v["samplesInWindow"].as_u64().unwrap_or(0) > 0)
        || tr
            .present
            .iter()
            .chain(&tr.draw)
            .any(|x| *x >= lo && *x <= hi);
    Ok(
        json!({"status":if data&&complete_tree{"ok"}else{"partial"},"timeResolution":"endpoints rounded to nearest microsecond; sub-microsecond durations may round to zero","thread":{"pid":pid,"tid":tid,"role":tr.role},"window":{"fromUs":lo,"toUs":hi},"observedInstrumentedWallUnionUs":union,"largestClippedRunTask":longest.map(|(a,b)|json!({"fromUs":a,"toUs":b,"us":b-a})),
 "frameTiming":{"presentationInterval":gap(&tr.present,lo,hi),"compositorDrawInterval":gap(&tr.draw,lo,hi),"rAFCallbackStartInterval":gap(&tr.callbacks,lo,hi),"meaning":"Intervals between same-thread events, not individual render CPU time; missing event tracks are unknown."},
 "instrumentedCost":cost,"topDownEdges":down,"bottomUpEdges":up,"overlappingUnnestedSlices":crossing,"trackBoundaryGaps":boundary_gaps,"openBeginsOnTrack":tr.open.len(),
 "cpuProfiles":profiles,"meaning":"Clipped instrumented inclusive times can overlap across nesting. Self is exclusive relative to captured children, not JS CPU time. Sample-weighted symbol times are separate estimates."}),
    )
}
