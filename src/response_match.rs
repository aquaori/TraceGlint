//! Operator-selected equality of ONE small literal at ONE shallow key chain in a bounded JSON
//! response. The literal and actual value are never returned in the observation or export.
use crate::{INPUT, Result};
use serde_json::Value;
#[derive(PartialEq, Eq)]
pub struct ResponseMatch {
    fields: Vec<String>,
    literal: Value,
}
impl ResponseMatch {
    pub fn new(path: &str, lit: &str) -> Result<Self> {
        if path.len() > 75 || lit.len() > 36 {
            return Err(INPUT);
        }
        let parts = path.split('.').collect::<Vec<_>>();
        if parts.is_empty() || parts.len() > 3 {
            return Err(INPUT);
        }
        for p in &parts {
            let lower = p.to_ascii_lowercase();
            if p.is_empty()
                || p.len() > 24
                || !p.as_bytes()[0].is_ascii_alphabetic()
                || !p.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'_')
                || [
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
                ]
                .iter()
                .any(|v| lower.contains(v))
            {
                return Err(INPUT);
            }
        }
        let (kind, raw) = lit.split_once(':').ok_or(INPUT)?;
        let literal = match kind {
            "bool" => Value::Bool(match raw {
                "true" => true,
                "false" => false,
                _ => return Err(INPUT),
            }),
            "int" => Value::from(raw.parse::<i32>().map_err(|_| INPUT)?),
            "enum"
                if !raw.is_empty()
                    && raw.len() <= 32
                    && raw
                        .bytes()
                        .all(|v| v.is_ascii_alphanumeric() || matches!(v, b'_' | b'-')) =>
            {
                Value::from(raw)
            }
            _ => return Err(INPUT),
        };
        Ok(Self {
            fields: parts.into_iter().map(str::to_owned).collect(),
            literal,
        })
    }
    pub fn matches(&self, body: &Value) -> Option<bool> {
        let mut v = body;
        for p in &self.fields {
            v = v.as_object()?.get(p)?
        }
        match &self.literal {
            Value::Bool(b) => Some(v.as_bool()? == *b),
            Value::Number(n) => {
                Some(i32::try_from(v.as_i64()?).ok()? == i32::try_from(n.as_i64()?).ok()?)
            }
            Value::String(s) => Some(v.as_str()? == s),
            _ => None,
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn admission_and_types() {
        let e = ResponseMatch::new("result.status", "enum:saved").unwrap();
        assert_eq!(e.matches(&json!({"result":{"status":"saved"}})), Some(true));
        assert_eq!(
            e.matches(&json!({"result":{"status":"other"}})),
            Some(false)
        );
        assert_eq!(e.matches(&json!({"result":{"status":0}})), None);
        assert!(ResponseMatch::new("metadata.accessToken", "enum:abc").is_err());
        assert!(ResponseMatch::new("result..status", "int:2").is_err());
        assert!(ResponseMatch::new("code", "enum:user@example.com").is_err());
        assert_eq!(
            ResponseMatch::new("state.ready", "bool:false")
                .unwrap()
                .matches(&json!({"state":{"ready":false}})),
            Some(true)
        );
    }
}
