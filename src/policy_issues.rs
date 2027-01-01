//! Explicit short-lived CSP notification review in the sole frame of a new
//! guardian-owned browser. No issue URLs, directive values, source locations,
//! IDs, details or arbitrary strings are retained or returned.
use crate::{Error, Result, capture::local, cdp::Packet};
use serde_json::{Value, json};
use std::collections::BTreeMap;

pub(crate) const SCOPE: Error = Error(
    "PERMISSION_DENIED",
    "CSP issues and JS coverage require their corresponding explicit fresh launcher and a single unchanged main document with no other targets/frames throughout observation. No observation result is returned after scope loss.",
);
pub(crate) const CLEANUP: Error = Error(
    "CLEANUP_INCOMPLETE",
    "The isolated observation could not confirm cleanup. Detach and close this disposable launcher; no issue result was released.",
);
const MAX_NOTIFICATIONS: u32 = 128;
const MAX_GROUPS: usize = 16;
const VIOLATIONS: &[&str] = &[
    "kInlineViolation",
    "kEvalViolation",
    "kURLViolation",
    "kSRIViolation",
    "kTrustedTypesSinkViolation",
    "kTrustedTypesPolicyViolation",
    "kWasmEvalViolation",
];
const DIRECTIVES: &[&str] = &[
    "default-src",
    "script-src",
    "script-src-elem",
    "script-src-attr",
    "style-src",
    "style-src-elem",
    "style-src-attr",
    "img-src",
    "connect-src",
    "font-src",
    "media-src",
    "object-src",
    "frame-src",
    "child-src",
    "worker-src",
    "manifest-src",
    "base-uri",
    "form-action",
    "frame-ancestors",
    "require-trusted-types-for",
    "trusted-types",
    "sandbox",
];
fn exact(allowed: &'static [&'static str], raw: &Value) -> Option<&'static str> {
    let raw = raw.as_str()?;
    allowed.iter().copied().find(|v| *v == raw)
}
fn document_origin(raw: &Value, expected: &str) -> bool {
    raw.as_str()
        .and_then(|s| local(s).ok())
        .is_some_and(|u| u.origin().ascii_serialization() == expected)
}
fn frame_root(tree: &Value) -> Option<&Value> {
    let root = tree.get("frameTree")?;
    if root
        .get("childFrames")
        .is_some_and(|v| !v.as_array().is_some_and(|a| a.is_empty()))
    {
        return None;
    }
    root.get("frame")
}
#[derive(Clone, Copy, PartialEq, Eq)]
enum BrowserInfrastructure {
    HangoutsService,
    OmniboxUi,
}
fn infrastructure(t: &Value) -> Option<BrowserInfrastructure> {
    // These two identities are public Chromium built-in component resources,
    // independently witnessed even with a fresh disabled-extensions profile.
    // This is not an allowlist of arbitrary chrome:// or extension targets.
    // Never attach to them; retain only this fixed class and initial target ID.
    if !t["openerId"].is_null() {
        return None;
    }
    match (t["type"].as_str(), t["url"].as_str()) {
        (
            Some("service_worker"),
            Some("chrome-extension://nkeimhogjdpnpccoofpliimaahmaaome/thunk.js"),
        ) => Some(BrowserInfrastructure::HangoutsService),
        (Some("browser_ui"), Some("chrome://omnibox-popup.top-chrome/")) => {
            Some(BrowserInfrastructure::OmniboxUi)
        }
        _ => None,
    }
}
fn inventory(targets: &Value, expected: &str) -> Option<BTreeMap<String, BrowserInfrastructure>> {
    let mut system = BTreeMap::new();
    let mut exact = false;
    for row in targets["targetInfos"].as_array()? {
        let id = row["targetId"]
            .as_str()
            .filter(|v| !v.is_empty() && v.len() <= 128)?;
        if id == expected && row["type"] == "page" && row["openerId"].is_null() && !exact {
            exact = true;
            continue;
        }
        if id == expected {
            return None;
        }
        let kind = infrastructure(row)?;
        // At most one of each initial fixed system target, no new app targets.
        if system.values().any(|v| *v == kind) || system.insert(id.to_owned(), kind).is_some() {
            return None;
        }
    }
    exact.then_some(system)
}

