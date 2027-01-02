//! Chromium may send and finish OPTIONS before delivering the parent request.
//! Stage a small *projection* only: no headers, bodies, credentials or queries.
use serde_json::{Value, json};
// Charge for the worst admitted eight staged follow-ups, even if a peer
// repeats terminal events. No unbounded per-request policy metadata.
pub(crate) const CHARGE: usize = 1664 + 8 * 160;
pub(crate) struct Early {
    pub parent: String,
    pub epoch: u64,
    pub origin: String,
    pub path: String,
    pub at: u64,
    pub first: Value,
    pub follow: Vec<(&'static str, Value)>,
    pub damaged: bool,
    pub(crate) diagnostic: Option<crate::error_context::Preflight>,
}
impl Early {
    pub fn event(&mut self, method: &str, v: &Value) {
        if self.follow.len() >= 8 {
            self.damaged = true;
            return;
        }
        let pair = match method {
            "Network.requestServedFromCache" => ("Network.requestServedFromCache", Value::Null),
            "Network.responseReceivedExtraInfo" => (
                "Network.responseReceivedExtraInfo",
                json!({"statusCode":v["statusCode"].as_u64()}),
            ),
            "Network.responseReceived" => (
                "Network.responseReceived",
                json!({"timestamp":v["timestamp"].as_f64(),"hasExtraInfo":v["hasExtraInfo"].as_bool(),"response":{"status":v["response"]["status"].as_u64(),"fromServiceWorker":v["response"]["fromServiceWorker"].as_bool(),"fromDiskCache":v["response"]["fromDiskCache"].as_bool()}}),
            ),
            "Network.loadingFinished" => (
                "Network.loadingFinished",
                json!({"timestamp":v["timestamp"].as_f64(),"encodedDataLength":v["encodedDataLength"].as_f64()}),
            ),
            "Network.loadingFailed" => (
                "Network.loadingFailed",
                json!({"timestamp":v["timestamp"].as_f64(),"canceled":v["canceled"].as_bool(),"reducedFailureKind":crate::capture::failure_kind(v),"corsErrorStatus":{"corsError":crate::capture::cors_error(v)},"blockedReason":crate::capture::blocked_reason(v)}),
            ),
            _ => {
                self.damaged = true;
                return;
            }
        };
        self.follow.push(pair)
    }
    pub fn start(parent: &str, epoch: u64, origin: &str, path: &str, time: f64, at: u64) -> Self {
        Self {
            parent: parent.into(),
            epoch,
            origin: origin.into(),
            path: path.into(),
            at,
            first: json!({"timestamp":time,"request":{"method":"OPTIONS","url":format!("{origin}{path}")},"initiator":{"type":"preflight","requestId":parent}}),
            follow: Vec::new(),
            damaged: false,
            diagnostic: None,
        }
    }
}
