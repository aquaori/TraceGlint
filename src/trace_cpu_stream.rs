//! Large-scene CPU projection. Never imports trace rows, all sampled stacks or file paths into RAM.
//! A first pass bounds profile node dictionaries and builds per-chunk clocks; a second retains
//! only samples in the requested window and the earliest succeeding endpoint.
//! Optional hotspot discovery projects bounded identifier-like function names
//! from the selected profile only; the ordinary exact-symbol path retains none.
use crate::{INPUT, Result, artifacts::LIMIT, large_input, trace::FORMAT};
use serde::{
    Deserialize, Deserializer,
    de::{self, DeserializeSeed, IgnoredAny, MapAccess, SeqAccess, Visitor},
};
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, HashMap},
    fmt,
    fs::File,
};
const ROWS: usize = 8_000_000;
const MAX_CHUNKS: usize = 65536;
const MAX_NODES: usize = 131072;
const MAX_POINTS: usize = 262144;
fn safe(s: &str, n: usize) -> bool {
    !s.is_empty()
        && s.len() <= n
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._$-".contains(&b))
}
fn tick(v: f64) -> Option<u64> {
    (v.is_finite() && (0.0..=(1u64 << 53) as f64).contains(&v)).then(|| v.round() as u64)
}
#[derive(Deserialize)]
struct Row {
    pid: Option<u32>,
    tid: Option<u32>,
    ts: Option<f64>,
    ph: Option<String>,
    name: Option<String>,
    id: Option<Value>,
    args: Option<Value>,
}
#[derive(Default, Deserialize)]
struct Frame {
    #[serde(default, rename = "functionName")]
    name: String,
}
#[derive(Deserialize)]
struct Node {
    id: u32,
    #[serde(default)]
    parent: u32,
    #[serde(default, rename = "callFrame")]
    frame: Frame,
}
#[derive(Default, Deserialize)]
struct Cpu {
    #[serde(default)]
    nodes: Vec<Node>,
    #[serde(default)]
    samples: Vec<u32>,
}
#[derive(Default, Deserialize)]
struct Data {
    #[serde(rename = "startTime")]
    start: Option<f64>,
    #[serde(rename = "cpuProfile")]
    cpu: Option<Cpu>,
    #[serde(default, rename = "timeDeltas")]
    deltas: Vec<i64>,
}
#[derive(Deserialize)]
struct Args {
    data: Data,
}
impl Row {
    fn key(&self) -> Option<(u32, &str)> {
        if self.ph.as_deref() != Some("P")
            || !matches!(self.name.as_deref(), Some("Profile" | "ProfileChunk"))
        {
            return None;
        }
        let s = self.id.as_ref()?.as_str()?;
        safe(s, 32).then_some((self.pid?, s))
    }
    fn data(&self) -> Result<Data> {
        let projected = self.args.as_ref().ok_or(FORMAT)?;
        Args::deserialize(projected)
            .map(|d| d.data)
            .map_err(|_| FORMAT)
    }
}
struct Events<'a, F>(&'a mut F, bool);
struct Root<'a, F>(&'a mut F, bool);
impl<'de, F: FnMut(Row, usize) -> Result<()>> DeserializeSeed<'de> for Events<'_, F> {
    type Value = ();
    fn deserialize<D: Deserializer<'de>>(self, d: D) -> std::result::Result<(), D::Error> {
        d.deserialize_seq(self)
    }
}
impl<'de, F: FnMut(Row, usize) -> Result<()>> Visitor<'de> for Events<'_, F> {
    type Value = ();
    fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str("events")
    }
    fn visit_seq<A: SeqAccess<'de>>(self, mut a: A) -> std::result::Result<(), A::Error> {
        let mut i = 0;
        while let Some(projected) =
            a.next_element_seed(crate::trace_input::Project::Event { cpu: self.1 })?
        {
            let row = Row::deserialize(&projected).map_err(de::Error::custom)?;
            i += 1;
            if i > ROWS {
                return Err(de::Error::custom("ARTIFACT_LIMIT"));
            }
            (self.0)(row, i).map_err(|e| de::Error::custom(e.0))?
        }
        Ok(())
    }
}
impl<'de, F: FnMut(Row, usize) -> Result<()>> Visitor<'de> for Root<'_, F> {
    type Value = ();
    fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str("trace")
    }
    fn visit_map<A: MapAccess<'de>>(self, mut a: A) -> std::result::Result<(), A::Error> {
        let mut seen = false;
        while let Some(k) = a.next_key::<String>()? {
            if k == "traceEvents" {
                if seen {
                    return Err(de::Error::duplicate_field("traceEvents"));
                }
                seen = true;
                a.next_value_seed(Events(self.0, self.1))?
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
fn rows(f: &mut File, cpu: bool, mut fun: impl FnMut(Row, usize) -> Result<()>) -> Result<()> {
    large_input::rewind(f)?;
    let mut d = serde_json::Deserializer::from_reader(large_input::reader(f));
    d.deserialize_map(Root(&mut fun, cpu))
        .map_err(large_input::error)?;
    d.end().map_err(large_input::error)
}
/// Same profile identity and bounded catalog for explicit and auto-selected
/// performance analysis. A profile with ambiguous or absent start ownership
/// cannot be automatically assigned to any renderer thread.
#[derive(Default)]
pub(crate) struct Catalog {
    all: BTreeMap<(u32, String), (Option<u32>, u64, u64)>,
    unusable: u64,
}
impl Catalog {
    pub(crate) fn record(
        &mut self,
        pid: Option<u32>,
        tid: Option<u32>,
        name: &str,
        id: Option<&Value>,
    ) -> Result<()> {
        let Some((p, id)) = pid.zip(id.and_then(Value::as_str).filter(|s| safe(s, 32))) else {
            self.unusable += 1;
            return Ok(());
        };
        let key = (p, id.to_owned());
        if !self.all.contains_key(&key) && self.all.len() >= 128 {
            return Err(LIMIT);
        }
        let e = self.all.entry(key).or_default();
        if name == "Profile" {
            if e.1 == 0 {
                e.0 = tid;
            } else if e.0 != tid {
                e.0 = None;
            }
            e.1 += 1;
        } else {
            e.2 += 1;
        }
        Ok(())
    }
    pub(crate) fn select(&self, pid: u32, tid: u32) -> Value {
        let mut possible = Vec::new();
        let mut uncertain = 0;
        for ((p, id), (owner, starts, chunks)) in &self.all {
            if *p != pid {
                continue;
            }
            if *owner == Some(tid) && *starts == 1 && *chunks > 0 {
                possible.push(id.as_str());
            } else if owner.is_none() || *owner == Some(tid) {
                uncertain += 1;
            }
        }
        let selected = possible.len() == 1 && uncertain == 0 && self.unusable == 0;
        json!({"status":if selected{"ok"}else{"partial"},"reason":if selected{None}else if self.unusable>0||uncertain>0{Some("unattributable-profile-evidence")}else if possible.is_empty(){Some("no-profile-for-recorded-thread")}else{Some("multiple-profiles-for-recorded-thread")},
            "profile":if selected{Some(possible[0])}else{None},"candidateCount":possible.len(),"uncertainSameProcess":uncertain,"unusableProfileRows":self.unusable,"candidates":possible.into_iter().take(4).collect::<Vec<_>>()})
    }
}
pub fn list(path: &str) -> Result<Value> {
    let (mut file, bytes) = large_input::open(path)?;
    let mut catalog = Catalog::default();
    rows(&mut file, false, |r, _| {
        if r.ph.as_deref() == Some("P")
            && matches!(r.name.as_deref(), Some("Profile" | "ProfileChunk"))
        {
            catalog.record(r.pid, r.tid, r.name.as_deref().unwrap(), r.id.as_ref())?;
        }
        Ok(())
    })?;
    let all = catalog.all;
    let complete = all.values().all(|v| v.0.is_some() && v.1 == 1 && v.2 > 0);
    Ok(
        json!({"status":if complete&&!all.is_empty()&&catalog.unusable==0{"ok"}else{"partial"},"fileBytes":bytes,"profileCount":all.len(),"listed":all.iter().take(32).map(|((p,id),(t,n,c))|json!({"pid":p,"recordedThread":t,"profile":id,"starts":n,"chunks":c})).collect::<Vec<_>>(),"truncated":all.len()>32,"scope":"Profile identifiers originate in this file, not a browser connection."}),
    )
}
fn disclosed_symbol(s: &str) -> bool {
    if !safe(s, 64)
        || !s.as_bytes()[0].is_ascii_alphabetic() && !matches!(s.as_bytes()[0], b'_' | b'$')
        || crate::projection::sensitive(s)
    {
        return false;
    }
    let lower = s.to_ascii_lowercase();
    ![
        "secret",
        "token",
        "credential",
        "cookie",
        "authorization",
        "session",
    ]
    .iter()
    .any(|k| lower.contains(k))
}
#[derive(Default)]
struct Hotspots {
    pool: String,
    names: HashMap<u32, (usize, usize)>,
    costs: HashMap<u32, (u64, u64)>,
    unlabeled_leaf: u64,
}
impl Hotspots {
    fn name(&mut self, id: u32, s: &str) {
        if disclosed_symbol(s) {
            let offset = self.pool.len();
            self.pool.push_str(s);
            self.names.insert(id, (offset, s.len()));
        }
    }
    fn sample(&mut self, id: u32, us: u64, leaf: bool) {
        if self.names.contains_key(&id) {
            let cost = self.costs.entry(id).or_default();
            if leaf {
                cost.0 += us;
            }
            cost.1 += us;
        } else if leaf {
            self.unlabeled_leaf += us;
        }
    }
    fn rank(&self, by_self: bool) -> Vec<Value> {
        let mut rows = self
            .costs
            .iter()
            .filter(|(_, (s, _))| !by_self || *s > 0)
            .collect::<Vec<_>>();
        rows.sort_unstable_by_key(|(id, (s, i))| {
            (std::cmp::Reverse(if by_self { *s } else { *i }), **id)
        });
        rows.into_iter().take(8).map(|(id,(s,i))| {
            let (offset,len) = self.names[id];
            json!({"node":id,"functionName":&self.pool[offset..offset+len],"selfEstimatedUs":s,"inclusiveEstimatedUs":i})
        }).collect()
    }
}
pub fn window(
    path: &str,
    pid: u32,
    tid: u32,
    id: &str,
    lo: u64,
    hi: u64,
    symbol: &str,
) -> Result<Value> {
    analyze(path, pid, tid, id, lo, hi, Some(symbol))
}
pub fn hotspots(path: &str, pid: u32, tid: u32, id: &str, lo: u64, hi: u64) -> Result<Value> {
    analyze(path, pid, tid, id, lo, hi, None)
}
fn analyze(
    path: &str,
    pid: u32,
    tid: u32,
    id: &str,
    lo: u64,
    hi: u64,
    symbol: Option<&str>,
) -> Result<Value> {
    let (mut f, bytes) = large_input::open(path)?;
    analyze_file(&mut f, bytes, (pid, tid, id), (lo, hi), symbol)
}
/// Reuse the caller's already-open local trace handle through each pass.
/// Automatic discovery never reopens a pathname between related observations.
pub(crate) fn analyze_file(
    f: &mut File,
    bytes: u64,
    profile: (u32, u32, &str),
    window: (u64, u64),
    symbol: Option<&str>,
) -> Result<Value> {
    analyze_file_counted(f, bytes, profile, window, symbol, &mut 0)
}

/// Count actual attempted scan passes for focus, including a CPU-only
/// rejection before a later pass. The timeline result has independent evidence.
pub(crate) fn analyze_file_counted(
    f: &mut File,
    bytes: u64,
    profile: (u32, u32, &str),
    window: (u64, u64),
    symbol: Option<&str>,
    reads: &mut u64,
) -> Result<Value> {
    let (pid, tid, id) = profile;
    let (lo, hi) = window;
    if !safe(id, 32) || symbol.is_some_and(|s| !safe(s, 64)) || hi <= lo || hi - lo > 120_000_000 {
        return Err(INPUT);
    }
    let before = f
        .metadata()
        .map_err(|_| FORMAT)?
        .modified()
        .map_err(|_| FORMAT)?;
    let mut origin = None;
    let mut owner = None;
    let mut gap = false;
    let mut chunks = Vec::new();
    let mut nodes = HashMap::<u32, (u32, bool)>::new();
    let mut names = symbol.is_none().then(Hotspots::default);
    let mut all_samples = 0u64;
    let mut negative = 0u64;
    *reads += 1;
    rows(f, true, |r, ord| {
        if r.key() != Some((pid, id)) {
            return Ok(());
        }
        let d = r.data()?;
        if r.name.as_deref() == Some("Profile") {
            if origin.is_some() {
                gap = true
            }
            origin = d.start.and_then(tick);
            owner = r.tid;
            return Ok(());
        }
        let Some(stamp) = r.ts.and_then(tick) else {
            gap = true;
            return Ok(());
        };
        if chunks.len() >= MAX_CHUNKS {
            return Err(LIMIT);
        }
        let cpu = d.cpu.unwrap_or_default();
        for n in cpu.nodes {
            if nodes.len() >= MAX_NODES {
                return Err(LIMIT);
            }
            if n.id == 0
                || nodes
                    .insert(n.id, (n.parent, symbol.is_some_and(|s| n.frame.name == s)))
                    .is_some()
            {
                gap = true
            } else if let Some(h) = &mut names {
                h.name(n.id, &n.frame.name);
            }
        }
        if cpu.samples.len() != d.deltas.len() {
            gap = true;
            return Ok(());
        }
        all_samples = all_samples
            .checked_add(cpu.samples.len() as u64)
            .ok_or(LIMIT)?;
        if all_samples > 32_000_000 {
            return Err(LIMIT);
        }
        let mut delta = 0i64;
        for v in d.deltas {
            if v < 0 {
                negative += 1
            }
            delta = delta.checked_add(v).ok_or(FORMAT)?
        }
        chunks.push((stamp, ord, delta));
        Ok(())
    })?;
    let unknown = |why: &str| {
        if symbol.is_none() {
            json!({"schema":"traceglint.streaming-cpu-hotspots.v1","status":"partial","reason":why,"profile":id,"pid":pid,"tid":tid,"fileBytes":bytes,"weightedIntervalUs":null,"topSelf":null,"topInclusive":null})
        } else {
            json!({"status":"partial","reason":why,"profile":id,"pid":pid,"tid":tid,"fileBytes":bytes,"symbolSelfEstimatedUs":null,"symbolInclusiveEstimatedUs":null,"weightedIntervalUs":null})
        }
    };
    let Some(start) = origin else {
        return Ok(unknown("missing usable profile start"));
    };
    if owner != Some(tid) {
        return Ok(unknown(
            "profile not bound to the requested recorded thread",
        ));
    }
    if gap {
        return Ok(unknown(
            "duplicate/invalid profile header, node or chunk; clock not reliable",
        ));
    }
    chunks.sort_unstable_by_key(|(s, o, _)| (*s, *o));
    let mut times = HashMap::new();
    let mut clk = start;
    for (i, (_, ord, delta)) in chunks.iter().enumerate() {
        times.insert(*ord, (clk, i));
        clk = clk.checked_add_signed(*delta).ok_or(FORMAT)?
    }
    let mut points = Vec::<(u64, usize, usize, u32)>::new();
    let mut later = None;
    *reads += 1;
    rows(f, true, |r, ord| {
        let Some(&(mut clk, rank)) = times.get(&ord) else {
            return Ok(());
        };
        let d = r.data()?;
        let cpu = d.cpu.unwrap_or_default();
        for (j, (&leaf, &delta)) in cpu.samples.iter().zip(&d.deltas).enumerate() {
            clk = clk.checked_add_signed(delta).ok_or(FORMAT)?;
            if clk < start {
                gap = true;
                continue;
            }
            if clk <= lo {
                continue;
            }
            let x = (clk, rank, j, leaf);
            if clk <= hi {
                if points.len() >= MAX_POINTS {
                    return Err(LIMIT);
                }
                points.push(x)
            } else if later.is_none_or(|t| x < t) {
                later = Some(x)
            }
        }
        Ok(())
    })?;
    if let Some(x) = later {
        points.push(x)
    }
    points.sort_unstable();
    let mut boundary = lo.max(start);
    let mut total = 0;
    let mut self_us = 0;
    let mut inclusive = 0;
    let mut count = 0u64;
    let mut bins = BTreeMap::<u32, u64>::new();
    for (end, _, _, leaf) in points {
        let d = end.min(hi).saturating_sub(boundary);
        boundary = boundary.max(end);
        if d == 0 {
            continue;
        }
        total += d;
        count += 1;
        *bins.entry(leaf).or_default() += d;
        let (mut cur, mut hit, mut steps) = (leaf, false, 0);
        while cur != 0 && steps < 256 {
            let Some(&(parent, matches)) = nodes.get(&cur) else {
                gap = true;
                break;
            };
            if let Some(h) = &mut names {
                h.sample(cur, d, cur == leaf);
            }
            if matches {
                hit = true;
                if cur == leaf {
                    self_us += d
                }
            }
            cur = parent;
            steps += 1
        }
        if cur != 0 || leaf == 0 {
            gap = true
        }
        if hit {
            inclusive += d
        }
    }
    let mut hot = bins.into_iter().collect::<Vec<_>>();
    hot.sort_unstable_by_key(|(node, cost)| (std::cmp::Reverse(*cost), *node));
    let hot=hot.into_iter().take(8).map(|(leaf,cost)|{let mut path=Vec::new();let mut cur=leaf;while cur!=0&&path.len()<16{path.push(cur);let Some(n)=nodes.get(&cur)else{break};cur=n.0}json!({"leafNode":leaf,"weightedUs":cost,"leafToRootNodeIds":path,"pathIncomplete":cur!=0})}).collect::<Vec<_>>();
    let meta = f.metadata().map_err(|_| FORMAT)?;
    if meta.len() != bytes || meta.modified().map_err(|_| FORMAT)? != before {
        return Err(FORMAT);
    }
    let usable = !gap && count > 0;
    if let Some(h) = names {
        let named = usable && !h.costs.is_empty();
        return Ok(
            json!({"schema":"traceglint.streaming-cpu-hotspots.v1","status":if named{"ok"}else{"partial"},"reason":if !usable{Some("sample/stack evidence incomplete")}else if !named{Some("no eligible sampled function names")}else{None},
            "pid":pid,"tid":tid,"profile":id,"fileBytes":bytes,"fromUs":lo,"toUs":hi,"weightedSamplesInWindow":count,"weightedIntervalUs":usable.then_some(total),"topSelf":named.then(||h.rank(true)),"topInclusive":named.then(||h.rank(false)),
            "unlabeledLeafUs":usable.then_some(h.unlabeled_leaf),"eligibleNamedNodes":h.names.len(),"sampledNamedNodes":usable.then_some(h.costs.len()),"nameBytes":h.pool.len(),
            "meaning":"Profile-local nodes, not unique JavaScript functions; inclusive costs overlap. Identifier-like names only; no URLs, scripts or values. Missing/withheld names are not zero cost."}),
        );
    }
    Ok(
        json!({"schema":"traceglint.streaming-cpu-window.v1","status":if usable{"ok"}else{"partial"},"fileBytes":bytes,"pid":pid,"tid":tid,"profile":id,"fromUs":lo,"toUs":hi,"clockOriginUs":start,"chunks":chunks.len(),"profileNodes":nodes.len(),"allProfileSamples":all_samples,"weightedSamplesInWindow":count,"negativeDeltas":negative,"weightedIntervalUs":(count>0).then_some(total),"symbol":symbol,"symbolSelfEstimatedUs":usable.then_some(self_us),"symbolInclusiveEstimatedUs":usable.then_some(inclusive),"hottestSampledStacks":hot,"meaning":"Sample-weighted interval estimate, not instrumented wall time. Stack IDs are local to this profile; only the requested exact symbol is matched. Unknown stack/clock prevents a symbol cost claim."}),
    )
}
