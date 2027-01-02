#![forbid(unsafe_code)]
pub mod accessibility;
pub mod artifacts;
mod boundary;
mod capture;
pub mod casefile;
mod cdp;
mod console_values;
mod correlation;
mod coverage;
mod debug_values;
mod debugger;
mod error_context;
mod evidence_source;
mod generations;
pub mod glint;
pub mod glint_script;
pub mod heap;
mod heap_group;
mod inspect;
pub mod large_heap;
mod large_input;
pub mod large_trace;
mod layout;
mod policy_issues;
mod preflight;
mod probe;
mod program;
mod projected_capture;
mod projected_rows;
mod projection;
mod records;
mod response_match;
mod runtime;
mod source_stack;
mod sourcemap;
mod storage;
mod streams;
pub mod trace;
pub mod trace_cpu_stream;
mod trace_input;
mod watches;
mod worker_http;
pub use runtime::Runtime;
use serde_json::{Value, json};

pub type Result<T> = std::result::Result<T, Error>;

#[derive(Debug, Clone, Copy)]
pub struct Error(pub &'static str, pub &'static str);
impl Error {
    pub fn json(self) -> Value {
        json!({"status":"error","error":{"code":self.0,"next":self.1}})
    }
}
pub const INPUT: Error = Error("INVALID_INPUT", "See help for commands and argument types.");
pub const LOST: Error = Error(
    "DISCONNECTED",
    "Check the isolated Chromium endpoint. Reattach explicitly.",
);
pub const TIMEOUT: Error = Error(
    "TIMEOUT",
    "Check status before retrying. No automatic replay.",
);
pub const STALE: Error = Error(
    "STALE_REF",
    "Use the original session and reference, or list runs.",
);
pub const MISSING: Error = Error(
    "NOT_CAPTURED",
    "Bind a page and start a new capture before the action.",
);
pub const BUSY: Error = Error("CONTROL_BUSY", "Stop or cancel the current capture first.");
pub const DENIED: Error = Error(
    "PERMISSION_DENIED",
    "Use an isolated loopback HTTP(S) test page.",
);

pub fn exit_code(v: &Value) -> i32 {
    match v["error"]["code"].as_str() {
        Some("PERMISSION_DENIED" | "CONTROL_BUSY" | "UNSUPPORTED" | "VALUES_NOT_GRANTED") => 3,
        Some("STALE_REF" | "EVICTED" | "AMBIGUOUS_TARGET" | "MAP_MISMATCH" | "UNMAPPED") => 4,
        Some("TIMEOUT" | "NOT_CAPTURED" | "CAPTURE_GAP") => 5,
        Some("DISCONNECTED" | "IPC_ERROR" | "CDP_ERROR" | "CLEANUP_INCOMPLETE") => 6,
        Some(_) => 2,
        None if v["verdict"] == "fail" => 1,
        None if v["status"] == "partial" || v["verdict"] == "unknown" => 5,
        None => 0,
    }
}
