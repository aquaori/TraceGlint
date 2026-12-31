//! A single, explicitly admitted realtime endpoint. No raw payload storage.
use crate::{Error, INPUT, Result};
use data_encoding::BASE64;
use serde_json::{Value, json};
use std::collections::HashMap;
use url::Url;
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
#[derive(Debug)]
pub struct Topic {
    pub route: String,
    pub field: Option<String>,
    pub rows: Vec<Value>,
    channels: HashMap<String, (u64, bool)>,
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
            rows: vec![],
            channels: HashMap::new(),
            serial: 0,
            gaps: 0,
            drops: 0,
            fenced: false,
        })
    }
    fn admits(&self, raw: &str, origin: &str, ws: bool) -> bool {
        let Ok(mut u) = Url::parse(raw) else {
            return false;
        };
        let scheme = match (u.scheme(), ws) {
            ("ws", true) => "http",
            ("wss", true) => "https",
            ("http", false) => "http",
            ("https", false) => "https",
            _ => return false,
        };
        if u.set_scheme(scheme).is_err() {
            return false;
        }
        u.username().is_empty()
            && u.password().is_none()
            && u.query().is_none()
            && u.fragment().is_none()
            && u.origin().ascii_serialization() == origin
            && u.path() == self.route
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
            self.channels.remove(id);
            if !raw.as_str().is_some_and(|u| self.admits(u, origin, ws)) {
                return 0;
            }
            if self.channels.len() >= 128 || headroom < 256 {
                self.drops += 1;
                return 0;
            }
            self.serial += 1;
            self.channels.insert(id.into(), (self.serial, ws));
            return 256;
        }
        if matches!(
            event,
            "Network.webSocketClosed" | "Network.loadingFinished" | "Network.loadingFailed"
        ) {
            self.channels.remove(id);
            return 0;
        }
        let Some(&(channel, is_ws)) = self.channels.get(id) else {
            // Without a creation event we cannot know whether this is the selected
            // endpoint. Don't turn unwitnessed traffic into a complete negative.
            self.gaps += 1;
            return 0;
        };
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
        let row = json!({"seq":self.rows.len()+1,"epoch":epoch,"channel":channel,"transport":if is_ws{"websocket"}else{"sse"},"direction":direction,"atMs":ms,"bytes":bytes,"format":format,"operations":ops,"decode":if self.field.is_none(){"not_requested"}else if ops.is_some(){"matched_schema"}else{"unknown"}});
        let charged = row.to_string().len() + 160;
        if self.rows.len() >= 1024 || charged > headroom {
            self.drops += 1;
            return 0;
        }
        self.rows.push(row);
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
        assert!(t.admits("ws://127.0.0.1:1/events", "http://127.0.0.1:1", true));
        assert!(!t.admits("ws://127.0.0.1:2/events", "http://127.0.0.1:1", true));
        assert!(!t.admits(
            "ws://127.0.0.1:1/events?q=private",
            "http://127.0.0.1:1",
            true
        ));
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
}
