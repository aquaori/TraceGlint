//! Explicitly scoped, metadata-first diagnostic fragments. This is not a raw header
//! or log recorder: only approved names, fixed public literals, and one narrowly
//! witnessed CDP CORS failed-parameter name are retained.
use crate::{INPUT, Result, capture};
use serde::Deserialize;
use serde_json::{Value, json};
use url::Url;

pub(crate) const SOURCE: &str = "diagnostics.errors";
pub(crate) const FIELDS: &[&str] = &[
    "sourceName",
    "eventSeq",
    "parentSeq",
    "epoch",
    "atMs",
    "phase",
    "name",
    "present",
    "textValue",
    "diagnosticState",
];
// At most three selected requests, 3 phases x 4 fields, 3 failures, 3
// console events. Reserve all rows, grant, and bounded early-preflight facts.
pub(crate) const CHARGE: usize = 32 * 1024;
const MAX_SELECTED: usize = 3;
const MAX_ROWS: usize = 64;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Grant {
    schema: String,
    pub target_id: String,
    pub page_origin: String,
    pub api_origin: String,
    path: String,
    method: String,
    #[serde(default)]
    request_headers: Vec<Header>,
    console: Option<Console>,
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Header {
    name: String,
    #[serde(default)]
    public_values: Vec<String>,
}
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Console {
    source_path: String,
    level: String,
    fragments: Vec<String>,
}

// A browser-reported header name may itself contain sensitive data. Only
// short ASCII alphabetic header components are in this diagnostic vocabulary;
// unknown encodings, opaque identifiers and credential-like names are withheld.
fn safe_header_name(s: &str) -> Option<String> {
    if s.is_empty() || s.len() > 48 || !s.is_ascii() {
        return None;
    }
    let low = s.to_ascii_lowercase();
    if low
        .split('-')
        .any(|p| p.is_empty() || p.len() > 16 || !p.bytes().all(|b| b.is_ascii_lowercase()))
        || [
            "auth",
            "cookie",
            "token",
            "secret",
            "password",
            "passwd",
            "credential",
            "key",
            "session",
            "signature",
            "csrf",
            "nonce",
            "jwt",
            "bearer",
            "private",
            "email",
            "phone",
            "user",
            "identification",
            "account",
            "apikey",
            "refresh",
        ]
        .iter()
        .any(|p| low.contains(p))
        || low.split('-').any(|p| p == "id")
    {
        return None;
    }
    Some(low)
}
fn fixed_text(s: &str, limit: usize) -> bool {
    !s.is_empty()
        && s.len() <= limit
        && s.trim() == s
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b" -_./:!+".contains(&b))
        && !crate::projection::sensitive(s)
        && ![
            "secret",
            "token",
            "cookie",
            "credential",
            "authorization",
            "api key",
            "apikey",
            "session",
            "password",
            "passwd",
        ]
        .iter()
        .any(|k| s.to_ascii_lowercase().contains(k))
}
fn valid_origin(s: &str) -> bool {
    capture::local(s).is_ok_and(|u| u.origin().ascii_serialization() == s)
}
fn valid_path(origin: &str, path: &str) -> bool {
    crate::projected_capture::validate_http_route(path).is_ok()
        && capture::local(&format!("{origin}{path}")).is_ok_and(|u| {
            u.origin().ascii_serialization() == origin
                && capture::path(&u) == Some(path)
                && u.query().is_none()
                && u.fragment().is_none()
        })
}
impl Grant {
    pub fn parse(input: &str) -> Result<Self> {
        if input.len() > 3072 {
            return Err(INPUT);
        }
        let mut v: Self = serde_json::from_str(input).map_err(|_| INPUT)?;
        if v.schema != "traceglint.error-context.v1"
            || v.target_id.is_empty()
            || v.target_id.len() > 128
            || !v
                .target_id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"-_".contains(&b))
            || !valid_origin(&v.page_origin)
            || !valid_origin(&v.api_origin)
            || !valid_path(&v.api_origin, &v.path)
            || !matches!(
                v.method.as_str(),
                "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD"
            )
            || v.request_headers.len() > 4
        {
            return Err(INPUT);
        }
        let mut seen = Vec::new();
        for h in &mut v.request_headers {
            h.name = safe_header_name(&h.name).ok_or(INPUT)?;
            if seen.contains(&h.name)
                || h.public_values.len() > 3
                || h.public_values
                    .iter()
                    .enumerate()
                    .any(|(i, s)| !fixed_text(s, 32) || h.public_values[..i].contains(s))
            {
                return Err(INPUT);
            }
            seen.push(h.name.clone());
        }
        if let Some(c) = &v.console
            && (!valid_path(&v.page_origin, &c.source_path)
                || !matches!(c.level.as_str(), "warning" | "error")
                || c.fragments.is_empty()
                || c.fragments.len() > 3
                || c.fragments.iter().enumerate().any(|(i, s)| {
                    !fixed_text(s, 64)
                        || c.fragments[..i]
                            .iter()
                            .any(|p| s.starts_with(p) || p.starts_with(s))
                }))
        {
            return Err(INPUT);
        }
        Ok(v)
    }
    pub fn selected_url(&self, url: &Url) -> bool {
        url.origin().ascii_serialization() == self.api_origin
            && capture::path(url) == Some(&self.path)
            && url.query().is_none()
            && url.fragment().is_none()
            && url.username().is_empty()
            && url.password().is_none()
    }
}

