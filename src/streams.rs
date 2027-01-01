//! A single, explicitly admitted realtime endpoint. No raw payload storage.
use crate::{Error, INPUT, Result};
use data_encoding::BASE64;
use serde_json::{Value, json};
use std::collections::HashMap;
use url::Url;
#[derive(Debug, PartialEq, Eq)]
pub struct Projection {
    shape: crate::projection::Shape,
    direction: &'static str,
}
impl Projection {
    pub fn new(direction: &str, schema: &str) -> Result<Self> {
        let direction = match direction {
            "sent" => "sent",
            "received" => "received",
            _ => return Err(INPUT),
        };
        Ok(Self {
            shape: crate::projection::Shape::parse(schema)?,
            direction,
        })
    }
    fn read(&self, payload: &str, format: &str, size: Option<usize>) -> Value {
        const fn failure_reason(size: Option<usize>) -> Option<&'static str> {
            match size {
                None => Some("invalid-binary"),
                Some(n) if n > 4096 => Some("input-limit"),
                _ => None,
            }
        }
        let unavailable = |reason: &str| json!({"value":null,"complete":false,"issues":[{"path":"$","reason":reason}],"issueCount":1});
        if let Some(reason) = failure_reason(size) {
            return unavailable(reason);
        }
        let decoded;
        let bytes = if format == "binary" {
            decoded = match BASE64.decode(payload.as_bytes()) {
                Ok(data) => data,
                Err(_) => return unavailable("invalid-binary"),
            };
            &decoded
        } else {
            payload.as_bytes()
        };
        match serde_json::from_slice::<Value>(bytes) {
            Ok(value) => self.shape.apply(&value),
            Err(_) => unavailable("not-json"),
        }
    }
}
pub const FIELDS: &[&str] = &[
    "seq",
    "epoch",
    "channel",
    "transport",
    "direction",
    "atMs",
    "bytes",
    "format",
    "operations",
    "decode",
];
// A frozen, per-attempt WS row. Times are observer-relative event receipt
// times; null means no observation, not a completed/open or failed socket.
pub const CHANNEL_FIELDS: &[&str] = &[
    "channel",
    "epoch",
    "atMs",
    "handshakeAtMs",
    "handshakeStatus",
    "closedAtMs",
    "errorAtMs",
    "errorCount",
    "retainedMessages",
];
#[derive(Debug, Clone, Copy)]
struct Binding {
    ws: bool,
    selected: Option<(u64, Option<usize>)>,
}
#[derive(Debug, PartialEq, Eq)]
enum ChannelAdmission {
    Admitted,
    Unrelated,
    UrlScopeExcluded,
}
#[derive(Debug)]
pub struct Topic {
    pub route: String,
    pub field: Option<String>,
    pub projection: Option<Projection>,
    pub projection_seen: usize,
    pub projection_drops: usize,
    pub projection_incomplete: usize,
    // Explicit path-only observation of query-bearing URLs. Never retain
    // URL query strings, names or values, even when this is enabled.
    pub query_metadata: bool,
    pub url_scope_excluded: u64,
    pub rows: Vec<Value>,
    channels: HashMap<String, Binding>,
    pub channel_rows: Vec<Value>,
    pub channel_drops: u64,
    pub channel_gaps: u64,
    serial: u64,
    pub gaps: u64,
    pub drops: u64,
    pub fenced: bool,
}
impl Topic {
    pub fn new(route: &str, field: Option<&str>) -> Result<Self> {
        if !route.starts_with('/')
            || route.starts_with("//")
            || route.contains("..")
            || route.len() > 160
            || !route
                .bytes()
                .all(|x| x.is_ascii_alphanumeric() || b"/-._".contains(&x))
        {
            return Err(INPUT);
        }
        if field.is_some_and(|s| {
            s.is_empty()
                || s.len() > 32
                || !s.bytes().all(|x| x.is_ascii_alphanumeric() || x == b'_')
                || [
                    "secret",
                    "token",
                    "pass",
                    "auth",
                    "cookie",
                    "session",
                    "credential",
                ]
                .iter()
                .any(|k| s.to_ascii_lowercase().contains(k))
        }) {
            return Err(Error(
                "PERMISSION_DENIED",
                "Choose one nonsensitive numeric application field.",
            ));
        }
        Ok(Self {
            route: route.into(),
            field: field.map(str::to_owned),
            projection: None,
            projection_seen: 0,
            projection_drops: 0,
            projection_incomplete: 0,
            query_metadata: false,
            url_scope_excluded: 0,
            rows: vec![],
            channels: HashMap::new(),
            channel_rows: vec![],
            channel_drops: 0,
            channel_gaps: 0,
            serial: 0,
            gaps: 0,
            drops: 0,
            fenced: false,
        })
    }
    fn admission(&self, raw: &str, origin: &str, ws: bool) -> ChannelAdmission {
        let Ok(mut u) = Url::parse(raw) else {
            return ChannelAdmission::Unrelated;
        };
        let scheme = match (u.scheme(), ws) {
            ("ws", true) => "http",
            ("wss", true) => "https",
            ("http", false) => "http",
            ("https", false) => "https",
            _ => return ChannelAdmission::Unrelated,
        };
        if u.set_scheme(scheme).is_err()
            || u.origin().ascii_serialization() != origin
            || u.path() != self.route
        {
            return ChannelAdmission::Unrelated;
        }
        // We have witnessed the selected path, but its URL is outside the
        // granted scope. Report an incomplete observation, not a known zero.
        if !u.username().is_empty()
            || u.password().is_some()
            || u.fragment().is_some()
            || (u.query().is_some() && !self.query_metadata)
        {
            ChannelAdmission::UrlScopeExcluded
        } else {
            ChannelAdmission::Admitted
        }
    }
    pub fn admitted_channels(&self) -> u64 {
        self.serial
    }
    pub fn fence(&mut self) {
        self.fenced = true;
        self.channels.clear();
    }
    // Returns conservative logical bytes charged to the existing shared run budget.
    pub fn observe(
        &mut self,
        event: &str,
        v: &Value,
        frame: &str,
        origin: &str,
        (epoch, ms): (u64, u64),
        headroom: usize,
    ) -> usize {
        if self.fenced {
            return 0;
        }
        if matches!(event, "Page.frameAttached" | "Page.frameNavigated") {
            self.fence();
            return 0;
        }
        if !event.starts_with("Network.") {
            return 0;
        }
        let ws = event == "Network.webSocketCreated";
        let sse = event == "Network.requestWillBeSent"
            && v["type"] == "EventSource"
            && v["frameId"] == frame;
        if !ws
            && !sse
            && !matches!(
                event,
                "Network.webSocketFrameSent"
                    | "Network.webSocketFrameReceived"
                    | "Network.webSocketClosed"
                    | "Network.webSocketHandshakeResponseReceived"
                    | "Network.webSocketFrameError"
                    | "Network.eventSourceMessageReceived"
                    | "Network.loadingFinished"
                    | "Network.loadingFailed"
            )
        {
            return 0;
        }
        let Some(id) = v["requestId"]
            .as_str()
            .filter(|s| !s.is_empty() && s.len() <= 128)
        else {
            self.gaps += 1;
            return 0;
        };
        if ws || sse {
            let raw = if ws { &v["url"] } else { &v["request"]["url"] };
            if let Some(old) = self.channels.remove(id)
                && old.ws
                && old.selected.is_some()
            {
                self.channel_gaps += 1;
            }
            let Some(url) = raw.as_str() else {
                self.gaps += 1;
                return 0;
            };
            let admission = self.admission(url, origin, ws);
            if admission == ChannelAdmission::UrlScopeExcluded {
                self.url_scope_excluded = self.url_scope_excluded.saturating_add(1);
            }
            if self.channels.len() >= 128 || headroom < 256 {
                self.drops += 1;
                return 0;
            }
            // Keep the existing message admission even when the additional
            // frozen lifecycle table is full. Report that source's own loss.
            let mut charged = 256;
            let selected = if admission == ChannelAdmission::Admitted {
                self.serial += 1;
                let index = if ws {
                    // Fixed conservative charge covers the retained JSON row and
                    // updates (all fields bounded integers or null).
                    if self.channel_rows.len() < 128 && headroom >= charged + 1024 {
                        let i = self.channel_rows.len();
                        self.channel_rows.push(json!({"channel":self.serial,"epoch":epoch,"atMs":ms,
                            "handshakeAtMs":null,"handshakeStatus":null,"closedAtMs":null,"errorAtMs":null,"errorCount":0,"retainedMessages":0}));
                        charged += 1024;
                        Some(i)
                    } else {
                        self.channel_drops += 1;
                        None
                    }
                } else {
                    None
                };
                Some((self.serial, index))
            } else {
                None
            }; // A witnessed excluded channel is not an unwitnessed selected channel.
            self.channels.insert(id.into(), Binding { ws, selected });
            return charged;
        }
        if matches!(event, "Network.loadingFinished" | "Network.loadingFailed") {
            // HTTP loading events are not WebSocket closure evidence.
            if self.channels.get(id).is_some_and(|b| !b.ws) {
                self.channels.remove(id);
            }
            return 0;
        }
        if matches!(
            event,
            "Network.webSocketClosed"
                | "Network.webSocketHandshakeResponseReceived"
                | "Network.webSocketFrameError"
        ) {
            let closed = event == "Network.webSocketClosed";
            let known = if closed {
                self.channels.remove(id)
            } else {
                self.channels.get(id).copied()
            };
            let Some(binding) = known.filter(|b| b.ws) else {
                self.channel_gaps += 1;
                return 0;
            };
            if let Some((_, Some(i))) = binding.selected {
                let row = &mut self.channel_rows[i];
                if closed {
                    row["closedAtMs"] = json!(ms);
                } else if event == "Network.webSocketFrameError" {
                    // The occurrence is evidence; errorMessage can contain
                    // private URLs/values and cannot supply a typed status.
                    if row["errorAtMs"].is_null() {
                        row["errorAtMs"] = json!(ms);
                    }
                    row["errorCount"] = json!(row["errorCount"].as_u64().unwrap_or(0) + 1);
                } else if let Some(status) = v["response"]["status"]
                    .as_u64()
                    .filter(|s| (100..=599).contains(s))
                {
                    if row["handshakeStatus"].is_null() {
                        row["handshakeStatus"] = json!(status);
                        row["handshakeAtMs"] = json!(ms);
                    } else {
                        self.channel_gaps += 1;
                    }
                } else {
                    self.channel_gaps += 1;
                }
            }
            return 0;
        }
        let Some(known) = self.channels.get(id).copied() else {
            // Without a creation event we cannot know whether this is the selected
            // endpoint. Don't turn unwitnessed traffic into a complete negative.
            self.gaps += 1;
            return 0;
        };
        let Some((channel, index)) = known.selected else {
            return 0;
        };
        let is_ws = known.ws;
        let (data, format, bytes, direction) = if is_ws
            && matches!(
                event,
                "Network.webSocketFrameReceived" | "Network.webSocketFrameSent"
            ) {
            let f = &v["response"];
            let Some(d) = f["payloadData"].as_str() else {
                self.gaps += 1;
                return 0;
            };
            let dir = if event == "Network.webSocketFrameSent" {
                "sent"
            } else {
                "received"
            };
            match f["opcode"].as_u64() {
                Some(1) => (d, "text", Some(d.len()), dir),
                Some(2) => (d, "binary", encoded_len(d), dir),
                _ => {
                    self.gaps += 1;
                    return 0;
                }
            }
        } else if !is_ws && event == "Network.eventSourceMessageReceived" {
            let Some(d) = v["data"].as_str() else {
                self.gaps += 1;
                return 0;
            };
            (d, "text", Some(d.len()), "received")
        } else {
            self.gaps += 1;
            return 0;
        };
        if bytes.is_none() {
            self.gaps += 1
        }
        let ops = self.field.as_ref().and_then(|field| {
            if bytes.is_none_or(|n| n > 4096) {
                return None;
            }
            if format == "binary" {
                let decoded = BASE64.decode(data.as_bytes()).ok()?;
                operations(&decoded, field)
            } else {
                operations(data.as_bytes(), field)
            }
        });
        let mut row = json!({"seq":self.rows.len()+1,"epoch":epoch,"channel":channel,"transport":if is_ws{"websocket"}else{"sse"},"direction":direction,"atMs":ms,"bytes":bytes,"format":format,"operations":ops,"decode":if self.field.is_none(){"not_requested"}else if ops.is_some(){"matched_schema"}else{"unknown"}});
        let selected = self
            .projection
            .as_ref()
            .filter(|p| p.direction == direction);
        if let Some(p) = selected {
            self.projection_seen += 1;
            if self.projection_seen <= 3 {
                let v = p.read(data, format, bytes);
                self.projection_incomplete += usize::from(v["complete"] != true);
                row["streamProjection"] = v;
            } else {
                self.projection_drops += 1;
            }
        }
        let mut charged = row.to_string().len() + 160;
        // Preserve cheap transport metadata when its optional projection exceeds the budget.
        if charged > headroom
            && row
                .as_object_mut()
                .is_some_and(|o| o.remove("streamProjection").is_some())
        {
            self.projection_drops += 1;
            charged = row.to_string().len() + 160;
        }
        if self.rows.len() >= 1024 || charged > headroom {
            self.drops += 1;
            if row.get("streamProjection").is_some() {
                self.projection_drops += 1;
            }
            return 0;
        }
        self.rows.push(row);
        if let Some(i) = index {
            let r = &mut self.channel_rows[i];
            r["retainedMessages"] = json!(r["retainedMessages"].as_u64().unwrap_or(0) + 1);
        }
        charged
    }
}
fn encoded_len(s: &str) -> Option<usize> {
    if !s.len().is_multiple_of(4) {
        return None;
    }
    let n = s.len().checked_div(4)?.checked_mul(3)?;
    let b = s.as_bytes();
    let padding = usize::from(b.ends_with(b"=")) + usize::from(b.ends_with(b"=="));
    if !b[..s.len().checked_sub(padding)?]
        .iter()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'+' | b'/'))
    {
        return None;
    }
    n.checked_sub(padding)
}
fn operations(data: &[u8], field: &str) -> Option<Vec<u32>> {
    let v: Value = serde_json::from_slice(data).ok()?;
    let one = |entry: &Value| u32::try_from(entry.as_object()?.get(field)?.as_u64()?).ok();
    if let Some(xs) = v.as_array() {
        if xs.is_empty() || xs.len() > 32 {
            return None;
        }
        xs.iter().map(one).collect()
    } else {
        Some(vec![one(&v)?])
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn strict_opt_in_projection() {
        let t = Topic::new("/events", Some("op")).unwrap();
        assert_eq!(
            t.admission("ws://127.0.0.1:1/events", "http://127.0.0.1:1", true),
            ChannelAdmission::Admitted
        );
        assert_eq!(
            t.admission("ws://127.0.0.1:2/events", "http://127.0.0.1:1", true),
            ChannelAdmission::Unrelated
        );
        assert_eq!(
            t.admission(
                "ws://127.0.0.1:1/events?q=private",
                "http://127.0.0.1:1",
                true
            ),
            ChannelAdmission::UrlScopeExcluded
        );
        let mut metadata = Topic::new("/events", None).unwrap();
        metadata.query_metadata = true;
        assert_eq!(
            metadata.admission(
                "ws://127.0.0.1:1/events?q=private",
                "http://127.0.0.1:1",
                true
            ),
            ChannelAdmission::Admitted
        );
        assert_eq!(
            metadata.admission(
                "ws://127.0.0.1:1/other?q=private",
                "http://127.0.0.1:1",
                true
            ),
            ChannelAdmission::Unrelated
        );
        assert_eq!(
            metadata.admission(
                "ws://user:pass@127.0.0.1:1/events?q=private",
                "http://127.0.0.1:1",
                true
            ),
            ChannelAdmission::UrlScopeExcluded
        );
        assert_eq!(
            operations(br#"[{"op":17,"private":"opaque"},{"op":18}]"#, "op"),
            Some(vec![17, 18])
        );
        assert!(operations(br#"[{"op":17},{}]"#, "op").is_none());
        for (n, s) in [(0, ""), (1, "AA=="), (2, "AAA="), (3, "AAAA")] {
            assert_eq!(encoded_len(s), Some(n))
        }
        assert!(encoded_len("=h==").is_none());
    }
    #[test]
    fn channel_evidence_is_bounded_and_never_infers_handshake() {
        let mut t = Topic::new("/events", None).unwrap();
        t.query_metadata = true;
        let origin = "http://127.0.0.1:1";
        let mut add =
            |event: &str, v: Value, ms| t.observe(event, &v, "main", origin, (1, ms), 1 << 20);
        for id in ["idle", "rejected", "unknown"] {
            add(
                "Network.webSocketCreated",
                json!({"requestId":id,"url":"ws://127.0.0.1:1/events?secret=CANARY"}),
                1,
            );
        }
        add(
            "Network.webSocketHandshakeResponseReceived",
            json!({"requestId":"idle","response":{"status":101,"headers":{"Cookie":"CANARY"}}}),
            2,
        );
        add(
            "Network.webSocketHandshakeResponseReceived",
            json!({"requestId":"rejected","response":{"status":503}}),
            3,
        );
        add("Network.loadingFailed", json!({"requestId":"rejected"}), 4);
        add(
            "Network.webSocketClosed",
            json!({"requestId":"rejected"}),
            5,
        );
        add(
            "Network.webSocketFrameReceived",
            json!({"requestId":"unknown","response":{"opcode":1,"payloadData":"CANARY"}}),
            6,
        );
        assert_eq!(t.channel_rows[0]["handshakeStatus"], 101);
        assert_eq!(t.channel_rows[0]["retainedMessages"], 0);
        assert!(t.channel_rows[0]["closedAtMs"].is_null());
        assert_eq!(t.channel_rows[1]["handshakeStatus"], 503);
        assert_eq!(t.channel_rows[1]["closedAtMs"], 5);
        assert!(t.channel_rows[2]["handshakeStatus"].is_null());
        assert_eq!(t.channel_rows[2]["retainedMessages"], 1);
        assert_eq!(t.channel_gaps, 0);
        assert!(!json!(t.channel_rows).to_string().contains("CANARY"));
        for i in 0..130 {
            let id = format!("seq-{i}");
            t.observe(
                "Network.webSocketCreated",
                &json!({"requestId":id,"url":"ws://127.0.0.1:1/events"}),
                "main",
                origin,
                (1, 10),
                1 << 20,
            );
            t.observe(
                "Network.webSocketClosed",
                &json!({"requestId":id}),
                "main",
                origin,
                (1, 11),
                1 << 20,
            );
        }
        assert_eq!(t.channel_rows.len(), 128);
        assert_eq!(t.channel_drops, 5);
        assert_eq!(t.admitted_channels(), 133);
        assert_eq!(t.drops, 0);
        t.observe(
            "Network.webSocketClosed",
            &json!({"requestId":"before-arm"}),
            "main",
            origin,
            (1, 12),
            1 << 20,
        );
        assert_eq!(t.channel_gaps, 1);
    }
    #[test]
    fn projected_payload_does_not_turn_missing_data_into_null() {
        let p=Projection::new("received",r#"{"fields":{"state":{"text":12},"revision":"number","done":"boolean","reason":"null"}}"#).unwrap();
        let payload =
            r#"{"state":"queued","revision":0,"done":false,"reason":null,"token":"FAKE_SECRET"}"#;
        let result = p.read(payload, "text", Some(payload.len()));
        assert_eq!(
            result["value"],
            json!({"state":"queued","revision":0,"done":false,"reason":null})
        );
        assert_eq!(result["complete"], true);
        assert_eq!(
            p.read("bad", "text", Some(3))["issues"][0]["reason"],
            "not-json"
        );
        assert_eq!(
            p.read("", "binary", None)["issues"][0]["reason"],
            "invalid-binary"
        );
        assert_eq!(
            p.read("abc", "text", Some(4097))["issues"][0]["reason"],
            "input-limit"
        );
        assert!(Projection::new("both", r#""number""#).is_err());
        let mut t = Topic::new("/events", None).unwrap();
        t.projection = Some(p);
        let origin = "http://127.0.0.1:1";
        let mut observe =
            |event: &str, v: Value| t.observe(event, &v, "main", origin, (1, 1), 1 << 20);
        observe(
            "Network.webSocketCreated",
            json!({"requestId":"wrong","url":"ws://127.0.0.1:1/other"}),
        );
        observe(
            "Network.webSocketFrameReceived",
            json!({"requestId":"wrong","response":{"opcode":1,"payloadData":payload}}),
        );
        observe(
            "Network.webSocketCreated",
            json!({"requestId":"right","url":"ws://127.0.0.1:1/events"}),
        );
        for _ in 0..4 {
            observe(
                "Network.webSocketFrameReceived",
                json!({"requestId":"right","response":{"opcode":1,"payloadData":payload}}),
            );
        }
        observe(
            "Network.webSocketFrameSent",
            json!({"requestId":"right","response":{"opcode":1,"payloadData":payload}}),
        );
        assert_eq!(
            (t.projection_seen, t.projection_drops, t.gaps, t.rows.len()),
            (4, 1, 0, 5)
        );
        assert_eq!(
            t.rows
                .iter()
                .filter(|r| r.get("streamProjection").is_some())
                .count(),
            3
        );
        assert!(t.rows[4]["streamProjection"].is_null());
    }
}
