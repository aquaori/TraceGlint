#![deny(unsafe_code)]
use serde_json::{Value, json};
use std::{
    env,
    fs::File,
    io::{BufRead, BufReader, Read, Write},
    net::{Ipv4Addr, TcpListener, TcpStream},
    process::{Command, Stdio},
    time::{Duration, Instant},
};
use traceglint::{Error, INPUT, Result, Runtime, STALE, TIMEOUT, exit_code, glint, glint_script};
use uuid::Uuid;

mod mcp;

const IPC: Error = Error(
    "IPC_ERROR",
    "Check TRACEGLINT_SESSION and runtime lifetime. Inspect status before retrying.",
);
const HELP: &str = "traceglint attach --port <isolated Chromium port>   (loopback only)
traceglint launch http://127.0.0.1:PORT/path [--ttl SECONDS] (foreground owned headless browser + exact bound target, private ready JSON, 2..600s)
traceglint launch URL --js-coverage /script.js [--ttl 10..60]; coverage; detach (isolated precise JS only, help coverage)
traceglint mcp --investigation-manifest | --sealed-report-manifest | --timeline-manifest <absolute grant.json> (distinct explicit scopes; help mcp)
doctor (read-only installation check) | demo (real isolated browser save diagnosis and retest)
Keep TRACEGLINT_SESSION private. Idle 15min (terminal CDP loss 2min; see help attach).
pages [offset] | bind <targetId> | start [seconds:1..300] | status
start 60 --sources network|console (metadata only; subscribe to one CDP domain; unselected counts unknown)
start 30 --worker-http /worker.js; worker-http RUN [offset] (explicit new direct main-frame worker, metadata only; help worker)
capture-arm <new-ticket-UUID> <targetId> <origin> <seconds:1..60> both|network|console
capture-status|capture-stop|capture-cancel <ticket> (one-use operator investigation; no bind mutation, no auto-replay)
investigate <ticket-UUID> <exact-target> <loopback-origin> <max-seconds> <granted-sources> <plan.glint> (arm a metadata plan; external driver acts)
capture-plan-status|capture-plan-watch|capture-plan-program <ticket> (watch status; seal using capture-stop before program)
start 60 --targets [--nested] (local same-origin frame/direct worker lifetimes; optional 2nd worker level, never pauses)\nstart 60 --stream /endpoint [--json-id field | --allow-query-metadata] (isolated single frame; query-bearing path metadata only by explicit opt-in; no query content)
stream-project <own-lease> <seconds:1..30> </endpoint> <sent|received> <operator-shape.json> (first three selected JSON messages, no raw payload)
project-capture <own-lease> <seconds:1..30> <operator-grants.json> (two or three existing value grants, one atomic capture)\nstart 60 --read-code /path   (opt in to read one JSON response, retain integer code only)
debug-project <own-lease> <manifest> <source> <line> <column> <named-local> <seconds> <operator-shape.json> (one bounded own-data snapshot, no object enumeration)
console-project <own-lease> <1..30 seconds> <local-tagged-args-schema.json> (up to three declared console messages/arguments)
response-project <own-lease> <1..30 seconds> <loopback route> <local-shape.json> (opt-in, one typed projection in fresh test context only)
start 60 --response-match /path result.state enum:saved (opt in: only equality boolean, check state; int:N and bool:true/false also available)
start 60 --include-origin http://127.0.0.1:3001   (one additional test API, metadata only)\nstart 30 --error-context GRANT.json (1..30s maximum; explicit bound page/API/route; safe error header names and approved diagnostic fragments only)
storage-snapshot local|session|cookie|indexed-db|cache|service-worker <key> [--integer]\nrecord-snapshot idb <db> <store> <key> [--field name] | record-snapshot cache <cache> </path> --field name\nstorage-snapshot local|session <key> --json <shape-json> --allow-projected-values\nstorage-diff <old-ref> <new-ref> [--allow-projected-values] (same key, scope and projection)\nsource-map <own-lease> <build-manifest.json> <original-source> <line:1-based> <column:1-based>\nsource-stack-arm <own-lease> <seconds:5..30> <stack-build-manifest.json> | source-stack <run> [offset] (passive pinned exception locations)\ndebug-arm <own-lease> <manifest> <source> <line> <column> <local-name> <seconds:1..20>\nsandbox <own-lease> debug-status | debug-cancel\nstart <seconds> --correlate </endpoint> <numeric-op> | correlate <sealed-run>\nsandbox-open <same-origin-test-URL> <TTL:2..180> (new empty temporary context)\nsandbox <own-lease> offline | throttle <latencyMs> <kilobitsPerSec> | cache-off | viewport <w> <h> | probe-style <selector> <px-property> | clear | close (never on borrowed pages)\naccessibility <simple-selector> [--in-open-shadow <host-selector>] (bounded role/state/box, no name text)\nvisibility <simple-selector> (computed CSS self/ancestor blockers; not pixel visibility)\nhit-test <simple-selector> [--suspect <simple-selector>] (read-only center point)\nelement-snapshot <label> <simple-selector> [--suspect <simple-selector>] (frozen before/after boundary ref, not during capture)\nstop <run> | cancel <run> | detach
capabilities | capabilities topics | capabilities <topic> | help <topic> (help issues for policy review) (offline focused discovery) | check <file.glint> | compile <file.glint> | run <run> <file.glint>
watch <active-run> <watch.glint> | project <own-lease> <project.glint> (explicit typed file forms; no browser action)
query <run> 'network.requests | where status >= 400 | sort durationMs desc | take 5'
query <run> 'console.events | where level == \"error\" | count'
query <sealed-run> 'let n = requests | count; let c = logs | count; return {http:n.count,console:c.count}'
query <run> 'network.requests | where method == \"PUT\" | expect status == 200'
export <sealed-run> | compare <sealed-run> <sealed-run> (redacted aggregate JSON; no file write)\ninspect <ref> [offset] | plan <run> <JSON> | batch <run> <JSON-array>\nwatch-open <active-run> <100..15000ms> <JSON> | watch-status <watch> | watch-list | watch-cancel <watch> | await <watch> <100..15000ms>\nprogram <sealed-run> <JSON> | program-file <sealed-run> <local.JSON> (frozen let bindings, scalar refs and structured return)
trace-scan <local.trace.json> | trace-slice <local.trace.json> <pid> <tid> <from-us> <to-us> (streaming timeline, up to 512 MiB)
trace-workbench <local.trace.json> --memory-mib <16..128> (one validated read; up to 64 JSONL windows on stdin, optional batch up to 6 known windows; {\"op\":\"close\"} or EOF closes)
trace-focus <local.trace.json> [--mark label] [--hotspots] (auto renderer task/window and unique recorded profile; no names without explicit opt-in)
trace-profiles <local.trace.json> | trace-cpu <local.trace.json> <pid> <tid> <profile-id> <from-us> <to-us> --symbol <name> | --hotspots (opt-in bounded function-name projection)
heap-census <local.heapsnapshot> --class <constructor> (streamed counts and shallow bytes, not retained sizes)
heap-growth <older.heapsnapshot> <newer.heapsnapshot> [--names] [--limit 1..10] (bounded candidate labels; growth is not a leak)
heap-class-cut <local.heapsnapshot> --class <constructor> --memory-mib <16..384> (rooted reachability with/without the whole class)
trace-store-stdin <new.trace.json> --local-raw (framed owner capture; never attach)
heap-store-stdin <new.heapsnapshot> --local-raw --max-mib <1..32> (framed verified owner capture; no browser access)
trace-record <loopback-url> <1..10 seconds> <new.trace.json> --local-raw (new clean browser)
trace-index <trace.json> | trace-window <trace.json> <pid> <tid> <fromUs> <toUs> [--symbol name]
heap-record <own-lease> <new.heapsnapshot> --local-raw [--gc] | heap-inspect <snapshot> --class Name
heap-compare --class Name <older> <newer> [up to 8 ordered files] (no automatic leak verdict)
case-bundle <sealed-run> <local-checks.json> | case-replay <local-case.json> (portable count assertions only, no action replay)
Separate up to four queries with blank lines in a .glint file.
Read-only page metadata. Wait for armed before acting. All responses are JSON.\ninspect errors|failed-requests|http-errors|console-errors|slow-requests <sealed-run> [min-ms only for slow-requests]; see help inspect.";

fn line(reader: impl Read, limit: u64) -> Result<String> {
    let mut s = String::new();
    BufReader::new(reader.take(limit))
        .read_line(&mut s)
        .map_err(|_| IPC)?;
    if !s.ends_with('\n') {
        return Err(IPC);
    }
    Ok(s)
}

// A long-lived child must not keep the invoking shell's pipes open.
#[cfg(windows)]
#[allow(unsafe_code)]
fn private_stdio() -> Result<()> {
    use std::os::windows::io::AsRawHandle;
    use windows_sys::Win32::Foundation::{HANDLE_FLAG_INHERIT, SetHandleInformation};
    let (input, output, errors) = (std::io::stdin(), std::io::stdout(), std::io::stderr());
    for h in [
        input.as_raw_handle(),
        output.as_raw_handle(),
        errors.as_raw_handle(),
    ] {
        // SAFETY: stdio remains borrowed in this single-threaded launcher.
        // Only the inheritance flag changes. No handle is closed or retained.
        if !h.is_null() && unsafe { SetHandleInformation(h, HANDLE_FLAG_INHERIT, 0) } == 0 {
            return Err(IPC);
        }
    }
    Ok(())
}

// Ordinary attachment owns only its local daemon, not the browser. A terminal
// CDP fence leaves frozen evidence readable for a shorter, authenticated idle
// interval; it does not imply the external browser process has exited.
const CONNECTED_IDLE_SECONDS: u64 = 900;
const DISCONNECTED_IDLE_DEFAULT: u64 = 120;

fn parse_disconnected_idle(raw: Option<&str>) -> Result<u64> {
    raw.map_or(Ok(DISCONNECTED_IDLE_DEFAULT), |s| {
        s.parse::<u64>()
            .ok()
            .filter(|n| (5..=600).contains(n))
            .ok_or(Error(
                "INVALID_INPUT",
                "TRACEGLINT_DISCONNECTED_IDLE_SECONDS must be an integer from 5 to 600.",
            ))
    })
}

fn disconnected_idle_config() -> Result<u64> {
    match env::var("TRACEGLINT_DISCONNECTED_IDLE_SECONDS") {
        Ok(raw) => parse_disconnected_idle(Some(&raw)),
        Err(env::VarError::NotPresent) => parse_disconnected_idle(None),
        Err(env::VarError::NotUnicode(_)) => parse_disconnected_idle(Some("")),
    }
}

struct AttachmentIdle {
    disconnected_seconds: u64,
    terminal_since: Option<Instant>,
}
impl AttachmentIdle {
    fn new(disconnected_seconds: u64) -> Self {
        Self {
            disconnected_seconds,
            terminal_since: None,
        }
    }
    fn observe_terminal(&mut self, terminal: bool, now: Instant) {
        if terminal && self.terminal_since.is_none() {
            self.terminal_since = Some(now);
        }
    }
    fn alive(&self, last_authenticated: Instant, now: Instant) -> bool {
        let (since, seconds) = self
            .terminal_since
            .map_or((last_authenticated, CONNECTED_IDLE_SECONDS), |terminal| {
                (last_authenticated.max(terminal), self.disconnected_seconds)
            });
        now.saturating_duration_since(since) < Duration::from_secs(seconds)
    }
    fn describe(&self, terminal: bool) -> Value {
        json!({
            "state": if terminal { "terminal-disconnected" } else { "connected" },
            "idleLimitSeconds": if terminal { self.disconnected_seconds } else { CONNECTED_IDLE_SECONDS },
            "connectedIdleSeconds": CONNECTED_IDLE_SECONDS,
            "disconnectedIdleSeconds": self.disconnected_seconds,
            "authenticatedActivityRefreshes": true,
            "automaticReconnect": false
        })
    }
}

fn attach(port: u16) -> Result<Value> {
    // Refuse malformed configuration before a child or any connection is made.
    disconnected_idle_config()?;
    let mut cmd = Command::new(env::current_exe().map_err(|_| IPC)?);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        private_stdio()?;
        cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }
    let mut child = cmd
        .arg("__serve")
        .arg(port.to_string())
        .env_remove("TRACEGLINT_SESSION")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|_| IPC)?;
    let result = line(child.stdout.take().ok_or(IPC)?, 8192)
        .and_then(|s| serde_json::from_str::<Value>(&s).map_err(|_| IPC));
    if !matches!(&result,Ok(v) if v["status"]=="ok") {
        let _ = child.kill();
        let _ = child.wait();
    }
    result
}

