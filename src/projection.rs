//! Bounded value projections over already-decoded JSON data. No evaluation, traversal of live
//! handles, URL resolution or implicit fetching. Schema keys belong to the operator, not the app.
use crate::{INPUT, Result};
use serde_json::{Value, json};
use std::collections::BTreeMap;
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Shape {
    Number,
    Bool,
    Null,
    Text(usize),
    Object(BTreeMap<String, Shape>),
    List(usize, Box<Shape>),
}
pub const MAX_PROJECTION_BYTES: usize = 2048;
pub(crate) fn key_ok(k: &str) -> bool {
    let low = k.to_ascii_lowercase();
    !k.is_empty()
        && k.len() <= 24
        && k.as_bytes()[0].is_ascii_alphabetic()
        && k.bytes().all(|v| v.is_ascii_alphanumeric() || v == b'_')
        && ![
            "token",
            "password",
            "secret",
            "cookie",
            "auth",
            "credential",
            "session",
            "email",
            "apikey",
            "api_key",
            "privkey",
            "keymaterial",
            "prototype",
            "constructor",
            "address",
            "phone",
            "privatekey",
        ]
        .iter()
        .any(|s| low.contains(s))
}
impl Shape {
    pub fn parse(raw: &str) -> Result<Self> {
        if raw.is_empty() || raw.len() > 2048 {
            return Err(INPUT);
        }
        let v: Value = serde_json::from_str(raw).map_err(|_| INPUT)?;
        let mut nodes = 0;
        Self::node(&v, 0, &mut nodes)
    }
    fn node(v: &Value, depth: usize, nodes: &mut usize) -> Result<Self> {
        *nodes += 1;
        if *nodes > 20 || depth > 4 {
            return Err(INPUT);
        }
        if let Some(s) = v.as_str() {
            return match s {
                "number" => Ok(Self::Number),
                "boolean" => Ok(Self::Bool),
                "null" => Ok(Self::Null),
                _ => Err(INPUT),
            };
        }
        let o = v.as_object().ok_or(INPUT)?;
        match o.len() {
            1 if o.contains_key("text") => Ok(Self::Text(
                usize::try_from(o["text"].as_u64().ok_or(INPUT)?)
                    .ok()
                    .filter(|v| (1..=128).contains(v))
                    .ok_or(INPUT)?,
            )),
            1 if o.contains_key("fields") => {
                let f = o["fields"]
                    .as_object()
                    .filter(|m| !m.is_empty() && m.len() <= 8)
                    .ok_or(INPUT)?;
                let mut out = BTreeMap::new();
                for (k, v) in f {
                    if !key_ok(k) {
                        return Err(INPUT);
                    }
                    out.insert(k.clone(), Self::node(v, depth + 1, nodes)?);
                }
                Ok(Self::Object(out))
            }
            2 if o.contains_key("items") && o.contains_key("maxItems") => {
                let cap = usize::try_from(o["maxItems"].as_u64().ok_or(INPUT)?)
                    .ok()
                    .filter(|v| (1..=8).contains(v))
                    .ok_or(INPUT)?;
                Ok(Self::List(
                    cap,
                    Box::new(Self::node(&o["items"], depth + 1, nodes)?),
                ))
            }
            _ => Err(INPUT),
        }
    }
    pub fn apply(&self, input: &Value) -> Value {
        let mut obs = Obs {
            visited: 0,
            issues: Vec::new(),
            count: 0,
        };
        let v = obs.project(self, Some(input), "$");
        let r =
            json!({"value":v,"complete":obs.count==0,"issues":obs.issues,"issueCount":obs.count});
        if r.to_string().len() > MAX_PROJECTION_BYTES {
            json!({"value":null,"complete":false,"issues":[{"path":"$","reason":"output-limit"}],"issueCount":1})
        } else {
            r
        }
    }
}
struct Obs {
    visited: usize,
    issues: Vec<Value>,
    count: usize,
}
pub(crate) fn sensitive(s: &str) -> bool {
    let s = s.to_ascii_lowercase();
    s.chars().any(char::is_control)
        || s.contains('@')
        || s.contains("://")
        || s.contains("bearer ")
        || s.contains("basic ")
        || s.contains("password")
        || s.contains("api_key")
        || s.contains("access_token")
        || s.contains("private key")
        || s.contains("-----begin")
        || s.starts_with("eyj")
        || s.contains("ghp_")
        || s.contains("sk-")
        || s.contains("\\")
        || s.split(|c: char| !c.is_ascii_alphanumeric() && c != '_' && c != '-')
            .any(|part| {
                part.len() >= 28 || part.len() >= 9 && part.bytes().all(|b| b.is_ascii_digit())
            })
}
impl Obs {
    fn issue(&mut self, path: &str, why: &str) {
        self.count += 1;
        if self.issues.len() < 10 {
            self.issues.push(json!({"path":path,"reason":why}));
        }
    }
    fn project(&mut self, s: &Shape, input: Option<&Value>, p: &str) -> Value {
        self.visited += 1;
        if self.visited > 64 {
            self.issue(p, "node-limit");
            return Value::Null;
        };
        let Some(v) = input else {
            self.issue(p, "missing");
            return Value::Null;
        };
        match s {
            Shape::Number if v.as_f64().is_some_and(|n| n.is_finite() && n.abs() <= 1e9) => {
                v.clone()
            }
            Shape::Number if v.is_number() => {
                self.issue(p, "number-limit");
                Value::Null
            }
            Shape::Bool if v.is_boolean() => v.clone(),
            Shape::Null if v.is_null() => Value::Null,
            Shape::Text(cap) if v.is_string() => {
                let x = v.as_str().unwrap_or_default();
                if x.len() > *cap {
                    self.issue(p, "text-limit");
                    Value::Null
                } else if sensitive(x) {
                    self.issue(p, "redacted");
                    Value::Null
                } else {
                    Value::from(x)
                }
            }
            Shape::Object(cols) if v.is_object() => {
                let mut out = json!({});
                for (k, ch) in cols {
                    out[k] = self.project(ch, v.get(k), &format!("{p}.{k}"));
                }
                out
            }
            Shape::List(cap, ch) if v.is_array() => {
                let arr = v.as_array().expect("array checked");
                if arr.len() > *cap {
                    self.issue(p, "item-limit")
                };
                Value::Array(
                    arr.iter()
                        .take(*cap)
                        .enumerate()
                        .map(|(i, x)| self.project(ch, Some(x), &format!("{p}[{i}]")))
                        .collect(),
                )
            }
            _ => {
                self.issue(p, "type-mismatch");
                Value::Null
            }
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn bounded_shape_is_data_not_code() {
        let s=Shape::parse(r#"{"fields":{"state":{"text":16},"jobs":{"maxItems":2,"items":{"fields":{"done":"boolean","score":"number"}}}}}"#).unwrap();
        let v=s.apply(&json!({"state":"queued","jobs":[{"score":3,"done":false},{"score":8,"done":true},{"done":true}],"private":"hidden"}));
        assert_eq!(v["value"]["state"], "queued");
        assert_eq!(v["value"]["jobs"][1]["score"], 8);
        assert_eq!(v["complete"], false);
        assert!(!v.to_string().contains("hidden"));
        assert!(Shape::parse(r#"{"fields":{"accessToken":{"text":20}}}"#).is_err());
        assert_eq!(
            Shape::Text(100).apply(&json!("Bearer abc"))["value"],
            Value::Null
        );
    }
}
