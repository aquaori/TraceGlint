use crate::{
    BUSY, DENIED, Error, INPUT, MISSING, Result, STALE,
    capture::{MAX_RUN_BYTES, MAX_VIEW_BYTES, Run, Sources, local},
    cdp::Browser,
    glint::{self, Output, Plan},
};
use serde_json::{Value, json};
use std::{
    collections::{HashMap, VecDeque},
    time::{Duration, Instant},
};
use uuid::Uuid;

#[path = "control.rs"]
mod control;
const EVICTED: Error = Error("EVICTED", "Use a retained run or repeat the observation.");
const TARGET: Error = Error(
    "AMBIGUOUS_TARGET",
    "Use pages and bind the exact Playwright targetId.",
);
const SCHEMA: Error = Error(
    "CDP_ERROR",
    "Required CDP field missing. Check the Chromium version.",
);

fn budget(var: &str, maximum: usize, minimum: usize) -> Result<usize> {
    match std::env::var(var) {
        Ok(s) => s
            .parse()
            .ok()
            .filter(|n| (minimum..=maximum).contains(n))
            .ok_or(INPUT),
        Err(std::env::VarError::NotPresent) => Ok(maximum),
        Err(_) => Err(INPUT),
    }
}

fn arm_boundary(first: &Value, last: &Value, origin: &str, r: &Run) -> Result<()> {
    let string = |v: &Value, key: &str| {
        v.get(key)
            .and_then(Value::as_str)
            .is_some_and(|s| !s.is_empty())
    };
    if !string(first, "id")
        || !string(first, "loaderId")
        || !string(last, "id")
        || !string(last, "loaderId")
    {
        return Err(SCHEMA);
    }
    if first["id"] != last["id"]
        || first["loaderId"] != last["loaderId"]
        || r.epoch != 1
        || r.state != "preparing"
        || (r.sources.console() && r.context.is_none())
        || last["url"]
            .as_str()
            .and_then(|s| local(s).ok())
            .is_none_or(|u| u.origin().ascii_serialization() != origin)
    {
        return Err(Error(
            "CAPTURE_GAP",
            "Target changed or its default context is unavailable. Wait for a stable navigation and re-arm.",
        ));
    }
    Ok(())
}

struct View {
    cols: Option<crate::program::Columns>,
    meta: Value,
    rows: Vec<Value>,
}
impl View {
    fn charge(&self) -> usize {
        self.meta.to_string().len()
            + self
                .cols
                .as_ref()
                .map_or(0, |c| c.keys().map(|k| k.len() + 64).sum::<usize>())
            + self
                .rows
                .iter()
                .map(|r| r.to_string().len() + 64)
                .sum::<usize>()
    }
    fn page(&self, offset: usize) -> Result<Value> {
        if offset > self.rows.len() {
            return Err(INPUT);
        }
        let mut v = self.meta.clone();
        let mut n = (self.rows.len() - offset).min(20);
        loop {
            v["offset"] = json!(offset);
            v["rows"] = json!(&self.rows[offset..offset + n]);
            v["returned"] = json!(n);
            v["truncated"] = json!(offset + n < self.rows.len());
            v["cursor"] = json!((offset + n < self.rows.len()).then_some(offset + n));
            if v.to_string().len() < 8192 && (n > 0 || offset == self.rows.len()) {
                return Ok(v);
            }
            if n == 0 {
                return Err(Error("OUTPUT_LIMIT", "Project fewer fields."));
            }
            n -= 1;
        }
    }
}

struct StorageStamp {
    frame: String,
    loader: String,
    begin: Instant,
    end: Instant,
}
#[derive(PartialEq, Eq)]
enum StorageProjection {
    Presence,
    Integer,
    Json(crate::projection::Shape),
}
struct StorageView {
    serial: u64,
    projection_id: u64,
    stamp: StorageStamp,
    kind: String,
    key: String,
    mode: StorageProjection,
    origin: String,
    report: Value,
}
// A finite, one-use operator recovery identity. This is not a new security
// principal against another holder of the daemon's full session credential.
#[derive(Clone, Copy)]
enum CaptureTicket {
    NotStarted,
    Run(u64),
    CleanupUnconfirmed,
}
const TICKET_LIMIT: usize = 64;
const TICKET_USED: Error = Error(
    "INVESTIGATION_USED",
    "Inspect or close the original investigation; never replay arming.",
);
const TICKET_BUDGET: Error = Error(
    "INVESTIGATION_BUDGET",
    "This daemon exhausted its investigation ticket budget. Its owner may detach and explicitly reattach.",
);
fn ticket_key(raw: &str) -> Result<Uuid> {
    Uuid::parse_str(raw)
        .ok()
        .filter(|id| id.get_version_num() == 4)
        .ok_or(INPUT)
}
fn not_started() -> Value {
    json!({"status":"ok","state":"not-started","cleanup":true,"run":null})
}
struct CaptureSetup {
    sources: Sources,
    route: Option<String>,
    extra: Option<String>,
    grants: crate::projected_capture::Grants,
    error_context: Option<crate::error_context::Grant>,
}
pub struct Runtime {
    browser: Browser,
    policy_issues: Option<crate::policy_issues::PolicyAudit>,
    owned: Option<control::Lease>,
    port: u16,
    probe: Option<crate::probe::Job>,
    last_control: Option<&'static str>,
    binding: Option<(String, String)>,
    active: Option<Run>,
    tickets: HashMap<Uuid, CaptureTicket>,
    history: VecDeque<Run>,
    next: u64,
    views: VecDeque<View>,
    serial: u64,
    storage_views: VecDeque<StorageView>,
    storage_serial: u64,
    watches: crate::watches::Watches,
    element_snapshots: crate::boundary::Snapshots,
    view_charged: usize,
    view_limit: usize,
    run_limit: usize,
    prefix: String,
}

impl Runtime {
    pub fn connect(port: u16) -> Result<Self> {
        Self::from_browser(port, Browser::open(port)?)
    }
    pub(crate) fn connect_owned(port: u16, id: Uuid) -> Result<Self> {
        Self::from_browser(port, Browser::open_owned(port, id)?)
    }
    fn from_browser(port: u16, browser: Browser) -> Result<Self> {
        Self::from_browser_policy(port, browser, None)
    }
    pub(crate) fn from_policy_owned(
        port: u16,
        browser: Browser,
        policy: crate::policy_issues::PolicyAudit,
    ) -> Result<Self> {
        Self::from_browser_policy(port, browser, Some(policy))
    }
    pub(crate) fn bind_policy_initial(&mut self, target: &str, origin: &str) -> Result<()> {
        if self.policy_issues.is_none() || self.binding.is_some() || self.origin(target)? != origin
        {
            return Err(crate::policy_issues::SCOPE);
        }
        if let Some(a) = self.policy_issues.as_ref().filter(|a| a.invalid) {
            return Err(a.scope_error());
        }
        self.binding = Some((target.to_owned(), origin.to_owned()));
        Ok(())
    }
    fn from_browser_policy(
        port: u16,
        mut browser: Browser,
        mut policy_issues: Option<crate::policy_issues::PolicyAudit>,
    ) -> Result<Self> {
        browser.call(None, "Browser.getVersion", json!({}), |p| {
            if let Some(a) = policy_issues.as_mut() {
                a.event(&p)
            }
        })?;
        Ok(Self {
            browser,
            policy_issues,
            owned: None,
            port,
            probe: None,
            last_control: None,
            binding: None,
            active: None,
            tickets: HashMap::new(),
            history: VecDeque::new(),
            next: 1,
            views: VecDeque::new(),
            serial: 0,
            storage_views: VecDeque::new(),
            storage_serial: 0,
            watches: Default::default(),
            element_snapshots: Default::default(),
            view_charged: 0,
            view_limit: budget("TRACEGLINT_VIEW_BYTES", MAX_VIEW_BYTES, 8192)?,
            run_limit: budget("TRACEGLINT_RUN_BYTES", MAX_RUN_BYTES, 4096)?,
            prefix: format!("@{}-", Uuid::new_v4().simple()),
        })
    }