// Partial client requests never synchronously block the CDP event loop. The limit,
// absolute deadline and one-command dispatch budget keep work and storage bounded.
struct Incoming {
    stream: TcpStream,
    input: Vec<u8>,
    reply: Vec<u8>,
    written: usize,
    deadline: Instant,
    detach: bool,
}
impl Incoming {
    fn new(stream: TcpStream) -> Self {
        Self {
            stream,
            input: Vec::new(),
            reply: Vec::new(),
            written: 0,
            deadline: Instant::now() + Duration::from_secs(1),
            detach: false,
        }
    }
    fn try_args(&mut self, secret: &str) -> Result<Option<Vec<String>>> {
        let mut buf = [0; 2048];
        let n = match self.stream.read(&mut buf) {
            Ok(0) => return Err(IPC),
            Ok(n) => n,
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => return Ok(None),
            Err(_) => return Err(IPC),
        };
        if self.input.len() + n > 16384 {
            return Err(INPUT);
        }
        self.input.extend_from_slice(&buf[..n]);
        if let Some(pos) = self.input.iter().position(|b| *b == b'\n') {
            if pos + 1 != self.input.len() {
                return Err(INPUT);
            }
            let (key, args) = serde_json::from_slice::<(String, Vec<String>)>(&self.input[..pos])
                .map_err(|_| INPUT)?;
            if key != secret {
                return Err(IPC);
            }
            Ok(Some(args))
        } else {
            Ok(None)
        }
    }
}
fn bounded_reply(answer: &Value) -> Vec<u8> {
    let mut bytes = answer.to_string().into_bytes();
    if bytes.len() >= 8192 {
        bytes = Error(
            "OUTPUT_LIMIT",
            "Narrow the requested result or use paged inspect.",
        )
        .json()
        .to_string()
        .into_bytes();
    }
    bytes.push(b'\n');
    bytes
}
fn serve(port: u16) -> Result<()> {
    let retention = AttachmentIdle::new(disconnected_idle_config()?);
    serve_runtime(Runtime::connect(port)?, None, Some(retention))?;
    Ok(())
}
fn launch(raw: &str, ttl: u64, policy_issues: bool, coverage_path: Option<&str>) -> Result<Value> {
    let (owner, runtime) = if let Some(path) = coverage_path {
        traceglint::artifacts::OwnedLaunch::open_coverage(raw, path, ttl)?
    } else if policy_issues {
        traceglint::artifacts::OwnedLaunch::open_policy(raw, ttl)?
    } else {
        traceglint::artifacts::OwnedLaunch::open(raw, ttl)?
    };
    let result = serve_runtime(runtime, Some(&owner), None);
    // Drop runtime before closing the exact guardian-owned browser. Failure
    // to verify its temporary profile disappearance is a distinct error.
    owner.close()?;
    let mut receipt = result?;
    receipt["browserClosed"] = json!(true);
    receipt["state"] = json!("closed");
    Ok(receipt)
}
fn serve_runtime(
    mut runtime: Runtime,
    owner: Option<&traceglint::artifacts::OwnedLaunch>,
    mut retention: Option<AttachmentIdle>,
) -> Result<Value> {
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).map_err(|_| IPC)?;
    listener.set_nonblocking(true).map_err(|_| IPC)?;
    let secret = Uuid::new_v4().to_string();
    let session = format!(
        "{}.{}",
        listener.local_addr().map_err(|_| IPC)?.port(),
        secret
    );
    let mut ready = json!({"status":"ok","session":session,"pid":std::process::id(),"next":"Set TRACEGLINT_SESSION privately, then use pages."});
    let deadline = owner.map(|o| Instant::now() + Duration::from_secs(o.ttl));
    if let Some(o) = owner {
        ready["state"] = json!("ready");
        ready["browserPort"] = json!(o.port);
        ready["targetId"] = json!(o.target);
        ready["origin"] = json!(o.origin);
        ready["ttlSeconds"] = json!(o.ttl);
        ready["headless"] = json!(true);
        ready["scope"] = json!(if o.js_coverage {
            "exact-owned-test-page-js-coverage"
        } else if o.policy_issues {
            "exact-owned-test-page-policy-issues"
        } else {
            "exact-owned-test-page-metadata"
        });
        ready["next"] = json!(if o.js_coverage {
            "Keep session private. Use your authorized driver only for test actions on the disposable browserPort; do not start any other profiler. Run coverage once to seal the selected script, then detach. This precise coverage can affect performance. No additional application target/frame or second document; generic capture disabled."
        } else if o.policy_issues {
            "Keep session private. Use your authorized test driver on this disposable browserPort. Run issues once to seal CSP notifications, then detach. No additional application targets, child frames or second document; only fixed initial Chrome infrastructure is excluded. No generic capture in this mode."
        } else {
            "Keep the session private. Connect your authorized test driver to the disposable browserPort, start observation (no bind needed), stop and inspect, then detach. The foreground launcher closes its own browser."
        });
    }
    if let Some(policy) = &retention {
        ready["retention"] = policy.describe(false);
    }
    println!("{ready}");
    std::io::stdout().flush().map_err(|_| IPC)?;
    let mut last = Instant::now();
    let mut inbox: Vec<Incoming> = Vec::new();
    let mut closing = false;
    let mut detach_reply = None;
    loop {
        let alive = retention.as_ref().map_or_else(
            || last.elapsed() < Duration::from_secs(CONNECTED_IDLE_SECONDS),
            |policy| policy.alive(last, Instant::now()),
        );
        if (!closing && deadline.is_some_and(|d| Instant::now() >= d))
            || (!alive && (retention.is_none() || inbox.is_empty()))
        {
            break;
        }
        // At an ordinary attachment's idle boundary, finish only previously
        // admitted frames/replies under their existing absolute 1s deadlines.
        // Never accept new peers during this drain. Wrong keys or stalled frames
        // cannot renew the clock; a legitimate already-admitted read can.
        if alive
            && !closing
            && inbox.len() < 16
            && let Ok((stream, _)) = listener.accept()
            && stream.set_nonblocking(true).is_ok()
        {
            inbox.push(Incoming::new(stream));
        }
        let mut dispatched = false;
        inbox.retain_mut(|peer| {
            if peer.deadline <= Instant::now() || (closing && !peer.detach) {
                return false;
            }
            if peer.reply.is_empty() {
                if dispatched {
                    return true;
                }
                match peer.try_args(&secret) {
                    Ok(Some(args)) => {
                        dispatched = true;
                        last = Instant::now();
                        let mut answer = (|| -> Result<Value> {
                            if let Some(o) = owner {
                                o.authorize(
                                    &args,
                                    deadline
                                        .ok_or(INPUT)?
                                        .saturating_duration_since(Instant::now()),
                                )?;
                            }
                            let v = runtime.execute(&args)?;
                            if let Some(o) = owner
                                && args.first().is_some_and(|x| x == "pages")
                            {
                                return o.filter_pages(v);
                            }
                            Ok(v)
                        })()
                        .unwrap_or_else(Error::json);
                        if let Some(policy) = &mut retention {
                            // Authenticated commands can access frozen evidence even
                            // after CDP is irreversibly fenced. Refresh after servicing
                            // a request too, so its own work cannot consume the grace.
                            last = Instant::now();
                            let terminal = runtime.terminal_transport_sealed();
                            policy.observe_terminal(terminal, last);
                            if args == ["status"] && answer["status"] == "ok" {
                                answer["retention"] = policy.describe(terminal);
                            }
                        }
                        peer.detach = args == ["detach"];
                        closing |= peer.detach;
                        if peer.detach {
                            if owner.is_some() {
                                answer["ownerClosing"] = json!(true);
                            }
                            detach_reply = Some(answer.clone());
                        }
                        peer.reply = bounded_reply(&answer);
                        peer.deadline = Instant::now() + Duration::from_secs(1);
                    }
                    Ok(None) => return true,
                    Err(_) => return false,
                }
            }
            match peer.stream.write(&peer.reply[peer.written..]) {
                Ok(0) => false,
                Ok(n) => {
                    peer.written += n;
                    peer.written < peer.reply.len()
                }
                Err(e) => e.kind() == std::io::ErrorKind::WouldBlock,
            }
        });
        if closing && !inbox.iter().any(|p| p.detach) {
            break;
        }
        runtime.tick();
        if let Some(policy) = &mut retention {
            policy.observe_terminal(runtime.terminal_transport_sealed(), Instant::now());
        }
    }
    if owner.is_none() {
        return Ok(json!({"status":"ok"}));
    }
    let reason = if detach_reply.is_some() {
        "detached"
    } else {
        "ttl"
    };
    let reply = detach_reply.unwrap_or_else(|| {
        runtime
            .execute(&["detach".into()])
            .unwrap_or_else(Error::json)
    });
    let clean = reply["status"] == "ok";
    Ok(
        json!({"status":if clean{"ok"}else{"partial"},"reason":reason,
        "captureCleanupConfirmed":clean,"browserClosed":false}),
    )
}
fn send(args: &[String]) -> Result<Value> {
    send_timed(args, None)
}
fn send_timed(args: &[String], limit: Option<Instant>) -> Result<Value> {
    let session = env::var("TRACEGLINT_SESSION").map_err(|_| IPC)?;
    send_session(&session, args, limit)
}
fn send_session(session: &str, args: &[String], limit: Option<Instant>) -> Result<Value> {
    let time_left = |normally: Duration| -> Result<Duration> {
        let t = limit.map_or(normally, |until| {
            until
                .saturating_duration_since(Instant::now())
                .min(normally)
        });
        if t.is_zero() { Err(TIMEOUT) } else { Ok(t) }
    };
    let (port, secret) = session.split_once('.').ok_or(STALE)?;
    let port = port.parse::<u16>().map_err(|_| STALE)?;
    Uuid::parse_str(secret).map_err(|_| STALE)?;
    let msg = json!([secret, args]).to_string();
    if msg.len() >= 16384 {
        return Err(INPUT);
    }
    let mut stream = TcpStream::connect_timeout(
        &(Ipv4Addr::LOCALHOST, port).into(),
        time_left(Duration::from_secs(2))?,
    )
    .map_err(|_| IPC)?;
    stream
        .set_read_timeout(Some(time_left(Duration::from_secs(24))?))
        .map_err(|_| IPC)?;
    stream
        .set_write_timeout(Some(time_left(Duration::from_secs(2))?))
        .map_err(|_| IPC)?;
    stream
        .write_all(format!("{msg}\n").as_bytes())
        .map_err(|_| IPC)?;
    // Read exactly one bounded native response until EOF. A finite deadline
    // applies to the whole message, not independently to each fragment.
    let until = Instant::now() + time_left(Duration::from_secs(24))?;
    let mut data = Vec::new();
    let mut buf = [0; 2048];
    loop {
        let remaining = until.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            return Err(TIMEOUT);
        }
        stream.set_read_timeout(Some(remaining)).map_err(|_| IPC)?;
        let n = stream.read(&mut buf).map_err(|_| TIMEOUT)?;
        if n == 0 {
            break;
        }
        if data.len() + n > 8192 {
            return Err(IPC);
        }
        data.extend_from_slice(&buf[..n]);
    }
    if data.is_empty() {
        return Err(TIMEOUT);
    }
    if data.last() != Some(&b'\n') || data[..data.len() - 1].contains(&b'\n') {
        return Err(IPC);
    }
    serde_json::from_slice(&data).map_err(|_| IPC)
}

