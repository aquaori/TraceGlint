//! A foreground, explicitly local test-page owner. Reuses the checked browser
//! guardian and native Runtime. The browser ID is not placed in the ready
//! receipt; the isolated loopback endpoint and exact target are provided.
use super::guard::Recorder;
use crate::{Error, Result, Runtime, cdp::Browser, policy_issues::PolicyAudit};
use serde_json::{Value, json};
use std::time::{Duration, Instant};
use url::Url;

const URL: Error = Error(
    "LAUNCH_URL",
    "Use traceglint launch http://127.0.0.1:PORT/path [--ttl 2..600]. An explicit isolated local HTTP test URL with a non-default port and no credentials is required.",
);
const TTL: Error = Error(
    "LAUNCH_TTL",
    "Use --ttl 2..600 seconds; the default is 120. Capture/grant duration must fit the remaining foreground lifetime.",
);
const NAV: Error = Error(
    "LAUNCH_NAVIGATION",
    "The exact local test page did not become ready at the requested origin. Check the application server, redirect and page. No session was granted.",
);
const STARTUP: Error = Error(
    "BROWSER_STARTUP",
    "Check the documented system Chromium installation and permission to create a temporary sandboxed test browser.",
);
const SCOPE: Error = Error(
    "LAUNCH_SCOPE",
    "This launcher observes one exact local test target only. Do not rebind, include another origin, request value projections, raw profiling or sandbox controls. Use a separate explicitly authorized workflow.",
);

pub struct OwnedLaunch {
    guard: Recorder,
    pub port: u16,
    pub target: String,
    pub origin: String,
    pub ttl: u64,
    pub policy_issues: bool,
    pub js_coverage: bool,
}

fn local_url(raw: &str) -> Result<Url> {
    if raw.len() > 2048 || !raw.starts_with("http://127.0.0.1:") {
        return Err(URL);
    }
    let url = Url::parse(raw).map_err(|_| URL)?;
    if url.scheme() != "http"
        || url.host_str() != Some("127.0.0.1")
        || url.port().is_none_or(|p| p == 0)
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err(URL);
    }
    Ok(url)
}

fn origin(raw: &str) -> Option<String> {
    local_url(raw)
        .ok()
        .map(|u| u.origin().ascii_serialization())
}