    fn call(&mut self, sid: Option<&str>, method: &str, args: Value) -> Result<Value> {
        let active = &mut self.active;
        let policy = &mut self.policy_issues;
        self.browser.call(sid, method, args, |p| {
            if let Some(a) = policy {
                a.event(&p)
            }
            if let Some(r) = active {
                r.event(p)
            }
        })
    }
    fn pages(&mut self) -> Result<Vec<Value>> {
        let list = self.call(None, "Target.getTargets", json!({}))?;
        Ok(list["targetInfos"].as_array().ok_or(SCHEMA)?.iter().filter(|t|t["type"]=="page")
            .map(|t|json!({"targetId":t["targetId"],"context":t["browserContextId"],
                "origin":local(t["url"].as_str().unwrap_or("")).ok().map(|u|u.origin().ascii_serialization())})).collect())
    }
    fn origin(&mut self, target: &str) -> Result<String> {
        let pages = self.pages()?;
        let page = pages
            .iter()
            .find(|p| p["targetId"] == target)
            .ok_or(STALE)?;
        page["origin"].as_str().map(str::to_owned).ok_or(DENIED)
    }
    fn inspect_bound<F>(&mut self, action: F) -> Result<Value>
    where
        F: FnOnce(&mut Browser, &str, &str) -> Result<Value>,
    {
        if self.active.is_some() {
            return Err(BUSY);
        }
        let (target, origin) = self.binding.clone().ok_or(TARGET)?;
        if self.origin(&target)? != origin {
            return Err(STALE);
        }
        let reply = self.call(
            None,
            "Target.attachToTarget",
            json!({"targetId":target,"flatten":true}),
        )?;
        let sid = reply["sessionId"].as_str().ok_or(SCHEMA)?.to_owned();
        let result = action(&mut self.browser, &sid, &origin);
        self.call(None, "Target.detachFromTarget", json!({"sessionId":sid}))
            .map_err(|_| {
                Error(
                    "CLEANUP_INCOMPLETE",
                    result.as_ref().err().map_or(
                        "Detach this runtime before retrying inspection.",
                        |e| {
                            if e.0 == "TIMEOUT" {
                                "CDP call timed out; detach is unconfirmed."
                            } else if e.0 == "DISCONNECTED" {
                                "Protocol input or transport was lost; detach is unconfirmed."
                            } else {
                                e.1
                            }
                        },
                    ),
                )
            })?;
        let mut answer = result?;
        if self.origin(&target)? != origin {
            return Err(STALE);
        }
        answer["target"] = json!(target);
        answer["cleanup"] = json!(true);
        Ok(answer)
    }
    fn element_snapshot(
        &mut self,
        label: &str,
        selector: &str,
        suspect: Option<&str>,
    ) -> Result<Value> {
        if !crate::boundary::valid_label(label) {
            return Err(INPUT);
        }
        if self.active.is_some() {
            return Err(BUSY);
        }
        let (target, origin) = self.binding.clone().ok_or(TARGET)?;
        let begin = Instant::now();
        let mut answer=self.inspect_bound(|b,s,o|{
            let stamp=crate::inspect::hit_test_stamped(b,s,o,selector,suspect)?;
            Ok(json!({"observation":stamp.value,"privateFrame":stamp.frame,"privateLoader":stamp.loader}))
        })?;
        let end = Instant::now();
        // Stamps are solely private association keys, never returned to the caller.
        let frame = answer["privateFrame"].as_str().ok_or(SCHEMA)?.to_owned();
        let loader = answer["privateLoader"].as_str().ok_or(SCHEMA)?.to_owned();
        let observation = std::mem::take(&mut answer["observation"]);
        self.element_snapshots.store(
            &self.prefix,
            label,
            crate::boundary::Evidence {
                target,
                origin,
                frame,
                loader,
                begin,
                end,
                observation,
            },
        )
    }
    fn inspect_storage<F>(&mut self, action: F) -> Result<(Value, StorageStamp)>
    where
        F: FnOnce(&mut Browser, &str, &str) -> Result<crate::storage::Stamped>,
    {
        let begin = Instant::now();
        let mut outer=self.inspect_bound(|b,s,o|{
            let stamped=action(b,s,o)?;
            Ok(json!({"payload":stamped.value,"frameStamp":stamped.frame,"loaderStamp":stamped.loader}))
        })?;
        let end = Instant::now();
        let field = |key: &str| {
            outer[key]
                .as_str()
                .filter(|x| !x.is_empty() && x.len() <= 128)
                .map(str::to_owned)
                .ok_or(SCHEMA)
        };
        let frame = field("frameStamp")?;
        let loader = field("loaderStamp")?;
        let mut v = std::mem::take(&mut outer["payload"]);
        v["target"] = outer["target"].clone();
        v["cleanup"] = outer["cleanup"].clone();
        Ok((
            v,
            StorageStamp {
                frame,
                loader,
                begin,
                end,
            },
        ))
    }
    fn storage_snapshot(&mut self, kind: &str, key: &str, number: bool) -> Result<Value> {
        crate::storage::valid(kind, key, number)?;
        let (_, origin) = self.binding.clone().ok_or(TARGET)?;
        let (v, stamp) =
            self.inspect_storage(|b, s, o| crate::storage::observe(b, s, o, kind, key, number))?;
        self.store_projection(
            kind,
            key,
            if number {
                StorageProjection::Integer
            } else {
                StorageProjection::Presence
            },
            origin,
            v,
            stamp,
        )
    }
    fn storage_json(&mut self, kind: &str, key: &str, raw: &str) -> Result<Value> {
        crate::storage::valid_json(kind, key)?;
        let shape = crate::projection::Shape::parse(raw)?;
        let (_, origin) = self.binding.clone().ok_or(TARGET)?;
        let (v, stamp) = self
            .inspect_storage(|b, s, o| crate::storage::observe_json(b, s, o, kind, key, &shape))?;
        self.store_projection(kind, key, StorageProjection::Json(shape), origin, v, stamp)
    }
    fn record_snapshot(
        &mut self,
        kind: &str,
        name: &str,
        space: &str,
        key: &str,
        field: Option<&str>,
    ) -> Result<Value> {
        crate::records::validate(kind, name, space, key, field)?;
        let (_, origin) = self.binding.clone().ok_or(TARGET)?;
        let identity = json!([name, space, key, field]).to_string();
        let (v, stamp) = self.inspect_storage(|b, s, o| {
            crate::records::observe(b, s, o, (kind, name, space, key, field))
        })?;
        self.store_projection(
            kind,
            &identity,
            StorageProjection::Integer,
            origin,
            v,
            stamp,
        )
    }
    fn store_projection(
        &mut self,
        kind: &str,
        key: &str,
        mode: StorageProjection,
        origin: String,
        mut v: Value,
        stamp: StorageStamp,
    ) -> Result<Value> {
        self.storage_serial = self.storage_serial.checked_add(1).ok_or(INPUT)?;
        // Exact identity across retained equal projection scopes, not a public key hash.
        let projection_id = self
            .storage_views
            .iter()
            .find(|x| {
                x.kind == kind
                    && x.key == key
                    && x.mode == mode
                    && x.origin == origin
                    && x.report["target"] == v["target"]
            })
            .map(|x| x.projection_id)
            .unwrap_or(self.storage_serial);
        v["ref"] = json!(format!("{}storage-{}", self.prefix, self.storage_serial));
        if self.storage_views.len() >= 8 {
            self.storage_views.pop_front();
        }
        self.storage_views.push_back(StorageView {
            serial: self.storage_serial,
            projection_id,
            stamp,
            kind: kind.into(),
            key: key.into(),
            mode,
            origin,
            report: v.clone(),
        });
        Ok(v)
    }
    fn import_storage(&self, key: &str, r: &Run) -> Option<Result<crate::program::Imported>> {
        let s = key.strip_prefix(&self.prefix)?.strip_prefix("storage-")?;
        Some((|| {
            let n = s.parse::<u64>().map_err(|_| STALE)?;
            if n == 0 || n > self.storage_serial {
                return Err(STALE);
            }
            let v = self
                .storage_views
                .iter()
                .find(|x| x.serial == n)
                .ok_or(EVICTED)?;
            let mismatch = Error(
                "SCOPE_MISMATCH",
                "Storage boundary must match the exact target, origin and measured initial/final document, within five seconds of its normally sealed run.",
            );
            if r.state != "done"
                || !r.cleanup
                || v.origin != r.origin
                || v.report["target"] != r.target
            {
                return Err(mismatch);
            }
            let (phase, gap, elapsed) =
                crate::boundary::phase_gap(v.stamp.begin, v.stamp.end, r).map_err(|_| mismatch)?;
            let initial = (
                r.initial_frame.as_deref().ok_or(mismatch)?,
                r.initial_loader.as_deref().ok_or(mismatch)?,
            );
            let final_doc = r.final_document.as_ref().ok_or(mismatch)?;
            let expected = if phase == "before" {
                initial
            } else {
                (final_doc.0.as_str(), final_doc.1.as_str())
            };
            let seen = (v.stamp.frame.as_str(), v.stamp.loader.as_str());
            if seen != expected {
                return Err(mismatch);
            }
            if matches!(v.mode, StorageProjection::Json(_)) {
                let rows = crate::storage::json_boundary_rows(
                    &v.report,
                    json!({"phase":phase,"gapMs":gap,"snapshotMs":elapsed,"projectionId":v.projection_id,"storageKind":v.kind,"present":v.report["present"],"differentDocument":seen!=initial,"boundaryEpoch":if phase=="before"{1}else{r.epoch}}),
                )?;
                return Ok(crate::program::Imported {
                    source: crate::storage::JSON_BOUNDARY_SOURCE.into(),
                    cols: crate::storage::json_boundary_columns(),
                    rows,
                    known: v.report["status"] == "ok" && !r.partial(),
                    requires_values: true,
                });
            }
            let row = json!({"phase":phase,"gapMs":gap,"snapshotMs":elapsed,"projectionId":v.projection_id,"storageKind":v.kind,
                "present":v.report["present"],"integerRequested":v.mode==StorageProjection::Integer,"integer":v.report["integer"],"lookup":v.report["lookup"],
                "visibility":v.report["visibility"].as_str().or_else(||v.report["meaning"].as_str()),
                "differentDocument":seen!=initial,"boundaryEpoch":if phase=="before"{1}else{r.epoch}});
            Ok(crate::program::Imported {
                source: crate::storage::BOUNDARY_SOURCE.into(),
                cols: crate::storage::boundary_columns(),
                rows: vec![row],
                known: v.report["status"] == "ok" && !r.partial(),
                requires_values: v.mode == StorageProjection::Integer,
            })
        })())
    }
    fn storage_diff(&self, old: &str, new: &str, allow_values: bool) -> Result<Value> {
        let get = |key: &str| -> Result<&StorageView> {
            let n = key
                .strip_prefix(&format!("{}storage-", self.prefix))
                .and_then(|s| s.parse::<u64>().ok())
                .filter(|n| *n > 0 && *n <= self.storage_serial)
                .ok_or(STALE)?;
            self.storage_views
                .iter()
                .find(|v| v.serial == n)
                .ok_or(EVICTED)
        };
        let (a, b) = (get(old)?, get(new)?);
        if a.origin != b.origin
            || a.kind != b.kind
            || a.key != b.key
            || a.mode != b.mode
            || a.report["target"] != b.report["target"]
        {
            return Err(Error(
                "INCOMPARABLE_SCOPE",
                "Compare the same named key, mode, origin and target.",
            ));
        }
        let known = a.report["status"] == "ok" && b.report["status"] == "ok";
        if matches!(a.mode, StorageProjection::Json(_)) {
            if !allow_values {
                return Err(Error(
                    "VALUES_NOT_GRANTED",
                    "JSON projection comparison requires --allow-projected-values.",
                ));
            }
            let change = known.then(|| {
                a.report["present"] != b.report["present"]
                    || !crate::storage::equal_json(
                        &a.report["projection"]["value"],
                        &b.report["projection"]["value"],
                    )
            });
            return Ok(
                json!({"status":if known{"ok"}else{"partial"},"kind":a.kind,"jsonRequested":true,
                "differentDocument":a.stamp.loader!=b.stamp.loader,"observedProjectionChanged":change,
                "before":{"present":a.report["present"],"lookup":a.report["lookup"]},"after":{"present":b.report["present"],"lookup":b.report["lookup"]},
                "businessVerdict":"unknown","meaning":"Only complete, same-shape requested projections are compared; not full-store equality or persistence proof."}),
            );
        }
        let change = if a.report["present"] != b.report["present"] {
            Some(true)
        } else if known && a.mode == StorageProjection::Integer {
            Some(a.report["integer"] != b.report["integer"])
        } else if known {
            Some(false)
        } else {
            None
        };
        Ok(
            json!({"status":if known{"ok"}else{"partial"},"kind":a.kind,"differentDocument":a.report["document"]!=b.report["document"],"observedProjectionChanged":change,"before":{"present":a.report["present"],"integer":a.report["integer"]},"after":{"present":b.report["present"],"integer":b.report["integer"]},"businessVerdict":"unknown","meaning":"Only the requested projection was compared; not a full-store equality test."}),
        )
    }
    fn start(&mut self, ttl: u64, code_path: Option<&str>, extra: Option<&str>) -> Result<Value> {
        let target = self.binding.clone().ok_or(TARGET)?;
        self.start_bound(ttl, code_path, extra, target)
    }
    fn start_error_context(&mut self, ttl: u64, raw: &str) -> Result<Value> {
        let grant = crate::error_context::Grant::parse(raw)?;
        let binding = self.binding.clone().ok_or(TARGET)?;
        if !(1..=30).contains(&ttl) {
            return Err(Error(
                "PERMISSION_DENIED",
                "Error-context capture requires 1..30 seconds. Retry start 30 --error-context GRANT.json with the same approved grant.",
            ));
        }
        if self.owned.is_some() {
            return Err(Error(
                "PERMISSION_DENIED",
                "Use the explicitly approved full operator attachment, not an owned launch or sandbox grant.",
            ));
        }
        if binding.0 != grant.target_id || binding.1 != grant.page_origin {
            return Err(Error(
                "PERMISSION_DENIED",
                "Use the approved grant for the exact bound target and page origin. Do not change the grant to widen scope.",
            ));
        }
        let extra = (grant.api_origin != grant.page_origin).then(|| grant.api_origin.clone());
        self.start_config(
            ttl,
            binding,
            CaptureSetup {
                sources: Sources::Both,
                route: None,
                extra,
                grants: Default::default(),
                error_context: Some(grant),
            },
        )
    }
    fn start_bound(
        &mut self,
        ttl: u64,
        code_path: Option<&str>,
        extra: Option<&str>,
        binding: (String, String),
    ) -> Result<Value> {
        self.start_config(
            ttl,
            binding,
            CaptureSetup {
                sources: Sources::Both,
                route: code_path.map(str::to_owned),
                extra: extra.map(str::to_owned),
                grants: Default::default(),
                error_context: None,
            },
        )
    }
    fn start_granted(
        &mut self,
        ttl: u64,
        binding: (String, String),
        grants: crate::projected_capture::Grants,
    ) -> Result<Value> {
        let route = grants.http.as_ref().map(|(route, _)| route.clone());
        self.start_config(
            ttl,
            binding,
            CaptureSetup {
                sources: Sources::Both,
                route,
                extra: None,
                grants,
                error_context: None,
            },
        )
    }
    fn start_source_stack(
        &mut self,
        ttl: u64,
        binding: (String, String),
        owner_context: String,
        owner_expiry: Instant,
        raw: &str,
    ) -> Result<Value> {
        if !(5..=30).contains(&ttl) || self.run_limit < crate::source_stack::RESERVE + 4096 {
            return Err(INPUT);
        }
        if self.active.is_some() {
            return Err(BUSY);
        }
        let (manifest, allowed, network_authorized) = crate::sourcemap::stack_manifest(raw)?;
        let owner = crate::debugger::Owner {
            target: &binding.0,
            origin: &binding.1,
            context: &owner_context,
        };
        let result = crate::debugger::prepare_stack(&mut self.browser, &owner, &manifest, &allowed);
        if result.as_ref().is_err_and(|e| e.0 == "CLEANUP_INCOMPLETE") {
            self.browser.close_transport();
        }
        let (identity, map) = result?;
        if owner_expiry.saturating_duration_since(Instant::now()) < Duration::from_secs(ttl) {
            return Err(STALE);
        }
        let observation = crate::source_stack::Observation::new(
            manifest,
            identity,
            owner_context,
            &binding.1,
            map,
            network_authorized,
        );
        let started = self.start_config(
            ttl,
            binding,
            CaptureSetup {
                sources: if network_authorized {
                    Sources::Both
                } else {
                    Sources::Console
                },
                route: None,
                extra: None,
                grants: Default::default(),
                error_context: None,
            },
        );
        if started.as_ref().is_err_and(|e| e.0 == "CLEANUP_INCOMPLETE") {
            self.browser.close_transport();
        }
        started?;
        let armed = (|| -> Result<Value> {
            let r = self.active.as_mut().ok_or(MISSING)?;
            if owner_expiry.saturating_duration_since(Instant::now()) < Duration::from_secs(ttl)
                || r.context != Some(observation.identity.context)
                || r.initial_frame.as_ref() != Some(&observation.identity.document.0)
                || r.initial_loader.as_ref() != Some(&observation.identity.document.1)
                || !r.context_stable
                || r.epoch != 1
            {
                return Err(STALE);
            }
            r.install_source_stack(observation)?;
            Ok(r.summary())
        })();
        if armed.is_err() && self.finish("cancelled")?["cleanup"] != true {
            return Err(Error("CLEANUP_INCOMPLETE", "Detach the runtime."));
        }
        armed
    }
    fn reserve_ticket(&mut self, key: Uuid) -> Result<()> {
        if self.tickets.contains_key(&key) {
            return Err(TICKET_USED);
        }
        if self.tickets.len() >= TICKET_LIMIT {
            return Err(TICKET_BUDGET);
        }
        // Reserve before any attempt: failed/late requests are never silently replayed.
        self.tickets.insert(key, CaptureTicket::NotStarted);
        Ok(())
    }
    fn arm_ticket(
        &mut self,
        key: Uuid,
        target: &str,
        origin: &str,
        ttl: u64,
        sources: Sources,
    ) -> Result<Value> {
        if !(1..=60).contains(&ttl)
            || target.is_empty()
            || target.len() > 128
            || !target
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || b"_-".contains(&c))
        {
            return Err(INPUT);
        }
        if local(origin)?.origin().ascii_serialization() != origin {
            return Err(DENIED);
        }
        self.reserve_ticket(key)?;
        if self.active.is_some() || self.owned.is_some() {
            return Err(BUSY);
        }
        // Exact operator target/origin, not the mutable bound target.
        let r = self.start_config(
            ttl,
            (target.to_owned(), origin.to_owned()),
            CaptureSetup {
                sources,
                route: None,
                extra: None,
                grants: Default::default(),
                error_context: None,
            },
        );
        match r {
            Ok(summary) => {
                let id = summary["run"].as_u64().ok_or(SCHEMA)?;
                self.tickets.insert(key, CaptureTicket::Run(id));
                Ok(summary)
            }
            Err(e) => {
                if self.browser.broken
                    || matches!(
                        e.0,
                        "CLEANUP_INCOMPLETE" | "CDP_ERROR" | "TIMEOUT" | "DISCONNECTED"
                    )
                {
                    // No unrelated active observation or owned sandbox was admitted.
                    // Disconnect rather than leave an unconfirmed observer subscribed.
                    self.browser.close_transport();
                    self.tickets.insert(key, CaptureTicket::CleanupUnconfirmed);
                }
                Err(e)
            }
        }
    }
    fn ticket_plan_arm(
        &mut self,
        key: Uuid,
        target: &str,
        origin: &str,
        max_seconds: u64,
        allowed: Sources,
        text: &str,
    ) -> Result<Value> {
        if text.len() > 4096 || !(1..=60).contains(&max_seconds) {
            return Err(INPUT);
        }
        let compiled = match crate::glint_script::compile(text) {
            Ok(v) => v,
            Err(e) => return Ok(e.json()),
        };
        let ir = compiled.investigation_ir()?;
        let ttl = ir["ttlSeconds"].as_u64().ok_or(INPUT)?;
        let selected = if ir["sources"] == "both" {
            Sources::Both
        } else {
            Sources::parse(ir["sources"].as_str().ok_or(INPUT)?)?
        };
        if ttl > max_seconds
            || selected.network() && !allowed.network()
            || selected.console() && !allowed.console()
        {
            return Err(DENIED);
        }
        let watch = if ir["watch"].is_null() {
            None
        } else {
            Some((
                ir["watch"]["ttlMs"].as_u64().ok_or(INPUT)?,
                ir["watch"]["spec"].to_string(),
                ir["watch"]["spec"]["source"]
                    .as_str()
                    .ok_or(INPUT)?
                    .to_owned(),
            ))
        };
        let program = ir["program"].to_string();
        let mut receipt = self.arm_ticket(key, target, origin, ttl, selected)?;
        let mut reference = None;
        if let Some((ms, spec, source)) = watch {
            let r = self.active.as_ref().ok_or(MISSING)?;
            match self.watches.open(r, ms, &spec) {
                Ok(v) => {
                    reference = Some((v["watch"].as_str().ok_or(SCHEMA)?.to_owned(), source));
                }
                Err(e) => {
                    // An arm whose planned watch failed is not a ready investigation.
                    // Fence its own ticket and release the observation before returning.
                    let cancelled = self.finish("cancelled")?;
                    if cancelled["cleanup"] != true {
                        return Err(Error(
                            "CLEANUP_INCOMPLETE",
                            "Planned watch could not arm and observation cleanup was not confirmed.",
                        ));
                    }
                    return Err(e);
                }
            }
        }
        let r = self.active.as_mut().ok_or(MISSING)?;
        r.planned = Some(crate::capture::PlannedInvestigation {
            program,
            watch: reference,
        });
        receipt["plan"] = json!({"sources":ir["sources"],"ttlSeconds":ttl,"hasWatch":r.planned.as_ref().is_some_and(|p|p.watch.is_some())});
        Ok(receipt)
    }
    fn planned_run(&self, key: Uuid) -> Result<&Run> {
        let Some(CaptureTicket::Run(id)) = self.tickets.get(&key).copied() else {
            return Err(MISSING);
        };
        let r = self.run(id)?;
        if r.planned.is_none() {
            return Err(MISSING);
        }
        Ok(r)
    }
    fn plan_status(&mut self, key: Uuid) -> Result<Value> {
        let mut receipt = self.ticket_action(key, "capture-status")?;
        let plan=receipt["run"].as_u64().and_then(|id|self.run(id).ok()).and_then(|r|r.planned.as_ref().map(|p|json!({"ttlSeconds":r.ttl.as_secs(),"sources":match r.sources{Sources::Both=>"both",Sources::Network=>"network",Sources::Console=>"console"},"hasWatch":p.watch.is_some()})));
        receipt["plan"] = plan.unwrap_or(Value::Null);
        Ok(receipt)
    }
    fn plan_watch(&mut self, key: Uuid) -> Result<Value> {
        let r = self.planned_run(key)?;
        let id = r.id;
        let reference = r.planned.as_ref().ok_or(MISSING)?.watch.clone();
        let Some((watch, source)) = reference else {
            return Ok(json!({"status":"ok","state":"not-requested","run":id}));
        };
        let mut v = match self.watches.get(&watch, false) {
            Ok(v) => v,
            Err(e) if e.0 == STALE.0 => {
                return Ok(
                    json!({"status":"partial","state":"unavailable","run":id,"source":source}),
                );
            }
            Err(e) => return Err(e),
        };
        if v["run"] != id || v["source"] != source {
            return Err(SCHEMA);
        }
        v.as_object_mut().ok_or(SCHEMA)?.remove("watch");
        Ok(v)
    }
    fn plan_program(&mut self, key: Uuid) -> Result<Value> {
        let r = self.planned_run(key)?;
        if r.end.is_none() {
            return Err(Error(
                "SEAL_FIRST",
                "Stop the capture before composing a frozen evidence program.",
            ));
        }
        let id = r.id;
        let program = r.planned.as_ref().ok_or(MISSING)?.program.clone();
        self.execute(&["program".into(), id.to_string(), program])
    }
    fn ticket_action(&mut self, key: Uuid, op: &str) -> Result<Value> {
        match self.tickets.get(&key).copied() {
            None if op == "capture-cancel" => {
                // Tombstone fences an arm request that might arrive late after its
                // caller timed out. Never cancel anybody else's active capture.
                self.reserve_ticket(key)?;
                Ok(not_started())
            }
            None => Err(MISSING),
            Some(CaptureTicket::NotStarted) => Ok(not_started()),
            Some(CaptureTicket::CleanupUnconfirmed) => Err(Error(
                "CLEANUP_INCOMPLETE",
                "Observer transport closed but cleanup was not confirmed. Its owner must recover explicitly.",
            )),
            Some(CaptureTicket::Run(id)) => {
                let r = self.run(id)?;
                if op == "capture-status" || r.end.is_some() {
                    return Ok(r.summary());
                }
                if self.active.as_ref().is_none_or(|r| r.id != id) {
                    return Err(STALE);
                }
                self.finish(if op == "capture-stop" {
                    "done"
                } else {
                    "cancelled"
                })
            }
        }
    }
    fn start_selective(&mut self, ttl: u64, sources: Sources) -> Result<Value> {
        let target = self.binding.clone().ok_or(TARGET)?;
        self.start_config(
            ttl,
            target,
            CaptureSetup {
                sources,
                route: None,
                extra: None,
                grants: Default::default(),
                error_context: None,
            },
        )
    }
    fn start_config(
        &mut self,
        ttl: u64,
        binding: (String, String),
        setup: CaptureSetup,
    ) -> Result<Value> {
        if self.active.is_some() {
            return Err(BUSY);
        }
        if setup.grants.charge()
            + usize::from(setup.error_context.is_some()) * crate::error_context::CHARGE
            > self.run_limit
        {
            return Err(Error(
                "PROJECTION_LIMIT",
                "Use a larger explicitly configured capture budget or fewer selected sources.",
            ));
        }
        let code_path = setup.route.as_deref();
        let extra = setup.extra.as_deref();
        if !(1..=300).contains(&ttl) {
            return Err(INPUT);
        }
        let (target, origin) = binding;
        if let Some(s) = extra
            && local(s)?.origin().ascii_serialization() != s
        {
            return Err(DENIED);
        }
        if let Some(path) = code_path {
            crate::projected_capture::validate_http_route(path)?;
        }
        if self.origin(&target)? != origin {
            return Err(STALE);
        }
        let reply = self.call(
            None,
            "Target.attachToTarget",
            json!({"targetId":target,"flatten":true}),
        )?;
        let sid = reply["sessionId"].as_str().ok_or(SCHEMA)?.to_owned();
        let result = self.prepare(&sid, target, origin, ttl, setup);
        if result.is_err() {
            self.active = None;
            if self
                .call(None, "Target.detachFromTarget", json!({"sessionId":sid}))
                .is_err()
            {
                return Err(Error(
                    "CLEANUP_INCOMPLETE",
                    "Failed to disarm. Detach this runtime.",
                ));
            }
        }
        result
    }
    fn start_worker_http(&mut self, ttl: u64, path: &str) -> Result<Value> {
        if !(5..=60).contains(&ttl) || !crate::worker_http::valid_path(path) {
            return Err(INPUT);
        }
        self.start(ttl, None, None)?;
        let armed = (|| -> Result<Value> {
            let (target, sid, origin, frame, id, started, duration) = {
                let r = self.active.as_ref().ok_or(MISSING)?;
                (
                    r.target.clone(),
                    r.sid.clone(),
                    r.origin.clone(),
                    r.frame.clone(),
                    r.id,
                    r.start,
                    r.ttl,
                )
            };
            let info = self.call(None, "Target.getTargetInfo", json!({"targetId":target}))?;
            let t = &info["targetInfo"];
            let ctx = t["browserContextId"]
                .as_str()
                .filter(|s| !s.is_empty() && s.len() <= 128)
                .ok_or(Error(
                    "UNSUPPORTED",
                    "Worker scope requires browser-provided context identity.",
                ))?;
            if t["type"] != "page" || t["targetId"] != target {
                return Err(STALE);
            }
            let r = self.active.as_mut().ok_or(MISSING)?;
            r.reserve_worker()?;
            let mut w = crate::worker_http::Observation::new(
                path,
                &origin,
                (&target, &frame, ctx),
                id,
                started,
                duration,
            )?;
            // This independent browser CDP connection only discovers worker
            // metadata. No auto-attach or pause, and no child domain yet.
            w.discovery = true;
            r.worker_http = Some(Box::new(w));
            self.call(
                None,
                "Target.setDiscoverTargets",
                json!({"discover":true,"filter":[{"type":"worker"},{"exclude":true}]}),
            )?;
            let tree = self.call(Some(&sid), "Page.getFrameTree", json!({}))?;
            let r = self.active.as_mut().ok_or(MISSING)?;
            let f = &tree["frameTree"]["frame"];
            if r.state != "armed"
                || r.epoch != 1
                || f["id"] != frame
                || f["loaderId"].as_str() != r.initial_loader.as_deref()
                || f["url"]
                    .as_str()
                    .and_then(|s| local(s).ok())
                    .is_none_or(|u| u.origin().ascii_serialization() != origin)
            {
                return Err(STALE);
            }
            r.worker_http.as_mut().ok_or(MISSING)?.ready = true;
            Ok(r.summary())
        })();
        if armed.is_err() && self.finish("cancelled")?["cleanup"] != true {
            return Err(Error("CLEANUP_INCOMPLETE", "Detach this runtime."));
        }
        armed
    }
    fn tick_selected_worker(&mut self) {
        let Some(target) = self
            .active
            .as_mut()
            .filter(|r| {
                r.state == "armed"
                    && r.epoch == 1
                    && r.ttl.saturating_sub(r.start.elapsed()) > Duration::from_secs(1)
            })
            .and_then(|r| r.worker_http.as_mut())
            .and_then(|w| w.take_candidate())
        else {
            return;
        };
        // An exact new lifecycle, original page request ID and target ID
        // match before this one voluntary, non-pausing direct attachment.
        let reply = self.call(
            None,
            "Target.attachToTarget",
            json!({"targetId":target,"flatten":true}),
        );
        let sid = reply.ok().and_then(|v| {
            v["sessionId"]
                .as_str()
                .filter(|s| !s.is_empty() && s.len() <= 128)
                .map(str::to_owned)
        });
        let Some(sid) = sid else {
            if let Some(w) = self.active.as_mut().and_then(|r| r.worker_http.as_mut()) {
                w.invalidate("worker-attachment-failed");
            }
            return;
        };
        if let Some(w) = self.active.as_mut().and_then(|r| r.worker_http.as_mut()) {
            w.attached(sid.clone());
        }
        let attached_proof = self
            .active
            .as_ref()
            .and_then(|r| r.worker_http.as_ref())
            .is_some_and(|w| w.attachment_confirmed());
        if !attached_proof {
            let info = self.call(None, "Target.getTargetInfo", json!({"targetId":target}));
            if let Some(w) = self.active.as_mut().and_then(|r| r.worker_http.as_mut())
                && !info
                    .as_ref()
                    .ok()
                    .is_some_and(|v| w.exact_target(&v["targetInfo"]))
            {
                w.invalidate("worker-attachment-identity-unconfirmed");
            }
        }
        let safe = self.active.as_ref().is_some_and(|r| {
            r.state == "armed"
                && r.epoch == 1
                && r.start.elapsed() < r.ttl
                && r.worker_http.as_ref().is_some_and(|w| w.can_enable())
        });
        if safe {
            let enabled = self
                .call(Some(&sid), "Network.enable", json!({"maxPostDataSize":0}))
                .is_ok();
            if let Some(w) = self.active.as_mut().and_then(|r| r.worker_http.as_mut()) {
                if enabled {
                    w.enabled();
                } else {
                    w.invalidate("worker-network-enable-failed");
                }
            }
        } else if let Some(w) = self.active.as_mut().and_then(|r| r.worker_http.as_mut()) {
            w.invalidate("worker-scope-changed-before-enable");
        }
    }
    fn close_worker_subscription(&mut self) -> bool {
        let Some(w) = self.active.as_mut().and_then(|r| r.worker_http.as_mut()) else {
            return true;
        };
        w.begin_close();
        let (sid, uncertain) = w.cleanup_session();
        let discovery = w.discovery;
        let mut detached = !uncertain && (w.detached || sid.is_none());
        if let Some(sid) = sid
            && !detached
        {
            // A previously attached CDP session is released even if enable
            // failed. A witnessed exact detach is also proof of release.
            let _ = self.call(Some(&sid), "Network.disable", json!({}));
            detached = self
                .active
                .as_ref()
                .and_then(|r| r.worker_http.as_ref())
                .is_some_and(|w| w.detached)
                || self
                    .call(None, "Target.detachFromTarget", json!({"sessionId":sid}))
                    .is_ok();
            detached |= self
                .active
                .as_ref()
                .and_then(|r| r.worker_http.as_ref())
                .is_some_and(|w| w.detached);
        }
        let undiscovered = !discovery
            || self
                .call(None, "Target.setDiscoverTargets", json!({"discover":false}))
                .is_ok();
        !uncertain && detached && undiscovered
    }
    fn start_targets(&mut self, ttl: u64, nested: bool) -> Result<Value> {
        self.start(ttl, None, None)?;
        let r = self.active.as_mut().ok_or(MISSING)?;
        let sid = r.sid.clone();
        let mut generations = crate::generations::Generations::new();
        generations.nested = nested;
        r.generations = Some(generations);
        let armed = (|| -> Result<Value> {
            self.call(Some(&sid),"Target.setAutoAttach",json!({"autoAttach":true,"waitForDebuggerOnStart":false,"flatten":true,"filter":[{"type":"worker"},{"type":"iframe"},{"exclude":true}]}))?;
            let tree = self.call(Some(&sid), "Page.getFrameTree", json!({}))?;
            let r = self.active.as_mut().ok_or(MISSING)?;
            let f = &tree["frameTree"]["frame"];
            if r.epoch != 1
                || r.state != "armed"
                || f["id"] != r.frame
                || f["url"]
                    .as_str()
                    .and_then(|s| local(s).ok())
                    .is_none_or(|u| u.origin().ascii_serialization() != r.origin)
            {
                return Err(STALE);
            }
            r.seed_targets(&tree["frameTree"])?;
            Ok(r.summary())
        })();
        if armed.is_err() && self.finish("cancelled")?["cleanup"] != true {
            return Err(Error("CLEANUP_INCOMPLETE", "Detach the runtime."));
        }
        armed
    }
    fn start_stream(
        &mut self,
        ttl: u64,
        path: &str,
        field: Option<&str>,
        op: Option<u32>,
    ) -> Result<Value> {
        let topic = crate::streams::Topic::new(path, field)?;
        if op.is_some() {
            self.start_targets(ttl, false)?;
        } else {
            self.start(ttl, None, None)?;
        }
        self.arm_stream(topic, op)
    }
    fn start_query_metadata_stream(&mut self, ttl: u64, path: &str) -> Result<Value> {
        let mut topic = crate::streams::Topic::new(path, None)?;
        topic.query_metadata = true;
        self.start(ttl, None, None)?;
        self.arm_stream(topic, None)
    }
    pub(super) fn start_stream_projection(
        &mut self,
        ttl: u64,
        path: &str,
        direction: &str,
        schema: &str,
        binding: (String, String),
    ) -> Result<Value> {
        let stream = crate::projected_capture::Grants::stream(path, direction, schema)?;
        self.start_granted(
            ttl,
            binding,
            crate::projected_capture::Grants {
                stream: Some(stream),
                ..Default::default()
            },
        )
    }
    fn arm_stream(&mut self, topic: crate::streams::Topic, op: Option<u32>) -> Result<Value> {
        let sid = self.active.as_ref().ok_or(MISSING)?.sid.clone();
        let armed = (|| -> Result<Value> {
            let tree = self.call(Some(&sid), "Page.getFrameTree", json!({}))?;
            let r = self.active.as_mut().ok_or(MISSING)?;
            let f = &tree["frameTree"]["frame"];
            if tree["frameTree"]["childFrames"]
                .as_array()
                .is_some_and(|v| !v.is_empty())
            {
                return Err(Error(
                    "UNSUPPORTED",
                    "Stream attribution currently requires a single-frame document.",
                ));
            }
            if r.epoch != 1
                || r.state != "armed"
                || f["id"] != r.frame
                || f["url"]
                    .as_str()
                    .and_then(|s| local(s).ok())
                    .is_none_or(|u| u.origin().ascii_serialization() != r.origin)
            {
                return Err(STALE);
            }
            r.topic = Some(topic);
            r.ledger = op.map(crate::correlation::Ledger::new);
            Ok(r.summary())
        })();
        if armed.is_err() && self.finish("cancelled")?["cleanup"] != true {
            return Err(Error("CLEANUP_INCOMPLETE", "Detach the runtime."));
        }
        armed
    }
    fn prepare(
        &mut self,
        sid: &str,
        target: String,
        origin: String,
        ttl: u64,
        setup: CaptureSetup,
    ) -> Result<Value> {
        self.call(Some(sid), "Page.enable", json!({}))?;
        let tree = self.call(Some(sid), "Page.getFrameTree", json!({}))?;
        let frame = &tree["frameTree"]["frame"];
        if local(frame["url"].as_str().ok_or(SCHEMA)?)?
            .origin()
            .ascii_serialization()
            != origin
        {
            return Err(STALE);
        }
        self.active = Some(Run::new(
            self.next,
            target,
            sid.to_owned(),
            origin.clone(),
            frame["id"].as_str().ok_or(SCHEMA)?.to_owned(),
            Duration::from_secs(ttl),
        ));
        let network = if setup.route.is_some() {
            json!({"maxPostDataSize":0,"maxResourceBufferSize":65536,"maxTotalBufferSize":1048576})
        } else {
            json!({"maxPostDataSize":0})
        };
        self.active.as_mut().ok_or(MISSING)?.sources = setup.sources;
        if setup.sources.network() {
            self.call(Some(sid), "Network.enable", network)?;
        }
        if setup.sources.console() {
            self.call(Some(sid), "Runtime.enable", json!({}))?;
        }
        let final_tree = self.call(Some(sid), "Page.getFrameTree", json!({}))?;
        let r = self.active.as_mut().ok_or(MISSING)?;
        arm_boundary(frame, &final_tree["frameTree"]["frame"], &origin, r)?;
        if setup.grants.stream.is_some()
            && final_tree["frameTree"]["childFrames"]
                .as_array()
                .is_some_and(|v| !v.is_empty())
        {
            return Err(Error(
                "UNSUPPORTED",
                "Stream attribution currently requires a single-frame document.",
            ));
        }
        r.initial_frame = Some(
            final_tree["frameTree"]["frame"]["id"]
                .as_str()
                .ok_or(SCHEMA)?
                .to_owned(),
        );
        r.initial_loader = Some(
            final_tree["frameTree"]["frame"]["loaderId"]
                .as_str()
                .ok_or(SCHEMA)?
                .to_owned(),
        );
        r.byte_limit = self.run_limit;
        r.code_path = setup.route;
        r.extra = setup.extra;
        setup.grants.install(r);
        if let Some(grant) = setup.error_context {
            r.declare_error_context(grant);
        }
        r.start = Instant::now();
        r.state = "armed";
        self.next += 1;
        Ok(r.summary())
    }

    fn finish(&mut self, reason: &'static str) -> Result<Value> {
        let sid = self.active.as_ref().ok_or(MISSING)?.sid.clone();
        let final_tree = if reason == "done" {
            self.call(Some(&sid), "Page.getFrameTree", json!({})).ok()
        } else {
            None
        };
        let flushed = reason != "done" || final_tree.is_some();
        let worker_cleanup = self.close_worker_subscription();
        let mut r = self.active.take().ok_or(MISSING)?;
        r.final_document = if r.state == "armed" {
            final_tree.as_ref().and_then(|t| {
                let f = &t["frameTree"]["frame"];
                let frame = f["id"]
                    .as_str()
                    .filter(|x| !x.is_empty() && x.len() <= 128)?;
                let loader = f["loaderId"]
                    .as_str()
                    .filter(|x| !x.is_empty() && x.len() <= 128)?;
                let same_initial = Some(frame) == r.initial_frame.as_deref()
                    && Some(loader) == r.initial_loader.as_deref();
                (frame == r.frame
                    && (r.epoch > 1 || same_initial)
                    && f["url"]
                        .as_str()
                        .and_then(|u| local(u).ok())
                        .is_some_and(|u| u.origin().ascii_serialization() == r.origin))
                .then(|| (frame.to_owned(), loader.to_owned()))
            })
        } else {
            None
        };
        r.same_document_stop = r.epoch == 1 && r.final_document.is_some();
        if reason == "done"
            && flushed
            && r.sources.selective()
            && r.final_document.is_none()
            && r.state == "armed"
        {
            r.state = "scope_changed";
        }
        r.end = Some(r.start.elapsed());
        if r.state == "armed" {
            r.state = if !flushed {
                "disconnected"
            } else if reason == "done" && r.start.elapsed() >= r.ttl {
                "expired"
            } else {
                reason
            }
        }
        if r.state == "done"
            && let Some(index) = r.code_row
        {
            let reply = self.call(
                Some(&sid),
                "Network.getResponseBody",
                json!({"requestId":r.requests[index]["id"]}),
            );
            r.extract_code(index, reply.ok());
        }
        r.cleanup = self
            .call(None, "Target.detachFromTarget", json!({"sessionId":sid}))
            .is_ok()
            && worker_cleanup;
        if let Some(mut stack) = r.source_stack.take() {
            if !r.cleanup {
                self.browser.close_transport();
            }
            let stable = r.cleanup
                && r.state == "done"
                && r.same_document_stop
                && r.context_stable
                && r.context == Some(stack.identity.context)
                && r.final_document.as_ref() == Some(&stack.identity.document)
                && self.owned.as_ref().is_some_and(|l| !l.expired());
            if stable {
                let owner = crate::debugger::Owner {
                    target: &r.target,
                    origin: &r.origin,
                    context: &stack.owner_context,
                };
                match crate::debugger::confirm_stack(
                    &mut self.browser,
                    &owner,
                    &stack.manifest,
                    &stack.identity,
                ) {
                    Ok(()) => stack.finish(true, None),
                    Err(e) => {
                        if e.0 == "CLEANUP_INCOMPLETE" {
                            r.cleanup = false;
                            self.browser.close_transport();
                        }
                        stack.finish(false, Some("script-identity-not-confirmed-at-seal"));
                    }
                }
            } else {
                stack.finish(false, Some("capture-document-or-lifetime-not-confirmed"));
            }
            // All stack-scope data is private until a normal same-document seal.
            r.source_stack = Some(stack);
        }
        if r.worker_http.is_some() {
            if !r.cleanup {
                self.browser.close_transport();
            }
            r.finish_worker(r.state == "done" && r.same_document_stop, r.cleanup);
        }
        if !r.cleanup
            && self
                .tickets
                .values()
                .any(|t| matches!(t, CaptureTicket::Run(id) if *id == r.id))
        {
            self.browser.close_transport();
        }
        let summary = r.summary();
        if self.history.len() >= 4 {
            self.history.pop_front();
        }
        self.history.push_back(r);
        Ok(summary)
    }

    /// A terminal transport fence is irreversible for this runtime. Preserve
    /// read-only sealed evidence, but never treat ordinary polling as failure.
    pub fn terminal_transport_sealed(&self) -> bool {
        self.browser.broken && self.active.is_none()
    }

    pub fn tick(&mut self) {
        if self.browser.broken && self.active.is_none() {
            std::thread::sleep(Duration::from_millis(5));
            return;
        }
        match self.browser.poll() {
            Ok(Some(p)) => {
                if let Some(a) = self.policy_issues.as_mut() {
                    a.event(&p)
                }
                if let Some(r) = self.active.as_mut() {
                    r.event(p)
                }
            }
            Err(_) => {
                if let Some(a) = self.policy_issues.as_mut() {
                    a.invalidate("Policy issue scope refused: CDP event stream was lost.");
                }
            }
            Ok(None) => {}
        }
        if let Some(s)=self.active.as_mut().filter(|r|r.state=="armed").and_then(|r|r.generations.as_mut()).and_then(|g|g.next_subscription())
            && self.call(Some(&s),"Target.setAutoAttach",json!({"autoAttach":true,"waitForDebuggerOnStart":false,"flatten":true,"filter":[{"type":"worker"},{"exclude":true}]})).is_err()
            && let Some(g)=self.active.as_mut().and_then(|r|r.generations.as_mut()){
                g.lost+=1;
            }
        self.tick_selected_worker();
        self.expire();
    }
    fn expire(&mut self) {
        self.watches.refresh(&self.active, &self.history);
        if self.owned.as_ref().is_some_and(|l| l.expired())
            && self.last_control != Some("cleanup-unconfirmed")
        {
            let _ = self.close_control("expired");
        }
        if let Some(r) = &self.active {
            let reason = if self.browser.broken {
                "disconnected"
            } else if r.state != "armed" {
                r.state
            } else if r.start.elapsed() >= r.ttl {
                "expired"
            } else {
                return;
            };
            let _ = self.finish(reason);
        }
    }
    fn run(&self, id: u64) -> Result<&Run> {
        self.active
            .iter()
            .chain(&self.history)
            .find(|r| r.id == id)
            .ok_or(if id > 0 && id < self.next {
                EVICTED
            } else {
                MISSING
            })
    }

    // Optional read-only follow-up only for actual complementary retained
    // evidence. The command is a fixed reviewed template, never page text.
    fn inspection_followup(&self, id: u64, report: &mut Value) {
        let Ok(r) = self.run(id) else {
            return;
        };
        if r.end.is_none() || !r.sources.network() || !r.sources.console() {
            return;
        }
        let has_failure = r
            .requests
            .iter()
            .any(|n| n["outcome"] == "failed" || n["status"].as_u64().is_some_and(|v| v >= 400));
        let log_level = ["warning", "error", "exception"]
            .into_iter()
            .find(|level| r.logs.iter().any(|log| log["level"] == *level));
        let Some(level) = log_level.filter(|_| has_failure) else {
            return;
        };
        let template = if let Ok(d) =
            crate::evidence_source::resolve(r, crate::evidence_source::ERRORS)
        {
            let cors = d
                .rows
                .iter()
                .any(|v| v["phase"] == "cors-failed-header" && v["name"].is_string());
            let fragment = d
                .rows
                .iter()
                .any(|v| v["phase"] == "console-fragment" && v["textValue"].is_string());
            if cors && fragment {
                Some(
                    "let d = error_context | where phase == \"cors-failed-header\" | select name,eventSeq | take 1; let w = error_context | where phase == \"console-fragment\" | select textValue | take 1; let n = requests | where outcome == \"failed\" | count; return {failedHeader:d.name,consoleFragment:w.textValue,transportFailures:n.count}",
                )
            } else {
                None
            }
        } else {
            None
        };
        let text=template.map(str::to_owned).unwrap_or_else(||format!("let h = requests | where status >= 400 | count; let f = requests | where outcome == \"failed\" | count; let c = logs | where level == \"{level}\" | count; return {{httpErrors:h.count,transportFailures:f.count,consoleEvidence:c.count}}"));
        let next = json!({"kind":"read-only-glint","command":format!("traceglint query {id} '{text}'"),"meaning":"Optional scoped joint query. Inspect binding states; not causal or business proof, unknown stays unknown."});
        if report.to_string().len() + next.to_string().len() + 32 < 8192 {
            report["next"] = next;
        }
    }

    fn sealed_inspection(&self, id: &str) -> Result<u64> {
        let id = number(id)?;
        if self.run(id)?.end.is_none() {
            return Err(Error(
                "SEAL_FIRST",
                "Stop the capture before inspecting sealed evidence.",
            ));
        }
        Ok(id)
    }
    // Portable deliberately small report: no session, URLs, paths, arguments,
    // query strings, function names, browser target IDs or content derivatives.
    fn export(&self, id: u64) -> Result<Value> {
        let r = self.run(id)?;
        if r.error_context.is_some() {
            return Err(Error(
                "UNSUPPORTED",
                "Explicit error context uses sealed diagnostics.errors queries; compact case export does not include the grant.",
            ));
        }
        if r.source_stack.is_some() {
            return Err(Error(
                "UNSUPPORTED",
                "Explicit source-stack capture uses source-stack RUN; compact case export does not cover it.",
            ));
        }
        if r.worker_http.is_some() {
            return Err(Error(
                "UNSUPPORTED",
                "This explicit worker scope uses worker-http RUN; compact case export does not yet cover it.",
            ));
        }
        if r.end.is_none() {
            return Err(BUSY);
        }
        let coverage = &r.summary()["coverage"];
        let outcomes = |name: &str| {
            r.requests
                .iter()
                .filter(|row| row["outcome"] == name)
                .count()
        };
        let mut summary = json!({"schema":"traceglint.summary.v1","status":if r.partial(){"partial"}else{"ok"},
            "run":id,"state":r.state,"cleanup":r.cleanup,"epochs":r.epoch,
            "scope":{"contract":r.scope_contract(),"mainFrame":true,"additionalOrigin":r.extra.is_some(),"integerCodeRequested":r.code_path.is_some()&&r.response_match.is_none()&&r.value_projection.is_none(),"responseMatchRequested":r.response_match.is_some(),"responseValueRequested":r.value_projection.is_some(),"consoleValueRequested":r.console_projection.is_some(),"streamValueRequested":r.topic.as_ref().is_some_and(|t|t.projection.is_some()),"targets":r.generations.is_some(),"nestedTargets":r.generations.as_ref().is_some_and(|g|g.nested),"stream":r.topic.is_some(),"scalarStreamProjection":r.topic.as_ref().is_some_and(|t|t.field.is_some()),"correlationLedger":r.ledger.is_some()},
            "coverage":{"dropped":coverage["dropped"],"gaps":coverage["gaps"],"pending":coverage["pending"],"excluded":coverage["excluded"]},
            "counts":{"requests":r.requests.len(),"console":r.logs.len(),"httpErrors":r.requests.iter().filter(|x|x["status"].as_u64().is_some_and(|n| n>=400)).count(),
            "finished":outcomes("finished"),"redirects":outcomes("redirect"),"cancelled":outcomes("cancelled"),"failed":outcomes("failed")},
            "meaning":"Observed aggregate counts only. No application success verdict."});
        if let Some(t) = &r.topic {
            summary["coverage"]["transportUrlExcluded"] = json!(t.url_scope_excluded);
            if t.query_metadata {
                summary["scope"]["queryMetadataAllowed"] = json!(true);
            }
        }
        if r.sources.selective() {
            summary["scope"]["networkEnabled"] = json!(r.sources.network());
            summary["scope"]["consoleEnabled"] = json!(r.sources.console());
            for metric in crate::casefile::METRICS {
                if (metric == "console" && !r.sources.console())
                    || (metric != "console" && !r.sources.network())
                {
                    summary["counts"][metric] = Value::Null;
                }
            }
            summary["meaning"] = json!(
                "Null counts are unobserved (not zero). Other counts cover selected sources only, not application success."
            );
        }
        Ok(summary)
    }

    fn projected_console(&self, id: u64) -> Result<Value> {
        let r = self.run(id)?;
        if r.end.is_none() {
            return Err(BUSY);
        }
        if r.console_projection.is_none() {
            return Err(MISSING);
        }
        let entries:Vec<_>=r.logs.iter().filter(|row|!row["consoleProjection"].is_null()).map(|row|json!({"seq":row["seq"],"level":row["level"],"projection":row["consoleProjection"]})).collect();
        let compact = self.export(id)?;
        Ok(
            json!({"schema":"traceglint.projected-console.v1","run":id,"status":if !r.partial()&&!entries.is_empty(){"ok"}else{"partial"},"matched":r.console_projection_seen,"entries":entries,"coverage":compact["coverage"],"businessVerdict":"unknown"}),
        )
    }
    fn projected_response(&self, id: u64) -> Result<Value> {
        let r = self.run(id)?;
        if r.end.is_none() {
            return Err(BUSY);
        }
        if r.value_projection.is_none() {
            return Err(MISSING);
        }
        let mut matches = r
            .requests
            .iter()
            .filter(|row| !row["responseProjection"].is_null());
        let value = matches.next().map(|row| row["responseProjection"].clone());
        if matches.next().is_some() {
            return Err(SCHEMA);
        }
        let present = value.is_some();
        let compact = self.export(id)?;
        Ok(
            json!({"schema":"traceglint.projected-response.v1","run":id,"status":if !r.partial()&&present{"ok"}else{"partial"},"observed":present,"projection":value,"coverage":compact["coverage"],"businessVerdict":"unknown"}),
        )
    }

    fn compare(&self, old: u64, new: u64) -> Result<Value> {
        let (x, y) = (self.run(old)?, self.run(new)?);
        if x.source_stack.is_some() || y.source_stack.is_some() {
            return Err(Error(
                "INCOMPARABLE_SCOPE",
                "Explicit source-stack capture is not included in compact case comparison.",
            ));
        }
        if x.worker_http.is_some() || y.worker_http.is_some() {
            return Err(Error(
                "INCOMPARABLE_SCOPE",
                "Explicit worker captures are not included in compact case comparison; inspect worker-http RUN.",
            ));
        }
        if x.target != y.target
            || x.origin != y.origin
            || x.sources != y.sources
            || x.generations.as_ref().map(|g| g.nested) != y.generations.as_ref().map(|g| g.nested)
            || x.ledger.as_ref().map(|l| l.scope_operation())
                != y.ledger.as_ref().map(|l| l.scope_operation())
            || x.extra != y.extra
            || x.topic
                .as_ref()
                .map(|t| (&t.route, &t.field, &t.projection, t.query_metadata))
                != y.topic
                    .as_ref()
                    .map(|t| (&t.route, &t.field, &t.projection, t.query_metadata))
            || x.code_path != y.code_path
            || x.response_match != y.response_match
            || x.value_projection != y.value_projection
            || x.console_projection != y.console_projection
        {
            return Err(Error(
                "INCOMPARABLE_SCOPE",
                "Compare sealed runs from the same explicit binding and capture options.",
            ));
        }
        let (a, b) = (self.export(old)?, self.export(new)?);
        let mut delta = json!({});
        for key in [
            "requests",
            "console",
            "httpErrors",
            "finished",
            "redirects",
            "cancelled",
            "failed",
        ] {
            delta[key] = if a["counts"][key].is_null() && b["counts"][key].is_null() {
                Value::Null
            } else {
                json!(
                    b["counts"][key].as_i64().ok_or(SCHEMA)?
                        - a["counts"][key].as_i64().ok_or(SCHEMA)?
                )
            };
        }
        Ok(
            json!({"schema":"traceglint.compare.v1","comparisonContract":match x.scope_contract(){8=>"traceglint.bound-scope.v8",7=>"traceglint.bound-scope.v7",6=>"traceglint.bound-scope.v6",5=>"traceglint.bound-scope.v5",4=>"traceglint.bound-scope.v4",3=>"traceglint.bound-scope.v3",_=>"traceglint.bound-scope.v2"},"status":if x.partial() || y.partial(){"partial"}else{"ok"},
            "before":a,"after":b,"delta":delta,"businessVerdict":"unknown","next":"Check expected action and independently persisted application state."}),
        )
    }

    fn prepare_view(
        &self,
        id: u64,
        plan: Plan,
        serial: u64,
        program: bool,
    ) -> Result<(Value, View, usize)> {
        let r = self.run(id)?;
        let evidence = crate::evidence_source::resolve(r, &plan.source)?;
        let window_covered = crate::evidence_source::window_covered(r, &plan);
        let strict_window = program
            || crate::evidence_source::advanced(&plan.source)
            || plan
                .steps
                .iter()
                .any(|s| matches!(s, crate::glint::Step::Expect(..)));
        let basis = if strict_window && !window_covered {
            "incomplete"
        } else {
            evidence.basis
        };
        let source_complete = evidence.locally_complete && (!strict_window || window_covered);
        let evidence_complete = basis != "incomplete";
        let Output {
            rows,
            matched,
            unknown,
            verdict,
        } = plan.execute(&evidence.rows, evidence_complete)?;
        let mut meta = r.summary();
        meta["runStatus"] = meta["status"].clone();
        meta["sourceComplete"] = json!(evidence_complete);
        meta["completenessBasis"] = json!(if evidence_complete {
            basis
        } else {
            "incomplete"
        });
        meta["sourceStatus"] = json!(if evidence_complete
            && unknown == 0
            && verdict != Some("unknown")
        {
            "ok"
        } else {
            "partial"
        });
        if unknown > 0 || verdict == Some("unknown") || !source_complete {
            meta["status"] = json!("partial")
        }
        meta["ref"] = json!(format!("{}{}", self.prefix, serial));
        if plan
            .steps
            .iter()
            .any(|s| matches!(s, crate::glint::Step::Window(..)))
        {
            meta["windowCovered"] = json!(window_covered);
        }
        meta["source"] = json!(plan.source);
        meta["matched"] = json!(matched);
        meta["unknown"] = json!(unknown);
        meta["verdict"] = json!(verdict);
        meta["viewRows"] = json!(rows.len());
        let view = View {
            cols: crate::program::shape(&plan).ok(),
            meta,
            rows,
        };
        let result = view.page(0)?;
        let charge = view.charge();
        if charge > self.view_limit {
            return Err(Error(
                "VIEW_BUDGET",
                "Narrow the projection or take fewer rows.",
            ));
        }
        Ok((result, view, charge))
    }
    fn install_views(&mut self, views: Vec<View>, charge: usize) {
        debug_assert!(views.len() <= 8 && charge <= self.view_limit);
        while self.views.len() + views.len() > 8 || self.view_charged + charge > self.view_limit {
            if let Some(old) = self.views.pop_front() {
                self.view_charged -= old.charge()
            } else {
                break;
            }
        }
        self.serial += views.len() as u64;
        self.view_charged += charge;
        self.views.extend(views);
    }
    fn query(&mut self, id: u64, plan: Plan) -> Result<Value> {
        let (page, view, charge) = self.prepare_view(id, plan, self.serial + 1, false)?;
        self.install_views(vec![view], charge);
        Ok(page)
    }

    fn batch(&mut self, id: u64, mut plans: Vec<Plan>) -> Result<Value> {
        glint::validate(&plans)?;
        if plans.len() == 1 {
            return self.query(id, plans.remove(0));
        }
        let mut output = self.run(id)?.summary();
        let mut results = Vec::new();
        let mut staged = Vec::with_capacity(plans.len());
        let mut charge = 0usize;
        for plan in plans {
            let (page, view, bytes) =
                self.prepare_view(id, plan, self.serial + 1 + staged.len() as u64, false)?;
            charge = charge.checked_add(bytes).ok_or(INPUT)?;
            if charge > self.view_limit {
                return Err(Error(
                    "VIEW_BUDGET",
                    "The whole batch must fit together. Reduce projected fields, rows, or the number of queries.",
                ));
            }
            staged.push(view);
            if page["status"] == "partial" {
                output["status"] = json!("partial")
            }
            if page["verdict"] == "fail"
                || (page["verdict"] == "unknown" && output["verdict"] != "fail")
            {
                output["verdict"] = page["verdict"].clone();
            }
            results.push(
                json!({"ref":page["ref"],"source":page["source"],"matched":page["matched"],
                "viewRows":page["viewRows"],"unknown":page["unknown"],"verdict":page["verdict"],"sourceStatus":page["sourceStatus"],"sourceComplete":page["sourceComplete"],"completenessBasis":page["completenessBasis"],
                "first":page["rows"][0],"truncated":page["viewRows"].as_u64().unwrap_or(0)>1}),
            );
        }
        output["results"] = json!(results);
        if output.to_string().len() >= 8192 {
            for result in output["results"].as_array_mut().ok_or(SCHEMA)? {
                result.as_object_mut().ok_or(SCHEMA)?.remove("first");
                result["previewOmitted"] = json!(true);
                result["truncated"] = json!(result["viewRows"].as_u64().unwrap_or(0) > 0);
            }
        }
        if output.to_string().len() >= 8192 {
            return Err(Error("OUTPUT_LIMIT", "Narrow batch query projections."));
        }
        self.install_views(staged, charge);
        Ok(output)
    }

    // CSP Audits or V8 coverage is an explicit one-shot isolated launch. There is
    // never a second independent browser connection between navigation and
    // sealing, so all frame/target lifecycle packets stay in this guard.
    fn verify_isolated_observation(&mut self, sid: &str) -> Result<()> {
        let tree = self.call(Some(sid), "Page.getFrameTree", json!({}));
        let targets = self.call(None, "Target.getTargets", json!({}));
        let a = self
            .policy_issues
            .as_mut()
            .ok_or(crate::policy_issues::SCOPE)?;
        match (tree, targets) {
            (Ok(tree), Ok(targets)) => a.verify(&tree, &targets),
            _ => a.invalidate("Isolated observation scope refused: final identity query failed."),
        }
        Ok(())
    }
    fn finish_policy_issues(&mut self, report: bool) -> Result<Option<Value>> {
        let Some(policy) = self.policy_issues.as_ref() else {
            if report {
                return Err(crate::policy_issues::SCOPE);
            }
            return Ok(None);
        };
        if policy.finished {
            if !policy.cleanup {
                return Err(crate::policy_issues::CLEANUP);
            }
            return if report {
                Ok(Some(if let Some(v) = &policy.sealed {
                    v.clone()
                } else {
                    policy.summary()?
                }))
            } else {
                Ok(None)
            };
        }
        let sid = policy.sid.clone();
        let spec = policy.coverage.clone();
        if let Some(spec) = &spec
            && report
        {
            // Refuse a known scope loss before requesting any profiler reply.
            self.verify_isolated_observation(&sid)?;
            if self.policy_issues.as_ref().is_some_and(|a| !a.invalid) {
                let raw = self.call(Some(&sid), "Profiler.takePreciseCoverage", json!({}));
                let reduced = raw.and_then(|v| spec.reduce(&v));
                self.policy_issues
                    .as_mut()
                    .ok_or(crate::policy_issues::SCOPE)?
                    .coverage_result = Some(reduced);
            }
        }
        let domains = if spec.is_some() {
            let stopped = self
                .call(Some(&sid), "Profiler.stopPreciseCoverage", json!({}))
                .is_ok();
            let disabled = self.call(Some(&sid), "Profiler.disable", json!({})).is_ok();
            stopped && disabled
        } else {
            self.call(Some(&sid), "Audits.disable", json!({})).is_ok()
        };
        if report {
            self.verify_isolated_observation(&sid)?;
        }
        // Keep discovery through the final checks, then remove only our
        // target session and browser-level subscription on this private CDP.
        if let Some(a) = self.policy_issues.as_mut() {
            a.expect_detach();
        }
        let detached = self
            .call(None, "Target.detachFromTarget", json!({"sessionId":sid}))
            .is_ok();
        if detached && let Some(a) = self.policy_issues.as_mut() {
            a.end_delivery();
        }
        let undiscovered = self
            .call(None, "Target.setDiscoverTargets", json!({"discover":false}))
            .is_ok();
        let a = self
            .policy_issues
            .as_mut()
            .ok_or(crate::policy_issues::SCOPE)?;
        a.finished = true;
        a.cleanup = domains && detached && undiscovered;
        if !a.cleanup {
            return Err(crate::policy_issues::CLEANUP);
        }
        if !report {
            return Ok(None);
        }
        let v = a.summary()?;
        a.sealed = Some(v.clone());
        Ok(Some(v))
    }
    pub fn execute(&mut self, args: &[String]) -> Result<Value> {
        self.expire();
        let a = args.iter().map(String::as_str).collect::<Vec<_>>();
        if let Some(observation) = &self.policy_issues {
            let allowed = match a.as_slice() {
                ["issues"] => observation.coverage.is_none(),
                ["coverage"] => observation.coverage.is_some(),
                ["status" | "detach" | "pages"] | ["pages", "0"] => true,
                _ => false,
            };
            if !allowed {
                return Err(crate::policy_issues::SCOPE);
            }
        }
        match a.as_slice() {
            ["issues" | "coverage"] => self
                .finish_policy_issues(true)?
                .ok_or(crate::policy_issues::SCOPE),
            ["pages"] | ["pages", _] => {
                let offset = number(a.get(1).copied().unwrap_or("0"))?;
                let pages = self.pages()?;
                let mut v = View {
                    cols: None,
                    meta: json!({"status":"ok","matched":pages.len()}),
                    rows: pages,
                }
                .page(offset)?;
                v["pages"] = v["rows"].take();
                if let Some(map) = v.as_object_mut() {
                    map.remove("rows");
                }
                Ok(v)
            }
            ["bind", target] => {
                if self.active.is_some() {
                    return Err(BUSY);
                }
                let origin = self.origin(target)?;
                self.binding = Some((target.to_string(), origin.clone()));
                Ok(json!({"status":"ok","target":target,"origin":origin}))
            }
            ["accessibility", selector] => {
                self.inspect_bound(|b, s, o| crate::accessibility::inspect(b, s, o, selector, None))
            }
            ["accessibility", selector, "--in-open-shadow", host] => {
                self.inspect_bound(|b, s, o| {
                    crate::accessibility::inspect(b, s, o, selector, Some(host))
                })
            }
            ["visibility", selector] => {
                self.inspect_bound(|b, s, o| crate::inspect::visibility(b, s, o, selector))
            }
            ["hit-test", selector] => {
                self.inspect_bound(|b, s, o| crate::inspect::hit_test(b, s, o, selector, None))
            }
            ["hit-test", selector, "--suspect", suspect] => self.inspect_bound(|b, s, o| {
                crate::inspect::hit_test(b, s, o, selector, Some(suspect))
            }),
            ["element-snapshot", label, selector] => self.element_snapshot(label, selector, None),
            ["element-snapshot", label, selector, "--suspect", suspect] => {
                self.element_snapshot(label, selector, Some(suspect))
            }
            ["storage-snapshot", kind, key] => self.storage_snapshot(kind, key, false),
            ["storage-snapshot", kind, key, "--integer"] => self.storage_snapshot(kind, key, true),
            ["storage-snapshot", _, _, "--json", _] => Err(Error(
                "VALUES_NOT_GRANTED",
                "JSON storage reads require --allow-projected-values and an explicit key/shape.",
            )),
            [
                "storage-snapshot",
                kind,
                key,
                "--json",
                raw,
                "--allow-projected-values",
            ] => self.storage_json(kind, key, raw),
            ["storage-diff", a, b] => self.storage_diff(a, b, false),
            ["storage-diff", a, b, "--allow-projected-values"] => self.storage_diff(a, b, true),
            ["start", s, "--stream", p] => self.start_stream(number(s)?, p, None, None),
            ["start", s, "--stream", p, "--allow-query-metadata"] => {
                self.start_query_metadata_stream(number(s)?, p)
            }
            ["start", s, "--stream", p, "--json-id", k] => {
                self.start_stream(number(s)?, p, Some(k), None)
            }
            ["start", s, "--correlate", endpoint, id] => self.start_stream(
                number(s)?,
                endpoint,
                Some("op"),
                Some(id.parse().map_err(|_| INPUT)?),
            ),
            ["correlate", id] => crate::correlation::report(self.run(number(id)?)?),
            ["start", s, "--worker-http", path] => self.start_worker_http(number(s)?, path),
            ["source-stack", run] | ["source-stack", run, _] => {
                let id = number(run)?;
                let r = self.run(id)?;
                let offset = args
                    .get(2)
                    .map(|s| s.parse::<usize>().map_err(|_| INPUT))
                    .transpose()?
                    .unwrap_or(0);
                let mut report =
                    r.source_stack
                        .as_ref()
                        .ok_or(MISSING)?
                        .report(id, offset, r.partial())?;
                report["networkEvidence"] = r.source_stack_network();
                report["businessVerdict"] = json!("unknown");
                report["relationship"] = json!(
                    "Same authorized observation window only; no causal association or persistence claim. Verify application and server independently."
                );
                Ok(report)
            }
            ["worker-http", run] | ["worker-http", run, _] => {
                let id = number(run)?;
                let r = self.run(id)?;
                let offset = a
                    .get(2)
                    .map(|s| s.parse::<usize>().map_err(|_| INPUT))
                    .transpose()?
                    .unwrap_or(0);
                r.worker_http
                    .as_ref()
                    .ok_or(MISSING)?
                    .report(id, offset, r.partial())
            }
            ["start", s, "--targets"] => self.start_targets(number(s)?, false),
            ["start", s, "--targets", "--nested"] => self.start_targets(number(s)?, true),
            ["sandbox-open", url, ttl] => self.open_control(url, number(ttl)?),
            ["sandbox", rest @ ..] => self.control_action(rest),
            ["record-snapshot", "idb", db, store, key] => {
                self.record_snapshot("idb-record", db, store, key, None)
            }
            ["record-snapshot", "idb", db, store, key, "--field", field] => {
                self.record_snapshot("idb-record", db, store, key, Some(field))
            }
            ["record-snapshot", "cache", cache, path, "--field", field] => {
                self.record_snapshot("cache-record", cache, "", path, Some(field))
            }
            ["start"] => self.start(60, None, None),
            ["start", s] => self.start(number(s)?, None, None),
            ["start", s, "--sources", source] => {
                self.start_selective(number(s)?, Sources::parse(source)?)
            }
            ["capture-arm", key, target, origin, ttl, source] => {
                let sources = if *source == "both" {
                    Sources::Both
                } else {
                    Sources::parse(source)?
                };
                self.arm_ticket(ticket_key(key)?, target, origin, number(ttl)?, sources)
            }
            ["glint-investigation-plan", text] => {
                if text.len() > 4096 {
                    return Err(INPUT);
                }
                let c = match crate::glint_script::compile(text) {
                    Ok(v) => v,
                    Err(e) => return Ok(e.json()),
                };
                c.investigation_ir()?;
                Ok(c.describe(false))
            }
            ["capture-plan-arm", key, target, origin, max, allowed, text] => {
                let sources = if *allowed == "both" {
                    Sources::Both
                } else {
                    Sources::parse(allowed)?
                };
                self.ticket_plan_arm(
                    ticket_key(key)?,
                    target,
                    origin,
                    number(max)?,
                    sources,
                    text,
                )
            }
            ["capture-plan-status", key] => self.plan_status(ticket_key(key)?),
            ["capture-plan-watch", key] => self.plan_watch(ticket_key(key)?),
            ["capture-plan-program", key] => self.plan_program(ticket_key(key)?),
            [
                op @ ("capture-status" | "capture-stop" | "capture-cancel"),
                key,
            ] => self.ticket_action(ticket_key(key)?, op),
            ["start", s, "--read-code", path] => self.start(number(s)?, Some(path), None),
            ["start", s, "--response-match", route, field, expected] => {
                let check = crate::response_match::ResponseMatch::new(field, expected)?;
                self.start(number(s)?, Some(route), None)?;
                let r = self.active.as_mut().ok_or(MISSING)?;
                r.response_match = Some(check);
                Ok(r.summary())
            }
            ["start", s, "--include-origin", origin] => self.start(number(s)?, None, Some(origin)),
            ["start", s, "--error-context", raw] => self.start_error_context(number(s)?, raw),
            [op @ ("stop" | "cancel"), id] => {
                let id = number(id)?;
                if self.run(id)?.end.is_some() {
                    return Ok(self.run(id)?.summary());
                }
                self.finish(if *op == "stop" { "done" } else { "cancelled" })
            }
            ["status"] => Ok(
                json!({"status":"ok","binding":self.binding,"cdpCalls":self.browser.calls,
                "sandbox":self.owned.as_ref().map(control::Lease::brief),"lastSandbox":self.last_control,"viewChargedBytes":self.view_charged,"viewByteLimit":self.view_limit,
                "runByteLimit":self.run_limit,"connectionFailed":self.browser.broken,"runs":self.history.iter().chain(&self.active).map(Run::summary).collect::<Vec<_>>()}),
            ),
            ["export", id] => self.export(number(id)?),
            ["projected-response", id] => self.projected_response(number(id)?),
            ["projected-console", id] => self.projected_console(number(id)?),
            ["compare", old, new] => self.compare(number(old)?, number(new)?),
            ["watch-open", id, ttl, spec] => {
                let id: u64 = number(id)?;
                let r = self.active.as_ref().filter(|r| r.id == id).ok_or(MISSING)?;
                self.watches.open(r, number(ttl)?, spec)
            }
            ["watch-list"] => Ok(self.watches.list()),
            ["watch-status", id] => self.watches.get(id, false),
            ["watch-cancel", id] => self.watches.get(id, true),
            ["glint-catalog", policy] => match *policy {
                "metadata" => Ok(crate::glint_script::ad_hoc_catalog(false)),
                "projected" => Ok(crate::glint_script::ad_hoc_catalog(true)),
                _ => Ok(crate::glint_script::ScopedSources::parse(policy)?.catalog()),
            },
            ["glint-program", id, policy, text] => {
                let n = number(id)?;
                if self.run(n)?.end.is_none() {
                    return Err(Error(
                        "SEAL_FIRST",
                        "Stop the capture before composing a frozen evidence program.",
                    ));
                }
                if text.len() > 4096 {
                    return Err(INPUT);
                }
                let scoped = if matches!(*policy, "metadata" | "projected") {
                    None
                } else {
                    Some(crate::glint_script::ScopedSources::parse(policy)?)
                };
                let c = match crate::glint_script::compile(text) {
                    Ok(v) => v,
                    Err(e) => return Ok(e.json()),
                };
                let ir = if let Some(scope) = &scoped {
                    scope.validate(&c)?
                } else {
                    c.ad_hoc(*policy == "projected")?
                };
                // The only executable form is the existing sealed program endpoint.
                let mut result =
                    self.execute(&["program".into(), id.to_string(), ir.to_string()])?;
                if let Some(scope) = scoped {
                    // Do not publish the legacy run-wide source inventory to a
                    // reader explicitly granted only selected sources.
                    result
                        .as_object_mut()
                        .ok_or(INPUT)?
                        .remove("metadataSourceBasis");
                    result["scopedSources"] = json!(scope.names());
                    result["businessVerdict"] = json!("unknown");
                }
                Ok(result)
            }
            ["program", id, text] => {
                let id = number(id)?;
                let run = self.run(id)?;
                if run.end.is_none() {
                    return Err(Error(
                        "SEAL_FIRST",
                        "Stop the capture before composing a frozen evidence program.",
                    ));
                }
                let mut report = crate::program::execute(
                    id,
                    text,
                    self.view_limit,
                    |plan| {
                        let (_, v, _) = self.prepare_view(id, plan, self.serial + 1, true)?;
                        Ok((
                            v.rows,
                            v.meta["sourceStatus"] == "ok",
                            v.meta["completenessBasis"]
                                .as_str()
                                .unwrap_or("incomplete")
                                .to_owned(),
                        ))
                    },
                    |key| {
                        if let Some(imported) =
                            self.element_snapshots.import(&self.prefix, key, run)
                        {
                            return imported;
                        }
                        if let Some(imported) = self.import_storage(key, run) {
                            return imported;
                        }
                        let n = key
                            .strip_prefix(&self.prefix)
                            .and_then(|s| s.parse::<u64>().ok())
                            .ok_or(STALE)?;
                        let v = self
                            .views
                            .iter()
                            .find(|v| v.meta["ref"] == key)
                            .ok_or(if n <= self.serial { EVICTED } else { STALE })?;
                        if v.meta["run"] != id {
                            return Err(Error(
                                "SCOPE_MISMATCH",
                                "Compose only views from this same frozen run.",
                            ));
                        }
                        let cols = v.cols.clone().ok_or(Error(
                            "PROGRAM_REF",
                            "Use an aggregate or select scalar fields followed by take (up to 32).",
                        ))?;
                        if v.rows.len() > 32 {
                            return Err(INPUT);
                        }
                        Ok(crate::program::Imported {
                            source: v.meta["source"].as_str().ok_or(INPUT)?.to_owned(),
                            cols,
                            rows: v.rows.clone(),
                            known: v.meta["sourceStatus"] == "ok"
                                && v.meta["state"] == "done"
                                && v.meta["windowCovered"] != false,
                            requires_values: v.meta["source"] == crate::projected_rows::SOURCE,
                        })
                    },
                )?;
                report["runStatus"] = json!(if run.partial() { "partial" } else { "ok" });
                report["metadataSourceBasis"] = json!({
                    "network.requests":crate::evidence_source::legacy_basis(run,"network.requests"),
                    "console.events":crate::evidence_source::legacy_basis(run,"console.events"),
                    "transport.messages":crate::evidence_source::legacy_basis(run,"transport.messages"),
                    "transport.channels":crate::evidence_source::legacy_basis(run,"transport.channels")
                });
                if run.partial() {
                    report["status"] = json!("partial");
                }
                Ok(report)
            }
            ["query", id, q] => {
                if matches!(
                    crate::glint_script::first_form(q),
                    "let" | "allow" | "assert" | "return" | "watch" | "project" | "investigate"
                ) {
                    let compiled = match crate::glint_script::compile(q) {
                        Ok(v) => v,
                        Err(e) => return Ok(e.json()),
                    };
                    // Exact same read-only sealed program entry as `run RUN FILE`.
                    // `request("run", ...)` rejects watch/project/investigation;
                    // this familiar query command acquires no new action authority.
                    self.execute(&compiled.request("run", id)?)
                } else {
                    self.batch(number(id)?, glint::program(q)?)
                }
            }
            ["batch", id, q] => {
                self.batch(number(id)?, serde_json::from_str(q).map_err(|_| INPUT)?)
            }
            ["plan", id, q] => self.query(number(id)?, serde_json::from_str(q).map_err(|_| INPUT)?),
            ["inspect", "errors", id] => {
                // A fixed, bounded metadata-only composition. It uses the same
                // program checks: uncollected or incomplete sources stay unknown.
                let text = "let http = network.requests | where status >= 400 | count\nlet failed = network.requests | where outcome == \"failed\" | count\nlet logs = console.events | where level == \"error\" | count\nlet exceptions = console.events | where level == \"exception\" | count\nreturn {httpErrors:http.count,transportFailures:failed.count,consoleErrors:logs.count,consoleExceptions:exceptions.count}";
                let mut report = self.execute(&[
                    "glint-program".into(),
                    id.to_string(),
                    "metadata".into(),
                    text.into(),
                ])?;
                report["preset"] = json!("errors");
                self.inspection_followup(number(id)?, &mut report);
                Ok(report)
            }
            ["inspect", kind @ ("failed-requests" | "console-errors"), id] => {
                let (text, labels) = match *kind {
                    "failed-requests" => (
                        "network.requests | where status >= 400 | select seq,method,path,status,durationMs,outcome | take 10\n\nnetwork.requests | where outcome == \"failed\" | select seq,method,path,status,failureKind,corsError,blockedReason,outcome | take 10",
                        ["httpErrorResponses", "transportFailures"],
                    ),
                    _ => (
                        "console.events | where level == \"error\" | select seq,level,source,stackIncomplete | take 10\n\nconsole.events | where level == \"exception\" | select seq,level,source,stackIncomplete | take 10",
                        ["errors", "exceptions"],
                    ),
                };
                let mut report = self.batch(self.sealed_inspection(id)?, glint::program(text)?)?;
                if let Some(results) = report["results"].as_array_mut() {
                    for (result, label) in results.iter_mut().zip(labels) {
                        result["kind"] = json!(label);
                    }
                }
                report["preset"] = json!(kind);
                self.inspection_followup(number(id)?, &mut report);
                Ok(report)
            }
            ["inspect", "http-errors", id] => {
                let mut report = self.query(self.sealed_inspection(id)?, glint::parse("network.requests | where status >= 400 | select seq,method,path,status,durationMs,outcome | take 10")?)?;
                report["preset"] = json!("http-errors");
                Ok(report)
            }
            ["inspect", "slow-requests", id] | ["inspect", "slow-requests", id, _] => {
                let min: u64 = number(a.get(3).copied().unwrap_or("0"))?;
                if min > 300000 {
                    return Err(Error(
                        "DURATION_LIMIT",
                        "Use traceglint inspect slow-requests RUN MIN_MS with 0..300000 milliseconds.",
                    ));
                }
                let text = format!(
                    "network.requests | where durationMs >= {min} | sort durationMs desc | select seq,method,path,status,durationMs,outcome | take 10"
                );
                let mut report = self.query(self.sealed_inspection(id)?, glint::parse(&text)?)?;
                report["preset"] = json!("slow-requests");
                report["minimumMs"] = json!(min);
                Ok(report)
            }
            ["inspect", key] | ["inspect", key, _] => {
                let n = key
                    .strip_prefix(&self.prefix)
                    .and_then(|s| s.parse::<u64>().ok())
                    .ok_or(STALE)?;
                if n == 0 || n > self.serial {
                    return Err(STALE);
                }
                self.views
                    .iter()
                    .find(|v| v.meta["ref"] == *key)
                    .ok_or(EVICTED)?
                    .page(number(a.get(2).copied().unwrap_or("0"))?)
            }
            ["detach"] => {
                self.finish_policy_issues(false)?;
                if self.owned.is_some() {
                    self.close_control("runtime-detached")?;
                }
                let last = if self.active.is_some() {
                    Some(self.finish("cancelled")?)
                } else {
                    None
                };
                Ok(
                    json!({"status":if last.as_ref().is_some_and(|v|v["cleanup"]!=true){"partial"}else{"ok"},"last":last,"released":"runtime","browserClosed":false}),
                )
            }
            _ => Err(INPUT),
        }
    }
}

