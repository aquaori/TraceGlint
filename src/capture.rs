use crate::{DENIED, Result, cdp::Packet};
use serde_json::{Value, json};
use std::{
    collections::{HashMap, hash_map::RandomState},
    hash::BuildHasher,
    time::{Duration, Instant},
};
use url::Url;

const ROWS: usize = 4096;
pub(crate) const MAX_RUN_BYTES: usize = 6 << 20;
pub(crate) const MAX_VIEW_BYTES: usize = 32 << 20;

// Charge conservatively for the admitted row, bounded indexes and future terminal
// updates. This is a logical budget, not an estimate of the allocator's RSS.
fn charge(row: &Value, reserve: usize) -> usize {
    row.to_string().len() + reserve
}

fn status(v: &Value) -> Option<u64> {
    v.as_u64().filter(|n| (100..=599).contains(n))
}
fn level(v: &Value, exception: bool) -> Option<&str> {
    if exception {
        return Some("exception");
    }
    v.as_str().filter(|s| {
        matches!(
            *s,
            "log"
                | "debug"
                | "info"
                | "error"
                | "warning"
                | "dir"
                | "dirxml"
                | "table"
                | "trace"
                | "clear"
                | "startGroup"
                | "startGroupCollapsed"
                | "endGroup"
                | "assert"
                | "profile"
                | "profileEnd"
                | "count"
                | "timeEnd"
        )
    })
}

pub fn local(raw: &str) -> Result<Url> {
    let url = Url::parse(raw).map_err(|_| DENIED)?;
    if matches!(url.scheme(), "http" | "https")
        && matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"))
    {
        Ok(url)
    } else {
        Err(DENIED)
    }
}

pub(crate) fn path(url: &Url) -> Option<&str> {
    let p = url.path();
    let lower = p.to_ascii_lowercase();
    (p.len() <= 256
        && !p.contains('%')
        && !p.split('/').any(|s| s.len() > 32)
        && ![
            "token",
            "secret",
            "password",
            "apikey",
            "api-key",
            "auth",
            "session",
            "credential",
            "cookie",
        ]
        .iter()
        .any(|k| lower.contains(k)))
    .then_some(p)
}

pub(crate) fn failure_kind(v: &Value) -> &'static str {
    if v["canceled"] == true {
        return "cancelled";
    }
    if v["blockedReason"].is_string() {
        return "browser-policy";
    }
    match v["errorText"].as_str() {
        Some("net::ERR_INTERNET_DISCONNECTED") => "offline",
        Some("net::ERR_CONNECTION_REFUSED") => "connection-refused",
        Some("net::ERR_NAME_NOT_RESOLVED") => "name-resolution",
        Some("net::ERR_NETWORK_CHANGED") => "network-changed",
        Some("net::ERR_TIMED_OUT" | "net::ERR_CONNECTION_TIMED_OUT") => "timeout",
        Some(
            "net::ERR_CONNECTION_RESET"
            | "net::ERR_CONNECTION_CLOSED"
            | "net::ERR_EMPTY_RESPONSE"
            | "net::ERR_CONTENT_LENGTH_MISMATCH"
            | "net::ERR_INCOMPLETE_CHUNKED_ENCODING",
        ) => "connection-interrupted",
        _ => "unknown",
    }
}
// Fixed CDP Network.loadingFailed enum projections only. Keep the existing
// coarse failure_kind unchanged so old filters/receipts retain semantics.
// Unknown or absent reasons are null; never export the failedParameter,
// raw error text, URL, headers, or a reason guessed from a response status.
pub(crate) fn cors_error(v: &Value) -> Option<&str> {
    v["corsErrorStatus"]["corsError"].as_str().filter(|s| {
        matches!(
            *s,
            "DisallowedByMode"
                | "InvalidResponse"
                | "WildcardOriginNotAllowed"
                | "MissingAllowOriginHeader"
                | "MultipleAllowOriginValues"
                | "InvalidAllowOriginValue"
                | "AllowOriginMismatch"
                | "InvalidAllowCredentials"
                | "CorsDisabledScheme"
                | "PreflightInvalidStatus"
                | "PreflightDisallowedRedirect"
                | "PreflightWildcardOriginNotAllowed"
                | "PreflightMissingAllowOriginHeader"
                | "PreflightMultipleAllowOriginValues"
                | "PreflightInvalidAllowOriginValue"
                | "PreflightAllowOriginMismatch"
                | "PreflightInvalidAllowCredentials"
                | "PreflightMissingAllowExternal"
                | "PreflightInvalidAllowExternal"
                | "InvalidAllowMethodsPreflightResponse"
                | "InvalidAllowHeadersPreflightResponse"
                | "MethodDisallowedByPreflightResponse"
                | "HeaderDisallowedByPreflightResponse"
                | "RedirectContainsCredentials"
                | "InsecureLocalNetwork"
                | "InvalidLocalNetworkAccess"
                | "NoCorsRedirectModeNotFollow"
                | "LocalNetworkAccessPermissionDenied"
        )
    })
}
pub(crate) fn blocked_reason(v: &Value) -> Option<&str> {
    v["blockedReason"].as_str().filter(|s| {
        matches!(
            *s,
            "other"
                | "csp"
                | "mixed-content"
                | "origin"
                | "inspector"
                | "integrity"
                | "subresource-filter"
                | "content-type"
                | "coep-frame-resource-needs-coep-header"
                | "coop-sandboxed-iframe-cannot-navigate-to-coop-page"
                | "corp-not-same-origin"
                | "corp-not-same-origin-after-defaulted-to-same-origin-by-coep"
                | "corp-not-same-origin-after-defaulted-to-same-origin-by-dip"
                | "corp-not-same-origin-after-defaulted-to-same-origin-by-coep-and-dip"
                | "corp-not-same-site"
                | "sri-message-signature-mismatch"
        )
    })
}

fn location(frame: &Value, origin: &str) -> Value {
    let Some(url) = frame["url"]
        .as_str()
        .and_then(|s| local(s).ok())
        .filter(|u| u.origin().ascii_serialization() == origin)
    else {
        return Value::Null;
    };
    let name = frame["functionName"].as_str().filter(|s| {
        s.len() <= 64
            && s.bytes()
                .all(|c| c.is_ascii_alphanumeric() || b"_$.".contains(&c))
    });
    json!({"path":path(&url),"function":name,"line":frame["lineNumber"].as_u64().and_then(|n|n.checked_add(1)),
        "column":frame["columnNumber"].as_u64().and_then(|n|n.checked_add(1))})
}

// Only approved, non-redirected rows get a wire-status slot. ExtraInfo can be
// delivered before or after responseReceived; never store its headers/cookies.
#[derive(Default)]
struct Wire {
    index: usize,
    value: Option<u64>,
    count: u8,
    expected: bool,
}
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Sources {
    #[default]
    Both,
    Network,
    Console,
}
impl Sources {
    pub fn parse(s: &str) -> Result<Self> {
        match s {
            "network" => Ok(Self::Network),
            "console" => Ok(Self::Console),
            _ => Err(crate::INPUT),
        }
    }
    pub fn network(self) -> bool {
        self != Self::Console
    }
    pub fn console(self) -> bool {
        self != Self::Network
    }
    pub fn selective(self) -> bool {
        self != Self::Both
    }
}

