//! Narrow, order-independent Trace Event projection. Unknown keys and their
//! values use serde's streaming IgnoredAny path; even embedded script source,
//! screenshots, and other unrelated event payloads never become retained JSON.
//! The outer trace reader enforces the fixed input/record/depth budgets.
use serde::{
    Deserialize, Deserializer,
    de::{self, DeserializeSeed, IgnoredAny, MapAccess, SeqAccess, Visitor},
};
use serde_json::{Map, Value};
use std::fmt;

const TEXT_BYTES: usize = 256 * 1024;

fn bounded<E: de::Error>(s: &str) -> Result<(), E> {
    if s.len() > TEXT_BYTES {
        Err(E::custom("ARTIFACT_LIMIT"))
    } else {
        Ok(())
    }
}

pub(crate) fn optional_text<'de, D: Deserializer<'de>>(d: D) -> Result<Option<String>, D::Error> {
    let s = Option::<String>::deserialize(d)?;
    if let Some(s) = &s {
        bounded(s)?;
    }
    Ok(s)
}

pub(crate) fn scalar<'de, D: Deserializer<'de>>(d: D) -> Result<Value, D::Error> {
    Project::Scalar.deserialize(d)
}

pub(crate) fn optional_scalar<'de, D: Deserializer<'de>>(d: D) -> Result<Option<Value>, D::Error> {
    let v = scalar(d)?;
    Ok((!v.is_null()).then_some(v))
}

