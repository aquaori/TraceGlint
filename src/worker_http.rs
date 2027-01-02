//! Explicit one new direct main-frame worker. Browser discovery is metadata
//! only; never auto-attach, pause, or enable a second worker. The selected
//! bootstrap identity requires the page requestId to equal this targetId.
use crate::{
    INPUT, Result,
    capture::{self, Run, Sources},
    cdp::Packet,
};
use serde_json::{Value, json};
use std::{
    collections::BTreeSet,
    time::{Duration, Instant},
};
pub(crate) const RESERVE: usize = 512 * 1024;
const MAX_CANDIDATES: usize = 16;
const ROW_BUDGET: usize = RESERVE - 16384;
pub(crate) const FIELDS: &[&str] = &[
    "seq",
    "atMs",
    "hop",
    "method",
    "path",
    "status",
    "wireStatus",
    "outcome",
    "failureKind",
    "corsError",
    "blockedReason",
    "durationMs",
    "bytes",
];
fn request_metadata(r: &Value) -> Value {
    Value::Object(
        FIELDS
            .iter()
            .map(|k| ((*k).to_owned(), r[*k].clone()))
            .collect(),
    )
}

fn id(v: &Value) -> Option<&str> {
    v.as_str().filter(|s| !s.is_empty() && s.len() <= 128)
}
pub(crate) fn valid_path(path: &str) -> bool {
    path.len() > 1
        && path.len() <= 160
        && path.starts_with('/')
        && !path.starts_with("//")
        && !path.ends_with('/')
        && !path.contains("..")
        && path
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"/._-".contains(&b))
}
pub(crate) struct Observation {
    path: String,
    url: String,
    origin: String,
    owner: String,
    frame: String,
    context: String,
    started: Instant,
    ttl: Duration,
    run: u64,
    pub ready: bool,
    pub discovery: bool,
    pub invalid: Option<&'static str>,
    created: BTreeSet<String>,
    preexisting: BTreeSet<String>,
    boot_ids: BTreeSet<String>,
    selected: Option<String>,
    attach_requested: bool,
    attach_event_sid: Option<String>,
    pub sid: Option<String>,
    closing: bool,
    closing_at: Option<u64>,
    pub detached: bool,
    closed: bool,
    enabled_at: Option<u64>,
    ever_attached: bool,
    other_owner_notifications: u64,
    other_direct_notifications: u64,
    pre_enable: u64,
    unassociated: u64,
    pub(crate) boot_response: Option<Value>,
    pub(crate) boot_terminal: Option<(&'static str, Value)>,
    pub(crate) bootstrap_report: Value,
    child: Option<Box<Run>>,
    sealed: bool,
    normal: bool,
    cleanup: bool,
}
impl Observation {
    pub fn new(
        path: &str,
        origin: &str,
        identity: (&str, &str, &str),
        run: u64,
        started: Instant,
        ttl: Duration,
    ) -> Result<Self> {
        let (owner, frame, context) = identity;
        if !valid_path(path) || context.is_empty() || context.len() > 128 {
            return Err(INPUT);
        }
        let url = capture::local(&format!("{origin}{path}"))?;
        if capture::path(&url) != Some(path) {
            return Err(crate::DENIED);
        }
        Ok(Self {
            path: path.into(),
            url: format!("{origin}{path}"),
            origin: origin.into(),
            owner: owner.into(),
            frame: frame.into(),
            context: context.into(),
            run,
            started,
            ttl,
            ready: false,
            discovery: false,
            invalid: None,
            created: BTreeSet::new(),
            preexisting: BTreeSet::new(),
            boot_ids: BTreeSet::new(),
            selected: None,
            attach_requested: false,
            attach_event_sid: None,
            sid: None,
            closing: false,
            closing_at: None,
            detached: false,
            closed: false,
            enabled_at: None,
            ever_attached: false,
            other_owner_notifications: 0,
            other_direct_notifications: 0,
            pre_enable: 0,
            unassociated: 0,
            boot_response: None,
            boot_terminal: None,
            bootstrap_report: Value::Null,
            child: None,
            sealed: false,
            normal: false,
            cleanup: false,
        })
    }
    pub fn invalidate(&mut self, why: &'static str) {
        if self.invalid.is_none() {
            self.invalid = Some(why);
        }
    }
    pub fn authorized_target(&self, t: &Value) -> bool {
        t["type"] == "worker"
            && t["parentId"] == self.owner
            && t["parentFrameId"] == self.frame
            && t["browserContextId"] == self.context
    }
    pub fn exact_target(&self, t: &Value) -> bool {
        self.authorized_target(t)
            && t["url"] == self.url
            && id(&t["targetId"]) == self.selected.as_deref()
    }
    pub fn selected_id(&self) -> Option<&str> {
        self.selected.as_deref()
    }
    fn remember(set: &mut BTreeSet<String>, key: &str) -> bool {
        set.contains(key) || set.len() < MAX_CANDIDATES && set.insert(key.into())
    }
    fn discover_event(&mut self, method: &str, v: &Value) {
        if method == "Target.attachedToTarget"
            && self.attach_requested
            && id(&v["targetInfo"]["targetId"]) == self.selected.as_deref()
        {
            if !self.exact_target(&v["targetInfo"])
                || v["waitingForDebugger"] != false
                || self.attach_event_sid.is_some()
                || id(&v["sessionId"]).is_none()
            {
                self.invalidate("worker-attachment-identity-unconfirmed");
                return;
            }
            let Some(sid) = id(&v["sessionId"]) else {
                self.invalidate("worker-session-mismatch");
                return;
            };
            if self.sid.as_deref().is_some_and(|s| s != sid) {
                self.invalidate("worker-session-mismatch");
                return;
            }
            self.attach_event_sid = Some(sid.into());
            return;
        }
        if method == "Target.targetDestroyed" {
            if let Some(key) = id(&v["targetId"]) {
                self.created.remove(key);
                self.preexisting.remove(key);
                if self.selected.as_deref() == Some(key) {
                    self.closed = true;
                }
            }
            return;
        }
        if method == "Target.detachedFromTarget"
            && id(&v["sessionId"]) == self.sid.as_deref()
            && self.sid.is_some()
        {
            self.detached = true;
            if !self.closing {
                self.closed = true;
            }
            return;
        }
        if !matches!(method, "Target.targetCreated" | "Target.targetInfoChanged") {
            return;
        }
        let t = &v["targetInfo"];
        let Some(key) = id(&t["targetId"]) else {
            return;
        };
        if !self.authorized_target(t) {
            if self.selected.as_deref() == Some(key)
                || self.created.contains(key)
                || self.preexisting.contains(key)
            {
                self.invalidate("worker-identity-changed");
            }
            if t["type"] == "worker" && t["url"] == self.url {
                self.other_owner_notifications = self.other_owner_notifications.saturating_add(1);
            }
            return;
        }
        let candidate = t["url"] == self.url;
        let empty = t["url"] == "";
        if self.selected.as_deref() == Some(key) && !candidate {
            self.invalidate("worker-url-changed");
            return;
        }
        if !candidate && !empty {
            self.created.remove(key);
            self.preexisting.remove(key);
            self.other_direct_notifications = self.other_direct_notifications.saturating_add(1);
            return;
        }
        if method == "Target.targetCreated" {
            let ok = if self.ready {
                Self::remember(&mut self.created, key)
            } else {
                Self::remember(&mut self.preexisting, key)
            };
            if !ok {
                self.invalidate("worker-discovery-limit");
                return;
            }
        }
        if !candidate {
            return;
        }
        if !self.ready || self.preexisting.contains(key) {
            self.invalidate("selected-worker-before-arm");
            return;
        }
        if self.selected.as_deref() == Some(key) {
            return;
        }
        if !self.created.contains(key) {
            self.invalidate("worker-creation-unobserved");
            return;
        }
        if self.selected.is_some() {
            self.invalidate("another-selected-worker");
            return;
        }
        self.selected = Some(key.to_owned());
    }
    fn page_event(&mut self, method: &str, v: &Value) {
        if matches!(method, "Inspector.detached" | "Inspector.targetCrashed")
            || method == "Page.frameNavigated" && v["frame"]["parentId"].is_null()
        {
            self.invalidate("page-document-changed");
            return;
        }
        if method != "Network.requestWillBeSent" || !self.ready {
            return;
        }
        let Some(key) = id(&v["requestId"]) else {
            return;
        };
        if self.boot_ids.contains(key) {
            self.invalidate("worker-startup-request-reused");
            return;
        }
        let same_doc = v["documentURL"]
            .as_str()
            .and_then(|s| capture::local(s).ok())
            .is_some_and(|u| u.origin().ascii_serialization() == self.origin);
        if v["request"]["url"] == self.url
            && v["request"]["method"] == "GET"
            && v["type"] == "Script"
            && v["loaderId"] == ""
            && v["frameId"] == self.frame
            && same_doc
            && v["redirectResponse"].is_null()
            && !Self::remember(&mut self.boot_ids, key)
        {
            self.invalidate("worker-startup-limit");
        }
    }
    pub fn observe(&mut self, p: &Packet, page_sid: &str) {
        let method = p.method.as_deref().unwrap_or("");
        let v = &p.params;
        if p.session_id.is_none() {
            self.discover_event(method, v);
            return;
        }
        if p.session_id.as_deref() == Some(page_sid) {
            self.page_event(method, v);
            return;
        }
        if self.invalid.is_some()
            || self.closed
            || self.closing
            || self.sid.is_none()
            || p.session_id.as_deref() != self.sid.as_deref()
        {
            return;
        }
        if !matches!(
            method,
            "Network.requestWillBeSent"
                | "Network.responseReceived"
                | "Network.responseReceivedExtraInfo"
                | "Network.requestServedFromCache"
                | "Network.loadingFinished"
                | "Network.loadingFailed"
        ) {
            return;
        }
        let Some(key) = id(&v["requestId"]) else {
            self.unassociated = self.unassociated.saturating_add(1);
            return;
        };
        if Some(key) == self.selected.as_deref() {
            match method {
                "Network.requestWillBeSent"
                    if !v["redirectResponse"].is_null() || v["request"]["url"] != self.url =>
                {
                    self.invalidate("worker-startup-redirect")
                }
                "Network.responseReceived" => {
                    if self.boot_response.is_some()
                        || v["response"]["url"] != self.url
                        || self.boot_terminal.is_some()
                    {
                        self.invalidate("worker-startup-response-ambiguous");
                        return;
                    }
                    self.boot_response = Some(
                        json!({"timestamp":v["timestamp"].as_f64(),"hasExtraInfo":v["hasExtraInfo"].as_bool(),"response":{"status":v["response"]["status"].as_u64(),"fromServiceWorker":v["response"]["fromServiceWorker"].as_bool(),"fromDiskCache":v["response"]["fromDiskCache"].as_bool(),"fromPrefetchCache":v["response"]["fromPrefetchCache"].as_bool()}}),
                    );
                }
                "Network.loadingFinished" | "Network.loadingFailed" => {
                    if self.boot_terminal.is_some() || v["timestamp"].as_f64().is_none() {
                        self.invalidate("worker-startup-terminal-ambiguous");
                        return;
                    }
                    self.boot_terminal = Some(if method == "Network.loadingFinished" {
                        (
                            "Network.loadingFinished",
                            json!({"timestamp":v["timestamp"].as_f64(),"encodedDataLength":v["encodedDataLength"].as_f64()}),
                        )
                    } else {
                        (
                            "Network.loadingFailed",
                            json!({"timestamp":v["timestamp"].as_f64(),"canceled":v["canceled"].as_bool(),"reducedFailureKind":capture::failure_kind(v),"corsErrorStatus":{"corsError":capture::cors_error(v)},"blockedReason":capture::blocked_reason(v)}),
                        )
                    });
                }
                _ => {}
            }
            return;
        }
        if self.enabled_at.is_none() {
            self.pre_enable = self.pre_enable.saturating_add(1);
            return;
        }
        if let Some(child) = self.child.as_mut() {
            if matches!(method, "Network.loadingFinished" | "Network.loadingFailed")
                && !child.has_pending_id(key)
            {
                self.unassociated = self.unassociated.saturating_add(1);
            }
            child.network(key, method, v);
        }
    }
    pub fn take_candidate(&mut self) -> Option<String> {
        if !self.ready
            || self.invalid.is_some()
            || self.closed
            || self.attach_requested
            || self.closing
        {
            return None;
        }
        let key = self.selected.as_ref()?;
        if !self.boot_ids.contains(key) {
            return None;
        }
        self.attach_requested = true;
        Some(key.clone())
    }
    pub fn attached(&mut self, sid: String) {
        if self.attach_event_sid.as_deref().is_some_and(|s| s != sid) {
            self.invalidate("worker-session-mismatch");
        }
        self.sid = Some(sid.clone());
        self.ever_attached = true;
        if let Some(target) = self.selected.clone() {
            let mut child = Run::new(
                self.run,
                target,
                sid,
                self.origin.clone(),
                String::new(),
                self.ttl,
            );
            child.start = self.started;
            child.sources = Sources::Network;
            child.byte_limit = ROW_BUDGET;
            child.state = "armed";
            child.worker_network = true;
            self.child = Some(Box::new(child));
        }
    }
    pub fn attachment_confirmed(&self) -> bool {
        self.sid.is_some()
            && self.sid == self.attach_event_sid
            && !self.closed
            && self.invalid.is_none()
    }
    // A lost attach reply might still have created our session. Recover
    // only the exact attachment event's sid for cleanup, never for capture.
    pub fn cleanup_session(&mut self) -> (Option<String>, bool) {
        let mismatch = self
            .sid
            .as_deref()
            .zip(self.attach_event_sid.as_deref())
            .is_some_and(|(a, b)| a != b);
        if self.sid.is_none() {
            self.sid = self.attach_event_sid.clone();
        }
        let uncertain = mismatch || self.attach_requested && self.sid.is_none();
        (self.sid.clone(), uncertain)
    }
    pub fn can_enable(&self) -> bool {
        self.sid.is_some() && !self.closed && self.invalid.is_none()
    }
    pub fn enabled(&mut self) {
        if self.invalid.is_none() && !self.closed {
            self.enabled_at = Some(self.started.elapsed().as_millis() as u64);
        }
    }
    pub fn scope_path(&self) -> &str {
        &self.path
    }
    pub fn finish(&mut self, normal: bool, cleanup: bool) {
        self.sealed = true;
        self.normal = normal;
        self.cleanup = cleanup;
        if let Some(child) = self.child.as_mut() {
            child.end = Some(self.started.elapsed());
            child.state = if normal && !self.closed && self.invalid.is_none() {
                "done"
            } else {
                "worker-scope-incomplete"
            };
            child.cleanup = cleanup;
        }
    }
    pub fn scope_complete(&self) -> bool {
        self.sealed
            && self.normal
            && self.cleanup
            && self.invalid.is_none()
            && !self.closed
            && self.enabled_at.is_some()
            && self.pre_enable == 0
            && self.unassociated == 0
            && self.child.as_ref().is_some_and(|r| !r.partial())
    }
    pub fn incomplete(&self) -> bool {
        self.invalid.is_some() || self.closed || self.sealed && !self.scope_complete()
    }
    pub fn can_link_boot(&self) -> bool {
        self.sealed
            && self.normal
            && self.cleanup
            && self.invalid.is_none()
            && !self.closed
            && self.ever_attached
            && self
                .selected
                .as_ref()
                .is_some_and(|id| self.boot_ids.contains(id))
            && self.boot_terminal.is_some()
    }
    pub fn brief(&self) -> Value {
        let child = self
            .child
            .as_ref()
            .filter(|_| self.invalid.is_none() && self.enabled_at.is_some())
            .map(|r| r.summary()["coverage"].clone());
        let state = if self.invalid.is_some() {
            "refused"
        } else if self.closed {
            "closed"
        } else if self.sealed && self.enabled_at.is_none() {
            "not-captured"
        } else if self.sealed {
            "sealed"
        } else if self.enabled_at.is_some() {
            "observing"
        } else if self.attach_requested {
            "attaching"
        } else {
            "awaiting-new-worker"
        };
        json!({"scriptPath":self.path,"state":state,"reason":self.invalid,"attachedOne":self.ever_attached,"networkEnabledAtMs":self.enabled_at,"sourceComplete":if self.sealed{Some(self.scope_complete())}else{None},"cleanup":if self.sealed{Some(self.cleanup)}else{None},"otherOwnerCandidateNotifications":self.other_owner_notifications,"otherDirectNotifications":self.other_direct_notifications,"preEnableEvents":self.pre_enable,"unassociatedTerminals":self.unassociated,"earlierHistory":"unknown","requests":child.as_ref().map(|c|c["requests"].clone()),"pending":child.as_ref().map(|c|c["pending"].clone()),"gaps":child.as_ref().map(|c|c["gaps"].clone()),"dropped":child.as_ref().map(|c|c["dropped"].clone()),"bootstrap":self.bootstrap_report})
    }
    pub fn begin_close(&mut self) {
        if !self.closing {
            self.closing_at = Some(self.started.elapsed().as_millis() as u64);
            self.closing = true;
        }
    }
    pub fn query_interval(&self) -> Option<(u64, u64)> {
        if !self.sealed || self.invalid.is_some() {
            return None;
        }
        // enabled_at is floor milliseconds; the next integer is certainly
        // after the acknowledgement. End is floor milliseconds too.
        Some((self.enabled_at?.saturating_add(1), self.closing_at?))
    }
    pub fn query_rows(&self) -> Result<Vec<Value>> {
        if !self.sealed {
            return Err(crate::MISSING);
        }
        let child = self
            .child
            .as_ref()
            .filter(|_| self.invalid.is_none() && self.enabled_at.is_some())
            .ok_or(crate::MISSING)?;
        Ok(child.requests.iter().map(request_metadata).collect())
    }
    pub fn report(&self, run: u64, offset: usize, global_partial: bool) -> Result<Value> {
        if !self.sealed {
            if offset != 0 {
                return Err(INPUT);
            }
            return Ok(
                json!({"schema":"traceglint.worker-http.v1","run":run,"status":if self.incomplete(){"partial"}else{"ok"},"worker":self.brief(),"rows":[],"totalRows":null,"offset":0,"cursor":null,"scope":"active worker lifecycle receipt only; seal before reading request rows"}),
            );
        }
        let rows = self
            .child
            .as_ref()
            .filter(|_| self.invalid.is_none() && self.enabled_at.is_some())
            .map(|r| r.requests.as_slice())
            .unwrap_or(&[]);
        if offset > rows.len() {
            return Err(INPUT);
        }
        let items: Vec<Value> = rows
            .iter()
            .skip(offset)
            .take(12)
            .map(request_metadata)
            .collect();
        Ok(
            json!({"schema":"traceglint.worker-http.v1","run":run,"status":if global_partial||!self.scope_complete(){"partial"}else{"ok"},"worker":self.brief(),"rows":items,"offset":offset,"totalRows":(self.invalid.is_none() && self.enabled_at.is_some()).then_some(rows.len()),"cursor":(offset+items.len()<rows.len()).then_some(offset+items.len()),"scope":"one newly created explicitly selected directly owned main-frame worker, same-origin metadata after observed enable; no raw data or unrelated targets"}),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn w() -> Observation {
        Observation::new(
            "/worker.js",
            "http://127.0.0.1:3000",
            ("page", "frame", "ctx"),
            1,
            Instant::now(),
            Duration::from_secs(20),
        )
        .unwrap()
    }
    fn target(key: &str, path: &str, parent: &str, frame: &str, ctx: &str) -> Value {
        json!({"targetInfo":{"targetId":key,"type":"worker","url":path,"parentId":parent,"parentFrameId":frame,"browserContextId":ctx}})
    }
    fn event(w: &mut Observation, method: &str, params: Value, sid: Option<&str>) {
        let p = serde_json::from_value(json!({"method":method,"params":params,"sessionId":sid}))
            .unwrap();
        w.observe(&p, "page-session");
    }
    fn boot(w: &mut Observation, id: &str) {
        event(
            w,
            "Network.requestWillBeSent",
            json!({"requestId":id,"type":"Script","loaderId":"","frameId":"frame","documentURL":"http://127.0.0.1:3000/","request":{"method":"GET","url":"http://127.0.0.1:3000/worker.js"}}),
            Some("page-session"),
        );
    }
    #[test]
    fn direct_creation_exact_path_and_exact_request_id_are_all_required() {
        let mut w = w();
        w.ready = true;
        event(
            &mut w,
            "Target.targetCreated",
            target("iframe", "", "page", "other", "ctx"),
            None,
        );
        event(
            &mut w,
            "Target.targetInfoChanged",
            target(
                "iframe",
                "http://127.0.0.1:3000/worker.js",
                "page",
                "other",
                "ctx",
            ),
            None,
        );
        event(
            &mut w,
            "Target.targetCreated",
            target("direct", "", "page", "frame", "ctx"),
            None,
        );
        event(
            &mut w,
            "Target.targetInfoChanged",
            target(
                "direct",
                "http://127.0.0.1:3000/worker.js",
                "page",
                "frame",
                "ctx",
            ),
            None,
        );
        boot(&mut w, "unrelated");
        assert!(w.take_candidate().is_none());
        boot(&mut w, "direct");
        assert_eq!(w.take_candidate().as_deref(), Some("direct"));
        assert!(w.take_candidate().is_none());
        let mut info = target(
            "direct",
            "http://127.0.0.1:3000/worker.js",
            "page",
            "frame",
            "ctx",
        );
        info["sessionId"] = json!("one");
        info["waitingForDebugger"] = json!(false);
        event(&mut w, "Target.attachedToTarget", info, None);
        w.attached("one".into());
        assert!(w.attachment_confirmed());
        event(
            &mut w,
            "Target.targetCreated",
            target("second", "", "page", "frame", "ctx"),
            None,
        );
        event(
            &mut w,
            "Target.targetInfoChanged",
            target(
                "second",
                "http://127.0.0.1:3000/worker.js",
                "page",
                "frame",
                "ctx",
            ),
            None,
        );
        assert_eq!(w.invalid, Some("another-selected-worker"));
        assert!(w.take_candidate().is_none());
    }
    #[test]
    fn earlier_or_unconfirmed_identity_never_attaches_and_lost_reply_not_clean() {
        let mut a = w();
        event(
            &mut a,
            "Target.targetCreated",
            target(
                "old",
                "http://127.0.0.1:3000/worker.js",
                "page",
                "frame",
                "ctx",
            ),
            None,
        );
        a.ready = true;
        boot(&mut a, "old");
        assert_eq!(a.invalid, Some("selected-worker-before-arm"));
        assert!(a.take_candidate().is_none());
        let mut b = w();
        b.ready = true;
        event(
            &mut b,
            "Target.targetInfoChanged",
            target(
                "unknown",
                "http://127.0.0.1:3000/worker.js",
                "page",
                "frame",
                "ctx",
            ),
            None,
        );
        boot(&mut b, "unknown");
        assert_eq!(b.invalid, Some("worker-creation-unobserved"));
        assert!(b.take_candidate().is_none());
        let mut c = w();
        c.attach_requested = true;
        assert_eq!(c.cleanup_session(), (None, true));
        c.attach_event_sid = Some("exact-sid".into());
        assert_eq!(c.cleanup_session(), (Some("exact-sid".into()), false));
        c.sid = Some("other-sid".into());
        assert_eq!(c.cleanup_session(), (Some("other-sid".into()), true));
    }
}
