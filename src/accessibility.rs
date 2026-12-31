//! Bounded semantic/box evidence for one selected node in one local document.
//! Native role/state only; never export accessible names, text, values, child
//! lists, arbitrary attributes or handles. Closed/UA roots are not inspectable.
use crate::{Error, INPUT, Result, STALE, cdp::Browser, inspect::simple, storage};
use serde_json::{Map, Value, json};
const SCHEMA: Error = Error(
    "EVIDENCE_GAP",
    "Accessibility-tree or layout metadata was unavailable.",
);
const NONE: Error = Error(
    "NODE_NOT_FOUND",
    "The selector did not match in the chosen document or open shadow root.",
);
const MANY: Error = Error(
    "AMBIGUOUS_NODE",
    "Choose a selector that matches exactly one node.",
);
fn one(b: &mut Browser, s: &str, root: u64, selector: &str) -> Result<(u64, u64)> {
    let v = b.call(
        Some(s),
        "DOM.querySelectorAll",
        json!({"nodeId":root,"selector":selector}),
        |_| {},
    )?;
    let ids = v["nodeIds"].as_array().ok_or(SCHEMA)?;
    let node = match ids.as_slice() {
        [] => return Err(NONE),
        [x] => x.as_u64().ok_or(SCHEMA)?,
        _ => return Err(MANY),
    };
    let d = b.call(
        Some(s),
        "DOM.describeNode",
        json!({"nodeId":node,"depth":0}),
        |_| {},
    )?;
    Ok((node, d["node"]["backendNodeId"].as_u64().ok_or(SCHEMA)?))
}
fn selected(
    b: &mut Browser,
    s: &str,
    root: u64,
    selector: &str,
    host: Option<&str>,
) -> Result<(u64, u64, Option<u64>)> {
    let Some(h) = host else {
        let (n, id) = one(b, s, root, selector)?;
        return Ok((n, id, None));
    };
    let (node, host_id) = one(b, s, root, h)?;
    let d = b.call(
        Some(s),
        "DOM.describeNode",
        json!({"nodeId":node,"depth":0,"pierce":false}),
        |_| {},
    )?;
    let roots = d["node"]["shadowRoots"].as_array().ok_or(NONE)?;
    let [r] = roots.as_slice() else {
        return Err(MANY);
    };
    if r["shadowRootType"] != "open" {
        return Err(Error(
            "UNSUPPORTED",
            "Only the explicitly selected open shadow root can be inspected.",
        ));
    }
    let backend = r["backendNodeId"].as_u64().ok_or(SCHEMA)?;
    let pushed = b.call(
        Some(s),
        "DOM.pushNodesByBackendIdsToFrontend",
        json!({"backendNodeIds":[backend]}),
        |_| {},
    )?;
    let root = pushed["nodeIds"][0]
        .as_u64()
        .filter(|n| *n > 0)
        .ok_or(SCHEMA)?;
    let (n, id) = one(b, s, root, selector)?;
    Ok((n, id, Some(host_id)))
}
const ROLES: &[&str] = &[
    "button",
    "checkbox",
    "radio",
    "textbox",
    "combobox",
    "slider",
    "switch",
    "tab",
    "tablist",
    "tabpanel",
    "heading",
    "link",
    "img",
    "menu",
    "menuitem",
    "menuitemcheckbox",
    "menuitemradio",
    "list",
    "listitem",
    "option",
    "listbox",
    "tree",
    "treeitem",
    "dialog",
    "alert",
    "form",
    "main",
    "navigation",
    "banner",
    "complementary",
    "region",
    "table",
    "grid",
    "row",
    "cell",
    "gridcell",
    "columnheader",
    "rowheader",
    "progressbar",
    "status",
    "group",
    "generic",
    "none",
    "StaticText",
    "RootWebArea",
    "SpinButton",
    "spinbutton",
];
pub fn inspect(
    b: &mut Browser,
    s: &str,
    origin: &str,
    selector: &str,
    host: Option<&str>,
) -> Result<Value> {
    if !simple(selector) || host.is_some_and(|h| !simple(h)) {
        return Err(INPUT);
    }
    b.call(Some(s), "Page.enable", json!({}), |_| {})?;
    let first = storage::document(b, s, origin)?;
    b.call(Some(s), "DOM.enable", json!({}), |_| {})?;
    let doc = b.call(
        Some(s),
        "DOM.getDocument",
        json!({"depth":0,"pierce":false}),
        |_| {},
    )?;
    let root = doc["root"]["nodeId"].as_u64().ok_or(SCHEMA)?;
    let (node, id, host_id) = selected(b, s, root, selector, host)?;
    b.call(Some(s), "Accessibility.enable", json!({}), |_| {})?;
    let ax = b.call(
        Some(s),
        "Accessibility.getPartialAXTree",
        json!({"backendNodeId":id,"fetchRelatives":false}),
        |_| {},
    )?;
    let nodes = ax["nodes"].as_array().ok_or(SCHEMA)?;
    let mut matching = nodes.iter().filter(|x| x["backendDOMNodeId"] == id);
    let mut output = json!({"status":"partial","role":null,"ignored":null,"namePresent":null,"states":{},"box":null,"scope":if host.is_some(){"one open shadow root"}else{"main document"},"meaning":"Accessibility semantics and current border geometry. Not a screen-reader or clickability verdict; no label text, value, DOM or handles exported."});
    if let Some(n) = matching.next() {
        if matching.next().is_some() {
            return Err(SCHEMA);
        }
        let role = n["role"]["value"]
            .as_str()
            .map(|s| if ROLES.contains(&s) { s } else { "other" });
        let ignored = n["ignored"].as_bool().ok_or(SCHEMA)?;
        output["role"] = json!(role);
        output["ignored"] = json!(ignored);
        output["namePresent"] = json!(n["name"]["value"].as_str().map(|s| !s.trim().is_empty()));
        let mut states = Map::new();
        if let Some(props) = n["properties"].as_array() {
            for p in props.iter().take(64) {
                let Some(k) = p["name"].as_str() else {
                    continue;
                };
                let v = &p["value"]["value"];
                if matches!(
                    k,
                    "disabled"
                        | "expanded"
                        | "focusable"
                        | "focused"
                        | "required"
                        | "readonly"
                        | "selected"
                        | "multiselectable"
                        | "modal"
                ) && let Some(x) = v.as_bool()
                {
                    states.insert(k.into(), json!(x));
                }
                if matches!(k, "checked" | "pressed")
                    && let Some(x) = v
                        .as_str()
                        .filter(|x| matches!(*x, "true" | "false" | "mixed"))
                {
                    states.insert(k.into(), json!(x));
                }
            }
        }
        output["states"] = Value::Object(states);
        if role.is_some() || ignored {
            output["status"] = json!("ok")
        }
    }
    let model = b.call(Some(s), "DOM.getBoxModel", json!({"nodeId":node}), |_| {});
    if let Ok(m) = model {
        let q = m["model"]["border"].as_array();
        if let Some(a) = q.filter(|a| {
            a.len() == 8
                && a.iter().all(|x| {
                    x.as_f64()
                        .is_some_and(|v| v.is_finite() && v.abs() < 10_000_000.)
                })
        }) {
            output["box"] = json!({"borderQuad":a,"width":m["model"]["width"].as_u64(),"height":m["model"]["height"].as_u64()})
        }
    }
    let (_, id2, host2) = selected(b, s, root, selector, host)?;
    if id != id2 || host_id != host2 || storage::document(b, s, origin)? != first {
        return Err(STALE);
    }
    Ok(output)
}