#[derive(Clone)]
struct Fact {
    name: Option<String>,
    present: Option<bool>,
    text: Option<String>,
    state: &'static str,
}
impl Fact {
    fn field(name: &str, present: Option<bool>, text: Option<String>, state: &'static str) -> Self {
        Self {
            name: Some(name.to_owned()),
            present,
            text,
            state,
        }
    }
}
enum HeaderValue<'a> {
    Observed(&'a str),
    Absent,
    Unknown,
}
fn read_header<'a>(headers: &'a Value, name: &str) -> HeaderValue<'a> {
    let Some(map) = headers.as_object() else {
        return HeaderValue::Unknown;
    };
    let mut matches = map.iter().filter(|(k, _)| k.eq_ignore_ascii_case(name));
    let Some((_, v)) = matches.next() else {
        return HeaderValue::Absent;
    };
    if matches.next().is_some() {
        return HeaderValue::Unknown;
    }
    v.as_str()
        .map_or(HeaderValue::Unknown, HeaderValue::Observed)
}
fn request_field(headers: &Value, grant: &Header) -> Fact {
    let name = &grant.name;
    match read_header(headers, name) {
        HeaderValue::Absent => Fact::field(name, Some(false), None, "not-in-event"),
        HeaderValue::Unknown => Fact::field(name, None, None, "unknown"),
        HeaderValue::Observed(_) if grant.public_values.is_empty() => {
            Fact::field(name, Some(true), None, "presence-only")
        }
        HeaderValue::Observed(value) => {
            let matched = fixed_text(value, 32) && grant.public_values.iter().any(|s| s == value);
            Fact::field(
                name,
                Some(true),
                matched.then(|| value.to_owned()),
                if matched { "observed" } else { "withheld" },
            )
        }
    }
}
// Only membership of approved names; never return the browser's raw list or
// interpret wildcard as permission. A missing/malformed/encoded list is unknown.
fn member_field(headers: &Value, list: &str, name: &str) -> Fact {
    let HeaderValue::Observed(value) = read_header(headers, list) else {
        return Fact::field(name, None, None, "unknown");
    };
    if value.len() > 512 || !value.is_ascii() {
        return Fact::field(name, None, None, "unknown");
    }
    let mut found = false;
    for part in value.split(',') {
        let part = part.trim_matches([' ', '\t']);
        if part.is_empty()
            || part == "*"
            || part.len() > 64
            || !part
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"-_".contains(&b))
        {
            return Fact::field(name, None, None, "unknown");
        }
        found |= part.eq_ignore_ascii_case(name);
    }
    Fact::field(name, Some(found), None, "observed")
}

pub(crate) struct Preflight {
    request: Vec<Fact>,
    response: Option<Vec<Fact>>,
    ambiguous: bool,
}
impl Preflight {
    fn new(grant: &Grant, headers: &Value) -> Self {
        Self {
            request: grant
                .request_headers
                .iter()
                .map(|h| member_field(headers, "access-control-request-headers", &h.name))
                .collect(),
            response: None,
            ambiguous: false,
        }
    }
    pub fn response(&mut self, grant: &Grant, headers: &Value) {
        if self.response.is_some() {
            self.ambiguous = true;
            return;
        }
        self.response = Some(
            grant
                .request_headers
                .iter()
                .map(|h| member_field(headers, "access-control-allow-headers", &h.name))
                .collect(),
        );
    }
}