fn number<T: std::str::FromStr>(s: &str) -> Result<T> {
    s.parse().map_err(|_| INPUT)
}

#[cfg(test)]
mod arm_tests {
    use super::*;
    #[test]
    fn network_only_needs_stable_document_not_runtime_context() {
        let origin = "http://localhost:3000";
        let a = json!({"id":"f","loaderId":"a","url":"http://localhost:3000/"});
        let mut r = Run::new(
            1,
            "target".into(),
            "session".into(),
            origin.into(),
            "f".into(),
            Duration::from_secs(1),
        );
        r.sources = Sources::Network;
        assert!(arm_boundary(&a, &a, origin, &r).is_ok());
        let b = json!({"id":"f","loaderId":"b","url":"http://localhost:3000/"});
        assert!(arm_boundary(&a, &b, origin, &r).is_err());
        r.sources = Sources::Console;
        assert!(arm_boundary(&a, &a, origin, &r).is_err());
    }
    #[test]
    fn refuses_changed_or_missing_document_and_context() {
        let origin = "http://localhost:3000";
        let a = json!({"id":"f","loaderId":"a","url":"http://localhost:3000/"});
        let mut r = Run::new(
            1,
            "target".into(),
            "session".into(),
            origin.into(),
            "f".into(),
            Duration::from_secs(1),
        );
        assert!(arm_boundary(&a, &a, origin, &r).is_err());
        r.context = Some(1);
        assert!(arm_boundary(&a, &a, origin, &r).is_ok());
        for b in [
            json!({"id":"f","loaderId":"b","url":"http://localhost:3000/"}),
            json!({"id":"f","loaderId":"a","url":"http://localhost:3001/"}),
            json!({"id":"f","url":"http://localhost:3000/"}),
        ] {
            assert!(arm_boundary(&a, &b, origin, &r).is_err());
        }
        r.epoch = 2;
        assert!(arm_boundary(&a, &a, origin, &r).is_err());
    }
}