pub(crate) struct PolicyAudit {
    pub sid: String,
    pub coverage: Option<crate::coverage::Spec>,
    pub coverage_result: Option<Result<Value>>,
    target: String,
    origin: String,
    initial_system: BTreeMap<String, BrowserInfrastructure>,
    frame: String,
    loader: Option<String>,
    seen_loader: Option<String>,
    ready: bool,
    closing_session: bool,
    end_delivery: bool,
    groups: BTreeMap<(&'static str, bool, Option<&'static str>), u32>,
    notifications: u32,
    dropped: u32,
    uninterpretable: u32,
    pub invalid: bool,
    invalid_reason: Option<&'static str>,
    pub finished: bool,
    pub cleanup: bool,
    pub sealed: Option<Value>,
}
impl PolicyAudit {
    pub(crate) fn begin(
        sid: String,
        target: String,
        origin: String,
        tree: &Value,
        targets: &Value,
    ) -> Result<Self> {
        let frame = frame_root(tree).ok_or(Error(
            "PERMISSION_DENIED",
            "Isolated observation scope refused: initial frame inventory not a sole main frame.",
        ))?;
        if frame["url"] != "about:blank" {
            return Err(Error(
                "PERMISSION_DENIED",
                "Isolated observation scope refused: initial document not blank.",
            ));
        }
        let initial_system=inventory(targets,&target).ok_or(Error("PERMISSION_DENIED","Isolated observation scope refused: initial target inventory has an unrecognized extra target."))?;
        let frame = frame["id"]
            .as_str()
            .filter(|s| !s.is_empty())
            .ok_or(SCOPE)?
            .to_owned();
        Ok(Self {
            sid,
            coverage: None,
            coverage_result: None,
            target,
            origin,
            initial_system,
            frame,
            loader: None,
            seen_loader: None,
            ready: false,
            closing_session: false,
            end_delivery: false,
            groups: BTreeMap::new(),
            notifications: 0,
            dropped: 0,
            uninterpretable: 0,
            invalid: false,
            invalid_reason: None,
            finished: false,
            cleanup: false,
            sealed: None,
        })
    }
    pub(crate) fn invalidate(&mut self, reason: &'static str) {
        self.invalid = true;
        if self.invalid_reason.is_none() {
            self.invalid_reason = Some(reason);
        }
    }
    pub(crate) fn scope_error(&self) -> Error {
        Error(
            "PERMISSION_DENIED",
            self.invalid_reason.unwrap_or(
                "Isolated observation scope refused: the exact fresh sole main frame could not be proven.",
            ),
        )
    }
    pub(crate) fn document(&mut self, frame: &str, loader: &str) {
        if self.frame != frame
            || loader.is_empty()
            || self.seen_loader.as_deref().is_some_and(|v| v != loader)
        {
            self.invalidate(
                "Isolated observation scope refused: initial navigation identity did not match.",
            );
        }
        self.loader = Some(loader.to_owned());
    }
    pub(crate) fn verify(&mut self, tree: &Value, targets: &Value) {
        if inventory(targets, &self.target).as_ref() != Some(&self.initial_system) {
            self.invalidate(
                "Isolated observation scope refused: target inventory is not a sole exact page.",
            );
            return;
        }
        if !frame_root(tree).is_some_and(|f| {
            f["id"] == self.frame
                && f["loaderId"].as_str() == self.loader.as_deref()
                && self.loader.is_some()
                && document_origin(&f["url"], &self.origin)
        }) {
            self.invalidate("Isolated observation scope refused: final main frame, loader, origin or child inventory changed.");
        }
    }
    pub(crate) fn ready(&mut self) {
        self.ready = true;
    }
    pub(crate) fn expect_detach(&mut self) {
        self.closing_session = true;
    }
    pub(crate) fn end_delivery(&mut self) {
        self.end_delivery = true;
    }
    pub(crate) fn event(&mut self, p: &Packet) {
        if self.finished || self.invalid || self.end_delivery {
            return;
        }
        let m = p.method.as_deref();
        let a = &p.params;
        if p.session_id.is_none() {
            match m {
                Some("Target.targetCreated" | "Target.targetInfoChanged") => {
                    let t = &a["targetInfo"];
                    let allowed_url = t["url"] == "about:blank" && self.loader.is_none()
                        || document_origin(&t["url"], &self.origin);
                    if t["targetId"] != self.target || t["type"] != "page" {
                        let stable_system = t["targetId"]
                            .as_str()
                            .and_then(|id| self.initial_system.get(id))
                            .is_some_and(|known| infrastructure(t) == Some(*known));
                        if !stable_system {
                            self.invalidate("Isolated observation scope refused: another target or target type was observed.");
                        }
                    } else if !t["openerId"].is_null() || !allowed_url {
                        self.invalidate("Isolated observation scope refused: observed target location escaped the initial blank or exact local origin.");
                    }
                }
                Some("Target.targetDestroyed" | "Target.targetCrashed") => {
                    self.invalidate("Isolated observation scope refused: target lifetime changed.");
                }
                Some("Target.detachedFromTarget")
                    if a["sessionId"] == self.sid && !self.closing_session =>
                {
                    self.invalidate(
                        "Isolated observation scope refused: observer target session detached.",
                    );
                }
                _ => {}
            }
            return;
        }
        if p.session_id.as_deref() != Some(self.sid.as_str()) {
            return;
        }
        match m {
            // Even a same-origin frame or worker which was later removed
            // permanently fences the summary, rather than examining today's DOM.
            Some("Page.frameAttached" | "Page.frameDetached" | "Inspector.targetCrashed") => {
                self.invalidate(
                    "Isolated observation scope refused: frame attachment, detachment or crash observed.",
                );
            }
            Some("Page.frameStartedLoading") if self.ready => {
                self.invalidate("Isolated observation scope refused: another frame load started after initial readiness.");
            }
            Some("Page.frameNavigated") => {
                let f = &a["frame"];
                if !f["parentId"].is_null()
                    || f["id"] != self.frame
                    || !document_origin(&f["url"], &self.origin)
                {
                    self.invalidate("Isolated observation scope refused: navigation outside exact sole main frame or origin.");
                    return;
                }
                let Some(loader) = f["loaderId"].as_str().filter(|s| !s.is_empty()) else {
                    self.invalidate(
                        "Isolated observation scope refused: navigation loader identity was absent.",
                    );
                    return;
                };
                if self.loader.as_deref().is_some_and(|v| v != loader)
                    || self.seen_loader.as_deref().is_some_and(|v| v != loader)
                {
                    self.invalidate(
                        "Isolated observation scope refused: second document loader observed.",
                    );
                    return;
                }
                self.seen_loader = Some(loader.to_owned());
            }
            Some("Audits.issueAdded") if self.coverage.is_none() => self.issue(&a["issue"]),
            Some("Profiler.preciseCoverageDeltaUpdate"|"Profiler.consoleProfileStarted"|"Profiler.consoleProfileFinished") if self.coverage.is_some()=> self.invalidate("Isolated observation scope refused: unexpected profiler activity during exclusive coverage."),
            _ => {}
        }
    }
    fn issue(&mut self, issue: &Value) {
        // Only this explicit policy subset; other classes and their details
        // are not retained, counted as successes, or exposed.
        if issue["code"] != "ContentSecurityPolicyIssue" {
            return;
        }
        if self.notifications >= MAX_NOTIFICATIONS {
            self.dropped = self.dropped.saturating_add(1);
            return;
        }
        self.notifications += 1;
        let detail = &issue["details"]["contentSecurityPolicyIssueDetails"];
        let (Some(kind), Some(report_only)) = (
            exact(VIOLATIONS, &detail["contentSecurityPolicyViolationType"]),
            detail["isReportOnly"].as_bool(),
        ) else {
            self.uninterpretable += 1;
            return;
        };
        // The protocol directive is a string and may contain source values.
        // Only a *complete* exact fixed keyword is eligible, never split or
        // export arbitrary directive text, even in the owned profile.
        let directive = exact(DIRECTIVES, &detail["violatedDirective"]);
        let key = (kind, report_only, directive);
        if !self.groups.contains_key(&key) && self.groups.len() >= MAX_GROUPS {
            self.dropped = self.dropped.saturating_add(1);
            return;
        }
        *self.groups.entry(key).or_default() += 1;
    }
    pub(crate) fn summary(&self) -> Result<Value> {
        if !self.finished || !self.cleanup {
            return Err(CLEANUP);
        };
        if self.invalid || !self.ready || self.loader.is_none() {
            return Err(self.scope_error());
        };
        if self.coverage.is_some() {
            let mut v = self
                .coverage_result
                .as_ref()
                .ok_or(crate::MISSING)?
                .clone()?;
            v["cleanup"] = json!(true);
            return Ok(v);
        }
        let rows:Vec<_>=self.groups.iter().map(|((v,report,directive),n)|json!({"code":"ContentSecurityPolicyIssue","violationType":v,"reportOnly":report,"directive":directive,"notifications":n})).collect();
        let retained = self.groups.values().sum::<u32>();
        Ok(
            json!({"schema":"traceglint.policy-issues.v1","status":if self.dropped>0||self.uninterpretable>0{"partial"}else{"ok"},"scope":"explicit fresh owned test browser, sole application main frame, unchanged document; only fixed preexisting Chrome infrastructure excluded","observedPolicyNotifications":retained,"droppedNotifications":self.dropped,"uninterpretableNotifications":self.uninterpretable,"rows":rows,"maxNotifications":MAX_NOTIFICATIONS,"maxGroups":MAX_GROUPS,"cleanup":true,"historicalReplayPossible":true,"uniqueIssues":null,"timing":"CDP delivery only; initial replay may occur, no action/time causality","otherIssueTypesOmitted":true,"meaning":"Observed CSP issue notifications, not unique issues, request rows or proof of browser/application state. Empty means no supported retained notifications. Exact directive keywords only; null is not a directive value."}),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn begin() -> PolicyAudit {
        PolicyAudit::begin(
            "s".into(),
            "t".into(),
            "http://127.0.0.1:8000".into(),
            &json!({"frameTree":{"frame":{"id":"f","url":"about:blank"}}}),
            &json!({"targetInfos":[{"targetId":"t","type":"page","url":"about:blank"}]}),
        )
        .unwrap()
    }
    fn data(a: &mut PolicyAudit, method: &str, params: Value, sid: Option<&str>) {
        a.event(
            &serde_json::from_value(json!({"method":method,"params":params,"sessionId":sid}))
                .unwrap(),
        );
    }
    #[test]
    fn only_initial_exact_chromium_infrastructure_is_excluded() {
        let system = json!({"targetId":"system","type":"service_worker","url":"chrome-extension://nkeimhogjdpnpccoofpliimaahmaaome/thunk.js"});
        let main = json!({"targetId":"t","type":"page","url":"about:blank"});
        let t = json!({"targetInfos":[main.clone(),system.clone()]});
        let tree = json!({"frameTree":{"frame":{"id":"f","url":"about:blank"}}});
        let mut a = PolicyAudit::begin(
            "s".into(),
            "t".into(),
            "http://127.0.0.1:8000".into(),
            &tree,
            &t,
        )
        .unwrap();
        data(
            &mut a,
            "Target.targetCreated",
            json!({"targetInfo":system.clone()}),
            None,
        );
        assert!(!a.invalid);
        let mut new = system.clone();
        new["targetId"] = json!("another");
        data(
            &mut a,
            "Target.targetCreated",
            json!({"targetInfo":new}),
            None,
        );
        assert!(a.invalid);
        for extra in [
            json!({"targetId":"x","type":"service_worker","url":"chrome-extension://unexpected/thunk.js"}),
            json!({"targetId":"x","type":"browser_ui","url":"chrome://other/"}),
            json!({"targetId":"w","type":"worker","url":"http://127.0.0.1:8000/w.js"}),
            json!({"targetId":"x","type":"browser_ui","url":"chrome://omnibox-popup.top-chrome/","openerId":"t"}),
            json!({"targetId":"x","type":"page","url":"chrome://omnibox-popup.top-chrome/"}),
        ] {
            assert!(
                PolicyAudit::begin(
                    "s".into(),
                    "t".into(),
                    "http://127.0.0.1:8000".into(),
                    &tree,
                    &json!({"targetInfos":[main.clone(),extra]})
                )
                .is_err()
            );
        }
    }
    #[test]
    fn bounded_notifications_do_not_claim_unique_issues_or_drop_silently() {
        let mut a = begin();
        a.document("f", "main");
        a.ready();
        let v = json!({"code":"ContentSecurityPolicyIssue","details":{"contentSecurityPolicyIssueDetails":{"contentSecurityPolicyViolationType":"kURLViolation","isReportOnly":true,"violatedDirective":"connect-src"}}});
        for _ in 0..129 {
            a.issue(&v);
        }
        a.finished = true;
        a.cleanup = true;
        let out = a.summary().unwrap();
        assert_eq!(out["observedPolicyNotifications"], 128);
        assert_eq!(out["droppedNotifications"], 1);
        assert_eq!(out["status"], "partial");
        assert!(out["uniqueIssues"].is_null());
    }
    #[test]
    fn policy_issue_fences_lifetime_and_does_not_export_values() {
        let mut a = begin();
        a.document("f", "main");
        data(
            &mut a,
            "Page.frameNavigated",
            json!({"frame":{"id":"f","loaderId":"main","url":"http://127.0.0.1:8000/"}}),
            Some("s"),
        );
        a.ready();
        let issue = json!({"issue":{"code":"ContentSecurityPolicyIssue","issueId":"FAKE_SECRET","details":{"contentSecurityPolicyIssueDetails":{"contentSecurityPolicyViolationType":"kURLViolation","isReportOnly":false,"violatedDirective":"connect-src https://FAKE_SECRET","blockedURL":"FAKE_SECRET","sourceCodeLocation":{"url":"FAKE_SECRET"}}}}});
        data(&mut a, "Audits.issueAdded", issue.clone(), Some("other"));
        data(&mut a, "Audits.issueAdded", issue, Some("s"));
        a.finished = true;
        a.cleanup = true;
        let summary = a.summary().unwrap();
        assert_eq!(summary["observedPolicyNotifications"], 1);
        assert!(summary["rows"][0]["directive"].is_null());
        assert!(!summary.to_string().contains("FAKE_SECRET"));
        let mut b = begin();
        b.document("f", "main");
        data(
            &mut b,
            "Page.frameAttached",
            json!({"frameId":"child","parentFrameId":"f"}),
            Some("s"),
        );
        data(
            &mut b,
            "Page.frameDetached",
            json!({"frameId":"child"}),
            Some("s"),
        );
        b.finished = true;
        b.cleanup = true;
        assert!(b.summary().is_err());
        let mut c = begin();
        c.document("f", "main");
        data(
            &mut c,
            "Page.frameNavigated",
            json!({"frame":{"id":"f","loaderId":"new","url":"http://127.0.0.1:8000/"}}),
            Some("s"),
        );
        c.finished = true;
        c.cleanup = true;
        assert!(c.summary().is_err());
        let mut d = begin();
        d.document("f", "main");
        data(
            &mut d,
            "Target.targetCreated",
            json!({"targetInfo":{"targetId":"worker","type":"worker","url":"http://127.0.0.1:8000/w.js"}}),
            None,
        );
        d.finished = true;
        d.cleanup = true;
        assert!(d.summary().is_err());
    }
}