// At most one metadata program, <= the existing Glint plan limit, retained
// only with its exact capture. Watch payload remains in the shared bounded registry.
pub(crate) struct PlannedInvestigation {
    pub program: String,
    pub watch: Option<(String, String)>,
}
pub struct Run {
    pub(crate) planned: Option<PlannedInvestigation>,
    pub(crate) sources: Sources,
    pub id: u64,
    pub target: String,
    pub sid: String,
    pub origin: String,
    pub frame: String,
    pub initial_frame: Option<String>,
    pub initial_loader: Option<String>,
    pub final_document: Option<(String, String)>,
    pub same_document_stop: bool,
    pub context: Option<i64>,
    pub context_stable: bool,
    pub epoch: u64,
    pub start: Instant,
    pub ttl: Duration,
    pub end: Option<Duration>,
    pub state: &'static str,
    pub requests: Vec<Value>,
    pub logs: Vec<Value>,
    pub topic: Option<crate::streams::Topic>,
    pub ledger: Option<crate::correlation::Ledger>,
    pub generations: Option<crate::generations::Generations>,
    pub(crate) source_stack: Option<Box<crate::source_stack::Observation>>,
    pub(crate) worker_http: Option<Box<crate::worker_http::Observation>>,
    pub(crate) error_context: Option<Box<crate::error_context::Observation>>,
    pub(crate) worker_network: bool,
    wire: HashMap<String, Wire>,
    early: HashMap<String, crate::preflight::Early>,
    pending: HashMap<String, (usize, f64)>,
    dropped: u64,
    charged: usize,
    pub byte_limit: usize,
    byte_drops: u64,
    console_drops: u64,
    network_drops: u64,
    group_salt: [RandomState; 2],
    groups: HashMap<(u64, u64, u64), usize>,
    gaps: u64,
    excluded: u64,
    pub cleanup: bool,
    pub code_path: Option<String>,
    pub response_match: Option<crate::response_match::ResponseMatch>,
    pub value_projection: Option<crate::projection::Shape>,
    pub console_projection: Option<crate::console_values::Config>,
    pub console_projection_seen: usize,
    pub code_row: Option<usize>,
    pub extra: Option<String>,
}

