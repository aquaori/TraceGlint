//! Explicit read of one IndexedDB record or one CacheStorage response.
//! No enumeration output, raw content, network fallback, mutations or secrets.
use crate::{Error, INPUT, Result, STALE, cdp::Browser, storage};
use serde_json::json;
pub fn validate(kind: &str, name: &str, space: &str, key: &str, field: Option<&str>) -> Result<()> {
    storage::valid("local", name, false)?;
    if let Some(f) = field {
        storage::valid("local", f, false)?;
    }
    match kind {
        "idb-record" => {
            storage::valid("local", space, false)?;
            storage::valid("local", key, false)?;
        }
        "cache-record" => {
            if !space.is_empty() || field.is_none() {
                return Err(INPUT);
            }
            storage::valid("service-worker", key, false)?;
        }
        _ => return Err(INPUT),
    }
    Ok(())
}
const LOOKUP: &str = r#"async function(kind,name,store,key,field){
let finished=false,db=null,timer;
const miss=(lookup)=>({present:false,lookup,integer:null}),absent=()=>miss("record-missing");
const known=v=>({present:true,lookup:Number.isSafeInteger(v)&&Math.abs(v)<=999999999?"integer":"type-unknown",integer:Number.isSafeInteger(v)&&Math.abs(v)<=999999999?v:null});
const pick=v=>field?(v!==null&&typeof v==="object"&&Object.hasOwn(v,field)?v[field]:null):v;
const task=async()=>{
 if(kind==="idb-record"){
   if(!globalThis.indexedDB?.databases)return {unsupported:true};
   if(!(await indexedDB.databases()).some(x=>x.name===name))return miss("database-missing");
   db=await new Promise((resolve,reject)=>{const req=indexedDB.open(name);req.onupgradeneeded=()=>{req.transaction.abort()};req.onsuccess=()=>{if(finished){req.result.close();reject(0)}else resolve(req.result)};req.onerror=()=>reject(0);req.onblocked=()=>reject(0)});
   try{
    if(!db.objectStoreNames.contains(store))return miss("store-missing");
    const tx=db.transaction(store,"readonly"),os=tx.objectStore(store);
    const wait=r=>new Promise((ok,no)=>{r.onsuccess=()=>ok(r.result);r.onerror=()=>no(0)});
    const [k,v]=await Promise.all([wait(os.getKey(key)),wait(os.get(key))]);return k===undefined?absent():known(pick(v));
   }finally{db.close()}
 }
 if(!globalThis.caches)return {unsupported:true};
 const match=await caches.match(new URL(key,location.origin).href,{cacheName:name});if(!match)return absent();
 if(!(match.headers.get("content-type")??"").toLowerCase().includes("application/json")||!match.body)return {present:true,integer:null,lookup:"type-unknown"};
 const reader=match.body.getReader(),decoder=new TextDecoder("utf-8",{fatal:true});let n=0,s="";
 try{
  for(;;){const x=await reader.read();if(x.done)break;n+=x.value.length;if(n>4096){void reader.cancel();return {present:true,integer:null,lookup:"budget-exceeded"}}s+=decoder.decode(x.value,{stream:true})}
  s+=decoder.decode();return known(pick(JSON.parse(s)));
 }catch{return {present:true,integer:null,lookup:"type-unknown"}}finally{reader.releaseLock()}
};
try{return await Promise.race([task(),new Promise(r=>{timer=setTimeout(()=>r({unknown:true}),1500)})])}
catch{return {unknown:true}}finally{finished=true;clearTimeout(timer);if(db)db.close()}
}"#;
pub fn observe(
    b: &mut Browser,
    sid: &str,
    origin: &str,
    spec: (&str, &str, &str, &str, Option<&str>),
) -> Result<storage::Stamped> {
    let (kind, name, space, key, field) = spec;
    validate(kind, name, space, key, field)?;
    let first = storage::document(b, sid, origin)?;
    let world = b.call(
        Some(sid),
        "Page.createIsolatedWorld",
        json!({"frameId":first.0,"worldName":"TraceglintReadOnlyStorage"}),
        |_| {},
    )?;
    let ctx = world["executionContextId"].as_u64().ok_or(STALE)?;
    let v=b.call(Some(sid),"Runtime.callFunctionOn",json!({"functionDeclaration":LOOKUP,"executionContextId":ctx,"awaitPromise":true,"returnByValue":true,"arguments":[{"value":kind},{"value":name},{"value":space},{"value":key},{"value":field}]}),|_|{})?;
    if storage::document(b, sid, origin)? != first {
        return Err(STALE);
    }
    let row = &v["result"]["value"];
    if row["unsupported"] == true {
        return Err(Error("UNSUPPORTED", "Storage API unavailable."));
    }
    let present = row["present"].as_bool().ok_or(Error(
        "CAPTURE_GAP",
        "Read did not complete; inspect fixture and retry.",
    ))?;
    let lookup = row["lookup"]
        .as_str()
        .filter(|s| {
            [
                "database-missing",
                "store-missing",
                "record-missing",
                "integer",
                "type-unknown",
                "budget-exceeded",
            ]
            .contains(s)
        })
        .ok_or(STALE)?;
    let number = row["integer"]
        .as_i64()
        .filter(|n| (-999999999..=999999999).contains(n));
    Ok(storage::Stamped {
        value: json!({"status":if present&&number.is_none(){"partial"}else{"ok"},"kind":kind,"lookup":lookup,"present":present,"integer":number,"integerRequested":true,"document":first.1,"meaning":"Independent snapshot of a named record; not proof that the application read or used it."}),
        frame: first.0,
        loader: first.1,
    })
}
