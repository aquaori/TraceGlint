//! Explicit active measurement on an owned disposable context only. Do not
//! expose this through the read-only hit-test or accept user-provided scripts.
use crate::{Error, INPUT, Result, STALE, cdp::Browser, storage};
use serde_json::{Value, json};
const PROBE: &str = r#"function(selector,property){
 const els=document.querySelectorAll(selector);if(els.length!==1)return {notUnique:true};
 const target=els[0],chain=[];for(let e=target;e&&chain.length<32;e=e.parentElement)chain.push(e);
 const view=[innerWidth,innerHeight],px=v=>/^[-+]?(?:\d+\.?\d*|\.\d+)px$/.test(v)?Number.parseFloat(v):null;
 const actual=()=>px(getComputedStyle(target).getPropertyValue(property));
 const before=actual(),candidates=[];let scanned=0,incomplete=false,eligible=0,inherit=0;
 if(before===null||target.getRootNode()!==document||chain.at(-1)!==document.documentElement||chain.some(e=>e.getAnimations().length))return {partial:true};
 const names=new Set(["font-size","letter-spacing"]);const inheritable=names.has(property);
 // Limit the experiment before making any changes. Metadata deliberately
 // excludes selectors, HTML, declaration text and arbitrary computed strings.
 function walk(rules,loc,indexes,media){
   for(let i=0;i<rules.length;i++){
     if(++scanned>512||indexes.length>6){incomplete=true;return}
     const rule=rules[i],path=[...indexes,i];
     if(rule instanceof CSSMediaRule){if(matchMedia(rule.conditionText).matches)walk(rule.cssRules,loc,path,true);continue}
     if(!(rule instanceof CSSStyleRule)){if("cssRules" in rule||rule instanceof CSSImportRule)incomplete=true;continue}
     if(rule.cssRules?.length)incomplete=true;
     const value=rule.style.getPropertyValue(property).trim();if(!value)continue;
     for(let d=0;d<(inheritable?chain.length:1);d++){
      let matches=false;try{matches=chain[d].matches(rule.selectorText)}catch{incomplete=true}if(!matches)continue;
      if(value==="inherit"||value==="unset"){inherit++;continue}
      if(px(value)===null){incomplete=true;continue}
      eligible++;candidates.push({rule,source:loc,index:path,depth:d,media});
     }
   }
 }
 if(document.styleSheets.length>32||document.adoptedStyleSheets.length)return {partial:true};
 for(let i=0;i<document.styleSheets.length;i++){
   const sheet=document.styleSheets[i];if(sheet.disabled||(sheet.media.mediaText&&!matchMedia(sheet.media.mediaText).matches))continue;
   let loc="inline:"+i;if(sheet.href){try{const u=new URL(sheet.href);if(u.origin!==location.origin||u.pathname.length>160||!/^\/[A-Za-z0-9./_-]*$/.test(u.pathname)){incomplete=true;continue}loc=u.pathname}catch{incomplete=true;continue}}
   try{walk(sheet.cssRules,loc,[],false)}catch{incomplete=true}
 }
 if(chain.some(e=>{const st=e.style?.getPropertyValue(property)?.trim();return st&&st!=="inherit"&&st!=="unset"}))incomplete=true;
 if(incomplete||eligible>12||new Set(candidates.map(c=>c.rule)).size!==candidates.length)return {partial:true,viewport:view,computedPx:before};
 const seen=new Set(),influences=[];
 for(const c of candidates){if(seen.has(c.rule))continue;seen.add(c.rule);
   const style=c.rule.style,original=style.getPropertyValue(property),important=style.getPropertyPriority(property),cssText=style.cssText;
   let a=null,b=null,recovered=false;
   try{
    style.setProperty(property,"73px",important);a=actual();
    style.setProperty(property,"79px",important);b=actual();
   }finally{
    style.setProperty(property,original,important);recovered=style.cssText===cssText&&actual()===before;
   }
   if(!recovered)return {recoveryFailed:true};
   if(a===73&&b===79)influences.push({sheet:c.source,ruleIndexPath:c.index,inheritedDepth:c.depth,activeMedia:c.media});
 }
 if(innerWidth!==view[0]||innerHeight!==view[1]||!target.isConnected||actual()!==before)return {recoveryFailed:true};
 return {viewport:view,computedPx:before,candidateCount:seen.size,inheritDeclarations:inherit,influences,recovered:true};
}"#;
pub fn probe(
    b: &mut Browser,
    sid: &str,
    origin: &str,
    selector: &str,
    property: &str,
) -> Result<Value> {
    if !crate::inspect::simple(selector)
        || ![
            "font-size",
            "letter-spacing",
            "width",
            "margin-left",
            "padding-left",
        ]
        .contains(&property)
    {
        return Err(INPUT);
    }
    let first = storage::document(b, sid, origin)?;
    let world = b.call(
        Some(sid),
        "Page.createIsolatedWorld",
        json!({"frameId":first.0,"worldName":"TraceglintOwnedLayoutProbe"}),
        |_| {},
    )?;
    let id = world["executionContextId"].as_u64().ok_or(STALE)?;
    let raw=b.call(Some(sid),"Runtime.callFunctionOn",json!({"executionContextId":id,"functionDeclaration":PROBE,"returnByValue":true,"arguments":[{"value":selector},{"value":property}]}),|_|{})?;
    if storage::document(b, sid, origin)? != first || !raw["exceptionDetails"].is_null() {
        return Err(Error(
            "MEASUREMENT_INTERRUPTED",
            "Owned context must be retired; measurement or restoration was not confirmed.",
        ));
    }
    let r = &raw["result"]["value"];
    if r["notUnique"] == true {
        return Err(Error("AMBIGUOUS_NODE", "Choose exactly one target."));
    }
    if r["recoveryFailed"] == true {
        return Err(Error(
            "MEASUREMENT_INTERRUPTED",
            "Owned context must be retired; rollback not confirmed.",
        ));
    }
    if r["partial"] == true {
        return Ok(
            json!({"status":"partial","viewport":r["viewport"],"computedPx":r["computedPx"],"winner":null,"meaning":"Unsupported cascade, active animation, non-pixel property or budget. No guess."}),
        );
    }
    let list = r["influences"]
        .as_array()
        .filter(|v| v.len() <= 12)
        .ok_or(STALE)?;
    if r["recovered"] != true {
        return Err(Error("MEASUREMENT_INTERRUPTED", "No recovery proof."));
    }
    Ok(
        json!({"status":if list.len()==1{"ok"}else{"partial"},"property":property,"viewport":r["viewport"],"computedPx":r["computedPx"],"testedRules":r["candidateCount"],"inheritDeclarations":r["inheritDeclarations"],"winner":if list.len()==1{list.first()}else{None},"influences":list,"restored":true,"meaning":"Owned disposable page: each candidate changed to two sentinel pixel values and was restored. Identifies the influential author declaration in this bounded case; not a universal cascade engine."}),
    )
}
