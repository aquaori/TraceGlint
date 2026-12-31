//! Pinned maps for an explicitly owned local test target. Never return source,
//! source contents, general evaluation, tokens, or raw scope variables.
use crate::{
    Error, Result, STALE,
    capture::local,
    cdp::{Browser, Packet},
    sourcemap::{self, MAP, Manifest, Point},
    storage,
};
use serde_json::{Value, json};
pub const FOREIGN: Error = Error(
    "CONTROL_BUSY",
    "A pre-existing or unrelated pause was observed. It was not resumed.",
);
pub struct Owner<'a> {
    pub target: &'a str,
    pub context: &'a str,
    pub origin: &'a str,
}
pub struct Resolved {
    pub script: String,
    pub point: Point,
    pub report: Value,
}
pub fn attach(b: &mut Browser, owner: &Owner<'_>) -> Result<String> {
    let t = b.call(
        None,
        "Target.getTargetInfo",
        json!({"targetId":owner.target}),
        |_| {},
    )?;
    let t = &t["targetInfo"];
    if t["type"] != "page"
        || t["browserContextId"] != owner.context
        || t["url"]
            .as_str()
            .and_then(|s| local(s).ok())
            .is_none_or(|u| u.origin().ascii_serialization() != owner.origin)
    {
        return Err(STALE);
    }
    let x = b.call(
        None,
        "Target.attachToTarget",
        json!({"targetId":owner.target,"flatten":true}),
        |_| {},
    )?;
    x["sessionId"].as_str().map(str::to_owned).ok_or(STALE)
}
pub(crate) fn detach(b: &mut Browser, sid: &str) -> Result<()> {
    b.call(
        None,
        "Target.detachFromTarget",
        json!({"sessionId":sid}),
        |_| {},
    )
    .map(|_| ())
    .map_err(|_| {
        Error(
            "CLEANUP_INCOMPLETE",
            "Could not confirm detachment from the owned diagnostic target.",
        )
    })
}
const GET_MAP: &str = r#"async function(path,digest,wanted){
 try {
  const res=await fetch(path,{credentials:"omit",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(1700)});
  if(!res.ok||!res.body||res.url!==new URL(path,location.origin).href)return null;
  const reader=res.body.getReader(),chunks=[];let n=0;
  try{for(;;){const x=await reader.read();if(x.done)break;n+=x.value.length;if(n>131072){void reader.cancel();return null}chunks.push(x.value)}}finally{reader.releaseLock()}
  const bytes=new Uint8Array(n);let at=0;for(const chunk of chunks){bytes.set(chunk,at);at+=chunk.length}
  const hash=[...new Uint8Array(await crypto.subtle.digest("SHA-256",bytes))].map(x=>x.toString(16).padStart(2,"0")).join("");
  if(hash!==digest)return null;
  const map=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));if(map.sections||!Array.isArray(map.sources)||map.sources.length>128||!Array.isArray(map.names)||map.names.length>8192||typeof map.mappings!=="string")return null;
  const root=map.sourceRoot??"";if(typeof root!=="string"||root.length>256)return null;
  // Metadata only. Never resolve, fetch or open any source, including "../" labels.
  const label=s=>typeof s!=="string"?"":root?(root.endsWith("/")?root:root+"/")+s:s;
  return {version:map.version,file:map.file??null,sourceRoot:"",sources:map.sources.map(s=>label(s)===wanted?wanted:""),names:map.names.map(()=>null),mappings:map.mappings};
 }catch{return null}
}"#;
pub fn resolve(
    b: &mut Browser,
    sid: &str,
    o: &Owner<'_>,
    m: &Manifest,
    position: (&str, u32, u32),
) -> Result<Resolved> {
    let (source, line, column) = position;
    let first = storage::document(b, sid, o.origin)?;
    let mut ctx = None;
    b.call(Some(sid), "Runtime.enable", json!({}), |p| {
        let c = &p.params["context"];
        if p.session_id.as_deref() == Some(sid)
            && p.method.as_deref() == Some("Runtime.executionContextCreated")
            && c["auxData"]["isDefault"] == true
            && c["auxData"]["frameId"] == first.0
            && c["origin"] == o.origin
        {
            ctx = c["id"].as_i64()
        }
    })?;
    let ctx = ctx.ok_or(STALE)?;
    let mut foreign = false;
    let mut scripts = Vec::new();
    let absolute = format!("{}{}", o.origin, m.generated);
    let mut event = |p: Packet| {
        if p.session_id.as_deref() != Some(sid) {
            return;
        }
        if p.method.as_deref() == Some("Debugger.paused") {
            foreign = true
        }
        let v = &p.params;
        if p.method.as_deref() == Some("Debugger.scriptParsed")
            && v["executionContextId"] == ctx
            && v["url"] == absolute
            && scripts.len() < 2
        {
            scripts.push((
                v["scriptId"].as_str().unwrap_or("").to_owned(),
                v["hash"].as_str().unwrap_or("").to_owned(),
                v["sourceMapURL"].as_str().unwrap_or("").to_owned(),
            ))
        }
    };
    b.call(
        Some(sid),
        "Debugger.enable",
        json!({"maxScriptsCacheSize":131072}),
        &mut event,
    )?;
    b.call(Some(sid), "Page.getFrameTree", json!({}), &mut event)?;
    if foreign {
        return Err(FOREIGN);
    }
    let [(_, observed, href)] = scripts.as_slice() else {
        return Err(MAP);
    };
    if observed != &m.generated_sha256 || href.len() > 256 || href.is_empty() {
        return Err(MAP);
    }
    let actual = local(&absolute)?.join(href).map_err(|_| MAP)?;
    if actual.as_str() != format!("{}{}", o.origin, m.map) {
        return Err(MAP);
    }
    let script = scripts[0].0.clone();
    if script.is_empty() || script.len() > 128 {
        return Err(MAP);
    }
    let world = b.call(
        Some(sid),
        "Page.createIsolatedWorld",
        json!({"frameId":first.0,"worldName":"TraceglintOwnedSourceMap"}),
        |_| {},
    )?;
    let cid = world["executionContextId"].as_u64().ok_or(STALE)?;
    let result=b.call(Some(sid),"Runtime.callFunctionOn",json!({"executionContextId":cid,"functionDeclaration":GET_MAP,"returnByValue":true,"awaitPromise":true,"arguments":[{"value":m.map},{"value":m.map_sha256},{"value":source}]}),|_|{})?;
    if result["result"]["value"].is_null() || !result["exceptionDetails"].is_null() {
        return Err(MAP);
    }
    let point = sourcemap::lookup(
        &result["result"]["value"].to_string(),
        m,
        source,
        line,
        column,
    )?;
    if storage::document(b, sid, o.origin)? != first {
        return Err(STALE);
    }
    Ok(Resolved {
        script,
        point,
        report: json!({"status":"ok","verified":{"loadedScriptSha256":observed,"mapSha256":m.map_sha256,"mapPath":m.map},"original":{"source":source,"line":line,"column":column},"generated":{"path":m.generated,"line":point.line+1,"column":point.column+1,"segmentEndColumnExclusive":point.end_column.map(|x|x+1)},"meaning":"One exact source-map segment, matched to the running default-world script and pinned map bytes."}),
    })
}
pub fn map(
    b: &mut Browser,
    o: &Owner<'_>,
    manifest: &str,
    position: (&str, u32, u32),
) -> Result<Value> {
    let m = sourcemap::manifest(manifest)?;
    let sid = attach(b, o)?;
    let resolved = resolve(b, &sid, o, &m, position);
    detach(b, &sid)?;
    let found = resolved?;
    // The debugger's live script ID is private and is never a reusable external ref.
    if found.script.is_empty() || found.point.column > 10_000_000 {
        return Err(MAP);
    }
    Ok(found.report)
}
