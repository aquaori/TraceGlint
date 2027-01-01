//! S07: explicit single-key observations; no raw values leave the fixture world.
use crate::{DENIED, Error, INPUT, Result, STALE, capture::local, cdp::Browser};
use serde_json::{Value, json};
pub fn valid(kind: &str, key: &str, number: bool) -> Result<()> {
    if ![
        "local",
        "session",
        "cookie",
        "indexed-db",
        "cache",
        "service-worker",
    ]
    .contains(&kind)
        || (number && !["local", "session"].contains(&kind))
        || key.is_empty()
        || key.len() > 96
    {
        return Err(INPUT);
    }
    let permitted = if kind == "service-worker" {
        key.starts_with('/')
            && !key.starts_with("//")
            && !key.contains("..")
            && key
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"/_-.".contains(&b))
    } else {
        key.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"_-.".contains(&b))
    };
    let lower = key.to_ascii_lowercase();
    if !permitted
        || [
            "password",
            "passwd",
            "secret",
            "token",
            "auth",
            "credential",
            "sessionid",
            "api-key",
            "api_key",
            "jwt",
        ]
        .iter()
        .any(|s| lower.contains(s))
    {
        return Err(DENIED);
    }
    Ok(())
}
pub(crate) fn document(b: &mut Browser, sid: &str, origin: &str) -> Result<(String, String)> {
    let tree = b.call(Some(sid), "Page.getFrameTree", json!({}), |_| {})?;
    let f = &tree["frameTree"]["frame"];
    if f["url"]
        .as_str()
        .and_then(|s| local(s).ok())
        .is_none_or(|url| url.origin().ascii_serialization() != origin)
    {
        return Err(STALE);
    }
    let get = |key: &str| {
        f[key]
            .as_str()
            .filter(|s| !s.is_empty())
            .map(str::to_owned)
            .ok_or(STALE)
    };
    Ok((get("id")?, get("loaderId")?))
}
// Fixed function, closed enum, arguments passed by value. No user-supplied code.
// Browser-origin storage is inspected only for the named key. No owner data is
// mutated. A return value is limited to booleans and an optional small integer.
const READ: &str = r#"async function(k,n,want){
try{
 if(k==="local"||k==="session"){
  const raw=Storage.prototype.getItem.call(k==="local"?window.localStorage:window.sessionStorage,n);
  if(raw===null)return {present:false,integer:null,typed:false};
  if(!want)return {present:true,integer:null,typed:false};
  if(!/^-?(0|[1-9][0-9]{0,8})$/.test(raw))return {present:true,integer:null,typed:false};
  return {present:true,integer:Number(raw),typed:true};
 }
 if(k==="cookie"){
  if(!globalThis.cookieStore)return {unsupported:true};
  return {present:(await cookieStore.get(n))!==null};
 }
 if(k==="indexed-db"){
  if(!globalThis.indexedDB?.databases)return {unsupported:true};
  return {present:(await indexedDB.databases()).some(x=>x.name===n)};
 }
 if(k==="cache"){
  if(!globalThis.caches)return {unsupported:true};
  return {present:await caches.has(n)};
 }
 if(k==="service-worker"){
  if(!navigator.serviceWorker)return {unsupported:true};
  return {present:!!await navigator.serviceWorker.getRegistration(new URL(n,location.origin).href)};
 }
 return {unsupported:true};
}catch{return {unknown:true}}
}"#;
// Explicit named JSON reads only. The isolated world checks both the UTF-16
// and UTF-8 input budget before returning a bounded internal primitive string.
// No app getters, caller code, key enumeration or mutation are used.
const JSON_READ: &str = r#"function(k,n){
try{
 const raw=Storage.prototype.getItem.call(k==="local"?window.localStorage:window.sessionStorage,n);
 if(raw===null)return {present:false};
 if(raw.length>4096||new TextEncoder().encode(raw).length>4096)return {present:true,lookup:"input-limit"};
 return {present:true,raw};
}catch{return {unknown:true}}
}"#;
const JSON_INPUT_BYTES: usize = 4096;
use crate::projection::Shape;
pub fn valid_json(kind: &str, key: &str) -> Result<()> {
    valid(kind, key, true)?;
    let lower = key.to_ascii_lowercase();
    if [
        "cookie",
        "session",
        "email",
        "address",
        "phone",
        "apikey",
        "privkey",
        "privatekey",
        "keymaterial",
        "prototype",
        "constructor",
    ]
    .iter()
    .any(|s| lower.contains(s))
    {
        return Err(DENIED);
    }
    Ok(())
}
fn json_projection(v: &Value, shape: &Shape) -> Result<Value> {
    let present = v["present"].as_bool().ok_or(Error(
        "CAPTURE_GAP",
        "Storage was inaccessible; absence was not established.",
    ))?;
    let mut projection = Value::Null;
    let lookup = if !present {
        "absent"
    } else if let Some(raw) = v["raw"].as_str() {
        if raw.len() > JSON_INPUT_BYTES {
            "input-limit"
        } else if let Ok(data) = serde_json::from_str::<Value>(raw) {
            projection = shape.apply(&data);
            if projection["complete"] == true {
                "projected"
            } else {
                "projection-incomplete"
            }
        } else {
            "invalid-json"
        }
    } else if v["lookup"] == "input-limit" {
        "input-limit"
    } else {
        return Err(Error("CAPTURE_GAP", "Storage value was not observed."));
    };
    Ok(
        json!({"status":if !present || lookup == "projected" {"ok"}else{"partial"},
        "present":present,"jsonRequested":true,"lookup":lookup,"projection":projection,
        "visibility":"explicit named local/session JSON projection only"}),
    )
}
pub fn observe_json(
    b: &mut Browser,
    sid: &str,
    origin: &str,
    kind: &str,
    key: &str,
    shape: &Shape,
) -> Result<Stamped> {
    valid_json(kind, key)?;
    let first = document(b, sid, origin)?;
    let world = b.call(
        Some(sid),
        "Page.createIsolatedWorld",
        json!({"frameId":first.0,"worldName":"TraceglintReadOnlyStorage"}),
        |_| {},
    )?;
    let ctx = world["executionContextId"].as_u64().ok_or(STALE)?;
    let value=b.call(Some(sid),"Runtime.callFunctionOn",json!({"functionDeclaration":JSON_READ,"executionContextId":ctx,"returnByValue":true,"arguments":[{"value":kind},{"value":key}]}),|_|{})?;
    if document(b, sid, origin)? != first {
        return Err(STALE);
    }
    if !value["exceptionDetails"].is_null() {
        return Err(Error(
            "CAPTURE_GAP",
            "Storage read did not complete; no value inferred.",
        ));
    }
    let mut result = json_projection(&value["result"]["value"], shape)?;
    result["kind"] = json!(kind);
    result["document"] = json!(first.1);
    Ok(Stamped {
        value: result,
        frame: first.0,
        loader: first.1,
    })
}
// Compare complete typed values rather than raw JSON spelling. Storage
// projections use the same bounded finite-number semantics as other shapes.
pub fn equal_json(a: &Value, b: &Value) -> bool {
    match (a, b) {
        (Value::Number(a), Value::Number(b)) => a.as_f64() == b.as_f64(),
        (Value::Array(a), Value::Array(b)) => {
            a.len() == b.len() && a.iter().zip(b).all(|(x, y)| equal_json(x, y))
        }
        (Value::Object(a), Value::Object(b)) => {
            a.len() == b.len()
                && a.iter()
                    .all(|(k, x)| b.get(k).is_some_and(|y| equal_json(x, y)))
        }
        _ => a == b,
    }
}
pub(crate) struct Stamped {
    pub value: Value,
    pub frame: String,
    pub loader: String,
}
pub const BOUNDARY_SOURCE: &str = "storage.boundary";
pub const JSON_BOUNDARY_SOURCE: &str = "storage.json.boundary";
// Only an exact scalar/empty-container leaf path in the same finite Shape
// vocabulary; not general JSONPath, traversal or a browser instruction.
pub fn valid_leaf_path(path: &str) -> bool {
    let Some(mut rest) = path
        .strip_prefix('$')
        .filter(|_| path.is_ascii() && path.len() <= 128)
    else {
        return false;
    };
    let mut depth = 0;
    while !rest.is_empty() {
        depth += 1;
        if depth > 4 {
            return false;
        }
        if let Some(after) = rest.strip_prefix('.') {
            let n = after
                .bytes()
                .take_while(|b| b.is_ascii_alphanumeric() || *b == b'_')
                .count();
            if !crate::projection::key_ok(&after[..n]) {
                return false;
            }
            rest = &after[n..];
        } else if let Some(after) = rest.strip_prefix('[') {
            let b = after.as_bytes();
            if b.len() < 2 || !matches!(b[0], b'0'..=b'7') || b[1] != b']' {
                return false;
            }
            rest = &after[2..];
        } else {
            return false;
        }
    }
    true
}
pub fn json_boundary_columns() -> crate::program::Columns {
    [
        ("phase", "string"),
        ("gapMs", "number"),
        ("snapshotMs", "number"),
        ("projectionId", "number"),
        ("storageKind", "string"),
        ("present", "boolean"),
        ("differentDocument", "boolean"),
        ("boundaryEpoch", "number"),
        ("valuePath", "string"),
        ("valueKind", "string"),
        ("textValue", "string"),
        ("numberValue", "number"),
        ("booleanValue", "boolean"),
        ("unavailableReason", "string"),
        ("projectionComplete", "boolean"),
    ]
    .into_iter()
    .map(|(k, v)| (k.into(), v))
    .collect()
}
pub(crate) fn json_boundary_rows(report: &Value, meta: Value) -> Result<Vec<Value>> {
    let mut rows = if report["projection"].is_object() {
        crate::projected_rows::storage_leaves(&report["projection"])?
    } else {
        let absent = report["present"] == false;
        vec![
            json!({"valuePath":"$","valueKind":if absent{"absent"}else{"unavailable"},"projectionComplete":absent,
            "textValue":null,"numberValue":null,"booleanValue":null,"unavailableReason":if absent{Value::Null}else{report["lookup"].clone()}}),
        ]
    };
    let fields = meta.as_object().ok_or(INPUT)?;
    for row in &mut rows {
        row.as_object_mut().ok_or(INPUT)?.extend(fields.clone());
    }
    Ok(rows)
}

