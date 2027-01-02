//! Native stdio transport for one operator-granted investigation. Capture,
//! authorization, ticket fencing and Glint evaluation remain in the daemon.
use serde::Deserialize;
use serde_json::{Map, Value, json};
use sha2::{Digest, Sha256};
use std::{
    env, fs,
    io::{self, BufRead, Read, Write},
    path::{Path, PathBuf},
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
        mpsc,
    },
    thread,
    time::{Duration, Instant},
};
use uuid::Uuid;
mod mcp_evidence;
use mcp_evidence::{frozen_program, summary, witness};

const INVALID: &str = "INVALID_EVIDENCE";
const CONFIG: &str = "INVALID_CONFIGURATION";
const SAFE: u64 = 9_007_199_254_740_991;
type R<T> = Result<T, Fault>;
#[derive(Debug)]
struct Fault {
    code: &'static str,
    location: Option<Value>,
    hint: Option<&'static str>,
}
impl From<&'static str> for Fault {
    fn from(code: &'static str) -> Self {
        Self {
            code,
            location: None,
            hint: None,
        }
    }
}
fn native_error(v: &Value) -> Fault {
    let code = match v["code"].as_str() {
        Some("CONTROL_BUSY") => "CONTROL_BUSY",
        Some("NOT_CAPTURED") => "NOT_CAPTURED",
        Some("STALE_REF") => "STALE_REF",
        Some("EVICTED") => "EVICTED",
        Some("DISCONNECTED") => "DISCONNECTED",
        Some("IPC_ERROR") => "IPC_ERROR",
        Some("TIMEOUT") => "TIMEOUT",
        Some("CAPTURE_GAP") => "CAPTURE_GAP",
        Some("PERMISSION_DENIED") => "PERMISSION_DENIED",
        Some("INVALID_INPUT") => "INVALID_INPUT",
        Some("TYPE_ERROR") => "TYPE_ERROR",
        Some("EVIDENCE_GAP") => "EVIDENCE_GAP",
        Some("OUTPUT_LIMIT") => "OUTPUT_LIMIT",
        Some("SEAL_FIRST") => "SEAL_FIRST",
        Some("PROGRAM_REF") => "PROGRAM_REF",
        Some("PROGRAM_BUDGET") => "PROGRAM_BUDGET",
        Some("SCOPE_MISMATCH") => "SCOPE_MISMATCH",
        Some("VALUES_NOT_GRANTED") => "VALUES_NOT_GRANTED",
        Some("PROJECTION_LIMIT") => "PROJECTION_LIMIT",
        Some("GLINT_FORM") => "GLINT_FORM",
        Some("GLINT_SYNTAX") => "GLINT_SYNTAX",
        Some("GLINT_LIMIT") => "GLINT_LIMIT",
        Some("GLINT_DURATION") => "GLINT_DURATION",
        Some("GLINT_SOURCE") => "GLINT_SOURCE",
        Some("VIEW_NOT_GRANTED") => "VIEW_NOT_GRANTED",
        Some("UNKNOWN_SOURCE") => "UNKNOWN_SOURCE",
        Some("INVESTIGATION_USED") => "INVESTIGATION_USED",
        Some("INVESTIGATION_BUDGET") => "INVESTIGATION_BUDGET",
        Some("CLEANUP_INCOMPLETE") => "CLEANUP_INCOMPLETE",
        Some("AMBIGUOUS_TARGET") => "AMBIGUOUS_TARGET",
        Some("WATCH_BUDGET") => "WATCH_BUDGET",
        _ => "CLI_ERROR",
    };
    let location = match (v["line"].as_u64(), v["column"].as_u64()) {
        (Some(l @ 1..=8193), Some(c @ 1..=8193)) => Some(json!({"line":l,"column":c})),
        _ => None,
    };
    // Only fixed product-authored guidance, never raw daemon/page text. Exact
    // trusted diagnostic shapes choose a bounded hint; unrecognized text is
    // not returned even for a known error code.
    let hint = match code {
        "GLINT_SYNTAX"
            if v["next"].as_str()
                == Some(
                    "Use binding.field or binding[2].field; for bounded grouped returns use rows(binding,8,bucket,count) with explicit columns, not a bare binding.",
                ) =>
        {
            Some(
                "Return binding.field or rows(binding,8,column1,column2) with explicit columns (grouped rows: bucket,count), never a bare binding.",
            )
        }
        "GLINT_SYNTAX" => Some(
            "Check the reported location; quote JSON strings once, use | between steps, and use rows(binding,8,columns) for bounded returned rows. AND joins where filters; OR is unsupported.",
        ),
        "TYPE_ERROR" => Some(
            "Check the granted field catalog and literal types; network path/status/outcome are metadata, not raw URL/headers/messages. For HTTP errors use status >= 400, not outcome == \"failed\".",
        ),
        "PROGRAM_REF" => Some(
            "Reference an earlier binding and explicitly selected scalar field; use rows(binding,8,columns) for rows.",
        ),
        "PROGRAM_BUDGET" => Some(
            "Use 1-4 lets with bounded terminals (count/group/first fields or select fields | take N) and smaller return shapes. Each let starts from a granted source; reference earlier scalar fields, not a binding as a source. A returned rows(binding,N,...) list is at most 16.",
        ),
        "GLINT_LIMIT" => Some(
            "Narrow the program at the reported location. At most 16 rows per returned rows(binding,N,...) list (32 is internal binding capacity), 8 columns, and 4 lets/assertions.",
        ),
        _ => None,
    };
    Fault {
        code,
        location,
        hint,
    }
}
fn status(v: &Value) -> R<&str> {
    match v["status"].as_str() {
        Some(s @ ("ok" | "partial")) => Ok(s),
        _ => Err(INVALID.into()),
    }
}
fn uint(v: &Value) -> R<u64> {
    v.as_u64().filter(|n| *n <= SAFE).ok_or(INVALID.into())
}
fn positive(v: &Value) -> R<u64> {
    let n = uint(v)?;
    if n == 0 { Err(INVALID.into()) } else { Ok(n) }
}
fn boolean(v: &Value) -> R<bool> {
    v.as_bool().ok_or(INVALID.into())
}
fn select_ints(v: &Value, keys: &[&str]) -> R<Value> {
    let mut out = Map::new();
    for k in keys {
        out.insert((*k).into(), uint(&v[*k])?.into());
    }
    Ok(Value::Object(out))
}
fn sealed_state(v: &Value) -> bool {
    matches!(
        v.as_str(),
        Some("done" | "cancelled" | "expired" | "target_closed" | "scope_changed" | "disconnected")
    )
}
fn ident(v: &str, max: usize) -> bool {
    !v.is_empty()
        && v.len() <= max
        && v.as_bytes()[0].is_ascii_alphabetic()
        && v.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
        && !matches!(v, "prototype" | "constructor")
}
fn result_shape(v: &Value, depth: usize) -> bool {
    if depth > 9 {
        return false;
    }
    match v {
        Value::Null | Value::Bool(_) => true,
        Value::Number(n) => n
            .as_f64()
            .is_some_and(|x| x.is_finite() && (x.fract() != 0. || x.abs() <= SAFE as f64)),
        Value::String(s) => s.len() <= 2048,
        Value::Array(a) => a.len() <= 64 && a.iter().all(|x| result_shape(x, depth + 1)),
        Value::Object(o) => {
            o.len() <= 32
                && o.iter()
                    .all(|(k, v)| ident(k, 64) && result_shape(v, depth + 1))
        }
    }
}
#[derive(Debug, Clone, Copy, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
enum Sources {
    Both,
    Network,
    Console,
}
impl Sources {
    fn label(self) -> &'static str {
        match self {
            Self::Both => "both",
            Self::Network => "network",
            Self::Console => "console",
        }
    }
    fn network(self) -> bool {
        self != Self::Console
    }
    fn console(self) -> bool {
        self != Self::Network
    }
    fn json(self) -> Value {
        json!({"network":self.network(),"console":self.console()})
    }
    fn permits(self, other: Self) -> bool {
        self == Self::Both || self == other
    }
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Grant {
    schema: String,
    executable: String,
    sha256: String,
    target_id: String,
    origin: String,
    sources: Sources,
    max_seconds: u64,
    #[serde(default)]
    allow_ad_hoc_program: bool,
}
// Exact canonical local paths, never UNC/device paths, symlink parents, lexical
// traversal or an alternate executable. The host chooses these paths at startup.
fn canonical(path: &str) -> R<PathBuf> {
    let p = Path::new(path);
    if path.len() > 4096
        || !p.is_absolute()
        || path.starts_with(r"\\")
        || path.starts_with("//")
        || p.components().any(|c| {
            matches!(
                c,
                std::path::Component::ParentDir | std::path::Component::CurDir
            )
        })
    {
        return Err(CONFIG.into());
    }
    if !fs::symlink_metadata(p).map_err(|_| CONFIG)?.is_file() {
        return Err(CONFIG.into());
    }
    let full = p.canonicalize().map_err(|_| CONFIG)?;
    #[cfg(windows)]
    {
        let normalized = full
            .to_str()
            .and_then(|s| s.strip_prefix(r"\\?\"))
            .ok_or(CONFIG)?;
        if normalized != path || normalized.starts_with("UNC\\") {
            return Err(CONFIG.into());
        }
    }
    #[cfg(not(windows))]
    if full != p {
        return Err(CONFIG.into());
    }
    Ok(full)
}
fn manifest_bytes(path: &str) -> R<Vec<u8>> {
    if !path.to_ascii_lowercase().ends_with(".json") {
        return Err(CONFIG.into());
    }
    let mut bytes = Vec::new();
    let f = fs::File::open(canonical(path)?).map_err(|_| CONFIG)?;
    let len = f.metadata().map_err(|_| CONFIG)?.len();
    if !(1..=8192).contains(&len) {
        return Err(CONFIG.into());
    }
    f.take(8193).read_to_end(&mut bytes).map_err(|_| CONFIG)?;
    if bytes.len() as u64 != len {
        return Err(CONFIG.into());
    }
    Ok(bytes)
}
fn load(path: &str) -> R<Grant> {
    let g: Grant = serde_json::from_slice(&manifest_bytes(path)?).map_err(|_| CONFIG)?;
    let u = url::Url::parse(&g.origin).map_err(|_| CONFIG)?;
    if g.schema != "traceglint.mcp.investigation.v1"
        || !(1..=60).contains(&g.max_seconds)
        || g.target_id.is_empty()
        || g.target_id.len() > 128
        || !g
            .target_id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
        || !matches!(u.scheme(), "http" | "https")
        || !matches!(u.host_str(), Some("127.0.0.1" | "localhost" | "[::1]"))
        || u.origin().ascii_serialization() != g.origin
        || g.sha256.len() != 64
        || !g
            .sha256
            .bytes()
            .all(|b| b.is_ascii_digit() || matches!(b, b'a'..=b'f'))
    {
        return Err(CONFIG.into());
    }
    pin_executable(&g.executable, &g.sha256)?;
    Ok(g)
}
fn pin_executable(executable: &str, sha256: &str) -> R<()> {
    if sha256.len() != 64
        || !sha256
            .bytes()
            .all(|b| b.is_ascii_digit() || matches!(b, b'a'..=b'f'))
    {
        return Err(CONFIG.into());
    }
    let pinned = canonical(executable)?;
    if pinned
        != env::current_exe()
            .map_err(|_| CONFIG)?
            .canonicalize()
            .map_err(|_| CONFIG)?
    {
        return Err("BINARY_MISMATCH".into());
    }
    let f = fs::File::open(pinned).map_err(|_| "INVALID_BINARY")?;
    let len = f.metadata().map_err(|_| "INVALID_BINARY")?.len();
    if !(1..=64 * 1024 * 1024).contains(&len) {
        return Err("INVALID_BINARY".into());
    }
    let mut hash = Sha256::new();
    let mut n = 0u64;
    let mut f = f.take(64 * 1024 * 1024 + 1);
    let mut buf = [0u8; 8192];
    loop {
        let got = f.read(&mut buf).map_err(|_| "INVALID_BINARY")?;
        if got == 0 {
            break;
        }
        n += got as u64;
        hash.update(&buf[..got]);
    }
    if n != len || data_encoding::HEXLOWER.encode(&hash.finalize()) != sha256 {
        return Err("BINARY_MISMATCH".into());
    }
    Ok(())
}
struct Investigation {
    grant: Grant,
    token: String,
    ticket: String,
    attempted: bool,
    requested: Option<u64>,
    run: Option<u64>,
    selected: Sources,
    planned: Option<Value>,
}
impl Investigation {
    fn new(grant: Grant, token: String) -> Self {
        let selected = grant.sources;
        Self {
            grant,
            token,
            ticket: Uuid::new_v4().to_string(),
            attempted: false,
            requested: None,
            run: None,
            selected,
            planned: None,
        }
    }
    // Only fixed call sites below construct wire commands. No general caller IPC.
    fn send(&self, args: &[&str]) -> R<Value> {
        let args = args.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        let v = super::send_session(
            &self.token,
            &args,
            Some(Instant::now() + Duration::from_millis(6500)),
        )
        .map_err(|e| native_error(&e.json()["error"]))?;
        if v["error"].is_object() {
            return Err(native_error(&v["error"]));
        }
        status(&v)?;
        if v["verdict"] == "unknown" && v["status"] != "partial" {
            return Err(INVALID.into());
        }
        Ok(v)
    }
    fn idle(&self) -> Value {
        json!({"schema":"traceglint.investigation-state.v1","run":null,"state":"not-started","status":"ok","cleanup":true,"epoch":null,"sources":self.selected.json(),"counts":{"requests":null,"console":null},"coverage":null})
    }
    fn state(&mut self, v: Value) -> R<Value> {
        let stat = status(&v)?;
        if v["state"] == "not-started" {
            if stat != "ok" || !v["run"].is_null() || v["cleanup"] != true || self.run.is_some() {
                return Err(INVALID.into());
            }
            return Ok(self.idle());
        }
        let id = positive(&v["run"])?;
        let cv = &v["coverage"];
        if self.requested.is_none()
            || self.run.is_some_and(|x| x != id)
            || v["target"] != self.grant.target_id
            || cv["origin"] != self.grant.origin
            || cv["ttlMs"] != self.requested.unwrap() * 1000
            || cv["sourceEnabled"] != self.selected.json()
            || cv.get("sourceStack").is_some()
            || cv.get("workerHttp").is_some()
            || ["additionalOrigin", "transport", "generations", "codePath"]
                .iter()
                .any(|k| !cv.get(*k).is_some_and(Value::is_null))
            || cv["valueGrantCount"] != 0
            || [
                "responseMatchRequested",
                "responseValueRequested",
                "consoleValueRequested",
            ]
            .iter()
            .any(|k| cv[*k] != false)
            || !(v["state"] == "armed" || sealed_state(&v["state"]))
        {
            return Err(INVALID.into());
        }
        let active = v["state"] == "armed";
        let clean = if active {
            if !v.get("cleanup").is_some_and(Value::is_null) {
                return Err(INVALID.into());
            }
            Value::Null
        } else {
            boolean(&v["cleanup"])?.into()
        };
        let coverage = select_ints(
            cv,
            &[
                "elapsedMs",
                "ttlMs",
                "dropped",
                "pending",
                "gaps",
                "excluded",
            ],
        )?;
        if stat == "ok"
            && !active
            && (v["state"] != "done"
                || clean != true
                || ["pending", "gaps", "dropped"]
                    .iter()
                    .any(|k| coverage[*k] != 0))
            || !self.selected.network() && coverage["pending"] != 0
        {
            return Err(INVALID.into());
        }
        let count = |key: &str, on: bool| -> R<Value> {
            if !on {
                return if cv.get(key).is_some_and(Value::is_null) {
                    Ok(Value::Null)
                } else {
                    Err(INVALID.into())
                };
            }
            let n = uint(&cv[key])?;
            if n > 4096 {
                return Err(INVALID.into());
            }
            Ok(n.into())
        };
        let counts = json!({"requests":count("requests",self.selected.network())?,"console":count("console",self.selected.console())?});
        let epoch = positive(&v["epoch"])?;
        self.run = Some(id);
        Ok(
            json!({"schema":"traceglint.investigation-state.v1","run":id,"state":v["state"],"status":stat,"cleanup":clean,"epoch":epoch,"sources":self.selected.json(),"counts":counts,"coverage":coverage}),
        )
    }
    fn read_state(&mut self) -> R<Value> {
        if !self.attempted {
            return Ok(self.idle());
        }
        self.state(self.send(&["capture-status", &self.ticket])?)
    }
    fn sealed(&mut self) -> R<u64> {
        let s = self.read_state()?;
        if s["state"] == "armed" {
            return Err("CONTROL_BUSY".into());
        }
        s["run"].as_u64().ok_or("NOT_CAPTURED".into())
    }
    fn arm(&mut self, secs: u64) -> R<Value> {
        if self.attempted {
            return Err("INVESTIGATION_USED".into());
        }
        if !(1..=self.grant.max_seconds).contains(&secs) {
            return Err("INVALID_INPUT".into());
        }
        self.attempted = true;
        self.requested = Some(secs);
        self.state(self.send(&[
            "capture-arm",
            &self.ticket,
            &self.grant.target_id,
            &self.grant.origin,
            &secs.to_string(),
            self.grant.sources.label(),
        ])?)
    }

    fn begin_plan(&mut self, text: &str) -> R<Value> {
        if self.attempted {
            return Err("INVESTIGATION_USED".into());
        }
        if !self.grant.allow_ad_hoc_program {
            return Err("AD_HOC_NOT_GRANTED".into());
        }
        // Same compiler as capture-plan-arm; no alternate implementation of grammar.
        let desc = traceglint::glint_script::compile(text)
            .map_err(|e| native_error(&e.json()["error"]))?
            .describe(false);
        if desc["kind"] != "investigation" {
            return Err("GLINT_FORM".into());
        }
        let picked: Sources =
            serde_json::from_value(desc["sources"].clone()).map_err(|_| INVALID)?;
        let ttl = positive(&desc["ttlSeconds"])?;
        if !self.grant.sources.permits(picked) || ttl > self.grant.max_seconds {
            return Err("PERMISSION_DENIED".into());
        }
        let plan = json!({"sources":picked.label(),"ttlSeconds":ttl,"hasWatch":boolean(&desc["hasWatch"])?});
        self.planned = Some(plan.clone());
        self.selected = picked;
        self.requested = Some(ttl);
        self.attempted = true;
        let v = self.send(&[
            "capture-plan-arm",
            &self.ticket,
            &self.grant.target_id,
            &self.grant.origin,
            &self.grant.max_seconds.to_string(),
            self.grant.sources.label(),
            text,
        ])?;
        if v["plan"] != plan {
            return Err(INVALID.into());
        }
        let s = self.state(v)?;
        if s["state"] != "armed" {
            return Err(INVALID.into());
        }
        Ok(
            json!({"capture":s,"plan":plan,"ready":true,"witness":self.witness()?,"wait":"observed"}),
        )
    }
    fn witness(&self) -> R<Value> {
        witness(
            self.send(&["capture-plan-watch", &self.ticket])?,
            self.run,
            self.planned.as_ref().ok_or("NOT_CAPTURED")?,
            self.selected,
        )
    }
    fn read_plan(&mut self, wait: u64) -> R<Value> {
        let plan = self.planned.clone().ok_or("NOT_CAPTURED")?;
        let until = Instant::now() + Duration::from_millis(wait);
        loop {
            let v = self.send(&["capture-plan-status", &self.ticket])?;
            let declared = v["plan"].clone();
            let s = self.state(v)?;
            if s["run"].is_null() || declared.is_null() {
                return Ok(
                    json!({"capture":s,"plan":plan,"ready":false,"witness":null,"wait":"not-ready"}),
                );
            }
            if declared != plan {
                return Err(INVALID.into());
            }
            let w = self.witness()?;
            if w["state"] != "armed"
                || s["state"] != "armed"
                || Instant::now() >= until
                || wait == 0
            {
                return Ok(
                    json!({"capture":s,"plan":plan,"ready":true,"witness":w,"wait":if wait>0&&w["state"]=="armed"{"caller-timeout"}else{"observed"}}),
                );
            }
            thread::sleep(
                Duration::from_millis(80).min(until.saturating_duration_since(Instant::now())),
            );
        }
    }
    fn finish(&mut self, cancel: bool) -> R<Value> {
        if !cancel && !self.attempted {
            return Err("NOT_CAPTURED".into());
        }
        self.attempted = true;
        let s = self.state(self.send(&[
            if cancel {
                "capture-cancel"
            } else {
                "capture-stop"
            },
            &self.ticket,
        ])?)?;
        if cancel || self.planned.is_none() {
            return Ok(s);
        }
        let id = s["run"].as_u64().ok_or("NOT_CAPTURED")?;
        if s["state"] == "armed" {
            return Err("NOT_CAPTURED".into());
        }
        let p = self.read_plan(0)?;
        if p["ready"] != true {
            return Err("NOT_CAPTURED".into());
        }
        let analysis = frozen_program(
            self.send(&["capture-plan-program", &self.ticket])?,
            id,
            "investigation-plan",
        )?;
        Ok(
            json!({"status":if s["status"]=="partial"||p["witness"]["status"]=="partial"||analysis["status"]=="partial"{"partial"}else{"ok"},"capture":p["capture"],"plan":p["plan"],"witness":p["witness"],"analysis":analysis}),
        )
    }
    fn summary(&mut self) -> R<Value> {
        let id = self.sealed()?;
        summary(self.send(&["export", &id.to_string()])?, id, self.selected)
    }
    fn catalog(&mut self) -> R<Value> {
        let id = self.sealed()?;
        let mut v = traceglint::glint_script::metadata_catalog();
        v["run"] = id.into();
        Ok(v)
    }
    fn glint(&mut self, text: &str) -> R<Value> {
        let id = self.sealed()?;
        frozen_program(
            self.send(&["glint-program", &id.to_string(), "metadata", text])?,
            id,
            "investigation",
        )
    }
    fn close(&mut self) -> R<()> {
        if !self.attempted {
            return Ok(());
        }
        let s = self.state(self.send(&["capture-cancel", &self.ticket])?)?;
        if s["cleanup"] != true {
            return Err("CLEANUP_INCOMPLETE".into());
        }
        Ok(())
    }
}
fn text_field(v: &Value) -> R<&str> {
    v.as_str()
        .filter(|s| !s.is_empty() && s.len() <= 4096 && !s.contains('\0'))
        .ok_or("INVALID_INPUT".into())
}
fn exact(o: &Map<String, Value>, allowed: &[&str]) -> bool {
    o.keys().all(|k| allowed.contains(&k.as_str()))
}
fn tool(inv: &mut Investigation, name: &str, args: &Value) -> R<Value> {
    let args = args.as_object().ok_or("INVALID_INPUT")?;
    let g = &inv.grant;
    match name.strip_prefix("traceglint_") {
        Some("begin_investigation") => {
            if !exact(
                args,
                if g.allow_ad_hoc_program {
                    &["seconds", "plan"]
                } else {
                    &["seconds"]
                },
            ) {
                return Err("INVALID_INPUT".into());
            }
            if let Some(plan) = args.get("plan") {
                if args.contains_key("seconds") {
                    return Err("INVALID_INPUT".into());
                }
                inv.begin_plan(text_field(plan)?)
            } else {
                let seconds = args
                    .get("seconds")
                    .map(|n| n.as_u64().ok_or("INVALID_INPUT"))
                    .transpose()?
                    .unwrap_or(g.max_seconds);
                inv.arm(seconds)
            }
        }
        Some("investigation_status") => {
            if !exact(
                args,
                if g.allow_ad_hoc_program {
                    &["waitMs"]
                } else {
                    &[]
                },
            ) {
                return Err("INVALID_INPUT".into());
            }
            let wait = args
                .get("waitMs")
                .map(|n| n.as_u64().filter(|m| *m <= 5000).ok_or("INVALID_INPUT"))
                .transpose()?;
            if inv.planned.is_some() {
                inv.read_plan(wait.unwrap_or(0))
            } else if wait.is_some() {
                Err("NOT_CAPTURED".into())
            } else {
                inv.read_state()
            }
        }
        Some("finish_investigation") if exact(args, &["mode"]) => {
            match args.get("mode").and_then(Value::as_str) {
                Some("stop") => inv.finish(false),
                Some("cancel") => inv.finish(true),
                _ => Err("INVALID_INPUT".into()),
            }
        }
        Some("investigation_summary") if args.is_empty() => inv.summary(),
        Some("investigation_glint_schema") if g.allow_ad_hoc_program && args.is_empty() => {
            inv.catalog()
        }
        Some("investigation_glint") if g.allow_ad_hoc_program && exact(args, &["source"]) => {
            inv.glint(text_field(args.get("source").ok_or("INVALID_INPUT")?)?)
        }
        _ => Err("INVALID_INPUT".into()),
    }
}
fn failure(f: Fault) -> Value {
    let mut body = json!({"status":"error","code":f.code});
    if let Some(loc) = f.location {
        body["location"] = loc;
    }
    if let Some(hint) = f.hint {
        body["next"] = json!(hint);
    }
    json!({"isError":true,"content":[{"type":"text","text":body.to_string()}]})
}
fn reply(v: R<Value>) -> Value {
    match v {
        Ok(v) => {
            let r = json!({"content":[{"type":"text","text":v.to_string()}],"structuredContent":v});
            if r.to_string().len() > 8192 {
                failure("MCP_OUTPUT_LIMIT".into())
            } else {
                r
            }
        }
        Err(e) => failure(e),
    }
}
mod mcp_protocol;
mod mcp_reports;
mod mcp_timeline;
use mcp_protocol::serve;
fn session_token() -> R<String> {
    let token = env::var("TRACEGLINT_SESSION").map_err(|_| CONFIG)?;
    let (port, secret) = token.split_once('.').ok_or(CONFIG)?;
    if port.is_empty()
        || port.len() > 5
        || !port.bytes().all(|b| b.is_ascii_digit())
        || port.parse::<u16>().ok().is_none_or(|x| x == 0)
        || Uuid::parse_str(secret)
            .ok()
            .is_none_or(|u| u.to_string() != secret)
    {
        return Err(CONFIG.into());
    }
    Ok(token)
}
pub fn run_timeline(path: &str) -> i32 {
    match mcp_timeline::Reader::open(path) {
        Ok(reader) => match mcp_protocol::serve_timeline(reader) {
            Ok(()) => 0,
            Err(e) => {
                eprintln!("TraceGlint: {}", e.code);
                4
            }
        },
        Err(e) => {
            eprintln!("TraceGlint: {}", e.code);
            2
        }
    }
}
pub fn run_reports(path: &str) -> i32 {
    match mcp_reports::Reader::open(path) {
        Ok(reader) => match mcp_protocol::serve_reports(reader) {
            Ok(()) => 0,
            Err(e) => {
                eprintln!("TraceGlint: {}", e.code);
                4
            }
        },
        Err(e) => {
            eprintln!("TraceGlint: {}", e.code);
            2
        }
    }
}
pub fn run(path: &str) -> i32 {
    let state = load(path).and_then(|grant| Ok((grant, session_token()?)));
    match state {
        Ok((grant, token)) => match serve(grant, token) {
            Ok(()) => 0,
            Err(e) => {
                eprintln!("TraceGlint: {}", e.code);
                4
            }
        },
        Err(e) => {
            eprintln!("TraceGlint: {}", e.code);
            2
        }
    }
}

#[cfg(test)]
mod diagnostic_tests {
    use super::*;
    #[test]
    fn native_glint_hints_are_precise_and_do_not_echo_untrusted_text() {
        let raw = json!({"code":"GLINT_SYNTAX","line":3,"column":21,
            "next":"Use binding.field or binding[2].field; for bounded grouped returns use rows(binding,8,bucket,count) with explicit columns, not a bare binding."});
        let r = failure(native_error(&raw));
        let body: Value = serde_json::from_str(r["content"][0]["text"].as_str().unwrap()).unwrap();
        assert_eq!(body["location"], json!({"line":3,"column":21}));
        assert!(
            body["next"]
                .as_str()
                .unwrap()
                .contains("never a bare binding")
        );
        let r = failure(native_error(
            &json!({"code":"GLINT_SYNTAX","next":"FAKE_SECRET_UNTRUSTED_TEXT","line":3,"column":21}),
        ));
        assert!(!r.to_string().contains("FAKE_SECRET_UNTRUSTED_TEXT"));
        assert!(r.to_string().contains("AND joins where filters"));
        let r = failure(native_error(
            &json!({"code":"PROGRAM_BUDGET","next":"FAKE_SECRET_UNTRUSTED_TEXT","line":1,"column":9}),
        ));
        assert!(!r.to_string().contains("FAKE_SECRET_UNTRUSTED_TEXT"));
        assert!(r.to_string().contains("1-4 lets with bounded terminals"));
        let r = failure(native_error(
            &json!({"code":"PERMISSION_DENIED","next":"FAKE_SECRET_UNTRUSTED_TEXT"}),
        ));
        assert!(!r.to_string().contains("FAKE_SECRET_UNTRUSTED_TEXT"));
        assert!(!r.to_string().contains("next"));
    }
}