fn owner_call(
    driver: &mut Browser,
    policy: &mut Option<PolicyAudit>,
    sid: Option<&str>,
    method: &str,
    args: Value,
) -> Result<Value> {
    driver.call(sid, method, args, |p| {
        if let Some(a) = policy.as_mut() {
            a.event(&p)
        }
    })
}
impl OwnedLaunch {
    pub fn open(raw: &str, ttl: u64) -> Result<(Self, Runtime)> {
        Self::open_mode(raw, ttl, false, None)
    }
    pub fn open_policy(raw: &str, ttl: u64) -> Result<(Self, Runtime)> {
        if !(5..=60).contains(&ttl) {
            return Err(Error(
                "LAUNCH_TTL",
                "Policy issues requires an explicit foreground --ttl 5..60 seconds (default 30).",
            ));
        }
        Self::open_mode(raw, ttl, true, None)
    }
    pub fn open_coverage(raw: &str, path: &str, ttl: u64) -> Result<(Self, Runtime)> {
        if !(10..=60).contains(&ttl) {
            return Err(Error(
                "LAUNCH_TTL",
                "JS coverage requires an explicit foreground --ttl 10..60 seconds (default 30).",
            ));
        }
        Self::open_mode(raw, ttl, false, Some(path))
    }
    fn open_mode(
        raw: &str,
        ttl: u64,
        policy_issues: bool,
        coverage_path: Option<&str>,
    ) -> Result<(Self, Runtime)> {
        let url = local_url(raw)?;
        if !(2..=600).contains(&ttl) {
            return Err(TTL);
        }
        let expected = url.origin().ascii_serialization();
        let coverage = coverage_path
            .map(|p| crate::coverage::Spec::new(&expected, p))
            .transpose()?;
        let isolated = policy_issues || coverage.is_some();
        let guard = Recorder::timed_browser(ttl).map_err(|_| STARTUP)?;
        let port = guard.port;
        let id = guard.browser_id.ok_or(STARTUP)?;
        let setup = (|| -> Result<(String, Runtime)> {
            let mut driver = Browser::open_owned(port, id)?;
            let targets = driver.call(None, "Target.getTargets", json!({}), |_| {})?;
            let pages: Vec<_> = targets["targetInfos"]
                .as_array()
                .ok_or(NAV)?
                .iter()
                .filter(|v| v["type"] == "page")
                .collect();
            if pages.len() != 1 || pages[0]["url"] != "about:blank" {
                return Err(NAV);
            }
            let target = pages[0]["targetId"].as_str().ok_or(NAV)?.to_owned();
            let attached = driver.call(
                None,
                "Target.attachToTarget",
                json!({"targetId":target,"flatten":true}),
                |_| {},
            )?;
            let sid = attached["sessionId"].as_str().ok_or(NAV)?.to_owned();
            driver.call(Some(&sid), "Page.enable", json!({}), |_| {})?;
            // Explicit policy-only mode starts from this verified fresh blank
            // page, retains the same connection, and never relies on today's
            // DOM to infer the absence of earlier child/other target lifetimes.
            let mut policy = if isolated {
                let tree = driver.call(Some(&sid), "Page.getFrameTree", json!({}), |_| {})?;
                let initial_targets = driver.call(None, "Target.getTargets", json!({}), |_| {})?;
                let mut audit = PolicyAudit::begin(
                    sid.clone(),
                    target.clone(),
                    expected.clone(),
                    &tree,
                    &initial_targets,
                )?;
                audit.coverage = coverage.clone();
                driver.call(
                    None,
                    "Target.setDiscoverTargets",
                    json!({"discover":true}),
                    |p| audit.event(&p),
                )?;
                if audit.coverage.is_some() {
                    driver.call(Some(&sid), "Profiler.enable", json!({}), |p| {
                        audit.event(&p)
                    })?;
                    driver.call(
                        Some(&sid),
                        "Profiler.startPreciseCoverage",
                        json!({"callCount":false,"detailed":true,"allowTriggeredUpdates":false}),
                        |p| audit.event(&p),
                    )?;
                } else {
                    driver.call(Some(&sid), "Audits.enable", json!({}), |p| audit.event(&p))?;
                }
                Some(audit)
            } else {
                None
            };
            let nav = owner_call(
                &mut driver,
                &mut policy,
                Some(&sid),
                "Page.navigate",
                json!({"url":url.as_str()}),
            )?;
            if nav["errorText"].is_string() || nav["isDownload"] == true {
                return Err(NAV);
            }
            let frame = nav["frameId"].as_str().ok_or(NAV)?;
            let loader = nav["loaderId"].as_str().ok_or(NAV)?;
            if let Some(a) = policy.as_mut() {
                a.document(frame, loader);
            }
            // CDP frame/loader identity, then a fixed readiness predicate (no
            // caller-supplied script). Redirect to another origin never grants
            // that origin. A local app can load its normal external resources;
            // this is an observation scope, not a network sandbox.
            let due = Instant::now() + Duration::from_secs(6);
            let mut ready = false;
            while Instant::now() < due {
                let tree = owner_call(
                    &mut driver,
                    &mut policy,
                    Some(&sid),
                    "Page.getFrameTree",
                    json!({}),
                )?;
                let f = &tree["frameTree"]["frame"];
                let raw = f["url"].as_str().ok_or(NAV)?;
                if f["id"] != frame {
                    return Err(NAV);
                }
                if raw != "about:blank" && origin(raw).as_deref() != Some(&expected) {
                    return Err(NAV);
                }
                if f["loaderId"] == loader && origin(raw).as_deref() == Some(&expected) {
                    let v = owner_call(
                        &mut driver,
                        &mut policy,
                        Some(&sid),
                        "Runtime.evaluate",
                        json!({"expression":"document.readyState","returnByValue":true}),
                    )?;
                    if matches!(
                        v["result"]["value"].as_str(),
                        Some("interactive" | "complete")
                    ) {
                        let check = owner_call(
                            &mut driver,
                            &mut policy,
                            Some(&sid),
                            "Page.getFrameTree",
                            json!({}),
                        )?;
                        let f = &check["frameTree"]["frame"];
                        if f["id"] != frame
                            || f["loaderId"] != loader
                            || f["url"].as_str().and_then(origin).as_deref() != Some(&expected)
                        {
                            return Err(NAV);
                        }
                        if policy.is_some() {
                            let targets = owner_call(
                                &mut driver,
                                &mut policy,
                                None,
                                "Target.getTargets",
                                json!({}),
                            )?;
                            if let Some(a) = policy.as_mut() {
                                a.verify(&check, &targets);
                                if a.invalid {
                                    return Err(a.scope_error());
                                }
                                a.ready();
                            }
                        }
                        ready = true;
                        break;
                    }
                }
                std::thread::sleep(Duration::from_millis(40));
            }
            if !ready {
                return Err(NAV);
            }
            let mut runtime = if let Some(a) = policy {
                // Consume the actual owned browser connection, with the
                // same subscribed page session and uninterrupted event guard.
                Runtime::from_policy_owned(port, driver, a)?
            } else {
                driver.call(
                    None,
                    "Target.detachFromTarget",
                    json!({"sessionId":sid}),
                    |_| {},
                )?;
                drop(driver);
                Runtime::connect_owned(port, id)?
            };
            if isolated {
                runtime.bind_policy_initial(&target, &expected)?;
            } else {
                let binding = runtime.execute(&["bind".into(), target.clone()])?;
                if binding["origin"] != expected {
                    return Err(NAV);
                }
            }
            Ok((target, runtime))
        })();
        match setup {
            Ok((target, runtime)) => Ok((
                Self {
                    guard,
                    port,
                    target,
                    origin: expected,
                    ttl,
                    policy_issues,
                    js_coverage: coverage.is_some(),
                },
                runtime,
            )),
            Err(e) => {
                guard.close_browser()?;
                if isolated && e.0 == "PERMISSION_DENIED" {
                    Err(e)
                } else {
                    Err(NAV)
                }
            }
        }
    }