pub fn boundary_columns() -> crate::program::Columns {
    [
        ("phase", "string"),
        ("gapMs", "number"),
        ("snapshotMs", "number"),
        ("projectionId", "number"),
        ("storageKind", "string"),
        ("present", "boolean"),
        ("integerRequested", "boolean"),
        ("integer", "number"),
        ("lookup", "string"),
        ("visibility", "string"),
        ("differentDocument", "boolean"),
        ("boundaryEpoch", "number"),
    ]
    .into_iter()
    .map(|(k, t)| (k.into(), t))
    .collect()
}
pub fn observe(
    b: &mut Browser,
    sid: &str,
    origin: &str,
    kind: &str,
    key: &str,
    number: bool,
) -> Result<Stamped> {
    valid(kind, key, number)?;
    let first = document(b, sid, origin)?;
    let world = b.call(
        Some(sid),
        "Page.createIsolatedWorld",
        json!({"frameId":first.0,"worldName":"TraceglintReadOnlyStorage"}),
        |_| {},
    )?;
    let ctx = world["executionContextId"].as_u64().ok_or(STALE)?;
    let value=b.call(Some(sid),"Runtime.callFunctionOn",json!({"functionDeclaration":READ,"executionContextId":ctx,"returnByValue":true,"awaitPromise":true,"arguments":[{"value":kind},{"value":key},{"value":number}]}),|_|{})?;
    if document(b, sid, origin)? != first {
        return Err(STALE);
    }
    if !value["exceptionDetails"].is_null() {
        return Err(Error(
            "CAPTURE_GAP",
            "Storage read did not complete; no value inferred.",
        ));
    }
    let v = &value["result"]["value"];
    if v["unsupported"] == true {
        return Err(Error(
            "UNSUPPORTED",
            "This browser does not support the selected metadata API.",
        ));
    }
    let present = v["present"].as_bool().ok_or(Error(
        "CAPTURE_GAP",
        "Storage was inaccessible; absence was not established.",
    ))?;
    let integer = if number && v["typed"] == true {
        v["integer"]
            .as_i64()
            .filter(|n| (-999999999..=999999999).contains(n))
    } else {
        None
    };
    Ok(Stamped {
        value: json!({"status":if number&&present&&integer.is_none(){"partial"}else{"ok"},"present":present,"integer":integer,
        "integerRequested":number,"kind":kind,"visibility":if kind=="cookie"{"script-visible cookies only; HttpOnly is unknown"}else{"named same-origin entry"},"document":first.1}),
        frame: first.0,
        loader: first.1,
    })
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn exact_storage_leaf_paths_and_unavailable_states() {
        for p in ["$", "$.rev", "$.list[0].done", "$.list[7].next"] {
            assert!(valid_leaf_path(p));
        }
        for p in [
            "",
            "$.token",
            "$.a[*]",
            "$.a[8]",
            "$..a",
            "$.a[00]",
            "$.a['b']",
            "$.a.b.c.d.e",
            "$.a[0]suffix",
        ] {
            assert!(!valid_leaf_path(p));
        }
        let shape=Shape::parse(r#"{"fields":{"actual":"null","red":{"text":32},"empty":{"items":"boolean","maxItems":2}}}"#).unwrap();
        let report=json_projection(&json!({"present":true,"raw":r#"{"actual":null,"red":"name@example.invalid","empty":[]}"#}),&shape).unwrap();
        let rows = json_boundary_rows(&report, json!({"projectionId":3})).unwrap();
        let at = |p: &str| rows.iter().find(|r| r["valuePath"] == p).unwrap();
        assert_eq!(at("$.actual")["valueKind"], "null");
        assert_eq!(at("$.empty")["valueKind"], "empty-array");
        assert_eq!(at("$.red")["valueKind"], "unavailable");
        assert_eq!(at("$.red")["unavailableReason"], "redacted");
        assert!(
            !rows
                .iter()
                .any(|r| r.get("atMs").is_some() || r.to_string().contains("name@example.invalid"))
        );
        let missing = json_projection(&json!({"present":false}), &shape).unwrap();
        assert_eq!(
            json_boundary_rows(&missing, json!({})).unwrap()[0]["valueKind"],
            "absent"
        );
    }
    #[test]
    fn json_projection_census_is_bounded_and_private() {
        let shape =
            Shape::parse(r#"{"fields":{"title":{"text":24},"done":"boolean","count":"number"}}"#)
                .unwrap();
        let row=json_projection(&json!({"present":true,"raw":r#"{"title":"draft","done":false,"count":0,"private":"do-not-return"}"#}),&shape).unwrap();
        assert_eq!(
            row["projection"]["value"],
            json!({"title":"draft","done":false,"count":0})
        );
        assert!(!row.to_string().contains("do-not-return"));
        let row=json_projection(&json!({"present":true,"raw":r#"{"title":"reader@example.invalid","done":false,"count":0}"#}),&shape).unwrap();
        assert_eq!(row["status"], "partial");
        assert_eq!(row["projection"]["value"]["title"], Value::Null);
        assert!(!row.to_string().contains("reader@example.invalid"));
        for (raw, reason) in [
            ("{broken".to_owned(), "invalid-json"),
            ("x".repeat(4097), "input-limit"),
        ] {
            let row = json_projection(&json!({"present":true,"raw":raw}), &shape).unwrap();
            assert_eq!(row["lookup"], reason);
            assert_eq!(row["projection"], Value::Null);
        }
        assert_eq!(
            json_projection(&json!({"present":false}), &shape).unwrap()["status"],
            "ok"
        );
        assert!(json_projection(&json!({"unknown":true}), &shape).is_err());
        assert!(valid_json("local", "todos-duel").is_ok());
        assert!(valid_json("session", "profileEmail").is_err());
        assert!(valid_json("cookie", "other").is_err());
        assert!(equal_json(&json!({"a":[1,2.0]}), &json!({"a":[1.0,2]})));
        assert!(!equal_json(&json!([1, 2]), &json!([2, 1])));
    }
    #[test]
    fn scoped_input_only() {
        assert!(valid("local", "cart-count", true).is_ok());
        assert!(valid("cookie", "token", false).is_err());
        assert!(valid("service-worker", "//another", false).is_err());
        assert!(valid("cache", "cache", true).is_err());
        assert!(valid("local", "k(){};", true).is_err());
    }
}
