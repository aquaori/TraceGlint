//! Bounded, read-only inspection of a single explicit disposable page.
use crate::{
    Error, INPUT, Result, STALE,
    capture::local,
    cdp::{Browser, Packet},
};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    time::{Duration, Instant},
};
const BAD: Error = Error("CDP_ERROR", "Required inspection metadata is absent.");
const AMBIG: Error = Error(
    "AMBIGUOUS_NODE",
    "Select exactly one node using #id, .class or tag.",
);
const MISSING: Error = Error(
    "NODE_NOT_FOUND",
    "The selector did not match this document.",
);
fn ident(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 96
        && (s.as_bytes()[0].is_ascii_alphabetic() || s.starts_with('_'))
        && s.bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"_-".contains(&c))
}
pub(crate) fn simple(s: &str) -> bool {
    ident(s.strip_prefix(['#', '.']).unwrap_or(s))
}
fn frame(tree: &Value, origin: &str) -> Result<(String, String)> {
    let f = &tree["frameTree"]["frame"];
    if f["url"]
        .as_str()
        .and_then(|s| local(s).ok())
        .is_none_or(|u| u.origin().ascii_serialization() != origin)
    {
        return Err(STALE);
    }
    let take = |k: &str| {
        f[k].as_str()
            .filter(|s| !s.is_empty())
            .map(str::to_owned)
            .ok_or(BAD)
    };
    Ok((take("id")?, take("loaderId")?))
}
struct Scope<'a> {
    b: &'a mut Browser,
    sid: &'a str,
    origin: &'a str,
    frame: String,
    changed: bool,
    dom_changed: bool,
    deadline: Option<Instant>,
    sheets: HashMap<String, String>,
    parents: HashMap<u64, u64>,
}
impl Scope<'_> {
    fn call(&mut self, name: &'static str, arg: Value) -> Result<Value> {
        let timeout = self.deadline.map_or(Duration::from_secs(3), |end| {
            end.saturating_duration_since(Instant::now())
                .min(Duration::from_secs(3))
        });
        if timeout.is_zero() {
            return Err(crate::TIMEOUT);
        }
        let sid = self.sid;
        let origin = self.origin;
        let frame = &self.frame;
        let sheets = &mut self.sheets;
        let parents = &mut self.parents;
        let changed = &mut self.changed;
        let dom_changed = &mut self.dom_changed;
        self.b
            .call_until(Some(sid), name, arg, timeout, |p: Packet| {
                if p.session_id.as_deref() != Some(sid) {
                    return;
                }
                let v = &p.params;
                match p.method.as_deref() {
                    Some("Page.frameNavigated") if v["frame"]["parentId"].is_null() => {
                        *changed = true
                    }
                    Some("Page.frameDetached") if v["frameId"].as_str() == Some(frame) => {
                        *changed = true
                    }
                    Some("CSS.styleSheetAdded") => {
                        *dom_changed = true;
                        let h = &v["header"];
                        if h["frameId"].as_str() != Some(frame)
                            || sheets.len() >= 128
                            || h["isInline"] == true
                        {
                            return;
                        }
                        if let (Some(id), Some(url)) = (
                            h["styleSheetId"].as_str(),
                            h["sourceURL"].as_str().and_then(|u| local(u).ok()),
                        ) && url.origin().ascii_serialization() == origin
                            && url.path().len() <= 192
                            && url
                                .path()
                                .bytes()
                                .all(|c| c.is_ascii_alphanumeric() || b"/-._".contains(&c))
                        {
                            sheets.insert(id.to_owned(), url.path().to_owned());
                        }
                    }
                    Some(
                        "DOM.documentUpdated"
                        | "DOM.childNodeInserted"
                        | "DOM.childNodeRemoved"
                        | "DOM.attributeModified"
                        | "DOM.attributeRemoved"
                        | "CSS.styleSheetChanged",
                    ) => {
                        *dom_changed = true;
                    }
                    Some("CSS.styleSheetRemoved") => {
                        *dom_changed = true;
                        if let Some(k) = v["styleSheetId"].as_str() {
                            sheets.remove(k);
                        }
                    }
                    Some("DOM.setChildNodes") => {
                        if let (Some(id), Some(ns)) =
                            (v["parentId"].as_u64(), v["nodes"].as_array())
                        {
                            for n in ns {
                                record(parents, id, n, 0)
                            }
                        }
                    }
                    _ => {}
                }
            })
            .map_err(|e| Error(e.0, name))
    }
    fn find(&mut self, root: u64, s: &str) -> Result<u64> {
        let v = self.call("DOM.querySelectorAll", json!({"nodeId":root,"selector":s}))?;
        let ids = v["nodeIds"].as_array().ok_or(BAD)?;
        match ids.as_slice() {
            [] => Err(MISSING),
            [one] => one.as_u64().ok_or(BAD),
            _ => Err(AMBIG),
        }
    }
}
// Keep only frontend integer relationships, never text/attributes from DOM events.
fn record(out: &mut HashMap<u64, u64>, parent: u64, node: &Value, depth: usize) {
    if depth > 20 || out.len() >= 4096 {
        return;
    }
    if let Some(id) = node["nodeId"].as_u64() {
        out.insert(id, parent);
        if let Some(a) = node["children"].as_array() {
            for child in a {
                record(out, id, child, depth + 1)
            }
        }
    }
}
fn relation(parents: &HashMap<u64, u64>, root: u64, want: u64, mut hit: u64) -> &'static str {
    if hit == want {
        return "self";
    }
    for _ in 0..128 {
        if hit == root {
            return "other";
        }
        let Some(next) = parents.get(&hit) else {
            return "unknown";
        };
        hit = *next;
        if hit == want {
            return "descendant";
        }
    }
    "unknown"
}
fn point(model: &Value) -> Result<(i64, i64)> {
    let a = model["model"]["border"]
        .as_array()
        .filter(|a| a.len() == 8)
        .ok_or(BAD)?;
    let mut points = [0.; 8];
    for (i, v) in a.iter().enumerate() {
        points[i] = v.as_f64().filter(|x| x.abs() < 1e8).ok_or(BAD)?;
    }
    let x = (points[0] + points[2] + points[4] + points[6]) / 4.;
    let y = (points[1] + points[3] + points[5] + points[7]) / 4.;
    Ok((x.round() as i64, y.round() as i64))
}
fn safe_property(name: &str, value: &str) -> Option<Value> {
    match name {
        "opacity" => value
            .parse::<f64>()
            .ok()
            .filter(|x| (0.0..=1.0).contains(x))
            .map(|x| json!(x)),
        "pointer-events"
            if [
                "auto",
                "none",
                "all",
                "visible",
                "painted",
                "fill",
                "stroke",
                "visibleFill",
                "visibleStroke",
                "visiblePainted",
                "bounding-box",
            ]
            .contains(&value) =>
        {
            Some(json!(value))
        }
        _ => None,
    }
}
pub fn hit_test(
    b: &mut Browser,
    sid: &str,
    origin: &str,
    selector: &str,
    suspect: Option<&str>,
) -> Result<Value> {
    hit_test_stamped(b, sid, origin, selector, suspect).map(|o| o.value)
}
pub(crate) struct Stamped {
    pub value: Value,
    pub frame: String,
    pub loader: String,
}
pub(crate) fn hit_test_stamped(
    b: &mut Browser,
    sid: &str,
    origin: &str,
    selector: &str,
    suspect: Option<&str>,
) -> Result<Stamped> {
    if !simple(selector) || suspect.is_some_and(|s| !simple(s)) {
        return Err(INPUT);
    }
    let mut a = Scope {
        b,
        sid,
        origin,
        frame: String::new(),
        changed: false,
        dom_changed: false,
        deadline: None,
        sheets: HashMap::new(),
        parents: HashMap::new(),
    };
    a.call("Page.enable", json!({}))?;
    let start = frame(&a.call("Page.getFrameTree", json!({}))?, origin)?;
    a.frame = start.0.clone();
    a.changed = false;
    a.call("DOM.enable", json!({}))?;
    a.call("CSS.enable", json!({}))?;
    let doc = a.call("DOM.getDocument", json!({"depth":1,"pierce":false}))?;
    let root = doc["root"]["nodeId"].as_u64().ok_or(BAD)?;
    if let Some(children) = doc["root"]["children"].as_array() {
        for child in children {
            record(&mut a.parents, root, child, 0)
        }
    }
    let want = a.find(root, selector)?;
    let suspect_id = suspect.map(|s| a.find(root, s)).transpose()?;
    let box1 = a.call("DOM.getBoxModel", json!({"nodeId":want}))?;
    let (x, y) = point(&box1)?;
    let metrics = a.call("Page.getLayoutMetrics", json!({}))?;
    let vp = &metrics["cssVisualViewport"];
    if vp["scale"].as_f64() != Some(1.0)
        || vp["zoom"].as_f64().is_some_and(|v| v != 1.0)
        || vp["offsetX"].as_f64() != Some(0.0)
        || vp["offsetY"].as_f64() != Some(0.0)
    {
        return Err(Error(
            "UNSUPPORTED",
            "Only the unzoomed desktop viewport is currently verified.",
        ));
    }
    if x < 0
        || y < 0
        || x as f64 >= vp["clientWidth"].as_f64().ok_or(BAD)?
        || y as f64 >= vp["clientHeight"].as_f64().ok_or(BAD)?
    {
        return Err(Error(
            "NOT_VISIBLE",
            "Target center is offscreen. The inspector does not scroll the page.",
        ));
    }
    // Box quad and output are viewport CSS pixels. Chromium hit test takes document coordinates.
    let dx = vp["pageX"].as_f64().ok_or(BAD)?;
    let dy = vp["pageY"].as_f64().ok_or(BAD)?;
    let at = json!({"x":(x as f64+dx).round() as i64,"y":(y as f64+dy).round() as i64,"includeUserAgentShadowDOM":false,"ignorePointerEventsNone":false});
    let hit = a.call("DOM.getNodeForLocation", at.clone())?;
    if hit["frameId"] != start.0 {
        return Err(Error(
            "OUT_OF_SCOPE",
            "Hit is in another frame; no subframe metadata returned.",
        ));
    }
    let backend = hit["backendNodeId"].as_u64().ok_or(BAD)?;
    let hit_id = a.call(
        "DOM.pushNodesByBackendIdsToFrontend",
        json!({"backendNodeIds":[backend]}),
    )?["nodeIds"][0]
        .as_u64()
        .filter(|x| *x != 0)
        .ok_or(BAD)?;
    let description = a.call("DOM.describeNode", json!({"nodeId":hit_id,"depth":0}))?;
    let tag = description["node"]["localName"]
        .as_str()
        .filter(|n| ident(n));
    let val = a.call("CSS.getComputedStyleForNode", json!({"nodeId":hit_id}))?;
    let mut computed = json!({});
    for p in val["computedStyle"].as_array().ok_or(BAD)? {
        if let (Some(n), Some(s)) = (p["name"].as_str(), p["value"].as_str())
            && let Some(v) = safe_property(n, s)
        {
            computed[n] = v;
        }
    }
    let m = a.call("CSS.getMatchedStylesForNode", json!({"nodeId":hit_id}))?;
    let mut rules = Vec::new();
    let mut more = false;
    for r in m["matchedCSSRules"].as_array().ok_or(BAD)? {
        let r = &r["rule"];
        let Some(path) = r["styleSheetId"].as_str().and_then(|id| a.sheets.get(id)) else {
            continue;
        };
        for p in r["style"]["cssProperties"].as_array().into_iter().flatten() {
            if p["disabled"] == true || p["parsedOk"] == false {
                continue;
            }
            if let (Some(n), Some(s), Some(line)) = (
                p["name"].as_str(),
                p["value"].as_str(),
                p["range"]["startLine"].as_u64(),
            ) && let Some(v) = safe_property(n, s)
            {
                if rules.len() < 8 {
                    rules.push(json!({"sheet":path,"line":line.saturating_add(1),"property":n,"value":v,"important":p["important"]==true}));
                } else {
                    more = true;
                }
            }
        }
    }
    let again = a.find(root, selector)?;
    let box2 = a.call("DOM.getBoxModel", json!({"nodeId":again}))?;
    let vp2 = a.call("Page.getLayoutMetrics", json!({}))?;
    if &vp2["cssVisualViewport"] != vp {
        return Err(STALE);
    }
    let hit2 = a.call("DOM.getNodeForLocation", at)?;
    let end = frame(&a.call("Page.getFrameTree", json!({}))?, origin)?;
    if a.changed
        || end != start
        || again != want
        || box1["model"]["border"] != box2["model"]["border"]
        || hit2["frameId"] != start.0
        || hit2["backendNodeId"] != backend
    {
        return Err(STALE);
    }
    let kind = relation(&a.parents, root, want, hit_id);
    Ok(Stamped {
        value: json!({"status":if kind=="unknown"{"partial"}else{"ok"},"scope":"main-document/center-point","point":{"x":x,"y":y},"targetBorderQuad":box1["model"]["border"],"hitTag":tag,"relation":kind,"suspectIsHit":suspect_id.map(|id|id==hit_id),"computed":computed,"candidateRules":rules,"truncatedRules":more,"caveat":"Matched candidates, not definite cascade winners. This point-in-time observation is not a click or business postcondition."}),
        frame: start.0,
        loader: start.1,
    })
}
// A passive, deliberately bounded diagnostic of computed CSS blockers. It
// does not replace hit testing, pixel visibility, layout or AX verification.
const VIS_DEPTH: usize = 12;
const VIS_RULES: usize = 8;
const VIS_PROPS: &[&str] = &["display", "visibility", "opacity", "content-visibility"];
fn visibility_property(name: &str, value: &str) -> Option<Value> {
    match name {
        "display" => Some(json!(match value {
            "none" | "contents" | "block" | "inline" | "inline-block" | "flex" | "inline-flex"
            | "grid" | "inline-grid" | "flow-root" | "list-item" | "table" | "inline-table"
            | "table-row" | "table-cell" | "table-caption" | "table-row-group"
            | "table-header-group" | "table-footer-group" | "table-column"
            | "table-column-group" | "ruby" | "ruby-base" | "ruby-text" => value,
            _ => "other",
        })),
        "visibility" if ["visible", "hidden", "collapse"].contains(&value) => Some(json!(value)),
        "content-visibility" if ["visible", "auto", "hidden"].contains(&value) => {
            Some(json!(value))
        }
        "opacity" => safe_property(name, value),
        _ => None,
    }
}
fn safe_tag(name: &str) -> Option<&str> {
    // Standard tags only: never expose an arbitrary custom component name.
    [
        "html",
        "body",
        "main",
        "section",
        "article",
        "aside",
        "header",
        "footer",
        "nav",
        "div",
        "span",
        "label",
        "button",
        "a",
        "input",
        "textarea",
        "select",
        "option",
        "form",
        "fieldset",
        "legend",
        "ul",
        "ol",
        "li",
        "dl",
        "dt",
        "dd",
        "p",
        "h1",
        "h2",
        "h3",
        "h4",
        "h5",
        "h6",
        "table",
        "thead",
        "tbody",
        "tfoot",
        "tr",
        "th",
        "td",
        "img",
        "picture",
        "canvas",
        "svg",
        "g",
        "path",
        "summary",
        "details",
        "dialog",
        "output",
        "figure",
        "figcaption",
        "video",
        "audio",
        "iframe",
    ]
    .contains(&name)
    .then_some(name)
}
#[derive(PartialEq)]
struct VisibilityNode {
    id: u64,
    backend: u64,
    tag: Option<String>,
    computed: Value,
}
#[derive(PartialEq)]
struct VisibilityChain {
    nodes: Vec<VisibilityNode>,
    complete: bool,
}
fn visibility_chain(a: &mut Scope<'_>, root: u64, selector: &str) -> Result<VisibilityChain> {
    let mut id = a.find(root, selector)?;
    let mut nodes = Vec::new();
    while id != root && nodes.len() < VIS_DEPTH {
        if nodes.iter().any(|n: &VisibilityNode| n.id == id) {
            return Err(STALE);
        }
        let description = a.call(
            "DOM.describeNode",
            json!({"nodeId":id,"depth":0,"pierce":false}),
        )?;
        let node = &description["node"];
        if node["nodeType"] != 1 || node["nodeId"].as_u64().is_some_and(|v| v != id) {
            return Err(STALE);
        }
        let backend = node["backendNodeId"]
            .as_u64()
            .filter(|v| *v > 0)
            .ok_or(BAD)?;
        let tag = node["localName"]
            .as_str()
            .and_then(safe_tag)
            .map(str::to_owned);
        let response = a.call("CSS.getComputedStyleForNode", json!({"nodeId":id}))?;
        let mut computed =
            json!({"display":null,"visibility":null,"opacity":null,"content-visibility":null});
        for v in response["computedStyle"].as_array().ok_or(BAD)? {
            if let (Some(name), Some(raw)) = (v["name"].as_str(), v["value"].as_str())
                && VIS_PROPS.contains(&name)
                && let Some(value) = visibility_property(name, raw)
            {
                if !computed[name].is_null() {
                    return Err(BAD);
                }
                computed[name] = value;
            }
        }
        nodes.push(VisibilityNode {
            id,
            backend,
            tag,
            computed,
        });
        let Some(parent) = a.parents.get(&id).copied().filter(|p| *p > 0) else {
            break;
        };
        id = parent;
    }
    Ok(VisibilityChain {
        nodes,
        complete: id == root,
    })
}
struct Blocker {
    depth: usize,
    property: &'static str,
    reason: &'static str,
    value: Value,
}
fn observed_blockers(nodes: &[VisibilityNode]) -> Vec<Blocker> {
    let mut out = Vec::new();
    for (depth, n) in nodes.iter().enumerate() {
        let c = &n.computed;
        if c["display"] == "none" {
            out.push(Blocker {
                depth,
                property: "display",
                reason: "display-none",
                value: json!("none"),
            });
        }
        // display:contents does not generate the principal box; opacity
        // there must not be misreported as hiding its descendants.
        if c["opacity"].as_f64() == Some(0.0)
            && c["display"]
                .as_str()
                .is_some_and(|d| !["none", "contents", "other"].contains(&d))
        {
            out.push(Blocker {
                depth,
                property: "opacity",
                reason: "opacity-zero",
                value: json!(0),
            });
        }
        // visibility is inherited but descendants can override it. Only the
        // selected node's computed value supports this observation; an
        // ancestor's hidden value alone is not a blocker for a visible child.
        if depth == 0 && matches!(c["visibility"].as_str(), Some("hidden" | "collapse")) {
            out.push(Blocker {
                depth,
                property: "visibility",
                reason: "target-computed-visibility",
                value: c["visibility"].clone(),
            });
        }
    }
    out
}
fn safe_sheet(path: &str) -> bool {
    !crate::projection::sensitive(path)
        && ![
            "secret",
            "token",
            "credential",
            "cookie",
            "session",
            "auth",
            "password",
        ]
        .iter()
        .any(|key| path.to_ascii_lowercase().contains(key))
}
fn rule_candidates(
    a: &mut Scope<'_>,
    chain: &VisibilityChain,
    blocked: &[Blocker],
) -> Result<(Vec<Value>, bool)> {
    // The selected node may inherit visibility; look at matching ancestor
    // declarations too, but never assert one of these is the cascade winner.
    let mut wanted: Vec<(usize, &str, Value)> = blocked
        .iter()
        .map(|x| (x.depth, x.property, x.value.clone()))
        .collect();
    if let Some(v) = blocked.iter().find(|b| b.property == "visibility") {
        for (i, n) in chain.nodes.iter().enumerate().skip(1) {
            if n.computed["visibility"] == v.value {
                wanted.push((i, "visibility", v.value.clone()));
            }
        }
    }
    let mut out = Vec::new();
    let mut truncated = false;
    let mut depths: Vec<usize> = Vec::new();
    for (depth, _, _) in &wanted {
        if !depths.contains(depth) {
            depths.push(*depth)
        }
    }
    if depths.len() > 4 {
        truncated = true;
        depths.truncate(4)
    }
    for depth in depths {
        let matched = a.call(
            "CSS.getMatchedStylesForNode",
            json!({"nodeId":chain.nodes[depth].id}),
        )?;
        let mut add = |p: &Value, path: Option<&str>, kind: &str| {
            if p["disabled"] == true || p["parsedOk"] == false {
                return;
            }
            let (Some(name), Some(raw)) = (p["name"].as_str(), p["value"].as_str()) else {
                return;
            };
            let Some(value) = visibility_property(name, raw) else {
                return;
            };
            if !wanted.iter().any(|(d, n, v)| {
                *d == depth
                    && *n == name
                    && (*v == value || name == "opacity" && v.as_f64() == value.as_f64())
            }) {
                return;
            }
            let line = path
                .and_then(|_| p["range"]["startLine"].as_u64().filter(|v| *v < 1_000_000))
                .map(|v| v + 1);
            let candidate = json!({"depth":depth,"property":name,"value":value,"sourceKind":if kind=="inline"{"inline"}else if line.is_some(){"stylesheet"}else{"unlocated-matched"},"sheet":if line.is_some(){path}else{None},"line":line,"important":p["important"]==true});
            // Chromium can return a parsed declaration and its identical
            // source representation. Do not crowd out distinct locations.
            if out.contains(&candidate) {
                return;
            }
            if out.len() >= VIS_RULES {
                truncated = true;
                return;
            }
            out.push(candidate);
        };
        for p in matched["inlineStyle"]["cssProperties"]
            .as_array()
            .into_iter()
            .flatten()
        {
            add(p, None, "inline")
        }
        for raw in matched["matchedCSSRules"].as_array().ok_or(BAD)? {
            let r = &raw["rule"];
            let path = r["styleSheetId"]
                .as_str()
                .and_then(|id| a.sheets.get(id))
                .map(String::as_str)
                .filter(|p| safe_sheet(p));
            for p in r["style"]["cssProperties"].as_array().into_iter().flatten() {
                add(p, path, "matched")
            }
        }
    }
    Ok((out, truncated))
}
pub fn visibility(b: &mut Browser, sid: &str, origin: &str, selector: &str) -> Result<Value> {
    if !simple(selector) {
        return Err(INPUT);
    }
    let mut a = Scope {
        b,
        sid,
        origin,
        frame: String::new(),
        changed: false,
        dom_changed: false,
        deadline: Some(Instant::now() + Duration::from_secs(4)),
        sheets: HashMap::new(),
        parents: HashMap::new(),
    };
    a.call("Page.enable", json!({}))?;
    let start = frame(&a.call("Page.getFrameTree", json!({}))?, origin)?;
    a.frame = start.0.clone();
    a.changed = false;
    a.call("DOM.enable", json!({}))?;
    a.call("CSS.enable", json!({}))?;
    let doc = a.call("DOM.getDocument", json!({"depth":1,"pierce":false}))?;
    let root = doc["root"]["nodeId"].as_u64().ok_or(BAD)?;
    if let Some(children) = doc["root"]["children"].as_array() {
        for child in children {
            record(&mut a.parents, root, child, 0)
        }
    }
    a.dom_changed = false;
    let before = visibility_chain(&mut a, root, selector)?;
    let blocked = observed_blockers(&before.nodes);
    let (candidates, rules_truncated) = rule_candidates(&mut a, &before, &blocked)?;
    let after = visibility_chain(&mut a, root, selector)?;
    let end = frame(&a.call("Page.getFrameTree", json!({}))?, origin)?;
    if a.changed || a.dom_changed || end != start || before != after {
        return Err(STALE);
    }
    let properties_complete = before
        .nodes
        .iter()
        .all(|n| VIS_PROPS.iter().all(|p| !n.computed[p].is_null()));
    let rows: Vec<_> = before
        .nodes
        .iter()
        .enumerate()
        .map(|(depth, n)| json!({"depth":depth,"tag":n.tag,"computed":n.computed}))
        .collect();
    let blockers:Vec<_>=blocked.iter().map(|x|json!({"depth":x.depth,"relation":if x.depth==0{"self"}else{"ancestor"},"property":x.property,"value":x.value,"reason":x.reason})).collect();
    Ok(
        json!({"schema":"traceglint.visibility.v1","status":if before.complete&&properties_complete{"ok"}else{"partial"},"scope":"bound main document; DOM ancestry, not composed tree or pixels","result":if blockers.is_empty(){"no-supported-blocker-observed"}else{"computed-css-blocker-observed"},"ancestorChainComplete":before.complete,"propertiesComplete":properties_complete,"maxElements":VIS_DEPTH,"elements":rows,"blockers":blockers,"candidateRules":candidates,"candidateRulesTruncated":rules_truncated,"caveat":"Observed display:none, eligible opacity:0 and selected computed visibility only. Matched declarations are candidates, not definite cascade winners; no blocker is not proof of visibility, reachability, paint or clickability. Clipping, occlusion, transforms, content-visibility, other frames and shadow/composed ancestry are not diagnosed."}),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn allowlist_no_expressions_or_text() {
        assert!(simple("#submit"));
        assert!(!simple("#x,iframe"));
        assert!(!simple("[token]"));
        assert_eq!(safe_property("background", "url(secret)"), None);
        assert_eq!(safe_property("opacity", "NaN"), None);
    }
    #[test]
    fn ancestor_gaps_are_unknown() {
        let map = HashMap::from([(3, 2), (2, 1), (4, 1)]);
        assert_eq!(relation(&map, 1, 2, 3), "descendant");
        assert_eq!(relation(&map, 1, 2, 4), "other");
        assert_eq!(relation(&map, 1, 2, 5), "unknown");
    }
}
