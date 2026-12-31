//! Explicit tagged console diagnostics in a fresh tool-owned context only. No object handles,
//! RemoteObject previews, getter calls, or evaluation; a JSON diagnostic string is opt-in per slot.
use crate::{INPUT, Result, projection::Shape};
use serde::Deserialize;
use serde_json::{Value, json};
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Config {
    level: String,
    prefix: String,
    max: usize,
    shape: Shape,
    json_args: Vec<usize>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Raw {
    level: String,
    prefix: String,
    max_events: usize,
    fields: Value,
    #[serde(default)]
    json_args: Vec<usize>,
}
impl Config {
    pub fn new(raw: &str) -> Result<Self> {
        if raw.len() > 2048 {
            return Err(INPUT);
        }
        let c: Raw = serde_json::from_str(raw).map_err(|_| INPUT)?;
        if !["log", "info", "warning", "error", "debug"].contains(&c.level.as_str())
            || c.prefix.is_empty()
            || c.prefix.len() > 40
            || !c
                .prefix
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b": ._/-".contains(&b))
            || !(1..=3).contains(&c.max_events)
        {
            return Err(INPUT);
        }
        let f = c
            .fields
            .as_object()
            .filter(|f| !f.is_empty() && f.len() <= 5)
            .ok_or(INPUT)?;
        if f.keys()
            .any(|k| !["message", "arg1", "arg2", "arg3", "arg4"].contains(&k.as_str()))
            || c.json_args.len() > 4
            || c.json_args
                .iter()
                .any(|n| !(1..=4).contains(n) || !f.contains_key(&format!("arg{n}")))
        {
            return Err(INPUT);
        }
        let mut slots = c.json_args.clone();
        slots.sort_unstable();
        slots.dedup();
        if slots.len() != c.json_args.len() {
            return Err(INPUT);
        }
        let shape = Shape::parse(&json!({"fields":c.fields}).to_string())?;
        Ok(Self {
            level: c.level,
            prefix: c.prefix,
            max: c.max_events,
            shape,
            json_args: slots,
        })
    }
    pub fn max(&self) -> usize {
        self.max
    }
    pub fn accepts(&self, level: &str, args: &Value) -> bool {
        level == self.level
            && args[0]["type"] == "string"
            && args[0]["value"]
                .as_str()
                .is_some_and(|text| text.starts_with(&self.prefix))
    }
    pub fn apply(&self, args: &Value) -> Value {
        let Shape::Object(fields) = &self.shape else {
            return Value::Null;
        };
        let mut o = json!({});
        let mut no_handle = Vec::new();
        for k in fields.keys() {
            let n = if k == "message" {
                0
            } else {
                k[3..].parse::<usize>().unwrap_or(5)
            };
            let r = &args[n];
            if r.is_null() {
                continue;
            }
            let Some(value) = r.get("value") else {
                no_handle.push(format!("$.{k}"));
                continue;
            };
            if self.json_args.contains(&n) {
                if let Some(text) = value.as_str().filter(|s| s.len() <= 4096)
                    && let Ok(parsed) = serde_json::from_str::<Value>(text)
                {
                    o[k] = parsed
                }
            } else if matches!(
                r["type"].as_str(),
                Some("number" | "string" | "boolean" | "object")
            ) {
                o[k] = value.clone()
            }
        }
        let mut result = self.shape.apply(&o);
        if let Some(issues) = result["issues"].as_array_mut() {
            for it in issues {
                if it["reason"] == "missing"
                    && it["path"]
                        .as_str()
                        .is_some_and(|s| no_handle.iter().any(|x| x == s))
                {
                    it["reason"] = json!("not-by-value")
                }
            }
        }
        result
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn no_live_handles_or_extra_arguments() {
        let c=Config::new(r#"{"level":"info","prefix":"jobs:","maxEvents":2,"fields":{"message":{"text":24},"arg1":{"fields":{"count":"number"}},"arg2":"number"},"jsonArgs":[1]}"#).unwrap();
        let args = json!([{"type":"string","value":"jobs: update"},{"type":"string","value":"{\"count\":4,\"secret\":\"not copied\"}"},{"type":"object","objectId":"never-followed","preview":{"x":"not copied"}}]);
        assert!(c.accepts("info", &args));
        let r = c.apply(&args);
        assert_eq!(r["value"]["arg1"]["count"], 4);
        assert_eq!(r["issues"][0]["reason"], "not-by-value");
        assert!(!r.to_string().contains("not copied"));
    }
}