fn file(path: &str) -> Result<String> {
    let mut input = String::new();
    File::open(path)
        .map_err(|_| INPUT)?
        .take(8193)
        .read_to_string(&mut input)
        .map_err(|_| INPUT)?;
    if input.len() > 8192 {
        return Err(INPUT);
    }
    Ok(input)
}
/// Focused help is local/offline even when the agent has no daemon.
fn topic_help(topic: &str) -> Result<Value> {
    let help = match topic {
        "attach" | "pages" | "bind" | "detach" => {
            "Attach only to an explicitly authorized isolated local Chromium test endpoint:\ntraceglint attach --port PORT\nSet TRACEGLINT_SESSION to returned session privately.\ntraceglint pages\ntraceglint bind TARGET_ID\ntraceglint detach (only your runtime; test browser stays open). Use exact target identity, not arbitrary same-URL selection.\nOrdinary attach: idle limit 900s while connected; after a terminal CDP fence and capture sealing, frozen evidence remains readable for 120 idle seconds (override TRACEGLINT_DISCONNECTED_IDLE_SECONDS=5..600 before attach). Only authenticated requests refresh; status shows retention. A normal socket poll timeout is not a terminal fence. No automatic reconnect: explicitly attach again to an authorized endpoint. The old daemon expires without closing the borrowed browser."
        }
        "launch" => {
            "traceglint launch http://127.0.0.1:PORT/path [--ttl SECONDS] (2..600s, default120). Foreground process starts a unique headless profile, opens the local test page and binds its exact target. The first JSON line is a private ready handoff (session/browserPort/targetId); keep it out of shared logs. Use your existing test driver on that isolated port, start/stop and inspect with the returned session. No rebind, other origins, value projections or control grants; detach, TTL or owner interruption closes the disposable browser. Use attach for separately owned existing browser sessions."
        }
        "worker" => {
            "traceglint start 30 --worker-http /worker.js (5..60s, full explicit isolated-page operator session only). Creates a bounded observation of one new directly owned same-origin worker at exactly this safe script path. Starts before the external action, no pause/autoattach of other targets. Wait for armed; perform actual action while selected worker stays alive; worker-http RUN shows active lifecycle receipt; stop RUN; traceglint worker-http RUN [offset] for separate metadata rows and bootstrap exact target/request ID terminal proof. Earlier history, missing identity/terminal/effective status, close, extra matching worker or document change stay unknown/refused. Main requests remain separate; observed wire status is not effective status. For joint sealed scalar analysis without another file: traceglint query RUN 'let w = worker_requests | where status >= 400 | count; let c = logs | where level == \"warning\" | count; return {workerFailures:w.count,warnings:c.count}' (bindings qualify each source). Compact export/compare and default launch/MCP do not grant this new scope."
        }
        "coverage" => {
            "traceglint launch http://127.0.0.1:PORT/path --js-coverage /script.js [--ttl 10..60] (default30)\nRun your authorized actions on the private returned browserPort; no other profiler. traceglint coverage (seal once) and traceglint detach. One exact same-origin script URL without query, one unchanged document and no extra application targets/frames from blank onward. Only V8 represented offset ranges, not full-file percentage or proof of dead code. Precise binary coverage may alter performance/memory; not a performance benchmark. No source text, function names, raw artifact or other URLs returned. Missing/ambiguous scripts or scope loss remain unknown/refused."
        }
        "issues" => {
            "traceglint launch http://127.0.0.1:PORT/path --policy-issues [--ttl 5..60] (default 30). Separate explicit fresh private browser from blank page; keep the ready session private. Use your actual driver, then traceglint issues to seal the bounded CSP notification summary and traceglint detach. Exact sole main frame and unchanged document for its lifetime; any added target/frame or second navigation fences results. No generic capture, raw details or borrowed pages. CDP notifications may replay and do not establish timing or unique issue count."
        }
        "capture" | "start" | "stop" | "status" => {
            "traceglint start 30 --sources network (or console; omit --sources for both)\nWait for state armed, perform one authorized action via the external driver, traceglint stop RUN; then query RUN. Seal before independent reload. Unselected or incomplete evidence is unknown. cancel RUN releases abandoned observation. For a precise explicitly authorized error investigation: start 30 --error-context GRANT.json (1..30 seconds only; longer ordinary capture durations do not apply). Query the sealed diagnostics.errors source. No raw headers or messages."
        }
        "query" | "plan" | "batch" | "run" | "capabilities" => {
            "traceglint capabilities topics (small topic index: choose a focused command page)\ntraceglint capabilities sources (compact exact source/field catalog + text aliases)\ntraceglint query RUN 'requests | where status >= 400 | count'\ntraceglint query RUN 'logs | where level == \"error\" | select seq,level | take 8'\nFor one simple question use a pipeline (standalone select fields | take 1, not first). For complementary/dependent questions combine them in the SAME CLI: traceglint query RUN 'let n = requests | where status >= 400 | count; let c = logs | where level == \"warning\" | count; return {httpErrors:n.count,warnings:c.count}'. The warning level is warning, not warn. Use status >= 200 and status < 300 for HTTP 2xx; status >= 400 for HTTP errors. outcome is transport (finished even for HTTP 503; failed, cancelled, redirect, pending). A null status is unknown; path and level are metadata, not raw URL/headers/message. Each AND conjunct is an existing filter. If shell quoting is uncertain, check FILE then run RUN FILE. Inspect bindings for partial/missing evidence; no new permission, browser action or capture.\nText aliases requests/network/http = network.requests, logs/console = console.events, coverage = run.coverage, messages = transport.messages, channels = transport.channels, targets = targets.events, projected = diagnostics.projected (grant still required); stack_frames = source.stack_frames, worker_requests = worker.requests, error_context = diagnostics.errors (explicit selected sealed capture only). Typed JSON uses canonical names. Explicitly select fields; inspect REF OFFSET for paging. For cross-source composition see help glint. See help inspect for read-only shortcuts."
        }
        "inspect" | "errors" | "failed-requests" | "slow-requests" | "console-errors"
        | "http-errors" => {
            "traceglint inspect errors RUN (separate observed HTTP, transport-failed, console-error and exception counts; null if uncollected)\ntraceglint inspect failed-requests RUN (HTTP error responses AND transport failure views, labeled separately)\ntraceglint inspect http-errors RUN (HTTP status >=400 rows)\ntraceglint inspect console-errors RUN (error and exception metadata views, separately)\ntraceglint inspect slow-requests RUN [MIN_MS] (10 longest observed durations >= MIN_MS, default 0)\nAll use the specified sealed run, never begin a capture or infer success. When complementary evidence was actually observed, the two-view presets may suggest an optional executable joint Glint query; ignore it if not useful. Two-view presets return bounded first previews + refs; traceglint inspect REF OFFSET reads more."
        }
        "transport" | "ws" | "websocket" => {
            "traceglint start 60 --stream /endpoint --allow-query-metadata (only if explicitly allowed query-bearing path; no query values/payload)\nArm before connection, stop RUN before independent reload.\ntraceglint query RUN 'messages | group direction'\ntraceglint query RUN 'messages | group format'\ntraceglint query RUN 'channels | select channel,handshakeStatus,errorCount,closedAtMs,retainedMessages | take 8'\nUse sourceComplete/coverage: frame metadata is not decoded application delivery; unknown handshake status stays unknown."
        }
        "network" => {
            "Arm the exact scoped page before your external action and stop RUN. traceglint inspect failed-requests RUN separates HTTP error responses from transport failures.\ntraceglint query RUN 'requests | where outcome == \"failed\" | select method,path,failureKind,corsError,blockedReason | take 8'\nThe latter two are observed CDP policy enums only (unknown/absent is null); failureKind is the original coarse label. Ordinary observation retains no raw error text, failed parameters or headers. An HTTP status alone is not a business result. Additional origins and Opt-in error-context facts require separate explicit grants; see help error-context."
        }
        "error-context" => {
            "For an explicitly authorized full operator session on an isolated bound page: traceglint start 30 --error-context GRANT.json (1..30s). Separate capture grant JSON example: {\"schema\":\"traceglint.error-context.v1\",\"targetId\":\"ACTUAL_BOUND_TARGET\",\"pageOrigin\":\"http://127.0.0.1:5173\",\"apiOrigin\":\"http://127.0.0.1:3001\",\"path\":\"/api/report\",\"method\":\"GET\",\"requestHeaders\":[{\"name\":\"x-report-client\",\"publicValues\":[\"dashboard\"]}],\"console\":{\"sourcePath\":\"/report.js\",\"level\":\"warning\",\"fragments\":[\"report-refresh-unavailable\"]}}. Use actual exact target/loopback origins and approved local source. Both requestHeaders and console are optional. Up to 4 safe names, up to 3 fixed public literals per name, 3 selected requests and 3 selected Console events. Failed CORS header names come only from supported CDP terminal enum+safe name, no pre-guess required. Explicit name presence by default; only approved fixed public literals may be returned; CORS list membership only for selected names. Approved short Console prefixes, exact severity/source/default context; no unrecognized text. No raw headers, credentials, queries or log contents. Seal before reload. traceglint query RUN 'error_context | select phase,name,present,textValue,diagnosticState | take 8'. This is not wire truth, causal proof or complete DevTools logging; withheld/incomplete stay unknown. No default launch/MCP grant."
        }
        "console" => {
            "Use requests (network.requests) or logs (console.events). Start selected source before action; stop RUN. traceglint inspect errors RUN; see help query or inspect. HTTP status is not a business result. Actual code or value projection requires explicitly granted local path/shape. For approved short error fragments without raw log content, see help error-context."
        }
        "performance" | "trace-focus" | "trace-record" => {
            "Existing authorized trace: traceglint trace-focus FILE.trace.json [--mark LABEL] [--hotspots] [--expect-sha256 HASH]. The optional pinned hash verifies the same opened file twice; ordinary unpinned analysis has no extra digest passes. For User Timing tg.clear.start / tg.clear.end, use --mark clear (no tg. prefix). Use trace-index FILE for recorded markers and threads. Named CPU samples are opt-in; ambiguous window/profile remains partial. See help trace-cpu, trace-window, or trace-workbench for actual syntax. Record only clearly authorized local raw files: trace-record URL SECONDS NEW.trace.json --local-raw (new own browser), or existing owned Playwright page adapter. No automatic cause or per-tab privacy claim."
        }
        "trace-cpu" | "trace-profiles" => {
            "traceglint trace-profiles FILE (observed recorded profiles, not arbitrary OS threads)\ntraceglint trace-cpu FILE PID TID PROFILE_ID FROM_US TO_US --hotspots\ntraceglint trace-cpu FILE PID TID PROFILE_ID FROM_US TO_US --symbol NAME\nUse actual PID/TID/profile ID and run-local absolute microsecond window from trace-focus/trace-index. Named symbols are opt-in. Sample-weighted self/inclusive estimates differ from instrumented wall duration. Missing/ambiguous profile remains unknown; no application cause inferred."
        }
        "trace-index" | "trace-window" | "trace-scan" | "trace-slice" => {
            "traceglint trace-index FILE (observed tracks and tg.LABEL.start/end markers)\ntraceglint trace-window FILE PID TID FROM_US TO_US [--symbol NAME]\ntraceglint trace-scan FILE (large streaming trace inventory)\ntraceglint trace-slice FILE PID TID FROM_US TO_US (large streaming selected-thread union)\nChoose actual pid/tid and [fromUs,toUs) from recorded evidence. Use trace-cpu for recorded samples; trace-workbench for repeated selected-thread windows."
        }
        "trace-workbench" => {
            "traceglint trace-workbench FILE --memory-mib 64 (16..128 MiB budget; indexed instrumented timeline, not CPU samples)\nRead initial JSON summary, then send at most 64 lines of JSON with pid, tid, fromUs and toUs selected from actual tracks, for example {\"pid\":123,\"tid\":456,\"fromUs\":1000,\"toUs\":4000}. EOS/EOF closes. Do not guess process/thread identity. Use trace-cpu for CPU samples.\nFor already-known windows, send {\"op\":\"batch\",\"windows\":[{\"pid\":123,\"tid\":456,\"fromUs\":1000,\"toUs\":4000}]} (1..6, each consumes one of the same 64, compact ordered results). For an adaptive question, submit only the one currently known window: a normal scalar or a one-element batch for a compact structured reply. Keep the ready catalog; do not guess follow-ups. For an interactive terminal, send the exact JSON line {\"op\":\"close\"} instead of relying on Ctrl-Z/EOF. It returns closed reason=requested and the same cumulative partial status. No other close fields are permitted."
        }
        "memory" | "heap-compare" | "heap-growth" => {
            "Discover candidates: traceglint heap-growth OLDER NEWER --names [--limit 1..10]. Without --names, top object-class rows are anonymous. Then heap-census FILE --class NAME; heap-inspect FILE --class NAME; heap-compare --class NAME OLDER NEWER; heap-class-cut FILE --class NAME --memory-mib 64. Growth is not leak proof. Use authorized raw files, matched GC/teardown, retaining paths and independent app evidence."
        }
        "dom" | "hit-test" | "visibility" | "accessibility" => {
            "Read-only exact bound page, not during capture.\ntraceglint visibility SELECTOR (computed self/ancestor CSS blockers; no pixel/click guarantee)\ntraceglint hit-test SELECTOR [--suspect SELECTOR]\ntraceglint accessibility SELECTOR [--in-open-shadow HOST]\ntraceglint element-snapshot LABEL SELECTOR [--suspect SELECTOR]\nUse a unique simple selector. No scrolling/clicking; verify actual action and application state separately. See capabilities dom."
        }
        "storage" => {
            "Read named entries from the exact bound local test page.\ntraceglint storage-snapshot local KEY [--integer] (also session, cookie, indexed-db, cache, service-worker; integer is for permitted named local/session values)\ntraceglint record-snapshot idb DB STORE KEY --field FIELD\ntraceglint record-snapshot cache CACHE /path --field FIELD\ntraceglint storage-snapshot local KEY --json SHAPE_JSON --allow-projected-values (also session; <=4096 input bytes, <=2048 projected bytes)\nShape example: {\"fields\":{\"revision\":\"number\",\"saved\":\"boolean\"}}. Also \"null\", {\"text\":N}, {\"items\":SHAPE,\"maxItems\":N}; text <=128 UTF-8 bytes, list <=8, schema depth <=4 and nodes <=20.\ntraceglint storage-diff OLD_REF NEW_REF [--allow-projected-values]\nOnly the same scoped key/projection can be compared. JSON values require explicit named key, shape and value grant on read and comparison; incomplete or redacted values give unknown. JSON refs support one leaf per explicitly granted sealed boundary view (Glint: let state = view REF path \"$.revision\"; JSON IR viewPath). Use capabilities storage for fields. Granted --integer snapshot refs have field integer; a granted JSON numeric leaf with view path has numberValue instead. Ordinary storage-diff can compare an exact pair without new observation. No arbitrary dump or storage mutation. Independent state/reload remains necessary."
        }
        "debugging" => {
            "Explicit authorized fresh exclusive disposable lease only.\ntraceglint source-map OWN_LEASE BUILD_MANIFEST SOURCE LINE COLUMN\ntraceglint source-stack-arm OWN_LEASE SECONDS STACK_MANIFEST (pin generated/map hashes and sourceLabels; 5..30s, real captured exception, no pause)\ntraceglint source-stack RUN [offset] (after stop; mapped original segment anchor, not inferred exact column)\ntraceglint debug-arm OWN_LEASE BUILD_MANIFEST SOURCE LINE COLUMN LOCAL_NAME SECONDS (1..20)\ntraceglint sandbox OWN_LEASE debug-status (or debug-cancel)\nCoordinates are one-based and exact; source/map digests must match. No arbitrary eval, personal browser or debugger ownership takeover. Bounded simulation only on own lease; see capabilities debugging. For passive element inspection use capabilities dom."
        }
        "mcp" | "sdk" => {
            "The native CLI is standalone. Native MCP: traceglint mcp --investigation-manifest ABSOLUTE_GRANT_JSON with an operator-provided one-use authorized scope/session; or --sealed-report-manifest ABSOLUTE_GRANT_JSON for distinct fixed read-only accepted sealed reports. SDK uses the same authenticated local runtime, no duplicate engine. Do not invent an authority grant or print a session bearer.\nOffline: traceglint mcp --timeline-manifest ABSOLUTE_GRANT_JSON grants ONE pinned local Chrome trace (schema traceglint.mcp.timeline.v1, executable/sha256, trace path/sha256/bytes, memoryMiB 16..128, maxQueries 1..64). No live session. Two bounded catalog/window tools use the existing immutable workbench; no paths in tool calls. EOF or query-budget exhaustion releases the index."
        }
        "glint" => return Ok(json!({"status":"ok","help":glint_script::HELP})),
        "sources" => return Ok(glint::source_capabilities()),
        _ => {
            return Err(Error(
                "HELP_TOPIC",
                "Use traceglint capabilities topics or help attach, launch, capture, query, inspect, transport, network, performance, memory, dom, storage, debugging, mcp, or glint; or traceglint --help. Help never attaches to a browser.",
            ));
        }
    };
    Ok(json!({"status":"ok","topic":topic,"help":help}))
}

