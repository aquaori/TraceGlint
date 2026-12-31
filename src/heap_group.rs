//! Compact strong-graph projection. The difference of two reachability walks
//! answers a GROUP counterfactual. It is not the sum of per-object dominators.
use crate::{Result, artifacts::LIMIT, trace::FORMAT};
use serde_json::{Value, json};
const NONE: u32 = u32::MAX;
const SHORT: u32 = 1 << 31;
fn reserve<T>(n: usize) -> Result<Vec<T>> {
    let mut v = Vec::new();
    v.try_reserve_exact(n).map_err(|_| LIMIT)?;
    Ok(v)
}
fn bit(bits: &[u8], i: usize) -> bool {
    bits.get(i / 8).is_some_and(|b| b & (1 << (i % 8)) != 0)
}
pub struct Graph {
    end: Vec<u32>,
    sizes: Vec<u64>,
    chosen: Vec<u8>,
    edges: Vec<u32>,
    n: usize,
    e: usize,
    charge: usize,
    weak: u64,
    conditional: u64,
    shortcut: u64,
}
impl Graph {
    pub fn new(n: usize, e: usize, budget_mib: u32) -> Result<Self> {
        if !(16..=384).contains(&budget_mib) {
            return Err(crate::INPUT);
        }
        // In either pass: one compact ID OR traversal parent+queue. Excludes process/runtime overhead;
        // reserve 10 MiB for bounded parsing buffers/name flags and vector headers.
        let charge = 20 * n + 4 * (e + 1) + n.div_ceil(8) + 10 * 1048576;
        if charge > budget_mib as usize * 1048576 {
            return Err(LIMIT);
        }
        let mut end = reserve(n + 1)?;
        end.push(0);
        let mut chosen = reserve(n.div_ceil(8))?;
        chosen.resize(n.div_ceil(8), 0);
        Ok(Self {
            end,
            sizes: reserve(n)?,
            chosen,
            edges: reserve(e)?,
            n,
            e,
            charge,
            weak: 0,
            conditional: 0,
            shortcut: 0,
        })
    }
    pub fn node(&mut self, size: u64, count: u64, selected: bool) -> Result<()> {
        let ix = self.sizes.len();
        if ix >= self.n {
            return Err(FORMAT);
        }
        let total = *self.end.last().ok_or(FORMAT)? as u64 + count;
        if total > self.e as u64 {
            return Err(FORMAT);
        }
        self.end.push(total as u32);
        self.sizes.push(size);
        if selected {
            self.chosen[ix / 8] |= 1 << (ix % 8)
        }
        Ok(())
    }
    pub fn edge(&mut self, dest: u32, k: &str, conditional: bool) -> Result<()> {
        let x = match k {
            "weak" => {
                self.weak += 1;
                NONE
            }
            "property" | "internal" | "context" | "shortcut" | "element" | "hidden"
                if conditional =>
            {
                self.conditional += 1;
                NONE
            }
            "shortcut" => SHORT | dest,
            "property" | "internal" | "context" | "element" | "hidden" => dest,
            _ => return Err(FORMAT),
        };
        self.edges.push(x);
        Ok(())
    }
    pub fn result(&mut self) -> Result<Value> {
        if self.sizes.len() != self.n
            || self.end.len() != self.n + 1
            || self.end.last() != Some(&(self.e as u32))
            || self.edges.len() != self.e
        {
            return Err(FORMAT);
        }
        for (i, pair) in self.end.windows(2).enumerate() {
            for x in &mut self.edges[pair[0] as usize..pair[1] as usize] {
                if *x != NONE && *x & SHORT != 0 {
                    if i == 0 {
                        *x &= !SHORT
                    } else {
                        *x = NONE;
                        self.shortcut += 1
                    }
                }
            }
        }
        let mut parent = reserve(self.n)?;
        parent.resize(self.n, NONE);
        let mut queue = reserve(self.n)?;
        let (with, size, picked, first) = self.walk(false, &mut parent, &mut queue)?;
        let path=first.map(|mut i|{let mut trail=Vec::new();let mut depth=0usize;loop{if trail.len()<16{trail.push(i);}
                if i==0{break}i=parent[i as usize];depth+=1}trail.reverse();json!({"shortestPathEdges":depth,"rootNodeOrdinal":0,"tailNodeOrdinals":trail,"prefixOmitted":depth+1>16})});
        parent.fill(NONE);
        queue.clear();
        let (without, rest, _, _) = self.walk(true, &mut parent, &mut queue)?;
        Ok(
            json!({"reachableNodes":with,"reachableShallowBytes":size,"selectedReachableNodes":picked,"withoutSelectedReachableNodes":without,"withoutSelectedReachableBytes":rest,"classRemovalRetainedBytesOnProjectedGraph":size.checked_sub(rest).ok_or(FORMAT)?,"affectedNodes":with.checked_sub(without).ok_or(FORMAT)?,"exampleShortestRootPath":path,"weakIgnored":self.weak,"conditionalEphemeronEdgesIgnored":self.conditional,"nonRootShortcutsIgnored":self.shortcut,"estimatedWorkingPayloadWithReserveBytes":self.charge,"status":"ok","interpretation":"Whole-class removal on the ordinary rooted strong graph. Shared children can depend on a group without depending on any one individual. Not per-object dominators, GC speculation, or a leak verdict."}),
        )
    }
    fn walk(
        &self,
        cut: bool,
        parent: &mut [u32],
        queue: &mut Vec<u32>,
    ) -> Result<(usize, u64, usize, Option<u32>)> {
        if cut && bit(&self.chosen, 0) {
            return Ok((0, 0, 0, None));
        }
        parent[0] = 0;
        queue.push(0);
        let mut cur = 0;
        let mut bytes = 0u64;
        let mut count = 0;
        let mut first = None;
        while cur < queue.len() {
            let src = queue[cur] as usize;
            cur += 1;
            bytes = bytes.checked_add(self.sizes[src]).ok_or(FORMAT)?;
            if bit(&self.chosen, src) {
                count += 1;
                if first.is_none() {
                    first = Some(src as u32)
                }
            }
            for &v in &self.edges[self.end[src] as usize..self.end[src + 1] as usize] {
                if v != NONE
                    && parent[v as usize] == NONE
                    && (!cut || !bit(&self.chosen, v as usize))
                {
                    parent[v as usize] = src as u32;
                    queue.push(v)
                }
            }
        }
        Ok((queue.len(), bytes, count, first))
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn shared_child_belongs_to_coalition_not_any_single_owner() {
        let mut g = Graph::new(6, 7, 32).unwrap();
        for (size, count, selected) in [
            (0, 3, false),
            (10, 2, true),
            (20, 2, true),
            (30, 0, false),
            (40, 0, false),
            (50, 0, true),
        ] {
            g.node(size, count, selected).unwrap()
        }
        for (dst, k, conditional) in [
            (1, "property", false),
            (2, "shortcut", false),
            (4, "weak", false),
            (3, "property", false),
            (4, "internal", true),
            (3, "property", false),
            (5, "shortcut", false),
        ] {
            g.edge(dst, k, conditional).unwrap()
        }
        let r = g.result().unwrap();
        assert_eq!(r["classRemovalRetainedBytesOnProjectedGraph"], 60);
        assert_eq!(r["selectedReachableNodes"], 2);
        assert_eq!(r["weakIgnored"], 1);
        assert_eq!(r["conditionalEphemeronEdgesIgnored"], 1);
        assert_eq!(r["nonRootShortcutsIgnored"], 1);
        assert_eq!(
            r["exampleShortestRootPath"]["tailNodeOrdinals"],
            json!([0, 1])
        );
    }
}