impl Run {
    pub fn new(
        id: u64,
        target: String,
        sid: String,
        origin: String,
        frame: String,
        ttl: Duration,
    ) -> Self {
        Self {
            planned: None,
            sources: Sources::Both,
            id,
            target,
            sid,
            origin,
            frame,
            initial_frame: None,
            initial_loader: None,
            final_document: None,
            same_document_stop: false,
            context: None,
            context_stable: true,
            epoch: 1,
            start: Instant::now(),
            ttl,
            end: None,
            state: "preparing",
            requests: vec![],
            logs: vec![],
            topic: None,
            ledger: None,
            generations: None,
            source_stack: None,
            worker_http: None,
            error_context: None,
            worker_network: false,
            wire: HashMap::new(),
            early: HashMap::new(),
            pending: HashMap::new(),
            dropped: 0,
            charged: 0,
            byte_limit: MAX_RUN_BYTES,
            byte_drops: 0,
            console_drops: 0,
            network_drops: 0,
            group_salt: [RandomState::new(), RandomState::new()],
            groups: HashMap::new(),
            gaps: 0,
            excluded: 0,
            cleanup: false,
            code_path: None,
            response_match: None,
            value_projection: None,
            console_projection: None,
            console_projection_seen: 0,
            code_row: None,
            extra: None,
        }
    }
    pub fn seed_targets(&mut self, tree: &Value) -> Result<()> {
        let t = self.generations.as_mut().ok_or(crate::MISSING)?;
        let before = t.charge;
        t.seed(
            tree,
            &self.origin,
            self.byte_limit.saturating_sub(self.charged),
        );
        self.charged += t.charge - before;
        t.ready = true;
        Ok(())
    }
    pub(crate) fn closed_app_scope(&self) -> bool {
        self.state == "done"
            && self.cleanup
            && self.end.is_some()
            && self.epoch == 1
            && self.gaps == 0
            && self.console_drops == 0
            && self.generations.as_ref().is_some_and(|g| g.lost == 0)
            && self
                .topic
                .as_ref()
                .is_some_and(|t| !t.fenced && t.drops == 0 && t.gaps == 0)
    }
    pub(crate) fn declare_error_context(&mut self, grant: crate::error_context::Grant) {
        self.charged += crate::error_context::CHARGE;
        self.error_context = Some(Box::new(crate::error_context::Observation::new(grant)));
    }
    pub fn declare_console_projection(&mut self, shape: crate::console_values::Config) {
        self.charged += 2048;
        self.console_projection = Some(shape);
    }
    pub fn declare_value_projection(&mut self, shape: crate::projection::Shape) {
        self.charged += crate::projection::MAX_PROJECTION_BYTES + 2048;
        self.value_projection = Some(shape);
    }
    pub fn declare_stream_projection(&mut self, topic: crate::streams::Topic) {
        self.charged += 2048;
        self.topic = Some(topic);
    }
    pub fn projection_count(&self) -> usize {
        usize::from(self.value_projection.is_some())
            + usize::from(self.console_projection.is_some())
            + usize::from(self.topic.as_ref().is_some_and(|t| t.projection.is_some()))
    }
    pub fn scope_contract(&self) -> u8 {
        if self.sources.selective() {
            7
        } else if self.topic.as_ref().is_some_and(|t| t.query_metadata) {
            8
        } else if self.projection_count() >= 2 {
            6
        } else if self.topic.as_ref().is_some_and(|t| t.projection.is_some()) {
            5
        } else if self.projection_count() == 1 {
            4
        } else if self.response_match.is_some() {
            3
        } else {
            2
        }
    }
    pub fn partial(&self) -> bool {
        self.raw_partial() || self.source_stack.as_ref().is_some_and(|s| s.incomplete())
    }
    fn raw_partial(&self) -> bool {
        (self.end.is_some()
            && self.projection_count() >= 2
            && (self.value_projection.is_some()
                && !self
                    .requests
                    .iter()
                    .any(|r| r["responseProjection"].is_object())
                || self.console_projection.is_some()
                    && !self.logs.iter().any(|r| r["consoleProjection"].is_object())))
            || self.worker_http.as_ref().is_some_and(|w| w.incomplete())
            || self.ledger.as_ref().is_some_and(|l| l.damaged())
            || self
                .generations
                .as_ref()
                .is_some_and(|g| g.lost > 0 || (self.end.is_some() && g.unfinished()))
            || self.topic.as_ref().is_some_and(|t| {
                t.fenced
                    || t.url_scope_excluded > 0
                    || t.gaps > 0
                    || t.drops > 0
                    || t.projection_drops > 0
                    || t.projection_incomplete > 0
                    || self.end.is_some() && t.projection.is_some() && t.projection_seen == 0
            })
            || self.gaps > 0
            || self.dropped > 0
            || (self.end.is_some()
                && (self.state != "done"
                    || !self.pending.is_empty()
                    || !self.early.is_empty()
                    || !self.cleanup))
    }
    // A narrowly proven metadata-source boundary. Do not relax global
    // Run.partial: an unfinished HTTP request is not a known HTTP result.
    // Only when *that alone* explains the partial run, a separately
    // witnessed metadata source may be complete over the same document.
    pub fn evidence_basis(&self, source: &str) -> &'static str {
        if self.end.is_none() || self.state != "done" || !self.cleanup {
            return "incomplete";
        }
        // Additional WS lifecycle events are a separate bounded observation.
        // Do not retroactively change the portable message/HTTP summary contract.
        if source == "transport.channels"
            && self
                .topic
                .as_ref()
                .is_none_or(|t| t.channel_gaps > 0 || t.channel_drops > 0)
        {
            return "incomplete";
        }
        if !self.partial() {
            return "whole-run";
        }
        // The explicit owned source-stack mode may have a verified mapped
        // anchor but a truncated/ungranted rest of stack. Only if that
        // alone accounts for partial status, independent ordinary selected
        // HTTP/Console metadata retains its completeness. No fallback to an
        // unrelated pending-HTTP rule when this scope itself is incomplete.
        if let Some(stack) = &self.source_stack {
            return if stack.verified_seal()
                && !self.raw_partial()
                && self.same_document_stop
                && self.epoch == 1
                && self.context_stable
                && self.context.is_some()
                && ((source == "network.requests"
                    && stack.network_authorized
                    && self.sources.network())
                    || (source == "console.events" && self.sources.console()))
            {
                "isolated-source-stack"
            } else {
                "incomplete"
            };
        }
        if self.pending.is_empty()
            || !self.early.is_empty()
            || self.gaps != 0
            || self.dropped != 0
            || self.epoch != 1
            || !self.same_document_stop
            || !self.context_stable
            || self.context.is_none()
            || self.generations.is_some()
            || self.worker_http.is_some()
            || self.ledger.is_some()
            || self.code_path.is_some()
            || self.response_match.is_some()
            || self.projection_count() != 0
            || self.extra.is_some()
            || self.topic.as_ref().is_some_and(|t| {
                t.fenced
                    || t.gaps > 0
                    || t.drops > 0
                    || t.url_scope_excluded > 0
                    || t.field.is_some()
                    || t.projection.is_some()
            })
        {
            return "incomplete";
        }
        match source {
            "console.events"
                if self.sources.console() && self.context.is_some() && self.context_stable =>
            {
                "isolated-pending-http"
            }
            "transport.channels" | "transport.messages"
                if self
                    .topic
                    .as_ref()
                    .is_some_and(|t| t.admitted_channels() > 0) =>
            {
                "isolated-pending-http"
            }
            _ => "incomplete",
        }
    }
    pub fn summary(&self) -> Value {
        let mut v = json!({"run":self.id,"target":self.target,"epoch":self.epoch,"state":self.state,
        "status":if self.partial(){"partial"}else{"ok"},
        "coverage":{"elapsedMs":self.end.unwrap_or_else(||self.start.elapsed()).as_millis(),
            "ttlMs":self.ttl.as_millis(),"pending":self.pending.len(),"unresolvedPreflights":self.early.len(),"dropped":self.dropped+self.topic.as_ref().map_or(0,|t|t.drops),
            "generations":self.generations.as_ref().map(|g|json!({"rows":g.rows.len(),"gaps":g.lost,"excluded":g.excluded,"earlierHistory":"unknown","targetScope":"bound page and explicitly selected same-origin lifecycle scope; optional related worker depth documented separately","nestedWorkerCoverage":if g.nested{"same-origin dedicated workers through depth 2; pre-subscription history unknown"}else{"not guaranteed"},"depth2Subscriptions":g.subscriptions,"foreignFrameContents":"excluded"})),"gaps":self.gaps+if self.end.is_some(){self.early.len() as u64}else{0}+self.generations.as_ref().map_or(0,|g|g.lost)+self.topic.as_ref().map_or(0,|t|t.gaps+u64::from(t.fenced)),"excluded":self.excluded,
            "chargedBytes":self.charged,"byteLimit":self.byte_limit,"byteDrops":self.byte_drops,
            "sourceEnabled":{"network":self.sources.network(),"console":self.sources.console()},"defaultContextStable":self.sources.console().then_some(self.context_stable),"sourceDrops":{"console":self.sources.console().then_some(self.console_drops),"network":self.sources.network().then_some(self.network_drops),"transport":self.topic.as_ref().map_or(0,|t|t.drops)},"transport":self.topic.as_ref().map(|t|json!({"rows":t.rows.len(),"fenced":t.fenced,"gaps":t.gaps,"admittedChannels":t.admitted_channels(),"webSocketChannels":t.channel_rows.len(),"channelDrops":t.channel_drops,"channelGaps":t.channel_gaps,"urlScopeExcludedChannels":t.url_scope_excluded,"queryMetadataAllowed":t.query_metadata,"numericProjection":t.field.is_some(),"valueProjection":t.projection.is_some(),"projectionMatches":t.projection_seen,"projectionDrops":t.projection_drops,"projectionIncomplete":t.projection_incomplete})),"requests":self.sources.network().then_some(self.requests.len()),"console":self.sources.console().then_some(self.logs.len()),
            "codePath":self.code_path,"valueGrantCount":self.projection_count(),"responseMatchRequested":self.response_match.is_some(),"responseValueRequested":self.value_projection.is_some(),"consoleValueRequested":self.console_projection.is_some(),"consoleValueMatches":self.console_projection_seen,
            "scope":match self.sources{Sources::Both=>"main frame HTTP, default world console metadata",Sources::Network=>"main frame HTTP only; console not collected",Sources::Console=>"default world console metadata only; network not collected"},"origin":self.origin,"additionalOrigin":self.extra},
        "cleanup":if self.end.is_some(){Some(self.cleanup)}else{None}});
        if let Some(d) = &self.error_context {
            v["coverage"]["errorContext"] = d.brief();
        }
        if let Some(w) = &self.worker_http {
            v["coverage"]["workerHttp"] = w.brief();
        }
        if let Some(stack) = &self.source_stack {
            v["coverage"]["sourceStack"] = stack.brief();
        }
        v
    }
    pub(crate) fn has_pending_id(&self, id: &str) -> bool {
        self.pending.contains_key(id) || self.early.contains_key(id)
    }
    pub(crate) fn source_stack_network(&self) -> Value {
        let Some(stack) = &self.source_stack else {
            return Value::Null;
        };
        let selected = stack.network_authorized && self.sources.network();
        let visible = selected && stack.verified_seal();
        let complete = visible && self.evidence_basis("network.requests") != "incomplete";
        if !visible {
            return json!({"enabled":selected,"state":if !selected{"not-authorized"}else if self.end.is_none(){"unsealed"}else{"refused"},"sourceComplete":if selected&&self.end.is_some(){Some(false)}else{None},"counts":null,"observedFailures":[],"observedFailureRows":null});
        }
        // Same native bounded request reducer and outcome semantics. Preview
        // is a lower-bound set of observed rows, even if counts are unknown.
        let is_http_error = |r: &Value| r["status"].as_u64().is_some_and(|s| s >= 400);
        let is_failure =
            |r: &Value| is_http_error(r) || r["outcome"] == "failed" || r["outcome"] == "cancelled";
        let num = self.requests.iter().filter(|r| is_failure(r)).count();
        let preview=self.requests.iter().filter(|r|is_failure(r)).take(3).map(|r|json!({"seq":r["seq"],"method":r["method"],"path":r["path"],"status":r["status"],"outcome":r["outcome"]})).collect::<Vec<_>>();
        let count = |v: usize| complete.then_some(v);
        json!({"enabled":true,"state":if complete{"complete"}else{"partial"},"sourceComplete":complete,"completenessBasis":self.evidence_basis("network.requests"),"counts":{"requests":count(self.requests.len()),"httpErrors":count(self.requests.iter().filter(|r|is_http_error(r)).count()),"transportFailures":count(self.requests.iter().filter(|r|r["outcome"]=="failed").count()),"cancelled":count(self.requests.iter().filter(|r|r["outcome"]=="cancelled").count())},"observedFailureRows":num,"observedFailures":preview,"previewTruncated":preview.len()<num})
    }
    pub(crate) fn install_source_stack(
        &mut self,
        stack: crate::source_stack::Observation,
    ) -> Result<()> {
        let reserve = crate::source_stack::RESERVE;
        if self.byte_limit.saturating_sub(self.charged) < reserve + 4096 {
            return Err(crate::INPUT);
        }
        self.charged += reserve;
        self.source_stack = Some(Box::new(stack));
        Ok(())
    }
    pub(crate) fn reserve_worker(&mut self) -> Result<()> {
        let reserve = crate::worker_http::RESERVE;
        if self.byte_limit.saturating_sub(self.charged) < reserve + 4096 {
            return Err(crate::INPUT);
        }
        self.charged += reserve;
        Ok(())
    }
    pub(crate) fn finish_worker(&mut self, normal: bool, cleanup: bool) {
        let Some(mut w) = self.worker_http.take() else {
            return;
        };
        w.finish(normal, cleanup);
        if w.can_link_boot()
            && let Some(id) = w.selected_id().map(str::to_owned)
        {
            if let Some(&(index, start)) = self.pending.get(&id) {
                let row = &self.requests[index];
                let exact = row["path"] == w.scope_path()
                    && row["origin"] == self.origin
                    && row["method"] == "GET"
                    && row["epoch"] == 1
                    && row["hop"] == 0
                    && row["preflightFor"].is_null();
                if exact {
                    let same_response = w.boot_response.as_ref().is_none_or(|v| {
                        row["status"].is_null() || v["response"]["status"] == row["status"]
                    });
                    let terminal_time = w
                        .boot_terminal
                        .as_ref()
                        .and_then(|(_, v)| v["timestamp"].as_f64());
                    let valid_time = terminal_time.is_some_and(|t| t >= start)
                        && w.boot_response.as_ref().is_none_or(|v| {
                            v["timestamp"].as_f64().is_some_and(|t| {
                                t >= start && terminal_time.is_some_and(|end| t <= end)
                            })
                        });
                    if same_response && valid_time {
                        let wire = self
                            .wire
                            .get(&id)
                            .filter(|v| v.count == 1)
                            .and_then(|v| v.value);
                        if row["status"].is_null()
                            && let Some(v) = &w.boot_response
                        {
                            self.network(&id, "Network.responseReceived", v);
                        }
                        if let Some((method, v)) = &w.boot_terminal {
                            self.network(&id, method, v);
                        }
                        let r = &self.requests[index];
                        w.bootstrap_report = json!({"state":"terminal-linked","pageSeq":r["seq"],"terminalSource":"exact-owned-worker-session","outcome":r["outcome"],"effectiveStatus":r["status"],"effectiveStatusKnown":!r["status"].is_null(),"observedPageWireStatus":wire,"meaning":"Actual terminal on same target/request ID, never infer effective status from wire status."});
                    } else {
                        w.invalidate("worker-startup-response-or-time-conflict");
                    }
                } else {
                    w.invalidate("worker-startup-row-scope");
                }
            } else if let Some(r) = self.requests.iter().find(|r| {
                r["id"] == id
                    && r["hop"] == 0
                    && r["epoch"] == 1
                    && r["path"] == w.scope_path()
                    && r["outcome"] != "pending"
            }) {
                w.bootstrap_report = json!({"state":"already-page-terminal","pageSeq":r["seq"],"outcome":r["outcome"],"effectiveStatus":r["status"],"effectiveStatusKnown":!r["status"].is_null()});
            }
        }
        self.worker_http = Some(w);
    }
    pub fn event(&mut self, p: Packet) {
        if let Some(w) = self.worker_http.as_mut() {
            w.observe(&p, &self.sid);
        }
        let method = p.method.as_deref().unwrap_or("");
        let v = &p.params;
        if method == "Target.detachedFromTarget" && v["sessionId"] == self.sid {
            self.state = "target_closed";
            return;
        }
        if p.session_id.as_deref() != Some(&self.sid) {
            if self.state == "armed"
                && let Some(parent) = p.session_id.as_deref()
                && let Some(g) = self.generations.as_mut()
            {
                let before = g.charge;
                g.from(
                    Some(parent),
                    method,
                    v,
                    &self.origin,
                    self.start.elapsed().as_millis() as u64,
                    self.byte_limit.saturating_sub(self.charged),
                );
                self.charged += g.charge - before;
            }
            return;
        }
        if self.state == "armed"
            && let Some(g) = self.generations.as_mut()
        {
            let before = g.charge;
            g.observe(
                method,
                v,
                &self.origin,
                self.start.elapsed().as_millis() as u64,
                self.byte_limit.saturating_sub(self.charged),
            );
            self.charged += g.charge - before;
        }
        if self.state == "armed"
            && let Some(t) = self.topic.as_mut()
        {
            self.charged += t.observe(
                method,
                v,
                &self.frame,
                &self.origin,
                (self.epoch, self.start.elapsed().as_millis() as u64),
                self.byte_limit.saturating_sub(self.charged),
            );
        }
        match method {
            "Inspector.detached" | "Inspector.targetCrashed" => self.state = "target_closed",
            "Page.frameNavigated" if v["frame"]["parentId"].is_null() => {
                self.epoch += 1;
                self.context = None;
                self.context_stable = false;
                if !self.same(&v["frame"]["url"]) || v["frame"]["id"] != self.frame {
                    self.state = "scope_changed";
                }
            }
            "Runtime.executionContextsCleared" => {
                if self.state == "armed" {
                    self.context_stable = false;
                }
                self.context = None;
            }
            "Runtime.executionContextDestroyed"
                if v["executionContextId"].as_i64() == self.context =>
            {
                if self.state == "armed" {
                    self.context_stable = false;
                }
                self.context = None
            }
            "Runtime.executionContextCreated" => {
                let c = &v["context"];
                if c["auxData"]["frameId"] == self.frame
                    && c["auxData"]["isDefault"] == true
                    && c["origin"] == self.origin
                {
                    let next = c["id"].as_i64();
                    if self.state == "armed" && self.context != next {
                        self.context_stable = false;
                    }
                    self.context = next
                }
            }
            _ if self.state != "armed" => {}
            "Runtime.consoleAPICalled" | "Runtime.exceptionThrown" if self.sources.console() => {
                self.log(v, method == "Runtime.exceptionThrown")
            }
            "Network.requestWillBeSent"
            | "Network.responseReceived"
            | "Network.responseReceivedExtraInfo"
            | "Network.requestServedFromCache"
            | "Network.loadingFinished"
            | "Network.loadingFailed"
                if self.sources.network() =>
            {
                if let Some(id) = v["requestId"]
                    .as_str()
                    .filter(|id| !id.is_empty() && id.len() <= 128)
                {
                    self.network(id, method, v)
                } else {
                    self.gaps += 1
                }
            }
            _ => {}
        }
    }

    fn same(&self, raw: &Value) -> bool {
        raw.as_str()
            .and_then(|s| local(s).ok())
            .is_some_and(|u| u.origin().ascii_serialization() == self.origin)
    }
    fn admit(&mut self, console: bool, row: &Value) -> bool {
        // Include a bounded reserve for the two extra fixed terminal policy
        // enums, in addition to the original request/index/terminal charge.
        let n = charge(row, if console { 160 } else { 384 + 160 });
        let byte_full = n > self.byte_limit.saturating_sub(self.charged);
        if byte_full
            || if console {
                self.logs.len()
            } else {
                self.requests.len()
            } >= ROWS
        {
            self.dropped += 1;
            self.byte_drops += u64::from(byte_full);
            if console {
                self.console_drops += 1
            } else {
                self.network_drops += 1
            }
            false
        } else {
            self.charged += n;
            true
        }
    }

    fn log(&mut self, v: &Value, exception: bool) {
        let info = if exception { &v["exceptionDetails"] } else { v };
        if self.context.is_none() || info["executionContextId"].as_i64() != self.context {
            if self.context.is_none() || info["executionContextId"].as_i64().is_none() {
                self.gaps += 1
            }
            self.excluded += 1;
            return;
        }
        let Some(kind) = level(&v["type"], exception) else {
            self.gaps += 1;
            return;
        };
        if !exception
            && self.epoch == 1
            && let Some(l) = self.ledger.as_mut()
        {
            self.charged += l.observe(v, self.byte_limit.saturating_sub(self.charged));
        }
        let timestamp = v["timestamp"].as_f64();
        if timestamp.is_none() {
            self.gaps += 1;
        }
        // Group ONLY single bounded string arguments within this run/epoch and
        // level. Unsupported payloads are unknown, not one accidental group.
        // Opaque ordinal IDs are not reusable fingerprints of message content.
        let key = v["args"]
            .as_array()
            .filter(|args| !exception && args.len() == 1)
            .and_then(|args| (args[0]["type"] == "string").then_some(&args[0]["value"]))
            .and_then(Value::as_str)
            .filter(|s| s.len() <= 4096)
            .map(|text| {
                (
                    self.epoch,
                    self.group_salt[0].hash_one((kind, text)),
                    self.group_salt[1].hash_one((kind, text)),
                )
            });
        let group = key.map(|k| {
            self.groups
                .get(&k)
                .copied()
                .unwrap_or(self.groups.len() + 1)
        });
        let mut row = json!({"seq":self.logs.len()+1,"epoch":self.epoch,"level":kind,
            "atMs":self.start.elapsed().as_millis(),"timestamp":timestamp,"repeatGroup":group,
            "source":location(&info["stackTrace"]["callFrames"][0],&self.origin)});
        if exception {
            let frames = info["stackTrace"]["callFrames"].as_array();
            let stack = frames
                .into_iter()
                .flatten()
                .take(4)
                .map(|f| location(f, &self.origin))
                .collect::<Vec<_>>();
            let bounded = frames.is_none_or(|f| f.len() > 4)
                || stack.iter().any(Value::is_null)
                || !info["stackTrace"]["parentId"].is_null()
                || !info["stackTrace"]["parent"].is_null();
            row["stack"] = json!(stack);
            row["stackIncomplete"] = json!(bounded);
        }
        if let Some(cfg) = &self.console_projection {
            if !exception && self.epoch == 1 && cfg.accepts(kind, &v["args"]) {
                self.console_projection_seen += 1;
                if self.console_projection_seen > cfg.max() {
                    row["consoleValueState"] = json!("event-limit");
                    self.gaps += 1;
                } else {
                    let projected = cfg.apply(&v["args"]);
                    let complete = projected["complete"] == true;
                    row["consoleValueState"] = json!(if complete { "captured" } else { "partial" });
                    if !complete {
                        self.gaps += 1
                    }
                    row["consoleProjection"] = projected;
                }
            } else {
                row["consoleValueState"] = json!("not_selected");
            }
        }
        if self.admit(true, &row) {
            if let Some((k, n)) = key.zip(group) {
                self.groups.entry(k).or_insert(n);
            }
            if !exception && let Some(d) = self.error_context.as_mut() {
                d.console(&row, v);
            }
            if exception && let Some(stack) = self.source_stack.as_mut() {
                stack.observe(self.logs.len() + 1, info, self.epoch);
            }
            self.logs.push(row);
        }
    }

    pub(crate) fn network(&mut self, id: &str, method: &str, v: &Value) {
        let state_key = if self.value_projection.is_some() {
            "responseValueState"
        } else if self.response_match.is_some() {
            "responseCheckState"
        } else {
            "codeState"
        };
        if let Some(p) = self.early.get_mut(id) {
            if method != "Network.requestWillBeSent" {
                if method == "Network.responseReceived"
                    && let Some(d) = self.error_context.as_ref()
                    && let Some(projection) = p.diagnostic.as_mut()
                {
                    projection.response(&d.grant, &v["response"]["headers"]);
                }
                p.event(method, v);
                return;
            }
            self.early.remove(id);
            self.charged = self.charged.saturating_sub(crate::preflight::CHARGE);
            self.gaps += 1;
        }
        if method == "Network.responseReceivedExtraInfo" {
            if let Some(w) = self.wire.get_mut(id) {
                w.count = w.count.saturating_add(1);
                w.value = status(&v["statusCode"]);
                let row = &mut self.requests[w.index];
                row["wireStatus"] = json!(if w.count == 1 && w.expected {
                    w.value
                } else {
                    None
                });
                if w.count > 1 || w.value.is_none() {
                    self.gaps += 1;
                }
            }
            return;
        }
        if method == "Network.requestServedFromCache" {
            if let Some((idx, _)) = self.pending.get(id) {
                self.requests[*idx]["cacheSource"] = json!("browser_cache");
            }
            return;
        }
        let Some(time) = v["timestamp"].as_f64() else {
            self.gaps += 1;
            return;
        };
        if method == "Network.requestWillBeSent" {
            let ambiguous = self.wire.remove(id);
            if let Some(w) = &ambiguous {
                if let Some(d) = self.error_context.as_mut()
                    && let Some(seq) = self.requests[w.index]["seq"].as_u64()
                {
                    d.invalidate_selected(seq);
                }
                self.requests[w.index]["wireStatus"] = Value::Null;
            }
            let mut hop = 0;
            if let Some((index, start)) = self.pending.remove(id) {
                let row = &mut self.requests[index];
                hop = row["hop"].as_u64().unwrap_or(0) + 1;
                if let Some(d) = self.error_context.as_mut()
                    && let Some(seq) = row["seq"].as_u64()
                {
                    d.invalidate_selected(seq);
                }
                row["status"] = json!(status(&v["redirectResponse"]["status"]));
                if row["status"].is_null() {
                    self.gaps += 1
                }
                row["durationMs"] = json!((time - start) * 1000.);
                row["outcome"] = json!(if v["redirectResponse"].is_object() {
                    "redirect"
                } else {
                    "unknown"
                });
                if row[state_key] == "requested" {
                    row[state_key] = json!("redirect")
                }
            }
            let r = &v["request"];
            let Some(raw) = r["url"].as_str() else {
                self.gaps += 1;
                return;
            };
            let Ok(url) = local(raw) else {
                self.excluded += 1;
                return;
            };
            let origin = url.origin().ascii_serialization();
            if origin != self.origin && self.extra.as_ref() != Some(&origin) {
                self.excluded += 1;
                return;
            }
            let parent = if v["initiator"]["type"] == "preflight" && r["method"] == "OPTIONS" {
                let Some(parent) = v["initiator"]["requestId"]
                    .as_str()
                    .filter(|s| !s.is_empty() && s.len() <= 128 && *s != id)
                else {
                    self.gaps += 1;
                    return;
                };
                if !self.pending.get(parent).is_some_and(|(idx, _)| {
                    self.requests[*idx]["origin"] == origin
                        && self.requests[*idx]["epoch"] == self.epoch
                        && self.requests[*idx]["preflightFor"].is_null()
                }) {
                    if self.early.len() >= 32
                        || self.byte_limit.saturating_sub(self.charged) < crate::preflight::CHARGE
                    {
                        self.gaps += 1;
                        self.dropped += 1;
                        self.network_drops += 1;
                        return;
                    }
                    let Some(p) = path(&url).filter(|_| {
                        url.query().is_none()
                            && url.fragment().is_none()
                            && url.username().is_empty()
                            && url.password().is_none()
                    }) else {
                        self.gaps += 1;
                        return;
                    };
                    let mut staged = crate::preflight::Early::start(
                        parent,
                        self.epoch,
                        &origin,
                        p,
                        time,
                        self.start.elapsed().as_millis() as u64,
                    );
                    if let Some(d) = self.error_context.as_mut() {
                        if self
                            .early
                            .values()
                            .filter(|e| e.diagnostic.is_some())
                            .count()
                            < 3
                        {
                            staged.diagnostic = d.provisional(&url, self.epoch, &r["headers"]);
                        } else if d.grant.selected_url(&url) {
                            d.mark_incomplete();
                        }
                    }
                    self.early.insert(id.into(), staged);
                    self.charged += crate::preflight::CHARGE;
                    return;
                }
                Some(parent)
            } else if self.worker_network {
                if v["loaderId"] != ""
                    || v["frameId"].as_str().is_some_and(|s| !s.is_empty())
                    || !self.same(&v["documentURL"])
                {
                    self.excluded += 1;
                    return;
                }
                None
            } else {
                if v["frameId"].as_str().is_none() || v["documentURL"].as_str().is_none() {
                    self.gaps += 1;
                    return;
                }
                if v["frameId"] != self.frame || !self.same(&v["documentURL"]) {
                    self.excluded += 1;
                    return;
                }
                None
            };
            let verb = r["method"].as_str().filter(|s| {
                matches!(
                    *s,
                    "GET"
                        | "POST"
                        | "PUT"
                        | "DELETE"
                        | "HEAD"
                        | "OPTIONS"
                        | "PATCH"
                        | "CONNECT"
                        | "TRACE"
                )
            });
            let selected = self
                .code_path
                .as_deref()
                .is_some_and(|p| Some(p) == path(&url))
                && parent.is_none()
                && origin == self.origin
                && url.query().is_none()
                && hop == 0
                && v["redirectResponse"].is_null();
            if verb.is_none() {
                self.gaps += 1;
            }
            let mut row = json!({"seq":self.requests.len()+1,"id":id,"hop":hop,"epoch":self.epoch,
                "origin":origin,"preflightFor":parent,
                "atMs":self.start.elapsed().as_millis(),"path":path(&url),"method":verb,
                "initiator":location(&v["initiator"]["stack"]["callFrames"][0],&self.origin),
                "status":null,"wireStatus":null,"cacheSource":null,"durationMs":null,"bytes":null,"outcome":"pending","corsError":null,"blockedReason":null,"code":null,
                "codeState":if selected&&self.response_match.is_none()&&self.value_projection.is_none(){"requested"}else{"not_captured"}});
            if self.value_projection.is_some() {
                row["responseProjection"] = Value::Null;
                row["responseValueState"] = json!(if selected {
                    "requested"
                } else {
                    "not_captured"
                });
            }
            if self.response_match.is_some() {
                row["responseMatches"] = Value::Null;
                row["responseCheckState"] = json!(if selected {
                    "requested"
                } else {
                    "not_captured"
                });
            }
            if self.admit(false, &row) {
                if ambiguous.is_none() && v["redirectResponse"].is_null() && hop == 0 {
                    self.wire.insert(
                        id.to_owned(),
                        Wire {
                            index: self.requests.len(),
                            ..Wire::default()
                        },
                    );
                }
                self.pending
                    .insert(id.to_owned(), (self.requests.len(), time));
                if let Some(d) = self.error_context.as_mut()
                    && ambiguous.is_none()
                    && v["redirectResponse"].is_null()
                {
                    if let Some(parent) = parent {
                        if let Some(seq) = self
                            .pending
                            .get(parent)
                            .and_then(|(i, _)| self.requests[*i]["seq"].as_u64())
                        {
                            d.preflight(&row, seq, &url, &r["headers"]);
                        }
                    } else {
                        d.request(&row, &url, &r["headers"]);
                    }
                }
                self.requests.push(row);
                if parent.is_none() && !self.early.is_empty() {
                    let ids = self
                        .early
                        .iter()
                        .filter(|(_, e)| e.parent == id)
                        .map(|(k, _)| k.clone())
                        .collect::<Vec<_>>();
                    for k in ids {
                        let Some(e) = self.early.remove(&k) else {
                            continue;
                        };
                        self.charged = self.charged.saturating_sub(crate::preflight::CHARGE);
                        if e.damaged
                            || e.epoch != self.epoch
                            || e.origin != origin
                            || e.path != url.path()
                            || url.query().is_some()
                            || url.fragment().is_some()
                            || hop != 0
                        {
                            self.gaps += 1;
                            continue;
                        }
                        let inserted = self.requests.len();
                        // Early preflights are replayed from reduced metadata only.
                        // The separately reduced, explicitly granted facts are
                        // delivered after actual parent identity/terminal proof.
                        if let Some(d) = self.error_context.as_mut() {
                            d.replaying_preflight = true;
                        }
                        self.network(&k, "Network.requestWillBeSent", &e.first);
                        if let Some(row) = self.requests.get_mut(inserted) {
                            row["atMs"] = json!(e.at);
                            row["preflightOrder"] = json!("witnessed-before-parent");
                        }
                        for (m, x) in e.follow {
                            self.network(&k, m, &x)
                        }
                        if let Some(d) = self.error_context.as_mut() {
                            d.replaying_preflight = false;
                            if let Some(projection) = e.diagnostic
                                && let Some(parent_seq) = self
                                    .pending
                                    .get(id)
                                    .and_then(|(i, _)| self.requests[*i]["seq"].as_u64())
                            {
                                if let Some(row) = self.requests.get(inserted) {
                                    d.replay_preflight(row, parent_seq, projection)
                                } else if d.selected(parent_seq) {
                                    d.mark_incomplete();
                                }
                            }
                        }
                    }
                }
            }
            return;
        }
        let Some(&(index, start)) = self.pending.get(id) else {
            return;
        };
        let row = &mut self.requests[index];
        if method == "Network.responseReceived" {
            if let Some(d) = self.error_context.as_mut() {
                d.preflight_response(row, &v["response"]["headers"]);
            }
            row["status"] = json!(status(&v["response"]["status"]));
            if let Some(w) = self.wire.get_mut(id) {
                w.expected = v["hasExtraInfo"] == true;
                row["wireStatus"] = json!(if w.count == 1 && w.expected {
                    w.value
                } else {
                    None
                });
            }
            if v["response"]["fromServiceWorker"] == true {
                row["cacheSource"] = json!("service_worker")
            } else if v["response"]["fromDiskCache"] == true {
                row["cacheSource"] = json!("disk_cache")
            } else if v["response"]["fromPrefetchCache"] == true {
                row["cacheSource"] = json!("prefetch_cache")
            }
            if row[state_key] == "requested" && v["response"]["mimeType"] != "application/json" {
                row[state_key] = json!("unsupported_type");
                self.gaps += 1;
            }
            return;
        }
        self.pending.remove(id);
        row["durationMs"] = json!((time - start) * 1000.);
        if method == "Network.loadingFinished" {
            if row["status"].is_null() {
                self.gaps += 1
            }
            let bytes = v["encodedDataLength"].as_f64().filter(|n| *n >= 0.0);
            if bytes.is_none() {
                self.gaps += 1;
            }
            row["bytes"] = json!(bytes);
            if row[state_key] == "requested" {
                if self.code_row.is_some() {
                    self.gaps += 1;
                    row[state_key] = json!("limit");
                } else {
                    self.code_row = Some(index);
                }
            }
            row["outcome"] = json!("finished")
        } else {
            if row[state_key] == "requested" {
                row[state_key] = json!("failed");
                self.gaps += 1;
            }
            row["failureKind"] = json!(
                v["reducedFailureKind"]
                    .as_str()
                    .filter(|s| matches!(
                        *s,
                        "cancelled"
                            | "browser-policy"
                            | "offline"
                            | "connection-refused"
                            | "name-resolution"
                            | "network-changed"
                            | "timeout"
                            | "connection-interrupted"
                            | "unknown"
                    ))
                    .unwrap_or_else(|| failure_kind(v))
            );
            row["corsError"] = json!(cors_error(v));
            row["blockedReason"] = json!(blocked_reason(v));
            row["outcome"] = json!(if v["canceled"] == true {
                "cancelled"
            } else {
                "failed"
            })
        }
        if let Some(d) = self.error_context.as_mut() {
            d.terminal(row, v);
        }
    }
    pub fn extract_code(&mut self, index: usize, reply: Option<Value>) {
        let body = reply.filter(|v| v["base64Encoded"] == false).and_then(|v| {
            v["body"]
                .as_str()
                .filter(|s| s.len() <= 65536)
                .and_then(|s| serde_json::from_str::<Value>(s).ok())
        });
        let row = &mut self.requests[index];
        if let Some(shape) = &self.value_projection {
            if let Some(value) = &body {
                let out = shape.apply(value);
                let complete = out["complete"] == true;
                row["responseProjection"] = out;
                row["responseValueState"] = json!(if complete { "captured" } else { "partial" });
                if !complete {
                    self.gaps += 1
                }
            } else {
                row["responseValueState"] = json!("unavailable");
                self.gaps += 1
            }
            return;
        }
        let (present, state_key) = if let Some(sel) = &self.response_match {
            let observed = body.as_ref().and_then(|v| sel.matches(v));
            row["responseMatches"] = json!(observed);
            (observed.is_some(), "responseCheckState")
        } else {
            let code = body
                .as_ref()
                .and_then(|v| v["code"].as_i64())
                .and_then(|n| i32::try_from(n).ok());
            row["code"] = json!(code);
            (code.is_some(), "codeState")
        };
        row[state_key] = json!(if present {
            "captured"
        } else {
            self.gaps += 1;
            "unavailable"
        });
    }
}