    // Only existing metadata observation and frozen analysis for the one
    // owner-selected target. Never expose a second browser-control interface.
    pub fn authorize(&self, args: &[String], remaining: Duration) -> Result<()> {
        let a: Vec<_> = args.iter().map(String::as_str).collect();
        let fits = |s: &str| {
            let n = s.parse::<u64>().map_err(|_| TTL)?;
            if n > remaining.as_secs() || n == 0 {
                Err(TTL)
            } else {
                Ok(())
            }
        };
        if self.policy_issues || self.js_coverage {
            return match a.as_slice() {
                ["issues"] if self.policy_issues => fits("5"),
                ["coverage"] if self.js_coverage => fits("5"),
                ["status" | "pages" | "detach"] | ["pages", "0"] => Ok(()),
                _ => Err(crate::policy_issues::SCOPE),
            };
        }
        match a.as_slice() {
            ["status" | "detach" | "watch-list"]
            | ["pages"]
            | ["pages", "0"]
            | [
                "export"
                | "capture-status"
                | "capture-stop"
                | "capture-cancel"
                | "capture-plan-status"
                | "capture-plan-watch"
                | "capture-plan-program"
                | "watch-status"
                | "watch-cancel",
                _,
            ]
            | ["compare" | "storage-diff", _, _]
            | ["inspect", _]
            | ["inspect", _, _]
            | ["inspect", _, _, _]
            | ["query" | "batch" | "plan" | "program", _, _]
            | ["glint-catalog", "metadata"]
            | ["glint-program", _, "metadata", _]
            | ["glint-investigation-plan", _]
            | ["watch-open", _, _, _]
            | ["hit-test" | "accessibility" | "visibility", _]
            | ["hit-test", _, "--suspect", _]
            | ["accessibility", _, "--in-open-shadow", _]
            | ["element-snapshot", _, _]
            | ["element-snapshot", _, _, "--suspect", _]
            | ["storage-snapshot", _, _]
            | ["stop" | "cancel", _] => Ok(()),
            ["start"] => fits("60"),
            ["start", s]
            | ["start", s, "--sources", _]
            | ["start", s, "--stream", _]
            | ["start", s, "--stream", _, "--allow-query-metadata"] => fits(s),
            ["capture-arm", _, target, origin, ttl, _]
            | ["capture-plan-arm", _, target, origin, ttl, _, _]
                if *target == self.target && *origin == self.origin =>
            {
                fits(ttl)
            }
            _ => Err(SCOPE),
        }
    }
    // A driver may create additional pages in the disposable browser. Their
    // presence never widens the observer's allowed target or origin.
    pub fn filter_pages(&self, v: Value) -> Result<Value> {
        let pages: Vec<_> = v["pages"]
            .as_array()
            .ok_or(NAV)?
            .iter()
            .filter(|p| p["targetId"] == self.target && p["origin"] == self.origin)
            .cloned()
            .collect();
        let n = pages.len();
        Ok(json!({"status":if n==0{"partial"}else{"ok"},
            "scope":if n==0{"bound-target-not-observed"}else{"bound-target-only"},
            "matched":n,"returned":n,"offset":0,"truncated":false,"cursor":null,"pages":pages}))
    }
    pub fn close(self) -> Result<()> {
        self.guard.close_browser()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_explicit_loopback_http_no_user_credentials() {
        assert_eq!(
            local_url("http://127.0.0.1:8123/app?case=1#view")
                .unwrap()
                .origin()
                .ascii_serialization(),
            "http://127.0.0.1:8123"
        );
        for raw in [
            "https://127.0.0.1:8123/",
            "http://127.0.0.1/",
            "http://127.0.0.1:80/",
            "http://localhost:8123/",
            "http://127.0.0.1:0/",
            "http://127.0.0.1:8123@example.com/",
            "http://user@127.0.0.1:8123/",
            "file:///tmp/test",
            "http://example.com:8123/",
        ] {
            assert_eq!(local_url(raw).unwrap_err().0, "LAUNCH_URL");
        }
    }
}
