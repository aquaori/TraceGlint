//! One immutable, operator-authorized set of existing projection policies.
//! No live expressions, capture replay, new page navigation or arbitrary CDP.
use crate::{
    INPUT, Result,
    console_values::Config,
    projection::Shape,
    streams::{Projection, Topic},
};
use serde::Deserialize;
use serde_json::Value;
#[derive(Default)]
pub struct Grants {
    pub http: Option<(String, Shape)>,
    pub console: Option<Config>,
    pub stream: Option<Topic>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Raw {
    http: Option<Http>,
    console: Option<Value>,
    stream: Option<Stream>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Http {
    route: String,
    shape: Value,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Stream {
    route: String,
    direction: String,
    shape: Value,
}
impl Grants {
    pub fn parse(input: &str) -> Result<Self> {
        Self::parse_min(input, 2)
    }
    pub(crate) fn parse_min(input: &str, min: usize) -> Result<Self> {
        // Account for the escaped request envelope, not just the on-disk JSON size.
        if input.len() > 4096 {
            return Err(INPUT);
        }
        let raw: Raw = serde_json::from_str(input).map_err(|_| INPUT)?;
        let http = raw
            .http
            .map(|h| {
                validate_http_route(&h.route)?;
                Ok((h.route, Shape::parse(&h.shape.to_string())?))
            })
            .transpose()?;
        let console = raw
            .console
            .map(|c| Config::new(&c.to_string()))
            .transpose()?;
        let stream = raw
            .stream
            .map(|s| Self::stream(&s.route, &s.direction, &s.shape.to_string()))
            .transpose()?;
        let out = Self {
            http,
            console,
            stream,
        };
        if out.count() < min {
            return Err(INPUT);
        }
        Ok(out)
    }
    pub fn stream(route: &str, direction: &str, shape: &str) -> Result<Topic> {
        let mut topic = Topic::new(route, None)?;
        topic.projection = Some(Projection::new(direction, shape)?);
        Ok(topic)
    }
    pub fn count(&self) -> usize {
        usize::from(self.http.is_some())
            + usize::from(self.console.is_some())
            + usize::from(self.stream.is_some())
    }
    pub fn charge(&self) -> usize {
        // Existing HTTP/config projection reservations, plus fixed stream schema reservation.
        usize::from(self.http.is_some()) * (crate::projection::MAX_PROJECTION_BYTES + 2048)
            + usize::from(self.console.is_some()) * 2048
            + usize::from(self.stream.is_some()) * 2048
    }
    pub fn install(self, r: &mut crate::capture::Run) {
        if let Some((_, shape)) = self.http {
            r.declare_value_projection(shape)
        }
        if let Some(cfg) = self.console {
            r.declare_console_projection(cfg)
        }
        if let Some(topic) = self.stream {
            r.declare_stream_projection(topic)
        }
    }
}
pub(crate) fn validate_http_route(path: &str) -> Result<()> {
    if !path.starts_with('/')
        || path.starts_with("//")
        || path.len() > 256
        || !path
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"/._-".contains(&b))
    {
        return Err(INPUT);
    }
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn joint_manifest_requires_explicit_distinct_grants() {
        let json = r#"{"http":{"route":"/save","shape":{"fields":{"code":"number"}}},"stream":{"route":"/events","direction":"received","shape":{"fields":{"state":{"text":10}}}}}"#;
        let g = Grants::parse(json).unwrap();
        assert_eq!(g.count(), 2);
        assert_eq!(g.charge(), 6144);
        assert!(Grants::parse(r#"{"http":{"route":"/save","shape":"number"}}"#).is_err());
        assert!(Grants::parse(&json.replace("received", "both")).is_err());
        assert!(Grants::parse(&json.replace("\"state\"", "\"secret\"")).is_err());
        assert!(Grants::parse(&json.replace("\"http\":", "\"anything\":")).is_err());
    }
}
