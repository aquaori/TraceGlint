//! Two passes over the same local file: identify constructor-string indexes and schema;
//! then stream the numeric tables. Keep compact node IDs for duplicate detection, not the edges.
//! Discovery makes one additional bounded pass over the same held file to resolve eligible labels.
use crate::{INPUT, Result, artifacts::LIMIT, large_input, trace::FORMAT};
use serde::{
    Deserializer,
    de::{self, DeserializeSeed, IgnoredAny, MapAccess, SeqAccess, Visitor},
};
use serde_json::{Value, json};
use std::{collections::BTreeMap, fmt, fs::File, time::SystemTime};
const N: usize = 8_000_000;
const E: usize = 40_000_000;
const CLASS_INDEX_LIMIT: usize = 4096;
struct Names<'a> {
    selected: Option<&'a str>,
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
            if self.0.selected.is_some_and(|selected| v == selected) {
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
#[derive(Clone, Copy, Default)]
struct ClassCount {
    objects: u64,
    shallow: u64,
}
impl ClassCount {
    fn merge(&mut self, other: Self) -> Result<()> {
        self.objects = self.objects.checked_add(other.objects).ok_or(LIMIT)?;
        self.shallow = self.shallow.checked_add(other.shallow).ok_or(LIMIT)?;
        Ok(())
    }
}
struct Totals {
    graph: Option<crate::heap_group::Graph>,
    ids: Vec<u64>,
    edges: u64,
    outgoing: u64,
    all_self: u64,
    count: u64,
    bytes: u64,
    classes: Option<BTreeMap<u64, ClassCount>>,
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
                if is_selected {
                    self.t.count += 1;
                    self.t.bytes = self.t.bytes.checked_add(row[s.size]).ok_or_else(bad)?
                }
                if row[s.ty] == s.object
                    && let Some(classes) = self.t.classes.as_mut()
                {
                    let name = row[s.name];
                    if !classes.contains_key(&name) && classes.len() == CLASS_INDEX_LIMIT {
                        return Err(de::Error::custom("ARTIFACT_LIMIT"));
                    }
                    classes
                        .entry(name)
                        .or_default()
                        .merge(ClassCount {
                            objects: 1,
                            shallow: row[s.size],
                        })
                        .map_err(|e| de::Error::custom(e.0))?;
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
    let checked = load_checked(path, Some(selected), budget, false)?;
    let mut t = checked.totals;
    let s = checked.schema;
    let bytes = checked.bytes;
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

// Shared input checks. Preserve exact numeric/schema validation in every
// supported analysis; do not create a second, weaker heap parser.
struct Checked {
    file: File,
    bytes: u64,
    modified: SystemTime,
    schema: Schema,
    string_count: u64,
    totals: Totals,
}
fn load_checked(
    path: &str,
    selected: Option<&str>,
    budget: Option<u32>,
    aggregate: bool,
) -> Result<Checked> {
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
        classes: aggregate.then(BTreeMap::new),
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
    Ok(Checked {
        file: f,
        bytes,
        modified: before,
        schema: s,
        string_count: n.count,
        totals: t,
    })
}

#[derive(Default)]
struct ClassLabels {
    by_name: BTreeMap<String, ClassCount>,
    withheld: ClassCount,
    withheld_indexes: usize,
}
fn eligible_label(s: &str) -> bool {
    if s.is_empty()
        || s.len() > 64
        || !(s.as_bytes()[0].is_ascii_alphabetic() || b"_$".contains(&s.as_bytes()[0]))
        || !s
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"_$".contains(&b))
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
        "auth",
        "session",
        "password",
        "privatekey",
        "privkey",
        "keymaterial",
        "apikey",
        "api_key",
        "email",
        "phone",
        "address",
    ]
    .iter()
    .any(|k| lower.contains(k))
}
struct ResolveNames<'a> {
    indexes: &'a mut BTreeMap<u64, ClassCount>,
    labels: &'a mut ClassLabels,
    expected: u64,
}
impl<'de> DeserializeSeed<'de> for ResolveNames<'_> {
    type Value = ();
    fn deserialize<D: Deserializer<'de>>(self, d: D) -> std::result::Result<(), D::Error> {
        d.deserialize_seq(self)
    }
}
impl<'de> Visitor<'de> for ResolveNames<'_> {
    type Value = ();
    fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str("validated V8 name table")
    }
    fn visit_seq<A: SeqAccess<'de>>(self, mut a: A) -> std::result::Result<(), A::Error> {
        let mut index = 0;
        while let Some(v) = a.next_element::<String>()? {
            if index >= self.expected {
                return Err(de::Error::custom("string table changed"));
            }
            if let Some(count) = self.indexes.remove(&index) {
                let target = if eligible_label(&v) {
                    self.labels.by_name.entry(v).or_default()
                } else {
                    self.labels.withheld_indexes += 1;
                    &mut self.labels.withheld
                };
                target.merge(count).map_err(|e| de::Error::custom(e.0))?;
            }
            index += 1;
        }
        if index != self.expected || !self.indexes.is_empty() {
            return Err(de::Error::custom("string table changed"));
        }
        Ok(())
    }
}
struct ResolveHeader<'a>(ResolveNames<'a>);
impl<'de> Visitor<'de> for ResolveHeader<'_> {
    type Value = ();
    fn expecting(&self, f: &mut fmt::Formatter) -> std::fmt::Result {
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
            if bit == 8 {
                a.next_value_seed(ResolveNames {
                    indexes: self.0.indexes,
                    labels: self.0.labels,
                    expected: self.0.expected,
                })?;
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
struct Classes {
    labels: ClassLabels,
    total: ClassCount,
    file_bytes: u64,
    nodes: usize,
    edges: usize,
}
fn class_labels(path: &str) -> Result<Classes> {
    let mut checked = load_checked(path, None, None, true)?;
    let mut indexes = checked.totals.classes.take().ok_or(FORMAT)?;
    let mut total = ClassCount::default();
    for count in indexes.values() {
        total.merge(*count)?;
    }
    // The compact report is JSON consumed by JavaScript as well as Rust.
    // Never emit a maliciously large size that loses integer precision.
    if total.shallow > 9_007_199_254_740_991 {
        return Err(LIMIT);
    }
    // Compact ID checks have completed; release the large ID vector before
    // the final name pass. Only object-used names, not the entire string table,
    // can enter the bounded map. No property/value/edge strings are returned.
    drop(checked.totals);
    let mut labels = ClassLabels::default();
    large_input::rewind(&mut checked.file)?;
    {
        let mut d =
            serde_json::Deserializer::from_reader(large_input::heap_reader(&mut checked.file));
        d.deserialize_map(ResolveHeader(ResolveNames {
            indexes: &mut indexes,
            labels: &mut labels,
            expected: checked.string_count,
        }))
        .map_err(large_input::error)?;
        d.end().map_err(large_input::error)?;
    }
    let after = checked.file.metadata().map_err(|_| FORMAT)?;
    if after.len() != checked.bytes || after.modified().map_err(|_| FORMAT)? != checked.modified {
        return Err(FORMAT);
    }
    Ok(Classes {
        labels,
        total,
        file_bytes: checked.bytes,
        nodes: checked.schema.nn,
        edges: checked.schema.ne,
    })
}
impl Classes {
    fn metadata(&self) -> Value {
        json!({
            "fileBytes": self.file_bytes,
            "nodes": self.nodes,
            "edges": self.edges,
            "objectCount": self.total.objects,
            "objectShallowBytes": self.total.shallow,
            "eligibleClassLabels": self.labels.by_name.len(),
            "withheldNameIndexes": self.labels.withheld_indexes,
            "withheldObjectCount": self.labels.withheld.objects,
            "withheldShallowBytes": self.labels.withheld.shallow
        })
    }
}
struct GrowthRow<'a> {
    name: &'a str,
    before: ClassCount,
    after: ClassCount,
    object_delta: i64,
    shallow_delta: i64,
}
impl GrowthRow<'_> {
    fn row(&self, names: bool) -> Value {
        json!({
            "constructor": if names {Some(self.name)} else {None},
            "beforeObjects": self.before.objects,
            "afterObjects": self.after.objects,
            "objectDelta": self.object_delta,
            "beforeShallowBytes":self.before.shallow,
            "afterShallowBytes":self.after.shallow,
            "shallowDeltaBytes":self.shallow_delta
        })
    }
}
fn delta(a: u64, b: u64) -> Result<i64> {
    i64::try_from(i128::from(b) - i128::from(a)).map_err(|_| LIMIT)
}
fn growth_rows<'a>(before: &'a Classes, after: &'a Classes) -> Result<Vec<GrowthRow<'a>>> {
    let mut rows = BTreeMap::<&str, (ClassCount, ClassCount)>::new();
    for (name, count) in &before.labels.by_name {
        rows.entry(name).or_default().0 = *count;
    }
    for (name, count) in &after.labels.by_name {
        rows.entry(name).or_default().1 = *count;
    }
    rows.into_iter()
        .map(|(name, (before, after))| {
            Ok(GrowthRow {
                name,
                before,
                after,
                object_delta: delta(before.objects, after.objects)?,
                shallow_delta: delta(before.shallow, after.shallow)?,
            })
        })
        .collect()
}
pub fn growth(older: &str, newer: &str, names: bool, limit: usize) -> Result<Value> {
    if !(1..=10).contains(&limit) {
        return Err(INPUT);
    }
    let before = class_labels(older)?;
    let after = class_labels(newer)?;
    let mut rows = growth_rows(&before, &after)?;
    let by_count = rows.iter().filter(|r| r.object_delta > 0).count();
    let by_bytes = rows.iter().filter(|r| r.shallow_delta > 0).count();
    let shrinking = rows.iter().filter(|r| r.object_delta < 0).count();
    rows.sort_by(|a, b| {
        b.object_delta
            .cmp(&a.object_delta)
            .then(b.shallow_delta.cmp(&a.shallow_delta))
            .then(a.name.cmp(b.name))
    });
    let count_top: Vec<_> = rows
        .iter()
        .filter(|r| r.object_delta > 0)
        .take(limit)
        .map(|r| r.row(names))
        .collect();
    rows.sort_by(|a, b| {
        b.shallow_delta
            .cmp(&a.shallow_delta)
            .then(b.object_delta.cmp(&a.object_delta))
            .then(a.name.cmp(b.name))
    });
    let bytes_top: Vec<_> = rows
        .iter()
        .filter(|r| r.shallow_delta > 0)
        .take(limit)
        .map(|r| r.row(names))
        .collect();
    let withheld = before.labels.withheld.objects != 0 || after.labels.withheld.objects != 0;
    Ok(json!({
        "schema":"traceglint.heap-growth.v1",
        "status":if withheld{"partial"}else{"ok"},
        "verdict":"unknown",
        "nameDisclosureRequested":names,
        "before":before.metadata(),"after":after.metadata(),
        "objectDelta":delta(before.total.objects,after.total.objects)?,
        "objectShallowDeltaBytes":delta(before.total.shallow,after.total.shallow)?,
        "eligibleClassLabels":rows.len(),
        "growingByCount":by_count,"growingByShallowBytes":by_bytes,
        "shrinkingByCount":shrinking,
        "topByCount":count_top,"topByShallowBytes":bytes_top,
        "countListTruncated":by_count>limit,"shallowListTruncated":by_bytes>limit,
        "rowLimit":limit,"passesPerFile":3,"maxClassNameIndexesPerFile":CLASS_INDEX_LIMIT,
        "retainedBytes":null,
        "scope":"Caller-ordered local snapshots; object-typed V8 name labels and shallow bytes only. Withheld names are not matched across snapshots; growing labels are not evidence of a leak. Verify retaining paths, matched GC/workload/teardown and independent app state."
    }))
}
