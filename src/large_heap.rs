//! Two passes over the same local file: identify constructor-string indexes and schema;
//! then stream the numeric tables. Keep compact node IDs for duplicate detection, not the edges.
use crate::{INPUT, Result, artifacts::LIMIT, large_input, trace::FORMAT};
use serde::{
    Deserializer,
    de::{self, DeserializeSeed, IgnoredAny, MapAccess, SeqAccess, Visitor},
};
use serde_json::{Value, json};
use std::fmt;
const N: usize = 8_000_000;
const E: usize = 40_000_000;
struct Names<'a> {
    selected: &'a str,
    indices: Vec<u64>,
    count: u64,
    conditional: Vec<u8>,
    graph: bool,
}
struct Table<'a, 'b>(&'a mut Names<'b>);
impl<'de> DeserializeSeed<'de> for Table<'_, '_> {
    type Value = ();
    fn deserialize<D: Deserializer<'de>>(self, d: D) -> std::result::Result<(), D::Error> {
        d.deserialize_seq(self)
    }
}
impl<'de> Visitor<'de> for Table<'_, '_> {
    type Value = ();
    fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str("string name table")
    }
    fn visit_seq<A: SeqAccess<'de>>(self, mut a: A) -> std::result::Result<(), A::Error> {
        while let Some(v) = a.next_element::<String>()? {
            if v == self.0.selected {
                if self.0.indices.len() >= 64 {
                    return Err(de::Error::custom("ARTIFACT_LIMIT"));
                }
                self.0.indices.push(self.0.count)
            }
            if self.0.graph && (v.contains("part of key") || v.contains("part of value")) {
                let i = self.0.count as usize;
                self.0
                    .conditional
                    .resize((i / 8 + 1).max(self.0.conditional.len()), 0);
                self.0.conditional[i / 8] |= 1 << (i % 8);
            }
            self.0.count += 1;
            if self.0.count > 10_000_000 {
                return Err(de::Error::custom("ARTIFACT_LIMIT"));
            }
        }
        Ok(())
    }
}
struct Header<'a, 'b>(&'a mut Names<'b>);
impl<'de> Visitor<'de> for Header<'_, '_> {
    type Value = Value;
    fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str("V8 snapshot")
    }
    fn visit_map<A: MapAccess<'de>>(self, mut a: A) -> std::result::Result<Value, A::Error> {
        let mut h = Value::Null;
        let mut mask = 0;
        while let Some(k) = a.next_key::<String>()? {
            let bit = bit(&k);
            if mask & bit != 0 {
                return Err(de::Error::custom("duplicate field"));
            }
            mask |= bit;
            match bit {
                1 => h = a.next_value()?,
                8 => a.next_value_seed(Table(self.0))?,
                _ => {
                    a.next_value::<IgnoredAny>()?;
                }
            }
        }
        if mask != 15 {
            return Err(de::Error::custom("missing heap table"));
        }
        Ok(h)
    }
}
fn bit(k: &str) -> u8 {
    match k {
        "snapshot" => 1,
        "nodes" => 2,
        "edges" => 4,
        "strings" => 8,
        _ => 0,
    }
}
fn index(v: &[Value], name: &str) -> Result<usize> {
    let mut i = v.iter().enumerate().filter(|(_, e)| *e == name);
    let a = i.next().ok_or(FORMAT)?.0;
    if i.next().is_some() {
        return Err(FORMAT);
    }
    Ok(a)
}
struct Schema {
    nw: usize,
    ew: usize,
    nn: usize,
    ne: usize,
    ty: usize,
    name: usize,
    id: usize,
    size: usize,
    count: usize,
    object: u64,
    nt: u64,
    to: usize,
    et: usize,
    en: usize,
    ek: Vec<String>,
}
fn schema(h: &Value, bytes: u64) -> Result<Schema> {
    let m = &h["meta"];
    let nf = m["node_fields"].as_array().ok_or(FORMAT)?;
    let ef = m["edge_fields"].as_array().ok_or(FORMAT)?;
    if !(5..=12).contains(&nf.len()) || !(3..=6).contains(&ef.len()) {
        return Err(FORMAT);
    }
    let ty = index(nf, "type")?;
    let et = index(ef, "type")?;
    let nt = m["node_types"][ty].as_array().ok_or(FORMAT)?;
    let ek = m["edge_types"][et]
        .as_array()
        .ok_or(FORMAT)?
        .iter()
        .map(|i| {
            i.as_str()
                .filter(|s| s.len() <= 32)
                .map(str::to_owned)
                .ok_or(FORMAT)
        })
        .collect::<Result<Vec<_>>>()?;
    if nt.len() > 64 || ek.len() > 32 || ek.is_empty() {
        return Err(FORMAT);
    }
    let nn = usize::try_from(h["node_count"].as_u64().ok_or(FORMAT)?).map_err(|_| LIMIT)?;
    let ne = usize::try_from(h["edge_count"].as_u64().ok_or(FORMAT)?).map_err(|_| LIMIT)?;
    if nn == 0 || nn > N || ne > E {
        return Err(LIMIT);
    }
    if (nn * nf.len() + ne * ef.len()) as u64 > bytes
        || h.get("root_index").is_some_and(|v| v.as_u64() != Some(0))
    {
        return Err(FORMAT);
    }
    Ok(Schema {
        nw: nf.len(),
        ew: ef.len(),
        nn,
        ne,
        ty,
        name: index(nf, "name")?,
        id: index(nf, "id")?,
        size: index(nf, "self_size")?,
        count: index(nf, "edge_count")?,
        object: index(nt, "object")? as u64,
        nt: nt.len() as u64,
        to: index(ef, "to_node")?,
        et,
        en: index(ef, "name_or_index")?,
        ek,
    })
}
struct Totals {
    graph: Option<crate::heap_group::Graph>,
    ids: Vec<u64>,
    edges: u64,
    outgoing: u64,
    all_self: u64,
    count: u64,
    bytes: u64,
}
struct Numbers<'a, 'b> {
    s: &'a Schema,
    n: &'a Names<'b>,
    t: &'a mut Totals,
    nodes: bool,
}
impl<'de> DeserializeSeed<'de> for Numbers<'_, '_> {
    type Value = ();
    fn deserialize<D: Deserializer<'de>>(self, d: D) -> std::result::Result<(), D::Error> {
        d.deserialize_seq(self)
    }
}
impl<'de> Visitor<'de> for Numbers<'_, '_> {
    type Value = ();
    fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str("flat numeric heap table")
    }
    fn visit_seq<A: SeqAccess<'de>>(self, mut a: A) -> std::result::Result<(), A::Error> {
        let s = self.s;
        let w = if self.nodes { s.nw } else { s.ew };
        let mut row = [0u64; 12];
        let mut col = 0;
        let bad = || de::Error::custom("invalid heap table");
        while let Some(v) = a.next_element::<u64>()? {
            row[col] = v;
            col += 1;
            if col < w {
                continue;
            }
            col = 0;
            if self.nodes {
                if self.t.ids.len() >= s.nn
                    || row[s.ty] >= s.nt
                    || row[s.name] >= self.n.count
                    || row[s.size] > 1 << 48
                    || row[s.count] > s.ne as u64
                {
                    return Err(bad());
                }
                let is_selected = row[s.ty] == s.object && self.n.indices.contains(&row[s.name]);
                if let Some(g) = self.t.graph.as_mut() {
                    g.node(row[s.size], row[s.count], is_selected)
                        .map_err(|e| de::Error::custom(e.0))?;
                }
                self.t.ids.push(row[s.id]);
                self.t.outgoing = self.t.outgoing.checked_add(row[s.count]).ok_or_else(bad)?;
                self.t.all_self = self.t.all_self.checked_add(row[s.size]).ok_or_else(bad)?;
                if row[s.ty] == s.object && self.n.indices.contains(&row[s.name]) {
                    self.t.count += 1;
                    self.t.bytes = self.t.bytes.checked_add(row[s.size]).ok_or_else(bad)?
                }
            } else {
                let k = usize::try_from(row[s.et])
                    .ok()
                    .and_then(|i| s.ek.get(i))
                    .ok_or_else(bad)?;
                if self.t.edges >= s.ne as u64
                    || !row[s.to].is_multiple_of(s.nw as u64)
                    || row[s.to] / s.nw as u64 >= s.nn as u64
                    || (!matches!(k.as_str(), "element" | "hidden") && row[s.en] >= self.n.count)
                {
                    return Err(bad());
                }
                if let Some(g) = self.t.graph.as_mut() {
                    let label = row[s.en];
                    let c = !matches!(k.as_str(), "element" | "hidden")
                        && self
                            .n
                            .conditional
                            .get((label / 8) as usize)
                            .is_some_and(|b| b & (1 << (label % 8)) != 0);
                    g.edge((row[s.to] / s.nw as u64) as u32, k, c)
                        .map_err(|e| de::Error::custom(e.0))?;
                }
                self.t.edges += 1
            }
        }
        if col != 0 {
            return Err(bad());
        }
        Ok(())
    }
}
struct Data<'a, 'b>(&'a Schema, &'a Names<'b>, &'a mut Totals);
impl<'de> Visitor<'de> for Data<'_, '_> {
    type Value = ();
    fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str("V8 snapshot")
    }
    fn visit_map<A: MapAccess<'de>>(self, mut a: A) -> std::result::Result<(), A::Error> {
        let mut mask = 0;
        while let Some(k) = a.next_key::<String>()? {
            let bit = bit(&k);
            if mask & bit != 0 {
                return Err(de::Error::custom("duplicate heap key"));
            }
            mask |= bit;
            if bit == 2 || bit == 4 {
                a.next_value_seed(Numbers {
                    s: self.0,
                    n: self.1,
                    t: self.2,
                    nodes: bit == 2,
                })?
            } else {
                a.next_value::<IgnoredAny>()?;
            }
        }
        if mask != 15 {
            return Err(de::Error::custom("missing heap key"));
        }
        Ok(())
    }
}
pub fn census(path: &str, selected: &str) -> Result<Value> {
    analyze(path, selected, None)
}
pub fn group(path: &str, selected: &str, budget: u32) -> Result<Value> {
    analyze(path, selected, Some(budget))
}
fn analyze(path: &str, selected: &str, budget: Option<u32>) -> Result<Value> {
    if selected.is_empty()
        || selected.len() > 64
        || !selected
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"_$".contains(&b))
    {
        return Err(INPUT);
    }
    let (mut f, bytes) = large_input::open(path)?;
    let before = f
        .metadata()
        .map_err(|_| FORMAT)?
        .modified()
        .map_err(|_| FORMAT)?;
    let mut n = Names {
        selected,
        indices: Vec::new(),
        count: 0,
        conditional: Vec::new(),
        graph: budget.is_some(),
    };
    let h = {
        let mut d = serde_json::Deserializer::from_reader(large_input::heap_reader(&mut f));
        let h = d
            .deserialize_map(Header(&mut n))
            .map_err(large_input::error)?;
        d.end().map_err(large_input::error)?;
        h
    };
    let s = schema(&h, bytes)?;
    large_input::rewind(&mut f)?;
    let mut ids = Vec::new();
    let graph = budget
        .map(|b| crate::heap_group::Graph::new(s.nn, s.ne, b))
        .transpose()?;
    ids.try_reserve_exact(s.nn).map_err(|_| LIMIT)?;
    let mut t = Totals {
        graph,
        ids,
        edges: 0,
        outgoing: 0,
        all_self: 0,
        count: 0,
        bytes: 0,
    };
    {
        let mut d = serde_json::Deserializer::from_reader(large_input::heap_reader(&mut f));
        d.deserialize_map(Data(&s, &n, &mut t))
            .map_err(large_input::error)?;
        d.end().map_err(large_input::error)?
    }
    t.ids.sort_unstable();
    let after = f.metadata().map_err(|_| FORMAT)?;
    if t.ids.len() != s.nn
        || t.edges != s.ne as u64
        || t.outgoing != t.edges
        || t.ids.windows(2).any(|w| w[0] == w[1])
        || after.len() != bytes
        || after.modified().map_err(|_| FORMAT)? != before
    {
        return Err(FORMAT);
    }
    if let Some(mut graph) = t.graph.take() {
        drop(t.ids);
        let g = graph.result()?;
        return Ok(
            json!({"schema":"traceglint.heap-class-cut.v1","status":"ok","fileBytes":bytes,"nodes":s.nn,"edges":s.ne,"class":selected,"objectCount":t.count,"shallowBytes":t.bytes,"projection":g}),
        );
    }
    Ok(
        json!({"schema":"traceglint.streaming-heap-census.v1","status":"ok","fileBytes":bytes,"nodes":s.nn,"edges":s.ne,"allSelfBytes":t.all_self,"selected":{"constructor":selected,"objectCount":t.count,"shallowBytes":t.bytes},"retainedBytes":null,"passes":2,"compactIdBytes":s.nn*8,"scope":"object-typed exact constructor label; validated flat widths, string/type/edge indexes, unique IDs, edge counts. Shallow size is not retained size or leak evidence; this streaming mode does not construct dominators."}),
    )
}