/// A field-path allowlist, not a schema inferred from a particular recording.
/// Metadata passes skip CPU dictionaries; CPU and legacy detailed passes
/// retain only the fields used for clocks, samples, frames and thread names.
#[derive(Clone, Copy)]
pub(crate) enum Project {
    Event { cpu: bool },
    Args { cpu: bool },
    Data,
    Profile,
    Nodes,
    Node,
    Frame,
    Numbers,
    Scalar,
}
impl Project {
    fn child(self, key: &str) -> Option<Self> {
        use Project::*;
        match (self, key) {
            (Event { .. }, "pid" | "tid" | "name" | "ph" | "cat" | "ts" | "dur" | "id") => {
                Some(Scalar)
            }
            (Event { cpu }, "args") => Some(Args { cpu }),
            (Args { .. }, "name") => Some(Scalar),
            (Args { cpu: true }, "data") => Some(Data),
            (Data, "startTime") => Some(Scalar),
            (Data, "cpuProfile") => Some(Profile),
            (Data, "timeDeltas") | (Profile, "samples") => Some(Numbers),
            (Profile, "nodes") => Some(Nodes),
            (Node, "id" | "parent") => Some(Scalar),
            (Node, "callFrame") => Some(Frame),
            (Frame, "functionName") => Some(Scalar),
            _ => None,
        }
    }
}
impl<'de> DeserializeSeed<'de> for Project {
    type Value = Value;
    fn deserialize<D: Deserializer<'de>>(self, d: D) -> Result<Value, D::Error> {
        d.deserialize_any(self)
    }
}
impl<'de> Visitor<'de> for Project {
    type Value = Value;
    fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("bounded Trace Event projection")
    }
    fn visit_map<A: MapAccess<'de>>(self, mut a: A) -> Result<Value, A::Error> {
        let mut map = Map::new();
        if matches!(self, Project::Scalar | Project::Nodes | Project::Numbers) {
            while a.next_entry::<IgnoredAny, IgnoredAny>()?.is_some() {}
            return Ok(Value::Object(map));
        }
        while let Some(key) = a.next_key::<String>()? {
            bounded(&key)?;
            if let Some(child) = self.child(&key) {
                if map.contains_key(&key) {
                    return Err(de::Error::custom("duplicate projected trace field"));
                }
                map.insert(key, a.next_value_seed(child)?);
            } else {
                a.next_value::<IgnoredAny>()?;
            }
        }
        // Preserve a wrong shape as an object, never reinterpret it as a
        // number/string or valid profile array. Consumers already classify
        // invalid fields as unknown or reject their required data structure.
        Ok(Value::Object(map))
    }
    fn visit_seq<A: SeqAccess<'de>>(self, mut a: A) -> Result<Value, A::Error> {
        let child = match self {
            Project::Nodes => Some(Project::Node),
            Project::Numbers => Some(Project::Scalar),
            _ => None,
        };
        let mut values = Vec::new();
        if let Some(child) = child {
            // The existing per-record lexical byte bound applies before an
            // arbitrarily long JSON array could allocate; also bound elements.
            while let Some(value) = a.next_element_seed(child)? {
                if values.len() == 256 * 1024 {
                    return Err(de::Error::custom("ARTIFACT_LIMIT"));
                }
                values.push(value);
            }
        } else {
            while a.next_element::<IgnoredAny>()?.is_some() {}
        }
        Ok(Value::Array(values))
    }
    fn visit_str<E: de::Error>(self, s: &str) -> Result<Value, E> {
        if !matches!(self, Project::Scalar) {
            // The value is the wrong shape, not evidence. Keep that type so
            // a selected malformed profile still fails, but not its content.
            return Ok(Value::String(String::new()));
        }
        bounded(s)?;
        Ok(Value::String(s.into()))
    }
    fn visit_string<E: de::Error>(self, s: String) -> Result<Value, E> {
        if !matches!(self, Project::Scalar) {
            return Ok(Value::String(String::new()));
        }
        bounded(&s)?;
        Ok(Value::String(s))
    }
    fn visit_bool<E: de::Error>(self, v: bool) -> Result<Value, E> {
        Ok(Value::Bool(v))
    }
    fn visit_i64<E: de::Error>(self, v: i64) -> Result<Value, E> {
        Ok(Value::from(v))
    }
    fn visit_u64<E: de::Error>(self, v: u64) -> Result<Value, E> {
        Ok(Value::from(v))
    }
    fn visit_f64<E: de::Error>(self, v: f64) -> Result<Value, E> {
        Ok(Value::from(v))
    }
    fn visit_unit<E: de::Error>(self) -> Result<Value, E> {
        Ok(Value::Null)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn read(raw: &[u8]) -> Result<Value, serde_json::Error> {
        let mut de = serde_json::Deserializer::from_reader(crate::large_input::trace_reader(raw));
        let value = Project::Event { cpu: true }.deserialize(&mut de)?;
        de.end()?;
        Ok(value)
    }
    #[test]
    fn opaque_event_values_are_not_retained() {
        let raw = format!(
            r#"{{"pid":1,"name":"ScriptCatchup","args":{{"data":{{"source":"{}","url":"private-canary","cpuProfile":{{"nodes":[{{"id":1,"callFrame":{{"functionName":"safe\u0020name","url":"private-canary"}}}}],"samples":[1]}}}}}}}}"#,
            "x".repeat(348_874)
        );
        let v = read(raw.as_bytes()).unwrap();
        assert!(v["args"]["data"].get("source").is_none());
        assert_eq!(
            v["args"]["data"]["cpuProfile"]["nodes"][0]["callFrame"]["functionName"],
            "safe name"
        );
        assert!(!v.to_string().contains("private-canary"));
        for bad in [
            format!(r#"{{"name":"{}"}}"#, "x".repeat(TEXT_BYTES + 1)),
            r#"{"name":"a","name":"b"}"#.into(),
            r#"{"name":"\uD800"}"#.into(),
            r#"{"args":{"data":{"source" "broken"}}}"#.into(),
        ] {
            assert!(read(bad.as_bytes()).is_err());
        }
    }
    #[test]
    fn even_ignored_strings_must_have_valid_raw_utf8() {
        let mut raw = br#"{"name":"RunTask","opaque":""#.to_vec();
        raw.resize(65535, b'x');
        raw.extend_from_slice("🧪".as_bytes());
        raw.extend_from_slice(br#""}"#);
        assert_eq!(read(&raw).unwrap()["name"], "RunTask");
        raw[65536] = 0xff;
        assert!(read(&raw).is_err());
    }
}
