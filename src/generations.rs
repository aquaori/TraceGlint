//! Observe only the bound page's related targets. Child sessions are never
//! paused, enabled for payload capture, or used as a source of executable code.
use crate::capture::local;
use serde_json::{Value, json};
use std::collections::HashMap;
pub const FIELDS: &[&str] = &[
    "seq",
    "instance",
    "generation",
    "kind",
    "event",
    "phase",
    "atMs",
    "depth",
    "parentInstance",
];
struct Frame {
    instance: u64,
    generation: u64,
    loader: String,
}
pub struct Generations {
    pub rows: Vec<Value>,
    pub lost: u64,
    pub excluded: u64,
    pub charge: usize,
    pub ready: bool,
    next: u64,
    frames: HashMap<String, Frame>,
    children: HashMap<String, (u64, &'static str, u8, Option<u64>)>,
    pub nested: bool,
    pub subscriptions: usize,
    pending_workers: Vec<String>,
}
impl Generations {
    pub fn new() -> Self {
        Self {
            rows: vec![],
            lost: 0,
            excluded: 0,
            charge: 0,
            ready: false,
            next: 0,
            frames: HashMap::new(),
            children: HashMap::new(),
            nested: false,
            subscriptions: 0,
            pending_workers: Vec::new(),
        }
    }
    fn room(&mut self, headroom: usize) -> bool {
        if self.rows.len() >= 512 || headroom < 512 {
            self.lost += 1;
            false
        } else {
            true
        }
    }
    fn push(&mut self, instance: u64, generation: u64, kind: &str, event: &str, ms: u64) {
        self.charge += 512;
        self.rows.push(json!({"seq":self.rows.len()+1,"instance":instance,"generation":generation,"kind":kind,"event":event,"phase":if self.ready{"observed"}else{"at-arm/or-earlier-unknown"},"atMs":ms}));
    }
    fn live(&self) -> usize {
        self.frames.len() + self.children.len()
    }
    pub fn visit_frame(&mut self, f: &Value, origin: &str, ms: u64, headroom: usize) {
        let Some(id) = identifier(&f["id"]) else {
            self.lost += 1;
            return;
        };
        if !same(&f["url"], origin) {
            self.excluded += 1;
            if let Some(old) = self.frames.remove(id)
                && self.room(headroom)
            {
                self.push(old.instance, old.generation, "frame", "left-scope", ms)
            }
            return;
        }
        let Some(loader) = identifier(&f["loaderId"]) else {
            self.lost += 1;
            return;
        };
        if self.frames.get(id).is_some_and(|old| old.loader == loader) {
            return;
        }
        if !self.room(headroom) {
            return;
        }
        if let Some(old) = self.frames.get_mut(id) {
            old.generation += 1;
            old.loader = loader.into();
            let (i, g) = (old.instance, old.generation);
            self.push(i, g, "frame", "new-document", ms);
            return;
        }
        if self.live() >= 128 {
            self.lost += 1;
            return;
        }
        self.next += 1;
        let i = self.next;
        self.frames.insert(
            id.into(),
            Frame {
                instance: i,
                generation: 1,
                loader: loader.into(),
            },
        );
        self.push(i, 1, "frame", "first-seen", ms);
    }
    pub fn seed(&mut self, tree: &Value, origin: &str, headroom: usize) {
        let initial = self.charge;
        let mut todo: Vec<(&Value, u8)> = vec![(tree, 0)];
        while let Some((t, d)) = todo.pop() {
            if d > 0 {
                self.visit_frame(
                    &t["frame"],
                    origin,
                    0,
                    headroom.saturating_sub(self.charge - initial),
                );
            }
            if let Some(nodes) = t["childFrames"].as_array() {
                if d >= 16 || todo.len() + nodes.len() > 128 {
                    self.lost += 1;
                    continue;
                }
                for c in nodes {
                    todo.push((c, d + 1))
                }
            }
        }
    }
    pub fn next_subscription(&mut self) -> Option<String> {
        while let Some(s) = self.pending_workers.pop() {
            if self.children.contains_key(&s) {
                self.subscriptions += 1;
                return Some(s);
            }
        }
        None
    }
    pub fn unfinished(&self) -> bool {
        !self.pending_workers.is_empty()
    }
    pub fn observe(&mut self, method: &str, v: &Value, origin: &str, ms: u64, headroom: usize) {
        self.from(None, method, v, origin, ms, headroom)
    }
    pub fn from(
        &mut self,
        parent: Option<&str>,
        method: &str,
        v: &Value,
        origin: &str,
        ms: u64,
        headroom: usize,
    ) {
        let (depth, parent_instance) = if let Some(s) = parent {
            if !self.nested
                || !matches!(
                    method,
                    "Target.attachedToTarget" | "Target.detachedFromTarget"
                )
            {
                return;
            }
            let Some(&(i, "dedicated-worker", 1, _)) = self.children.get(s) else {
                return;
            };
            (2, Some(i))
        } else {
            (1, None)
        };
        match method {
            "Page.frameNavigated" if !v["frame"]["parentId"].is_null() => {
                self.visit_frame(&v["frame"], origin, ms, headroom)
            }
            "Page.frameDetached" => {
                if let Some(id) = identifier(&v["frameId"])
                    && let Some(f) = self.frames.remove(id)
                    && self.room(headroom)
                {
                    self.push(f.instance, f.generation, "frame", "detached", ms);
                }
            }
            "Target.attachedToTarget" => {
                let t = &v["targetInfo"];
                let kind = match t["type"].as_str() {
                    Some("worker") => "dedicated-worker",
                    Some("iframe") => "iframe-target",
                    _ => return,
                };
                if !same(&t["url"], origin) {
                    self.excluded += 1;
                    return;
                }
                if v["waitingForDebugger"] != false {
                    self.lost += 1;
                    return;
                }
                let Some(sid) = identifier(&v["sessionId"]) else {
                    self.lost += 1;
                    return;
                };
                if self.children.contains_key(sid) {
                    self.lost += 1;
                    return;
                }
                if !self.room(headroom) {
                    return;
                }
                if self.live() >= 128 {
                    self.lost += 1;
                    return;
                }
                self.next += 1;
                self.children
                    .insert(sid.into(), (self.next, kind, depth, parent_instance));
                self.push(self.next, 1, kind, "first-seen", ms);
                if let Some(row) = self.rows.last_mut() {
                    row["depth"] = json!(depth);
                    row["parentInstance"] = json!(parent_instance);
                }
                if self.nested && kind == "dedicated-worker" && depth == 1 {
                    if self.subscriptions + self.pending_workers.len() < 32 {
                        self.pending_workers.push(sid.into());
                    } else {
                        self.lost += 1
                    }
                }
            }
            "Target.detachedFromTarget" => {
                if let Some(sid) = identifier(&v["sessionId"])
                    && self
                        .children
                        .get(sid)
                        .is_some_and(|c| c.3 == parent_instance)
                    && let Some((i, k, d, owner)) = self.children.remove(sid)
                    && self.room(headroom)
                {
                    self.push(i, 1, k, "detached", ms);
                    if let Some(row) = self.rows.last_mut() {
                        row["depth"] = json!(d);
                        row["parentInstance"] = json!(owner);
                    }
                    if self.nested && d == 1 {
                        let indirect = self
                            .children
                            .iter()
                            .filter_map(|(sid, c)| (c.3 == Some(i)).then_some(sid.clone()))
                            .collect::<Vec<_>>();
                        let initial = self.charge;
                        for orphan in indirect {
                            if let Some((j, kind, depth, parent)) = self.children.remove(&orphan)
                                && self.room(headroom.saturating_sub(self.charge - initial + 512))
                            {
                                self.push(j, 1, kind, "parent-scope-ended", ms);
                                if let Some(x) = self.rows.last_mut() {
                                    x["depth"] = json!(depth);
                                    x["parentInstance"] = json!(parent);
                                }
                            }
                        }
                    }
                }
            }
            _ => {}
        }
    }
}
fn identifier(v: &Value) -> Option<&str> {
    v.as_str().filter(|x| !x.is_empty() && x.len() <= 128)
}
fn same(raw: &Value, origin: &str) -> bool {
    raw.as_str()
        .and_then(|s| local(s).ok())
        .is_some_and(|u| u.origin().ascii_serialization() == origin)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_direct_same_origin_workers_can_supply_nested_lifecycle() {
        let mut g = Generations::new();
        g.nested = true;
        let origin = "http://localhost:80";
        let mut v = json!({"sessionId":"w","targetInfo":{"type":"worker","url":"http://localhost/w"},"waitingForDebugger":false});
        g.from(
            Some("stranger"),
            "Target.attachedToTarget",
            &v,
            origin,
            1,
            4096,
        );
        assert!(g.rows.is_empty());
        let origin = "http://localhost";
        g.from(None, "Target.attachedToTarget", &v, origin, 2, 4096);
        assert_eq!(g.next_subscription().as_deref(), Some("w"));
        v["sessionId"] = json!("child");
        g.from(Some("w"), "Target.attachedToTarget", &v, origin, 3, 4096);
        assert_eq!(g.rows[1]["parentInstance"], g.rows[0]["instance"]);
        assert!(g.next_subscription().is_none());
        v["sessionId"] = json!("third");
        g.from(
            Some("child"),
            "Target.attachedToTarget",
            &v,
            origin,
            4,
            4096,
        );
        assert_eq!(g.rows.len(), 2);
        g.from(
            None,
            "Target.detachedFromTarget",
            &json!({"sessionId":"w"}),
            origin,
            5,
            4096,
        );
        assert_eq!(g.rows[3]["event"], "parent-scope-ended");
        assert!(g.children.is_empty());
    }
    #[test]
    fn observed_lifetimes_not_process_identity() {
        let mut t = Generations::new();
        let o = "http://localhost:1";
        for l in ["a", "a", "b"] {
            t.visit_frame(
                &json!({"id":"f","url":"http://localhost:1/","loaderId":l}),
                o,
                1,
                1024,
            )
        }
        t.visit_frame(
            &json!({"id":"f","url":"http://localhost:2/","loaderId":"c"}),
            o,
            3,
            1024,
        );
        assert_eq!(t.rows.len(), 3);
        assert_eq!(t.rows[1]["generation"], 2);
        assert_eq!(t.rows[2]["event"], "left-scope");
    }
}