fn cli() -> Result<Value> {
    let args: Vec<_> = env::args().skip(1).collect();
    match args
        .iter()
        .map(String::as_str)
        .collect::<Vec<_>>()
        .as_slice()
    {
        [] | ["help" | "--help" | "-h"] => Ok(json!({"status":"ok","help":HELP})),
        ["help", "glint"] => Ok(json!({"status":"ok","help":glint_script::HELP})),
        ["help", topic] | [topic, "--help" | "-h"] => topic_help(topic),
        ["doctor"] => traceglint::artifacts::doctor(),
        ["demo"] => traceglint::artifacts::run_demo(),
        ["doctor" | "demo", ..] => Err(INPUT),
        ["__profile_guard"] => {
            traceglint::artifacts::serve_guard()?;
            std::process::exit(0)
        }
        ["mcp", "--investigation-manifest", path] => std::process::exit(mcp::run(path)),
        ["mcp", "--sealed-report-manifest", path] => std::process::exit(mcp::run_reports(path)),
        ["mcp", "--timeline-manifest", path] => std::process::exit(mcp::run_timeline(path)),
        ["mcp", ..] => {
            eprintln!(
                "TraceGlint: INVALID_CONFIGURATION. Native stdio requires mcp --investigation-manifest or --sealed-report-manifest or --timeline-manifest <absolute local grant.json>; see help mcp."
            );
            std::process::exit(2)
        }
        ["--version"] => Ok(json!({"status":"ok","version":env!("CARGO_PKG_VERSION")})),
        ["capabilities"] => Ok(glint::capabilities()),
        ["capabilities", "sources"] => Ok(glint::source_capabilities()),
        ["capabilities", "topics"] => Ok(glint::capability_topics()),
        ["capabilities", topic] => {
            let mut page = glint::capability_topic(topic)?;
            let help = page["helpTopic"].as_str().ok_or(INPUT)?;
            let usage = topic_help(help)?;
            page["usage"] = usage["help"].clone();
            Ok(page)
        }
        ["capabilities", ..] => Err(Error(
            "CAPABILITY_TOPIC",
            "Use traceglint capabilities topics to list the exact topic names.",
        )),
        [
            "inspect",
            "errors" | "failed-requests" | "http-errors" | "console-errors" | "slow-requests",
        ] => Err(Error(
            "RUN_REQUIRED",
            "Use traceglint inspect errors RUN or the desired preset with an explicit sealed run ID. Run traceglint help inspect.",
        )),
        ["await", id, ms] => {
            let ms: u64 = ms.parse().map_err(|_| INPUT)?;
            if !(100..=15000).contains(&ms) {
                return Err(INPUT);
            }
            let until = Instant::now() + Duration::from_millis(ms);
            let request = vec!["watch-status".to_owned(), id.to_string()];
            loop {
                let mut x = send_timed(&request, Some(until))?;
                if x["state"] != "armed" {
                    return Ok(x);
                }
                let left = until.saturating_duration_since(Instant::now());
                if left <= Duration::from_millis(25) {
                    x["wait"] = "caller-timeout".into();
                    x["status"] = "partial".into();
                    return Ok(x);
                }
                std::thread::sleep(
                    Duration::from_millis(80).min(left.saturating_sub(Duration::from_millis(15))),
                )
            }
        }
        ["program-file", id, path] => send(&["program".into(), id.to_string(), file(path)?]),
        ["investigate", key, target, origin, max, sources, path] => send(&[
            "capture-plan-arm".into(),
            key.to_string(),
            target.to_string(),
            origin.to_string(),
            max.to_string(),
            sources.to_string(),
            file(path)?,
        ]),
        ["launch", raw] => launch(raw, 120, false, None),
        ["launch", raw, "--ttl", ttl] => launch(raw, ttl.parse().map_err(|_| INPUT)?, false, None),
        ["launch", raw, "--policy-issues"] => launch(raw, 30, true, None),
        ["launch", raw, "--policy-issues", "--ttl", ttl]
        | ["launch", raw, "--ttl", ttl, "--policy-issues"] => {
            launch(raw, ttl.parse().map_err(|_| INPUT)?, true, None)
        }
        ["launch", raw, "--js-coverage", path] => launch(raw, 30, false, Some(path)),
        ["launch", raw, "--js-coverage", path, "--ttl", ttl]
        | ["launch", raw, "--ttl", ttl, "--js-coverage", path] => {
            launch(raw, ttl.parse().map_err(|_| INPUT)?, false, Some(path))
        }
        ["attach", "--port", n] => attach(n.parse().map_err(|_| INPUT)?),
        ["__serve", n] => {
            serve(n.parse().map_err(|_| INPUT)?)?;
            std::process::exit(0)
        }
        [
            "debug-arm",
            lease,
            manifest,
            source,
            line,
            col,
            local,
            seconds,
        ] => send(&[
            "sandbox".into(),
            lease.to_string(),
            "debug-arm".into(),
            file(manifest)?,
            source.to_string(),
            line.to_string(),
            col.to_string(),
            local.to_string(),
            seconds.to_string(),
        ]),
        ["heap-inspect", path, "--class", name] => traceglint::heap::inspect(path, name),
        ["heap-compare", "--class", name, rest @ ..] => traceglint::heap::compare(
            &rest.iter().map(|p| p.to_string()).collect::<Vec<_>>(),
            name,
        ),
        ["trace-focus", path, rest @ ..] => {
            let (mut mark, mut expected, mut hotspots) = (None, None, false);
            let mut i = 0;
            while i < rest.len() {
                match &rest[i..] {
                    ["--mark", label, ..] if mark.is_none() => {
                        mark = Some(*label);
                        i += 2;
                    }
                    ["--expect-sha256", sha, ..] if expected.is_none() => {
                        expected = Some(*sha);
                        i += 2;
                    }
                    ["--hotspots", ..] if !hotspots => {
                        hotspots = true;
                        i += 1;
                    }
                    _ => return Err(INPUT),
                }
            }
            match expected {
                Some(sha) => traceglint::large_trace::focus_verified(path, mark, hotspots, sha),
                None => traceglint::large_trace::focus(path, mark, hotspots),
            }
        }
        ["trace-focus", ..] => Err(INPUT),
        ["trace-scan", path] => traceglint::large_trace::inspect(path, None),
        ["trace-workbench", path, "--memory-mib", budget] => traceglint::large_trace::workbench(
            path,
            budget.parse().map_err(|_| INPUT)?,
            std::io::stdin().lock(),
            std::io::stdout().lock(),
        ),
        ["trace-slice", path, p, t, a, b] => traceglint::large_trace::inspect(
            path,
            Some((
                p.parse().map_err(|_| INPUT)?,
                t.parse().map_err(|_| INPUT)?,
                a.parse().map_err(|_| INPUT)?,
                b.parse().map_err(|_| INPUT)?,
            )),
        ),
        [
            "heap-class-cut",
            path,
            "--class",
            name,
            "--memory-mib",
            budget,
        ] => traceglint::large_heap::group(path, name, budget.parse().map_err(|_| INPUT)?),
        ["trace-profiles", path] => traceglint::trace_cpu_stream::list(path),
        ["trace-cpu", path, p, t, id, a, b, "--symbol", symbol] => {
            traceglint::trace_cpu_stream::window(
                path,
                p.parse().map_err(|_| INPUT)?,
                t.parse().map_err(|_| INPUT)?,
                id,
                a.parse().map_err(|_| INPUT)?,
                b.parse().map_err(|_| INPUT)?,
                symbol,
            )
        }
        ["trace-cpu", path, p, t, id, a, b, "--hotspots"] => {
            traceglint::trace_cpu_stream::hotspots(
                path,
                p.parse().map_err(|_| INPUT)?,
                t.parse().map_err(|_| INPUT)?,
                id,
                a.parse().map_err(|_| INPUT)?,
                b.parse().map_err(|_| INPUT)?,
            )
        }
        ["heap-census", path, "--class", name] => traceglint::large_heap::census(path, name),
        ["heap-growth", older, newer] => traceglint::large_heap::growth(older, newer, false, 8),
        ["heap-growth", older, newer, "--names"] => {
            traceglint::large_heap::growth(older, newer, true, 8)
        }
        ["heap-growth", older, newer, "--limit", n] => {
            traceglint::large_heap::growth(older, newer, false, n.parse().map_err(|_| INPUT)?)
        }
        ["heap-growth", older, newer, "--names", "--limit", n]
        | ["heap-growth", older, newer, "--limit", n, "--names"] => {
            traceglint::large_heap::growth(older, newer, true, n.parse().map_err(|_| INPUT)?)
        }
        ["heap-growth", ..] => Err(Error(
            "INPUT_ERROR",
            "Use heap-growth OLDER NEWER [--names] [--limit 1..10]; names are explicit local label projection, never default.",
        )),
        ["trace-index", path] => traceglint::trace::index(path),
        ["trace-window", path, pid, tid, lo, hi]
        | ["trace-window", path, pid, tid, lo, hi, "--symbol", _] => traceglint::trace::window(
            path,
            pid.parse().map_err(|_| INPUT)?,
            tid.parse().map_err(|_| INPUT)?,
            lo.parse().map_err(|_| INPUT)?,
            hi.parse().map_err(|_| INPUT)?,
            args.get(7).map(String::as_str),
        ),
        ["trace-store-stdin", out, "--local-raw"] => {
            traceglint::artifacts::store_existing_trace(out)
        }
        ["heap-store-stdin", out, "--local-raw", "--max-mib", budget] => {
            traceglint::artifacts::store_existing_heap(out, budget.parse().map_err(|_| INPUT)?)
        }
        ["trace-record", raw, secs, out, "--local-raw"] => {
            traceglint::artifacts::record_trace(raw, secs.parse().map_err(|_| INPUT)?, out)
        }
        ["heap-record", lease, out, "--local-raw"]
        | ["heap-record", lease, out, "--local-raw", "--gc"] => {
            let permit = send(&["sandbox".into(), lease.to_string(), "heap-permit".into()])?;
            if !permit["error"].is_null() {
                return Ok(permit);
            }
            traceglint::artifacts::record_heap(&permit, out, args.len() == 5)
        }
        [
            "debug-project",
            lease,
            manifest,
            source,
            line,
            col,
            local,
            seconds,
            schema,
        ] => send(&[
            "sandbox".into(),
            lease.to_string(),
            "debug-project".into(),
            file(manifest)?,
            source.to_string(),
            line.to_string(),
            col.to_string(),
            local.to_string(),
            seconds.to_string(),
            traceglint::casefile::input(schema)?,
        ]),
        ["start", seconds, "--error-context", manifest] => send(&[
            "start".into(),
            seconds.to_string(),
            "--error-context".into(),
            traceglint::casefile::input(manifest)?,
        ]),
        ["project-capture", lease, seconds, manifest] => send(&[
            "sandbox".into(),
            lease.to_string(),
            "project-capture".into(),
            seconds.to_string(),
            traceglint::casefile::input(manifest)?,
        ]),
        ["stream-project", lease, seconds, route, direction, schema] => send(&[
            "sandbox".into(),
            lease.to_string(),
            "stream-project".into(),
            seconds.to_string(),
            route.to_string(),
            direction.to_string(),
            traceglint::casefile::input(schema)?,
        ]),
        ["console-project", lease, seconds, schema] => send(&[
            "sandbox".into(),
            lease.to_string(),
            "console-project".into(),
            seconds.to_string(),
            traceglint::casefile::input(schema)?,
        ]),
        ["response-project", lease, seconds, route, schema] => send(&[
            "sandbox".into(),
            lease.to_string(),
            "response-project".into(),
            seconds.to_string(),
            route.to_string(),
            traceglint::casefile::input(schema)?,
        ]),
        ["source-stack-arm", lease, seconds, manifest] => send(&[
            "sandbox".into(),
            lease.to_string(),
            "source-stack-arm".into(),
            seconds.to_string(),
            file(manifest)?,
        ]),
        ["source-map", lease, manifest, source, line, col] => send(&[
            "sandbox".into(),
            lease.to_string(),
            "source-map".into(),
            file(manifest)?,
            source.to_string(),
            line.to_string(),
            col.to_string(),
        ]),
        ["case-bundle", id, path] => {
            let criteria = traceglint::casefile::input(path)?;
            let _ = id.parse::<u64>().ok().filter(|n| *n > 0).ok_or(INPUT)?;
            let summary = send(&["export".into(), id.to_string()])?;
            traceglint::casefile::bundle(&summary, &criteria)
        }
        ["case-replay", path] => traceglint::casefile::replay(&traceglint::casefile::input(path)?),
        [verb @ ("check" | "compile"), path] => {
            let text = file(path)?;
            match glint_script::compile(&text) {
                Ok(compiled) => Ok(compiled.describe(*verb == "compile")),
                Err(e) => Ok(e.json()),
            }
        }
        [verb @ ("run" | "watch" | "project"), handle, path] => {
            let text = file(path)?;
            match glint_script::compile(&text) {
                Ok(compiled) => send(&compiled.request(verb, handle)?),
                Err(e) => Ok(e.json()),
            }
        }
        _ => send(&args),
    }
}
fn main() {
    let mut result = cli().unwrap_or_else(Error::json);
    if result.to_string().len() >= 8192 {
        result = Error(
            "OUTPUT_LIMIT",
            "Narrow the requested result window or class.",
        )
        .json()
    }
    println!("{result}");
    std::process::exit(exit_code(&result));
}

