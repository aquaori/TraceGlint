//! Explicit first-frame diagnostic local on a pinned developer-owned localhost build.
//! Read one named own data descriptor at a time. Never return CDP handles, siblings, prototypes
//! or getter values. No caller-supplied JavaScript, source expression or object enumeration.
use crate::{Result, cdp::Browser, projection::Shape};
use serde_json::{Value, json};
use std::time::{Duration, Instant};
const PROPERTY: &str = "function(name){const d=Object.getOwnPropertyDescriptor(this,name);if(!d||!Object.hasOwn(d,'value'))return undefined;const v=d.value;if(typeof v==='string'&&v.length>128)return undefined;if(typeof v==='string'||typeof v==='number'||typeof v==='boolean'||typeof v==='object')return v;return undefined}";
struct Reader<'a> {
    browser: &'a mut Browser,
    sid: &'a str,
    until: Instant,
    calls: usize,
    issues: Vec<(String, &'static str)>,
}
impl Reader<'_> {
    fn property(&mut self, id: &str, key: &str) -> Result<Option<Value>> {
        if self.calls >= 24 || Instant::now() >= self.until {
            return Ok(None);
        }
        self.calls += 1;
        let v=self.browser.call(Some(self.sid),"Runtime.callFunctionOn",json!({"objectId":id,"functionDeclaration":PROPERTY,"arguments":[{"value":key}],"generatePreview":false,"returnByValue":false,"silent":true,"throwOnSideEffect":true,"timeout":120}),|_|{})?;
        Ok(if v["exceptionDetails"].is_null() {
            Some(v["result"].clone())
        } else {
            Some(json!({"type":"undefined"}))
        })
    }
    fn issue(&mut self, path: &str, why: &'static str) -> Value {
        self.issues.push((path.to_owned(), why));
        Value::Null
    }
    fn project(&mut self, id: &str, key: &str, s: &Shape, path: &str) -> Result<Value> {
        let Some(v) = self.property(id, key)? else {
            return Ok(self.issue(path, "read-budget"));
        };
        if v["type"] == "undefined" {
            return Ok(self.issue(path, "unavailable"));
        }
        if v["type"] != "object" || v["subtype"] == "null" {
            if let Some(actual) = v
                .get("value")
                .filter(|v| v.is_string() || v.is_boolean() || v.is_number() || v.is_null())
            {
                return Ok(actual.clone());
            }
            return Ok(self.issue(path, "unsupported-value"));
        }
        let Some(inner) = v["objectId"].as_str() else {
            return Ok(self.issue(path, "unsupported-value"));
        };
        match s {
            Shape::Object(cols) if v.get("subtype").is_none() && v["className"] == "Object" => {
                let mut out = json!({});
                for (k, child) in cols {
                    out[k] = self.project(inner, k, child, &format!("{path}.{k}"))?
                }
                Ok(out)
            }
            Shape::List(cap, child) if v["subtype"] == "array" && v["className"] == "Array" => {
                let Some(n) = self
                    .property(inner, "length")?
                    .and_then(|x| x["value"].as_u64())
                else {
                    return Ok(self.issue(path, "read-budget"));
                };
                let mut out = Vec::new();
                for i in 0..n.min(*cap as u64) {
                    out.push(self.project(inner, &i.to_string(), child, &format!("{path}[{i}]"))?)
                }
                if n > *cap as u64 {
                    out.push(Value::Null)
                } // only a sentinel for native item-limit; never query the omitted index.
                Ok(Value::Array(out))
            }
            _ => Ok(self.issue(path, "unsupported-value")),
        }
    }
}
pub fn sample(
    b: &mut Browser,
    sid: &str,
    scope: &str,
    local: &str,
    shape: &Shape,
    due: Instant,
) -> Result<Value> {
    let mut r = Reader {
        browser: b,
        sid,
        until: due.min(Instant::now() + Duration::from_millis(400)),
        calls: 0,
        issues: Vec::new(),
    };
    let selected = r.project(scope, local, shape, "$")?;
    let mut out = shape.apply(&selected);
    // An unavailable value for a nullable schema is still missing evidence, never a known null.
    for (path, why) in r.issues {
        if let Some(items) = out["issues"].as_array_mut()
            && let Some(issue) = items
                .iter_mut()
                .find(|x| x["path"] == path && x["reason"] == "type-mismatch")
        {
            issue["reason"] = json!(why);
            continue;
        }
        let count = out["issueCount"].as_u64().unwrap_or(0) + 1;
        out["issueCount"] = json!(count);
        out["complete"] = json!(false);
        if let Some(items) = out["issues"].as_array_mut()
            && items.len() < 10
        {
            items.push(json!({"path":path,"reason":why}))
        }
    }
    if out.to_string().len() > crate::projection::MAX_PROJECTION_BYTES {
        out = json!({"value":null,"complete":false,"issues":[{"path":"$","reason":"output-limit"}],"issueCount":1})
    }
    Ok(json!({"kind":"projected","projection":out,"descriptorReads":r.calls}))
}
