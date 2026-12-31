//! Actual V8 heap graph, with explicit graph policy and bounded iterative
//! traversal. Never output snapshot strings, values, URLs, or debugger handles.
use crate::{
    INPUT, Result,
    artifacts::LIMIT,
    trace::{FORMAT, open_bounded},
};
use serde::{
    Deserializer,
    de::{self, DeserializeSeed, IgnoredAny, MapAccess, SeqAccess, Visitor},
};
use serde_json::{Value, json};
use std::{collections::VecDeque, fmt};
const N: usize = 220_000;
const E: usize = 800_000;
const NONE: u32 = u32::MAX;
const LABEL: [&str; 12] = [
    "redacted",
    "selected-constructor",
    "GC roots",
    "global handles",
    "window",
    "event target",
    "event listener",
    "closure context",
    "map",
    "array",
    "debugger/inspector",
    "conditional weak collection",
];
fn label(s: &str, w: &str) -> u8 {
    if s == w {
        1
    } else if s == "(GC roots)" {
        2
    } else if s == "(Global handles)" {
        3
    } else if s == "Window" || s.starts_with("Window /") {
        4
    } else if s == "EventTarget" {
        5
    } else if s.contains("EventListener") {
        6
    } else if s == "system / Context" || s == "Context" {
        7
    } else if s == "Map" || s == "system / OrderedHashMap" {
        8
    } else if s == "Array" {
        9
    } else if s.contains("Inspector") || s.starts_with("(Debugger") {
        10
    } else if s.contains("part of key") || s.contains("part of value") {
        11
    } else {
        0
    }
}
struct Numbers(usize);
impl<'de> DeserializeSeed<'de> for Numbers {
    type Value = Vec<u64>;
    fn deserialize<D: Deserializer<'de>>(self, d: D) -> std::result::Result<Self::Value, D::Error> {
        d.deserialize_seq(self)
    }
}
impl<'de> Visitor<'de> for Numbers {
    type Value = Vec<u64>;
    fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str("bounded unsigned integers")
    }
    fn visit_seq<A: SeqAccess<'de>>(self, mut a: A) -> std::result::Result<Self::Value, A::Error> {
        let mut out = Vec::new();
        while let Some(n) = a.next_element::<u64>()? {
            if out.len() >= self.0 {
                return Err(de::Error::custom("ARTIFACT_LIMIT"));
            }
            out.push(n)
        }
        Ok(out)
    }
}
struct Labels<'a>(&'a str);
impl<'de> DeserializeSeed<'de> for Labels<'_> {
    type Value = Vec<u8>;
    fn deserialize<D: Deserializer<'de>>(self, d: D) -> std::result::Result<Self::Value, D::Error> {
        d.deserialize_seq(self)
    }
}
impl<'de> Visitor<'de> for Labels<'_> {
    type Value = Vec<u8>;
    fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str("string table")
    }
    fn visit_seq<A: SeqAccess<'de>>(self, mut a: A) -> std::result::Result<Self::Value, A::Error> {
        let mut o = Vec::new();
        while let Some(v) = a.next_element::<String>()? {
            if o.len() >= E || v.len() > 4 << 20 {
                return Err(de::Error::custom("ARTIFACT_LIMIT"));
            }
            o.push(label(&v, self.0))
        }
        Ok(o)
    }
}
#[derive(Default)]
struct Raw {
    h: Value,
    n: Vec<u64>,
    e: Vec<u64>,
    s: Vec<u8>,
}
struct Root<'a>(&'a str);
impl<'de> Visitor<'de> for Root<'_> {
    type Value = Raw;
    fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str("V8 heap snapshot")
    }
    fn visit_map<A: MapAccess<'de>>(self, mut a: A) -> std::result::Result<Raw, A::Error> {
        let mut r = Raw::default();
        let mut fields = 0usize;
        while let Some(k) = a.next_key::<String>()? {
            let bit = match k.as_str() {
                "snapshot" => 1,
                "nodes" => 2,
                "edges" => 4,
                "strings" => 8,
                _ => 0,
            };
            if fields & bit != 0 {
                return Err(de::Error::custom("duplicate heap key"));
            }
            fields |= bit;
            match bit {
                1 => r.h = a.next_value()?,
                2 => r.n = a.next_value_seed(Numbers(N * 8))?,
                4 => r.e = a.next_value_seed(Numbers(E * 3))?,
                8 => r.s = a.next_value_seed(Labels(self.0))?,
                _ => {
                    a.next_value::<IgnoredAny>()?;
                }
            }
        }
        if fields != 15 {
            return Err(de::Error::custom("incomplete heap"));
        }
        Ok(r)
    }
}
struct Node {
    id: u64,
    size: u64,
    kind: u8,
    name: u8,
    sel: bool,
}
#[derive(Clone, Copy)]
struct Edge {
    to: u32,
    kind: u8,
    name: u8,
}
struct Graph {
    node: Vec<Node>,
    edges: Vec<Edge>,
    out: Vec<usize>,
    raw_edges: usize,
    weak: usize,
    conditional: usize,
    shortcuts: usize,
}
const NT: [&str; 16] = [
    "hidden",
    "array",
    "string",
    "object",
    "code",
    "closure",
    "regexp",
    "number",
    "native",
    "synthetic",
    "concatenated string",
    "sliced string",
    "symbol",
    "bigint",
    "object shape",
    "other",
];
const ET: [&str; 7] = [
    "context", "element", "property", "internal", "hidden", "shortcut", "weak",
];
fn idx(a: &[Value], key: &str) -> Result<usize> {
    let mut hits = a.iter().enumerate().filter(|(_, v)| *v == key);
    let i = hits.next().map(|(i, _)| i).ok_or(FORMAT)?;
    if hits.next().is_some() {
        return Err(FORMAT);
    }
    Ok(i)
}
fn read(path: &str, w: &str) -> Result<Graph> {
    if w.is_empty()
        || w.len() > 64
        || !w
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"_$".contains(&b))
    {
        return Err(INPUT);
    }
    let mut d = serde_json::Deserializer::from_reader(open_bounded(path)?);
    let r = d.deserialize_map(Root(w)).map_err(|e| {
        if e.to_string().contains("ARTIFACT_LIMIT") {
            LIMIT
        } else {
            FORMAT
        }
    })?;
    d.end().map_err(|_| FORMAT)?;
    let m = &r.h["meta"];
    let nf = m["node_fields"].as_array().ok_or(FORMAT)?;
    let ef = m["edge_fields"].as_array().ok_or(FORMAT)?;
    let nw = nf.len();
    let ew = ef.len();
    if !(5..=8).contains(&nw)
        || ew != 3
        || !r.n.len().is_multiple_of(nw)
        || !r.e.len().is_multiple_of(ew)
    {
        return Err(FORMAT);
    }
    let nn = r.n.len() / nw;
    let ne = r.e.len() / ew;
    if nn == 0 || nn > N || ne > E {
        return Err(LIMIT);
    }
    if r.h["node_count"] != nn
        || r.h["edge_count"] != ne
        || r.h["root_index"].as_u64().unwrap_or(0) != 0
    {
        return Err(FORMAT);
    }
    let nk = idx(nf, "type")?;
    let name = idx(nf, "name")?;
    let id = idx(nf, "id")?;
    let size = idx(nf, "self_size")?;
    let ec = idx(nf, "edge_count")?;
    let ek = idx(ef, "type")?;
    let en = idx(ef, "name_or_index")?;
    let dest = idx(ef, "to_node")?;
    let nt = m["node_types"][nk].as_array().ok_or(FORMAT)?;
    let et = m["edge_types"][ek].as_array().ok_or(FORMAT)?;
    let mut g = Graph {
        node: Vec::with_capacity(nn),
        edges: Vec::with_capacity(ne),
        out: Vec::with_capacity(nn + 1),
        raw_edges: ne,
        weak: 0,
        conditional: 0,
        shortcuts: 0,
    };
    // Object IDs label the evidence paths. Two nodes cannot safely share an ID.
    let mut ids = r.n.chunks_exact(nw).map(|row| row[id]).collect::<Vec<_>>();
    ids.sort_unstable();
    if ids.windows(2).any(|pair| pair[0] == pair[1]) {
        return Err(FORMAT);
    }
    drop(ids);
    let mut scanned = 0;
    let labels = |x: u64| {
        usize::try_from(x)
            .ok()
            .and_then(|i| r.s.get(i))
            .copied()
            .ok_or(FORMAT)
    };
    for (i, row) in r.n.chunks_exact(nw).enumerate() {
        let t = nt
            .get(usize::try_from(row[nk]).map_err(|_| FORMAT)?)
            .and_then(Value::as_str)
            .ok_or(FORMAT)?;
        let sel = labels(row[name])?;
        if row[size] > 1 << 48 {
            return Err(LIMIT);
        }
        g.node.push(Node {
            id: row[id],
            size: row[size],
            kind: NT.iter().position(|x| *x == t).unwrap_or(15) as u8,
            name: sel,
            sel: t == "object" && sel == 1,
        });
        g.out.push(g.edges.len());
        let count = usize::try_from(row[ec]).map_err(|_| FORMAT)?;
        if count > ne - scanned {
            return Err(FORMAT);
        }
        for e in r.e[scanned * ew..(scanned + count) * ew].chunks_exact(ew) {
            let to = usize::try_from(e[dest]).map_err(|_| FORMAT)?;
            if to % nw != 0 || to / nw >= nn {
                return Err(FORMAT);
            }
            let k = et
                .get(usize::try_from(e[ek]).map_err(|_| FORMAT)?)
                .and_then(Value::as_str)
                .and_then(|s| ET.iter().position(|e| *e == s))
                .ok_or(FORMAT)?;
            let el = if k == 1 || k == 4 { 0 } else { labels(e[en])? };
            if k == 6 {
                g.weak += 1;
                continue;
            }
            if k == 5 && i != 0 {
                g.shortcuts += 1;
                continue;
            }
            if el == 11 {
                g.conditional += 1;
                continue;
            }
            g.edges.push(Edge {
                to: (to / nw) as u32,
                kind: k as u8,
                name: el,
            })
        }
        scanned += count;
    }
    if scanned != ne || g.node[0].kind != 9 {
        return Err(FORMAT);
    }
    g.out.push(g.edges.len());
    Ok(g)
}
struct Dom {
    parent: Vec<u32>,
    retained: Vec<u64>,
    rounds: u32,
    reached: usize,
}
fn dominators(g: &Graph) -> Result<Dom> {
    let n = g.node.len();
    let mut seen = vec![false; n];
    let mut post = Vec::with_capacity(n);
    let mut stack = vec![(0usize, g.out[0])];
    seen[0] = true;
    while let Some((v, k)) = stack.last_mut() {
        if *k == g.out[*v + 1] {
            post.push(*v);
            stack.pop();
            continue;
        }
        let w = g.edges[*k].to as usize;
        *k += 1;
        if !seen[w] {
            seen[w] = true;
            stack.push((w, g.out[w]))
        }
    }
    post.reverse();
    let mut rank = vec![u32::MAX; n];
    for (i, v) in post.iter().enumerate() {
        rank[*v] = i as u32
    }
    let mut counts = vec![0usize; n + 1];
    for e in &g.edges {
        counts[e.to as usize + 1] += 1
    }
    for i in 1..=n {
        counts[i] += counts[i - 1]
    }
    let mut at = counts[..n].to_vec();
    let mut pred = vec![0u32; g.edges.len()];
    for v in 0..n {
        for e in &g.edges[g.out[v]..g.out[v + 1]] {
            let w = e.to as usize;
            pred[at[w]] = v as u32;
            at[w] += 1
        }
    }
    let mut dom = vec![NONE; n];
    dom[0] = 0;
    let mut rounds = 0;
    let mut ops = 0usize;
    loop {
        rounds += 1;
        if rounds > 128 {
            return Err(LIMIT);
        }
        let mut changed = false;
        for &v in post.iter().skip(1) {
            let mut d = NONE;
            for &p in &pred[counts[v]..counts[v + 1]] {
                ops += 1;
                if ops > 100_000_000 {
                    return Err(LIMIT);
                }
                if dom[p as usize] == NONE {
                    continue;
                }
                if d == NONE {
                    d = p;
                    continue;
                }
                let mut a = p;
                let mut b = d;
                while a != b {
                    ops += 1;
                    if ops > 100_000_000 {
                        return Err(LIMIT);
                    }
                    if rank[a as usize] > rank[b as usize] {
                        a = dom[a as usize]
                    } else {
                        b = dom[b as usize]
                    }
                }
                d = a;
            }
            if d == NONE {
                return Err(FORMAT);
            }
            if dom[v] != d {
                dom[v] = d;
                changed = true
            }
        }
        if !changed {
            break;
        }
    }
    let mut retained = g.node.iter().map(|n| n.size).collect::<Vec<_>>();
    for &v in post.iter().rev() {
        if v != 0 {
            let d = dom[v] as usize;
            retained[d] = retained[d].checked_add(retained[v]).ok_or(LIMIT)?
        }
    }
    Ok(Dom {
        parent: dom,
        retained,
        rounds,
        reached: post.len(),
    })
}
fn summary(g: &Graph) -> Result<Value> {
    let dom = dominators(g)?;
    let mut bfs = vec![None::<(u32, usize)>; g.node.len()];
    bfs[0] = Some((0, 0));
    let mut q = VecDeque::from([0usize]);
    while let Some(v) = q.pop_front() {
        for (offset, edge) in g.edges[g.out[v]..g.out[v + 1]].iter().enumerate() {
            let j = g.out[v] + offset;
            let w = edge.to as usize;
            if bfs[w].is_none() {
                bfs[w] = Some((v as u32, j));
                q.push_back(w)
            }
        }
    }
    let mut chosen = Vec::new();
    let mut shallow = 0u64;
    let mut paths = Vec::new();
    let mut reach = 0;
    let mut matched_roots = 0;
    let mut union = 0u64;
    let mut max = 0;
    let mut ancestry_budget = 8_000_000usize;
    for (i, node) in g.node.iter().enumerate().filter(|(_, n)| n.sel) {
        chosen.push(i);
        shallow = shallow.checked_add(node.size).ok_or(LIMIT)?;
        if dom.parent[i] == NONE {
            continue;
        }
        reach += 1;
        max = max.max(dom.retained[i]);
        let mut d = dom.parent[i] as usize;
        let mut inside = false;
        while d != 0 {
            if ancestry_budget == 0 {
                return Err(LIMIT);
            }
            ancestry_budget -= 1;
            if g.node[d].sel {
                inside = true;
                break;
            }
            d = dom.parent[d] as usize
        }
        if !inside {
            matched_roots += 1;
            union = union.checked_add(dom.retained[i]).ok_or(LIMIT)?
        }
        if paths.len() >= 3 {
            continue;
        }
        let mut v = i;
        let mut back = Vec::new();
        let mut hops = 0;
        while v != 0 {
            if hops > g.node.len() {
                return Err(FORMAT);
            }
            let (parent, j) = bfs[v].ok_or(FORMAT)?;
            let edge = g.edges[j];
            let n = &g.node[v];
            if back.len() < 20 {
                back.push(json!({"via":ET[edge.kind as usize],"edgeRole":LABEL[edge.name as usize],"nodeKind":NT[n.kind as usize],"nodeRole":LABEL[n.name as usize]}))
            }
            hops += 1;
            v = parent as usize;
        }
        back.reverse();
        let id = dom.parent[i] as usize;
        paths.push(json!({"snapshotObjectId":node.id,"distance":hops,"pathFromRootTail":back,"pathPrefixOmitted":hops>20,"immediateDominator":{"kind":NT[g.node[id].kind as usize],"role":LABEL[g.node[id].name as usize]},"retainedBytesOnProjectedGraph":dom.retained[i]}))
    }
    Ok(
        json!({"status":"ok","nodes":g.node.len(),"rawEdges":g.raw_edges,"projection":{"reachableNodes":dom.reached,"ordinaryStrongEdges":g.edges.len(),"weakIgnored":g.weak,"conditionalEphemeronEdgesIgnored":g.conditional,"nonRootShortcutsIgnored":g.shortcuts,"meaning":"Ordinary rooted, non-weak graph only. Not DevTools page-ownership adjustment or a simulation of GC ephemerons."},
 "selected":{"objectCount":chosen.len(),"strongReachable":reach,"shallowBytes":shallow,"unionRetainedBytesOnProjectedGraph":union,"nonNestedSelectedDominators":matched_roots,"maxIndividualProjectedRetainedBytes":max,"examplePaths":paths},"dominators":{"algorithm":"iterative reverse-postorder immediate dominators","passes":dom.rounds},"diagnosis":"No leak verdict from an individual snapshot; compare independent workload rounds, retaining paths and release of debugger references."}),
    )
}
pub fn inspect(path: &str, w: &str) -> Result<Value> {
    let g = read(path, w)?;
    summary(&g)
}
pub fn compare(paths: &[String], w: &str) -> Result<Value> {
    if !(2..=8).contains(&paths.len()) {
        return Err(INPUT);
    }
    let mut series = Vec::new();
    for p in paths {
        let x = inspect(p, w)?;
        let s = &x["selected"];
        series.push(json!({"objects":s["objectCount"],"reachable":s["strongReachable"],"shallowBytes":s["shallowBytes"],"projectedUnionBytes":s["unionRetainedBytesOnProjectedGraph"]}))
    }
    let diffs: Vec<_> = series
        .windows(2)
        .map(|x| x[1]["objects"].as_i64().unwrap_or(0) - x[0]["objects"].as_i64().unwrap_or(0))
        .collect();
    Ok(
        json!({"status":"ok","selected":w,"series":series,"objectCountDeltas":diffs,"verdict":"unknown","meaning":"Caller-supplied order, not proof of common build or GC conditions. Verify retaining paths, external business counts and a debugger-release control."}),
    )
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn diamond_join_is_dominated_only_by_root() {
        let g = Graph {
            node: (0..5)
                .map(|i| Node {
                    id: i,
                    size: 1,
                    kind: 3,
                    name: 0,
                    sel: false,
                })
                .collect(),
            edges: [1, 2, 3, 3, 4]
                .into_iter()
                .map(|to| Edge {
                    to,
                    kind: 2,
                    name: 0,
                })
                .collect(),
            out: vec![0, 2, 3, 4, 5, 5],
            raw_edges: 5,
            weak: 0,
            conditional: 0,
            shortcuts: 0,
        };
        let d = dominators(&g).unwrap();
        assert_eq!(d.parent, [0, 0, 0, 0, 3]);
        assert_eq!(d.retained, [5, 1, 1, 2, 1]);
    }
}
