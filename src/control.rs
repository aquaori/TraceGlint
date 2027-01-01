//! Test-only control leases. A borrowed page, even on localhost, never qualifies.
//! All accepted controls apply only to a new empty browser context created by
//! this daemon; losing its CDP connection asks Chrome to dispose that context.
use super::{Runtime, SCHEMA, TARGET};
use crate::{BUSY, DENIED, Error, INPUT, Result, STALE, capture::local};
use serde_json::{Value, json};
use std::time::{Duration, Instant};
use uuid::Uuid;
#[derive(Clone)]
pub(super) struct Lease {
    token: String,
    context: String,
    target: String,
    sid: String,
    origin: String,
    expiry: Instant,
    offline: bool,
    viewport: bool,
    cache_disabled: bool,
    throttled: bool,
    baseline: Value,
}
impl Lease {
    pub(super) fn expired(&self) -> bool {
        Instant::now() >= self.expiry
    }
    pub(super) fn brief(&self) -> Value {
        json!({"target":self.target,"offline":self.offline,"cacheDisabled":self.cache_disabled,"networkThrottled":self.throttled,"viewportOverride":self.viewport,"remainingMs":self.expiry.saturating_duration_since(Instant::now()).as_millis()})
    }
}
const LOSS: Error = Error(
    "CLEANUP_INCOMPLETE",
    "Owned test context disposal could not be confirmed. Close this runtime. Never change the borrowed page.",
);
const NO: Error = Error(
    "CONTROL_BUSY",
    "This is not this runtime's exclusive disposable lease. Borrowed targets are observation-only.",
);
fn token(v: &Value, k: &str) -> Result<String> {
    v[k].as_str()
        .filter(|s| !s.is_empty() && s.len() <= 128)
        .map(str::to_owned)
        .ok_or(SCHEMA)
}
fn view(v: &Value) -> Value {
    let p = &v["cssLayoutViewport"];
    json!({"width":p["clientWidth"],"height":p["clientHeight"]})
}
fn net(offline: bool) -> Value {
    json!({"offline":offline,"latency":0,"downloadThroughput":-1,"uploadThroughput":-1})
}
impl Runtime {
    pub(super) fn open_control(&mut self, raw: &str, ttl: u64) -> Result<Value> {
        if self.active.is_some() || self.owned.is_some() {
            return Err(BUSY);
        }
        if !(2..=180).contains(&ttl) {
            return Err(INPUT);
        }
        let (_, scope) = self.binding.clone().ok_or(TARGET)?;
        let u = local(raw)?;
        if scope != u.origin().ascii_serialization()
            || !u.username().is_empty()
            || u.password().is_some()
            || u.fragment().is_some()
            || u.query().is_some()
            || u.path().len() > 160
            || !u
                .path()
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || b"/._-".contains(&c))
        {
            return Err(DENIED);
        }
        let context = token(
            &self.call(
                None,
                "Target.createBrowserContext",
                json!({"disposeOnDetach":true}),
            )?,
            "browserContextId",
        )?;
        let opened = (|| -> Result<Lease> {
            let target = token(
                &self.call(
                    None,
                    "Target.createTarget",
                    json!({"url":u.as_str(),"browserContextId":context,"background":true}),
                )?,
                "targetId",
            )?;
            let sid = token(
                &self.call(
                    None,
                    "Target.attachToTarget",
                    json!({"targetId":target,"flatten":true}),
                )?,
                "sessionId",
            )?;
            let mut last = None;
            for _ in 0..24 {
                let tree = self.call(Some(&sid), "Page.getFrameTree", json!({}))?;
                let raw = tree["frameTree"]["frame"]["url"].as_str().unwrap_or("");
                if !raw.is_empty() && raw != "about:blank" {
                    last = Some(raw.to_owned());
                    break;
                }
                std::thread::sleep(Duration::from_millis(25));
            }
            if last
                .as_deref()
                .and_then(|s| local(s).ok())
                .is_none_or(|p| p.origin().ascii_serialization() != scope)
            {
                return Err(STALE);
            }
            let identity = self.call(None, "Target.getTargetInfo", json!({"targetId":target}))?;
            if identity["targetInfo"]["browserContextId"] != context {
                return Err(STALE);
            }
            self.call(Some(&sid), "Network.enable", json!({"maxPostDataSize":0}))?;
            let baseline = view(&self.call(Some(&sid), "Page.getLayoutMetrics", json!({}))?);
            if !baseline["width"].is_number() || !baseline["height"].is_number() {
                return Err(SCHEMA);
            }
            Ok(Lease {
                token: format!("@lease-{}", Uuid::new_v4().simple()),
                context: context.clone(),
                target,
                sid,
                origin: scope,
                expiry: Instant::now() + Duration::from_secs(ttl),
                offline: false,
                viewport: false,
                cache_disabled: false,
                throttled: false,
                baseline,
            })
        })();
        let l = match opened {
            Ok(l) => l,
            Err(e) => {
                self.dispose_context(&context)?;
                return Err(e);
            }
        };
        let out = json!({"status":"ok","lease":l.token,"target":l.target,"baselineViewport":l.baseline,"ttlSeconds":ttl,"owned":"new disposable context; borrowed page untouched","rule":"Keep the lease private. No other controller may change this temporary context."});
        self.owned = Some(l);
        self.last_control = Some("open");
        Ok(out)
    }
    fn dispose_context(&mut self, id: &str) -> Result<()> {
        if self
            .call(
                None,
                "Target.disposeBrowserContext",
                json!({"browserContextId":id}),
            )
            .is_err()
        {
            self.browser.close_transport();
            return Err(LOSS);
        }
        let contexts = self
            .call(None, "Target.getBrowserContexts", json!({}))
            .map_err(|_| LOSS)?;
        if !contexts["browserContextIds"]
            .as_array()
            .is_some_and(|ids| ids.iter().all(|v| v != id))
        {
            return Err(LOSS);
        }
        Ok(())
    }
    pub(super) fn close_control(&mut self, reason: &'static str) -> Result<Value> {
        let l = self.owned.as_ref().ok_or(NO)?.clone();
        // Dispose the dedicated browser context even if probe cleanup was inconclusive.
        let _ = self.probe.take().map(|mut p| p.stop());
        if self.dispose_context(&l.context).is_err() {
            self.last_control = Some("cleanup-unconfirmed");
            return Err(LOSS);
        }
        self.owned = None;
        self.last_control = Some(reason);
        Ok(
            json!({"status":"ok","reason":reason,"disposed":true,"scope":"only the owned temporary context","borrowedPageChanged":false}),
        )
    }
    pub(super) fn control_action(&mut self, args: &[&str]) -> Result<Value> {
        let l = self.owned.as_ref().ok_or(NO)?.clone();
        if args.first() != Some(&l.token.as_str()) {
            return Err(NO);
        }
        match &args[1..] {
            ["close"] => return self.close_control("closed"),
            ["clear"]
            | ["offline"]
            | ["cache-off"]
            | ["throttle", _, _]
            | ["viewport", _, _]
            | ["response-project", _, _, _]
            | ["console-project", _, _]
            | ["stream-project", _, _, _, _]
            | ["project-capture", _, _]
            | ["probe-style", _, _]
            | ["debug-arm", _, _, _, _, _, _]
            | ["debug-project", _, _, _, _, _, _, _]
            | ["heap-permit"]
            | ["debug-status"]
            | ["debug-cancel"]
            | ["source-stack-arm", _, _]
            | ["source-map", _, _, _, _] => {}
            _ => return Err(INPUT),
        }
        if self.active.is_some() {
            return Err(BUSY);
        }
        if l.expired() {
            self.close_control("expired")?;
            return Err(STALE);
        }
        let identity = self.call(None, "Target.getTargetInfo", json!({"targetId":l.target}))?;
        if identity["targetInfo"]["browserContextId"] != l.context
            || identity["targetInfo"]["url"]
                .as_str()
                .and_then(|s| local(s).ok())
                .is_none_or(|u| u.origin().ascii_serialization() != l.origin)
        {
            self.close_control("scope-changed")?;
            return Err(STALE);
        }
        match &args[1..] {
            ["debug-status"] => return self.probe.as_ref().ok_or(crate::MISSING)?.status(),
            ["debug-cancel"] => return self.probe.as_mut().ok_or(crate::MISSING)?.stop(),
            ["debug-arm", manifest, source, line, col, local, seconds]
            | [
                "debug-project",
                manifest,
                source,
                line,
                col,
                local,
                seconds,
                _,
            ] => {
                if self.probe.as_ref().is_some_and(|p| !p.done()) {
                    return Err(BUSY);
                }
                let secs = seconds.parse::<u64>().map_err(|_| INPUT)?;
                if !(1..=20).contains(&secs) {
                    return Err(INPUT);
                }
                let duration = Duration::from_secs(secs);
                let spec = crate::probe::Spec {
                    port: self.port,
                    target: l.target,
                    context: l.context,
                    origin: l.origin,
                    due: l.expiry.min(Instant::now() + duration),
                    manifest: crate::sourcemap::manifest(manifest)?,
                    source: source.to_string(),
                    line: line.parse().map_err(|_| INPUT)?,
                    column: col.parse().map_err(|_| INPUT)?,
                    local: local.to_string(),
                    shape: if let ["debug-project", _, _, _, _, _, _, schema] = &args[1..] {
                        Some(crate::projection::Shape::parse(schema)?)
                    } else {
                        None
                    },
                };
                self.probe = None;
                let p = crate::probe::Job::arm(spec)?;
                let v = p.status();
                self.probe = Some(p);
                return v;
            }
            _ if self.probe.as_ref().is_some_and(|p| !p.done()) => return Err(BUSY),
            _ => {}
        }
        if let ["source-stack-arm", seconds, manifest] = &args[1..] {
            let ttl = seconds.parse::<u64>().map_err(|_| INPUT)?;
            // Keep both setup and the bounded observation within the existing
            // exclusive lease. Never bind a borrowed page or invent consent.
            if !(5..=30).contains(&ttl)
                || l.expiry.saturating_duration_since(Instant::now()) < Duration::from_secs(ttl + 5)
            {
                return Err(INPUT);
            }
            return self.start_source_stack(
                ttl,
                (l.target, l.origin),
                l.context,
                l.expiry,
                manifest,
            );
        }
        if let ["project-capture", seconds, manifest] = &args[1..] {
            let ttl = seconds.parse::<u64>().map_err(|_| INPUT)?;
            if !(1..=30).contains(&ttl)
                || l.expiry.saturating_duration_since(Instant::now()) < Duration::from_secs(ttl)
            {
                return Err(INPUT);
            }
            let grants = crate::projected_capture::Grants::parse(manifest)?;
            return self.start_granted(ttl, (l.target, l.origin), grants);
        }
        if let ["stream-project", seconds, route, direction, schema] = &args[1..] {
            let ttl = seconds.parse::<u64>().map_err(|_| INPUT)?;
            if !(1..=30).contains(&ttl)
                || l.expiry.saturating_duration_since(Instant::now()) < Duration::from_secs(ttl)
            {
                return Err(INPUT);
            }
            return self.start_stream_projection(
                ttl,
                route,
                direction,
                schema,
                (l.target, l.origin),
            );
        }
        if let ["console-project", seconds, schema] = &args[1..] {
            let ttl = seconds.parse::<u64>().map_err(|_| INPUT)?;
            if !(1..=30).contains(&ttl)
                || l.expiry.saturating_duration_since(Instant::now()) < Duration::from_secs(ttl)
            {
                return Err(INPUT);
            }
            let cfg = crate::console_values::Config::new(schema)?;
            return self.start_granted(
                ttl,
                (l.target, l.origin),
                crate::projected_capture::Grants {
                    console: Some(cfg),
                    ..Default::default()
                },
            );
        }
        if let ["response-project", seconds, route, schema] = &args[1..] {
            let ttl = seconds.parse::<u64>().map_err(|_| INPUT)?;
            if !(1..=30).contains(&ttl)
                || l.expiry.saturating_duration_since(Instant::now()) < Duration::from_secs(ttl)
            {
                return Err(INPUT);
            }
            let shape = crate::projection::Shape::parse(schema)?;
            return self.start_granted(
                ttl,
                (l.target, l.origin),
                crate::projected_capture::Grants {
                    http: Some((route.to_string(), shape)),
                    ..Default::default()
                },
            );
        }
        if let ["heap-permit"] = &args[1..] {
            return Ok(
                json!({"status":"ok","target":l.target,"context":l.context,"origin":l.origin,"port":self.port,"purpose":"owned one-off heap observation only"}),
            );
        }
        if let ["source-map", manifest, source, line, col] = &args[1..] {
            let o = crate::debugger::Owner {
                target: &l.target,
                context: &l.context,
                origin: &l.origin,
            };
            return crate::debugger::map(
                &mut self.browser,
                &o,
                manifest,
                (
                    source,
                    line.parse().map_err(|_| INPUT)?,
                    col.parse().map_err(|_| INPUT)?,
                ),
            );
        }
        let result = (|| -> Result<Value> {
            match &args[1..] {
                ["probe-style", selector, property] => {
                    return crate::layout::probe(
                        &mut self.browser,
                        &l.sid,
                        &l.origin,
                        selector,
                        property,
                    );
                }
                ["offline"] => {
                    self.call(Some(&l.sid), "Network.emulateNetworkConditions", net(true))?;
                    let owned = self.owned.as_mut().ok_or(NO)?;
                    owned.offline = true;
                    owned.throttled = false;
                }
                ["cache-off"] => {
                    self.call(
                        Some(&l.sid),
                        "Network.setCacheDisabled",
                        json!({"cacheDisabled":true}),
                    )?;
                    self.owned.as_mut().ok_or(NO)?.cache_disabled = true;
                }
                ["throttle", latency, kbps] => {
                    let ms = latency.parse::<u32>().map_err(|_| INPUT)?;
                    let kbps = kbps.parse::<u32>().map_err(|_| INPUT)?;
                    if !(1..=2000).contains(&ms) || !(8..=10240).contains(&kbps) {
                        return Err(INPUT);
                    }
                    let per_second = kbps * 125;
                    self.call(Some(&l.sid),"Network.emulateNetworkConditions",json!({"offline":false,"latency":ms,"downloadThroughput":per_second,"uploadThroughput":per_second}))?;
                    let owned = self.owned.as_mut().ok_or(NO)?;
                    owned.offline = false;
                    owned.throttled = true;
                }
                ["viewport", w, h] => {
                    let w = w.parse::<u32>().map_err(|_| INPUT)?;
                    let h = h.parse::<u32>().map_err(|_| INPUT)?;
                    if !(240..=2048).contains(&w) || !(240..=2048).contains(&h) {
                        return Err(INPUT);
                    }
                    self.call(
                        Some(&l.sid),
                        "Emulation.setDeviceMetricsOverride",
                        json!({"width":w,"height":h,"deviceScaleFactor":1,"mobile":false}),
                    )?;
                    self.owned.as_mut().ok_or(NO)?.viewport = true;
                }
                ["clear"] => {
                    if l.cache_disabled {
                        self.call(
                            Some(&l.sid),
                            "Network.setCacheDisabled",
                            json!({"cacheDisabled":false}),
                        )?;
                    }
                    if l.offline || l.throttled {
                        self.call(Some(&l.sid), "Network.emulateNetworkConditions", net(false))?;
                    }
                    if l.viewport {
                        self.call(
                            Some(&l.sid),
                            "Emulation.clearDeviceMetricsOverride",
                            json!({}),
                        )?;
                    }
                    let v = self.owned.as_mut().ok_or(NO)?;
                    v.offline = false;
                    v.cache_disabled = false;
                    v.throttled = false;
                    v.viewport = false;
                }
                _ => return Err(INPUT),
            }
            let vp = view(&self.call(Some(&l.sid), "Page.getLayoutMetrics", json!({}))?);
            Ok(
                json!({"status":"ok","control":self.owned.as_ref().ok_or(NO)?.brief(),"measuredViewport":vp,"baselineViewportMatches":vp==l.baseline,"networkMeaning":"Protocol acknowledgement only; independently check a real fixture request."}),
            )
        })();
        if let Err(e) = result
            && e.0 != "INVALID_INPUT"
        {
            self.close_control("retired-after-error")?;
            return Err(e);
        }
        result
    }
}