#[cfg(test)]
mod wire_tests {
    use super::*;
    #[test]
    fn wire_limit_includes_framing() {
        let fits = json!("X".repeat(8189));
        assert_eq!(bounded_reply(&fits).len(), 8192);
        let frame = bounded_reply(&json!("X".repeat(8190)));
        assert_eq!(frame.last(), Some(&b'\n'));
        assert!(frame.len() < 8192);
        assert_eq!(
            serde_json::from_slice::<Value>(&frame).unwrap()["error"]["code"],
            "OUTPUT_LIMIT"
        );
    }
}

#[cfg(test)]
mod attachment_idle_tests {
    use super::*;

    #[test]
    fn terminal_clock_is_not_started_by_healthy_polling_or_reset_by_terminal_ticks() {
        let t = Instant::now();
        let sec = |n| t + Duration::from_secs(n);
        let mut p = AttachmentIdle::new(5);
        p.observe_terminal(false, sec(100));
        assert!(p.alive(t, sec(899)));
        assert!(!p.alive(t, sec(900)));
        p.observe_terminal(true, sec(100));
        p.observe_terminal(true, sec(104));
        assert!(p.alive(t, sec(104)));
        assert!(!p.alive(t, sec(105)));
        assert!(p.alive(sec(104), sec(108)));
        assert!(!p.alive(sec(104), sec(109)));
        assert_eq!(p.describe(true)["idleLimitSeconds"], 5);
        assert_eq!(p.describe(false)["idleLimitSeconds"], 900);
    }

    #[test]
    fn disconnected_retention_configuration_is_bounded() {
        assert_eq!(parse_disconnected_idle(None).unwrap(), 120);
        for raw in ["5", "600"] {
            assert!(parse_disconnected_idle(Some(raw)).is_ok());
        }
        for raw in ["", "4", "601", "0", "-1", "2.5", " 120", "unlimited"] {
            assert!(parse_disconnected_idle(Some(raw)).is_err());
        }
    }
}
