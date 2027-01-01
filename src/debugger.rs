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
    let uncertain = Error(
        "CLEANUP_INCOMPLETE",
        "Could not confirm attachment identity; detach this runtime.",
    );
    let x = b
        .call(
            None,
            "Target.attachToTarget",
            json!({"targetId":owner.target,"flatten":true}),
            |_| {},
        )
        .map_err(|e| {
            if matches!(e.0, "TIMEOUT" | "DISCONNECTED" | "SCHEMA") {
                uncertain
            } else {
                e
            }
        })?;
    x["sessionId"]
        .as_str()
        .filter(|s| !s.is_empty() && s.len() <= 128)
        .map(str::to_owned)
        .ok_or(uncertain)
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
  return {version:map.version,file:map.file??null,sourceRoot:"",sources:map.sources.map(s=>{const x=label(s);return Array.isArray(wanted)?(wanted.includes(x)?x:""):(x===wanted?wanted:"")}),names:map.names.map(()=>null),mappings:map.mappings};
 }catch{return null}
}"#;
#[derive(Clone, PartialEq, Eq)]
pub(crate) struct LoadedScript {
    pub script: String,
    pub document: (String, String),
    pub context: i64,
    pub hash: String,
}
// Metadata-only short subscription: neither sets a breakpoint, evaluates
// user code nor pauses/resumes execution. The probe path may subsequently
// use this exact verified private script; the observer always detaches.
fn verify_loaded(b: &mut Browser, sid: &str, o: &Owner<'_>, m: &Manifest) -> Result<LoadedScript> {
    let first = storage::document(b, sid, o.origin)?;
    let mut ctx = None;
    let mut context_conflict = false;
    b.call(Some(sid), "Runtime.enable", json!({}), |p| {
        let c = &p.params["context"];
        if p.session_id.as_deref() == Some(sid)
            && p.method.as_deref() == Some("Runtime.executionContextCreated")
            && c["auxData"]["isDefault"] == true
            && c["auxData"]["frameId"] == first.0
            && c["origin"] == o.origin
        {
            let id = c["id"].as_i64();
            context_conflict |= id.is_none() || ctx.is_some_and(|prev| Some(prev) != id);
            ctx = id;
        }
    })?;
    let ctx = ctx.filter(|_| !context_conflict).ok_or(STALE)?;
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
    let last = b.call(Some(sid), "Page.getFrameTree", json!({}), &mut event)?;
    let frame = &last["frameTree"]["frame"];
    if frame["id"] != first.0
        || frame["loaderId"] != first.1
        || frame["url"]
            .as_str()
            .and_then(|url| local(url).ok())
            .is_none_or(|url| url.origin().ascii_serialization() != o.origin)
    {
        return Err(STALE);
    }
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
    Ok(LoadedScript {
        script,
        document: first,
        context: ctx,
        hash: observed.clone(),
    })
}
fn read_map(
    b: &mut Browser,
    sid: &str,
    o: &Owner<'_>,
    m: &Manifest,
    loaded: &LoadedScript,
    wanted: Value,
) -> Result<String> {
    let world = b.call(
        Some(sid),
        "Page.createIsolatedWorld",
        json!({"frameId":loaded.document.0,"worldName":"TraceglintOwnedSourceMap"}),
        |_| {},
    )?;
    let cid = world["executionContextId"].as_u64().ok_or(STALE)?;
    let result=b.call(Some(sid),"Runtime.callFunctionOn",json!({"executionContextId":cid,"functionDeclaration":GET_MAP,"returnByValue":true,"awaitPromise":true,"arguments":[{"value":m.map},{"value":m.map_sha256},{"value":wanted}]}),|_|{})?;
    if result["result"]["value"].is_null() || !result["exceptionDetails"].is_null() {
        return Err(MAP);
    }
    if storage::document(b, sid, o.origin)? != loaded.document {
        return Err(STALE);
    }
    Ok(result["result"]["value"].to_string())
}
pub fn resolve(
    b: &mut Browser,
    sid: &str,
    o: &Owner<'_>,
    m: &Manifest,
    position: (&str, u32, u32),
) -> Result<Resolved> {
    let (source, line, column) = position;
    let loaded = verify_loaded(b, sid, o, m)?;
    let map = read_map(b, sid, o, m, &loaded, json!(source))?;
    let point = sourcemap::lookup(&map, m, source, line, column)?;
    Ok(Resolved {
        script: loaded.script,
        point,
        report: json!({"status":"ok","verified":{"loadedScriptSha256":loaded.hash,"mapSha256":m.map_sha256,"mapPath":m.map},"original":{"source":source,"line":line,"column":column},"generated":{"path":m.generated,"line":point.line+1,"column":point.column+1,"segmentEndColumnExclusive":point.end_column.map(|x|x+1)},"meaning":"One exact source-map segment, matched to the running default-world script and pinned map bytes."}),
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

// Both helpers own only a short session in the authorized disposable page.
// No raw generated source, source text or other script identity leaves them.
pub(crate) fn prepare_stack(
    b: &mut Browser,
    o: &Owner<'_>,
    m: &Manifest,
    allowed: &[String],
) -> Result<(LoadedScript, sourcemap::Forward)> {
    let sid = attach(b, o)?;
    let result = (|| {
        let loaded = verify_loaded(b, &sid, o, m)?;
        let raw = read_map(b, &sid, o, m, &loaded, json!(allowed))?;
        let map = sourcemap::Forward::new(&raw, m, allowed)?;
        Ok((loaded, map))
    })();
    detach(b, &sid)?;
    result
}
pub(crate) fn confirm_stack(
    b: &mut Browser,
    o: &Owner<'_>,
    m: &Manifest,
    expected: &LoadedScript,
) -> Result<()> {
    let sid = attach(b, o)?;
    let result = verify_loaded(b, &sid, o, m);
    detach(b, &sid)?;
    if result? != *expected {
        return Err(MAP);
    }
    Ok(())
}