#[test]
fn redaction() {
    assert!(local("https://localhost@evil.invalid/").is_err());
    assert_eq!(
        path(&local("http://localhost/a?token=a#x").unwrap()),
        Some("/a")
    );
    assert_eq!(path(&local("http://localhost/token/abc").unwrap()), None);
}

#[cfg(test)]
mod evidence_tests {
    use super::*;
    fn run() -> Run {
        let mut r = Run::new(
            1,
            "t".into(),
            "s".into(),
            "http://localhost".into(),
            "f".into(),
            Duration::from_secs(5),
        );
        r.context = Some(7);
        r.state = "armed";
        r
    }
    fn send(r: &mut Run, method: &str, params: Value) {
        r.event(
            serde_json::from_value(json!({"method":method,"params":params,"sessionId":"s"}))
                .unwrap(),
        );
    }
    #[test]
    fn required_fields_fail_closed_not_as_zero_or_out_of_scope() {
        let mut r = run();
        send(
            &mut r,
            "Network.requestWillBeSent",
            json!({"timestamp":1.0}),
        );
        send(
            &mut r,
            "Network.requestWillBeSent",
            json!({"requestId":"a","timestamp":1.0,"request":{"url":"http://localhost/a","method":"GET"}}),
        );
        send(
            &mut r,
            "Runtime.consoleAPICalled",
            json!({"type":"error","timestamp":1.0}),
        );
        assert!(r.partial());
        send(
            &mut r,
            "Network.loadingFinished",
            json!({"requestId":"","timestamp":1.5}),
        );
        assert_eq!(r.summary()["coverage"]["gaps"], 4);
        assert!(r.logs.is_empty() && r.requests.is_empty());
    }
    #[test]
    fn reordered_preflight_only_joins_scoped_matching_parent() {
        let start = |r: &mut Run, id: &str| {
            send(
                r,
                "Network.requestWillBeSent",
                json!({"requestId":id,"timestamp":1.0,"initiator":{"type":"preflight","requestId":"p"},"request":{"method":"OPTIONS","url":"http://localhost/a","headers":{"Cookie":"SYNTHETIC_SENTINEL"}}}),
            )
        };
        for (frame, path, epoch, joins) in [
            ("f", "/a", false, true),
            ("other", "/a", false, false),
            ("f", "/b", false, false),
            ("f", "/a?other", false, false),
            ("f", "/a", true, false),
        ] {
            let mut r = run();
            start(&mut r, "early");
            assert!(r.requests.is_empty());
            send(
                &mut r,
                "Network.responseReceived",
                json!({"requestId":"early","timestamp":1.1,"response":{"status":204,"headers":{"Secret":"SYNTHETIC_SENTINEL"}}}),
            );
            send(
                &mut r,
                "Network.loadingFinished",
                json!({"requestId":"early","timestamp":1.2,"encodedDataLength":14}),
            );
            if epoch {
                r.epoch += 1
            }
            send(
                &mut r,
                "Network.requestWillBeSent",
                json!({"requestId":"p","timestamp":2.0,"frameId":frame,"documentURL":"http://localhost/","request":{"method":"POST","url":format!("http://localhost{path}")}}),
            );
            let early = r.requests.iter().find(|v| v["id"] == "early");
            assert_eq!(early.is_some(), joins);
            if let Some(x) = early {
                assert_eq!(x["status"], 204);
                assert_eq!(x["preflightFor"], "p");
                assert_eq!(x["outcome"], "finished");
            }
            assert!(
                !serde_json::to_string(&r.requests)
                    .unwrap()
                    .contains("SYNTHETIC_SENTINEL")
            );
        }
        let mut r = run();
        for i in 0..40 {
            start(&mut r, &i.to_string())
        }
        assert_eq!(r.early.len(), 32);
        assert!(r.dropped >= 8);
        assert!(r.requests.is_empty());
    }
    #[test]
    fn explicitly_scoped_diagnostic_early_preflight_is_reduced_before_join() {
        for (frame, joins) in [("f", true), ("other", false)] {
            let mut r = run();
            r.declare_error_context(crate::error_context::Grant::parse(r#"{"schema":"traceglint.error-context.v1","targetId":"t","pageOrigin":"http://localhost","apiOrigin":"http://localhost","path":"/a","method":"POST","requestHeaders":[{"name":"x-report-client","publicValues":["dashboard"]}]}"#).unwrap());
            send(
                &mut r,
                "Network.requestWillBeSent",
                json!({"requestId":"early","timestamp":1.0,"initiator":{"type":"preflight","requestId":"p"},"request":{"method":"OPTIONS","url":"http://localhost/a","headers":{"Access-Control-Request-Headers":"x-report-client,authorization","Cookie":"FAKE_SECRET"}}}),
            );
            send(
                &mut r,
                "Network.responseReceived",
                json!({"requestId":"early","timestamp":1.1,"response":{"status":204,"headers":{"Access-Control-Allow-Headers":"x-report-client,authorization","Cookie":"FAKE_SECRET"}}}),
            );
            send(
                &mut r,
                "Network.loadingFinished",
                json!({"requestId":"early","timestamp":1.2,"encodedDataLength":14}),
            );
            let early = &r.early["early"];
            assert!(
                !serde_json::to_string(&early.first)
                    .unwrap()
                    .contains("FAKE_SECRET")
            );
            assert!(
                !serde_json::to_string(&early.follow)
                    .unwrap()
                    .contains("authorization")
            );
            assert!(r.error_context.as_ref().unwrap().rows.is_empty());
            send(
                &mut r,
                "Network.requestWillBeSent",
                json!({"requestId":"p","timestamp":2.0,"frameId":frame,"documentURL":"http://localhost/","request":{"method":"POST","url":"http://localhost/a","headers":{"X-Report-Client":"dashboard","Authorization":"FAKE_SECRET"}}}),
            );
            send(
                &mut r,
                "Network.loadingFailed",
                json!({"requestId":"p","timestamp":2.1,"corsErrorStatus":{"corsError":"HeaderDisallowedByPreflightResponse","failedParameter":"x-report-legacy"},"errorText":"FAKE_SECRET"}),
            );
            let d = r.error_context.as_ref().unwrap();
            if joins {
                assert_eq!(d.rows.len(), 4);
                assert!(d.complete());
                assert!(d.rows.iter().any(|v| v["phase"] == "preflight-response"
                    && v["present"] == true
                    && v["parentSeq"] == 1
                    && v["eventSeq"] == 2));
                assert!(
                    d.rows
                        .iter()
                        .any(|v| v["phase"] == "cors-failed-header"
                            && v["name"] == "x-report-legacy")
                );
            } else {
                assert!(d.rows.is_empty());
                assert!(!d.complete());
            }
            let retained = serde_json::to_string(&d.rows).unwrap();
            assert!(!retained.contains("FAKE_SECRET"));
            assert!(!retained.contains("authorization"));
        }
    }
    #[test]
    fn fixed_policy_fields_survive_scoped_early_join_without_raw_parameters() {
        let mut r = run();
        send(
            &mut r,
            "Network.requestWillBeSent",
            json!({"requestId":"early","timestamp":1.0,"initiator":{"type":"preflight","requestId":"parent"},"request":{"method":"OPTIONS","url":"http://localhost/a","headers":{"Cookie":"SYNTHETIC_SENTINEL"}}}),
        );
        send(
            &mut r,
            "Network.loadingFailed",
            json!({"requestId":"early","timestamp":1.2,"blockedReason":"csp","corsErrorStatus":{"corsError":"PreflightMissingAllowOriginHeader","failedParameter":"SYNTHETIC_SENTINEL"},"errorText":"SYNTHETIC_SENTINEL"}),
        );
        let staged = serde_json::to_string(&r.early["early"].follow).unwrap();
        assert!(!staged.contains("SYNTHETIC_SENTINEL"));
        assert!(!staged.contains("failedParameter"));
        send(
            &mut r,
            "Network.requestWillBeSent",
            json!({"requestId":"parent","timestamp":2.0,"frameId":"f","documentURL":"http://localhost/","request":{"method":"POST","url":"http://localhost/a"}}),
        );
        let early = r.requests.iter().find(|row| row["id"] == "early").unwrap();
        assert_eq!(early["blockedReason"], "csp");
        assert_eq!(early["corsError"], "PreflightMissingAllowOriginHeader");
        assert_eq!(early["failureKind"], "browser-policy");
        let parent = r.requests.iter().find(|row| row["id"] == "parent").unwrap();
        assert!(parent["blockedReason"].is_null() && parent["corsError"].is_null());
        assert!(
            !serde_json::to_string(&r.requests)
                .unwrap()
                .contains("SYNTHETIC_SENTINEL")
        );
    }
    #[test]
    fn policy_projection_only_accepts_exact_structured_enum_values() {
        let valid = json!({"corsErrorStatus":{"corsError":"MissingAllowOriginHeader","failedParameter":"FAKE_SECRET"},"errorText":"net::ERR_FAILED"});
        assert_eq!(cors_error(&valid), Some("MissingAllowOriginHeader"));
        assert_eq!(blocked_reason(&valid), None);
        assert_eq!(failure_kind(&valid), "unknown");
        for v in [
            json!({"corsErrorStatus":{"corsError":"FAKE_SECRET"},"blockedReason":"FAKE_SECRET"}),
            json!({"corsErrorStatus":{"corsError":12},"blockedReason":12}),
            json!({"errorText":"MissingAllowOriginHeader"}),
            json!({"corsErrorStatus":{"corsError":"missingalloworiginheader"},"blockedReason":"CSP"}),
            json!({}),
        ] {
            assert_eq!(cors_error(&v), None);
            assert_eq!(blocked_reason(&v), None);
        }
        let mut r = run();
        send(
            &mut r,
            "Network.requestWillBeSent",
            json!({"requestId":"x","timestamp":1.0,"frameId":"f","documentURL":"http://localhost/","request":{"method":"GET","url":"http://localhost/a?FAKE_SECRET"}}),
        );
        // An unrelated event with a real-looking reason does not belong to x.
        send(
            &mut r,
            "Network.loadingFailed",
            json!({"requestId":"unseen","timestamp":1.1,"blockedReason":"csp"}),
        );
        send(
            &mut r,
            "Network.loadingFailed",
            json!({"requestId":"x","timestamp":1.2,"blockedReason":"FAKE_SECRET","corsErrorStatus":{"corsError":"FAKE_SECRET","failedParameter":"FAKE_SECRET"},"errorText":"FAKE_SECRET"}),
        );
        assert_eq!(r.requests.len(), 1);
        assert!(r.requests[0]["blockedReason"].is_null() && r.requests[0]["corsError"].is_null());
        assert_eq!(r.requests[0]["failureKind"], "browser-policy");
        assert!(!r.requests[0].to_string().contains("FAKE_SECRET"));
    }
    #[test]
    fn same_id_extra_does_not_cross_redirect_and_no_headers_exposed() {
        let mut r = run();
        let mut req = json!({"requestId":"x","frameId":"f","documentURL":"http://localhost/",
            "timestamp":1.0,"request":{"url":"http://localhost/old","method":"GET"}});
        send(&mut r, "Network.requestWillBeSent", req.clone());
        send(
            &mut r,
            "Network.responseReceivedExtraInfo",
            json!({"requestId":"x","statusCode":302,"headers":{"Cookie":"FAKE_SECRET"}}),
        );
        req["redirectResponse"] = json!({"status":302});
        req["request"]["url"] = json!("http://localhost/new");
        send(&mut r, "Network.requestWillBeSent", req);
        send(
            &mut r,
            "Network.responseReceived",
            json!({"requestId":"x","timestamp":2.0,"hasExtraInfo":true,"response":{"status":200}}),
        );
        send(
            &mut r,
            "Network.responseReceivedExtraInfo",
            json!({"requestId":"x","statusCode":200}),
        );
        assert!(
            r.requests
                .iter()
                .all(|row| row["wireStatus"].is_null() && !row.to_string().contains("FAKE_SECRET"))
        );
    }
}