pub(crate) struct Observation {
    pub grant: Grant,
    pub rows: Vec<Value>,
    selected: Vec<u64>,
    preflights: Vec<(u64, u64, Preflight)>,
    console_seen: usize,
    completed_preflights: Vec<u64>,
    incomplete: bool,
    pub replaying_preflight: bool,
}
impl Observation {
    pub fn new(grant: Grant) -> Self {
        Self {
            grant,
            rows: vec![],
            selected: vec![],
            preflights: vec![],
            console_seen: 0,
            completed_preflights: vec![],
            incomplete: false,
            replaying_preflight: false,
        }
    }
    pub fn mark_incomplete(&mut self) {
        self.incomplete = true;
    }
    pub fn selected(&self, seq: u64) -> bool {
        self.selected.contains(&seq)
    }
    pub fn complete(&self) -> bool {
        !self.incomplete && !self.selected.is_empty() && self.preflights.is_empty()
    }
    pub fn brief(&self) -> Value {
        json!({"selectedRequests":self.selected.len(),"retainedFacts":self.rows.len(),"selectedConsoleEvents":self.console_seen})
    }
    fn append(&mut self, source: &str, phase: &str, row: &Value, parent: Option<u64>, fact: Fact) {
        if self.rows.len() >= MAX_ROWS {
            self.incomplete = true;
            return;
        }
        self.incomplete |= matches!(fact.state, "unknown" | "withheld");
        self.rows.push(json!({
            "sourceName":source,"eventSeq":row["seq"],"parentSeq":parent,
            "epoch":row["epoch"],"atMs":row["atMs"],"phase":phase,"name":fact.name,
            "present":fact.present,"textValue":fact.text,"diagnosticState":fact.state
        }));
    }
    pub fn invalidate_selected(&mut self, seq: u64) {
        if self.selected(seq) {
            self.incomplete = true;
            // Evidence from an ambiguous/reused request id cannot leak across hops.
            self.rows.retain(|r| r["parentSeq"] != seq);
            self.preflights.retain(|(_, parent, _)| *parent != seq);
        }
    }
    pub fn request(&mut self, row: &Value, url: &Url, headers: &Value) {
        if row["epoch"] != 1
            || row["hop"] != 0
            || row["method"] != self.grant.method
            || !row["preflightFor"].is_null()
            || !self.grant.selected_url(url)
        {
            return;
        }
        let Some(seq) = row["seq"].as_u64() else {
            return;
        };
        if self.selected.len() >= MAX_SELECTED {
            self.incomplete = true;
            return;
        }
        self.selected.push(seq);
        let facts: Vec<_> = self
            .grant
            .request_headers
            .iter()
            .map(|h| request_field(headers, h))
            .collect();
        for f in facts {
            self.append("network.requests", "request", row, Some(seq), f)
        }
    }
    pub fn provisional(&self, url: &Url, epoch: u64, headers: &Value) -> Option<Preflight> {
        (epoch == 1 && self.grant.selected_url(url) && !self.grant.request_headers.is_empty())
            .then(|| Preflight::new(&self.grant, headers))
    }
    pub fn preflight(&mut self, row: &Value, parent: u64, url: &Url, headers: &Value) {
        if self.replaying_preflight
            || !self.selected(parent)
            || row["epoch"] != 1
            || row["hop"] != 0
            || !self.grant.selected_url(url)
            || self.grant.request_headers.is_empty()
        {
            return;
        }
        let Some(seq) = row["seq"].as_u64() else {
            return;
        };
        if self.preflights.len() >= MAX_SELECTED
            || self.completed_preflights.contains(&parent)
            || self.preflights.iter().any(|(_, p, _)| *p == parent)
        {
            self.incomplete = true;
            return;
        }
        self.preflights
            .push((seq, parent, Preflight::new(&self.grant, headers)));
    }
    pub fn preflight_response(&mut self, row: &Value, headers: &Value) {
        if let Some((_, _, p)) = self
            .preflights
            .iter_mut()
            .find(|(seq, _, _)| row["seq"] == *seq)
        {
            p.response(&self.grant, headers);
        }
    }
    pub fn replay_preflight(&mut self, row: &Value, parent: u64, p: Preflight) {
        if self.selected(parent)
            && row["epoch"] == 1
            && row["hop"] == 0
            && row["outcome"] == "finished"
            && row["origin"] == self.grant.api_origin
            && row["path"] == self.grant.path
        {
            self.finish_preflight(row, parent, p);
        } else if self.selected(parent) {
            self.incomplete = true;
        }
    }
    fn finish_preflight(&mut self, row: &Value, parent: u64, p: Preflight) {
        if p.ambiguous || !self.selected(parent) || self.completed_preflights.contains(&parent) {
            self.incomplete = true;
            return;
        }
        self.completed_preflights.push(parent);
        for f in p.request {
            self.append(
                "network.requests",
                "preflight-request",
                row,
                Some(parent),
                f,
            );
        }
        if let Some(response) = p.response {
            for f in response {
                self.append(
                    "network.requests",
                    "preflight-response",
                    row,
                    Some(parent),
                    f,
                );
            }
        } else {
            let names: Vec<_> = self
                .grant
                .request_headers
                .iter()
                .map(|h| h.name.clone())
                .collect();
            for n in names {
                self.append(
                    "network.requests",
                    "preflight-response",
                    row,
                    Some(parent),
                    Fact::field(&n, None, None, "unknown"),
                );
            }
        }
    }
    pub fn terminal(&mut self, row: &Value, v: &Value) {
        if let Some(index) = self
            .preflights
            .iter()
            .position(|(seq, _, _)| row["seq"] == *seq)
        {
            let (_, parent, p) = self.preflights.remove(index);
            if row["outcome"] == "finished" {
                self.finish_preflight(row, parent, p)
            } else {
                self.incomplete = true;
            }
        }
        let Some(seq) = row["seq"].as_u64() else {
            return;
        };
        if !self.selected(seq) {
            return;
        }
        if row["outcome"] != "finished" && row["outcome"] != "failed" {
            self.invalidate_selected(seq);
            return;
        }
        if row["outcome"] == "failed"
            && capture::cors_error(v) == Some("HeaderDisallowedByPreflightResponse")
        {
            let name = v["corsErrorStatus"]["failedParameter"]
                .as_str()
                .and_then(safe_header_name);
            let state = if name.is_some() {
                "observed"
            } else {
                "withheld"
            };
            self.append(
                "network.requests",
                "cors-failed-header",
                row,
                Some(seq),
                Fact {
                    name,
                    present: None,
                    text: None,
                    state,
                },
            );
        }
    }
    pub fn console(&mut self, row: &Value, event: &Value) {
        let Some(grant) = &self.grant.console else {
            return;
        };
        if row["epoch"] != 1 || row["level"] != grant.level {
            return;
        }
        let origin = event["stackTrace"]["callFrames"][0]["url"]
            .as_str()
            .and_then(|s| capture::local(s).ok());
        if !origin.is_some_and(|u| {
            u.origin().ascii_serialization() == self.grant.page_origin
                && capture::path(&u) == Some(&grant.source_path)
                && u.query().is_none()
                && u.fragment().is_none()
                && u.username().is_empty()
                && u.password().is_none()
        }) {
            return;
        }
        self.console_seen += 1;
        if self.console_seen > MAX_SELECTED {
            self.incomplete = true;
            return;
        }
        let value = event["args"]
            .as_array()
            .and_then(|a| a.first())
            .filter(|v| v["type"] == "string")
            .and_then(|a| a["value"].as_str());
        let matched = value
            .filter(|s| fixed_text(s, 128))
            .and_then(|s| {
                grant.fragments.iter().find(|f| {
                    s == f.as_str()
                        || s.strip_prefix(f.as_str())
                            .is_some_and(|rest| rest.starts_with(' ') || rest.starts_with(':'))
                })
            })
            .cloned();
        let state = if matched.is_some() {
            "observed"
        } else {
            "withheld"
        };
        self.append(
            "console.events",
            "console-fragment",
            row,
            None,
            Fact {
                name: None,
                present: None,
                text: matched,
                state,
            },
        );
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn diagnostics_names_and_values_are_fail_closed() {
        assert_eq!(
            safe_header_name("X-Report-Legacy").as_deref(),
            Some("x-report-legacy")
        );
        for n in [
            "Authorization",
            "X-API-Key",
            "X-Session",
            "X-Token",
            "Cookie",
            "x-opaque-23919",
            "X-%61",
            "X-Report\r\nX-Other",
            "x-private",
            "x-request-id",
        ] {
            assert!(safe_header_name(n).is_none(), "{n:?}");
        }
        let h = Header {
            name: "x-report-client".into(),
            public_values: vec!["dashboard".into()],
        };
        assert_eq!(
            request_field(&json!({"X-Report-Client":"dashboard"}), &h)
                .text
                .as_deref(),
            Some("dashboard")
        );
        assert!(
            request_field(&json!({"X-Report-Client":"FAKE-CREDENTIAL-VALUE"}), &h)
                .text
                .is_none()
        );
        assert!(matches!(
            read_header(
                &json!({"x-report-client":"dashboard","X-Report-Client":"other"}),
                "x-report-client"
            ),
            HeaderValue::Unknown
        ));
        assert_eq!(
            member_field(
                &json!({"Access-Control-Allow-Headers":"x-other, X-Report-Client"}),
                "access-control-allow-headers",
                "x-report-client"
            )
            .present,
            Some(true)
        );
        assert_eq!(
            member_field(
                &json!({"Access-Control-Allow-Headers":"*"}),
                "access-control-allow-headers",
                "x-report-client"
            )
            .present,
            None
        );
        assert!(!fixed_text("report unavailable token=FAKE", 128));
    }
}
