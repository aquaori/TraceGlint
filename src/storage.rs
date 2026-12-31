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
pub(crate) struct Stamped {
    pub value: Value,
    pub frame: String,
    pub loader: String,
}
pub const BOUNDARY_SOURCE: &str = "storage.boundary";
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
    fn scoped_input_only() {
        assert!(valid("local", "cart-count", true).is_ok());
        assert!(valid("cookie", "token", false).is_err());
        assert!(valid("service-worker", "//another", false).is_err());
        assert!(valid("cache", "cache", true).is_err());
        assert!(valid("local", "k(){};", true).is_err());
    }
}
