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
traceglint mcp --investigation-manifest <absolute local grant.json> (native stdio; one investigation, host session required)
doctor (read-only installation check) | demo (real isolated browser save diagnosis and retest)
Keep the returned session secret in TRACEGLINT_SESSION. Expires after 15 idle minutes.
pages [offset] | bind <targetId> | start [seconds:1..300] | status
start 60 --sources network|console (metadata only; subscribe to one CDP domain; unselected counts unknown)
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
start 60 --include-origin http://127.0.0.1:3001   (one additional test API, metadata only)
storage-snapshot local|session|cookie|indexed-db|cache|service-worker <key> [--integer]\nrecord-snapshot idb <db> <store> <key> [--field name] | record-snapshot cache <cache> </path> --field name\nstorage-diff <old-ref> <new-ref> (same key, scope and projection)\nsource-map <own-lease> <build-manifest.json> <original-source> <line:1-based> <column:1-based>\ndebug-arm <own-lease> <manifest> <source> <line> <column> <local-name> <seconds:1..20>\nsandbox <own-lease> debug-status | debug-cancel\nstart <seconds> --correlate </endpoint> <numeric-op> | correlate <sealed-run>\nsandbox-open <same-origin-test-URL> <TTL:2..180> (new empty temporary context)\nsandbox <own-lease> offline | throttle <latencyMs> <kilobitsPerSec> | cache-off | viewport <w> <h> | probe-style <selector> <px-property> | clear | close (never on borrowed pages)\naccessibility <simple-selector> [--in-open-shadow <host-selector>] (bounded role/state/box, no name text)\nhit-test <simple-selector> [--suspect <simple-selector>] (read-only center point)\nelement-snapshot <label> <simple-selector> [--suspect <simple-selector>] (frozen before/after boundary ref, not during capture)\nstop <run> | cancel <run> | detach
capabilities | help glint | check <file.glint> | compile <file.glint> | run <run> <file.glint>
watch <active-run> <watch.glint> | project <own-lease> <project.glint> (explicit typed file forms; no browser action)
query <run> 'network.requests | where status >= 400 | sort durationMs desc | take 5'
query <run> 'console.events | where level == \"error\" | count'
query <run> 'network.requests | where method == \"PUT\" | expect status == 200'
export <sealed-run> | compare <sealed-run> <sealed-run> (redacted aggregate JSON; no file write)\ninspect <ref> [offset] | plan <run> <JSON> | batch <run> <JSON-array>\nwatch-open <active-run> <100..15000ms> <JSON> | watch-status <watch> | watch-list | watch-cancel <watch> | await <watch> <100..15000ms>\nprogram <sealed-run> <JSON> | program-file <sealed-run> <local.JSON> (frozen let bindings, scalar refs and structured return)
trace-scan <local.trace.json> | trace-slice <local.trace.json> <pid> <tid> <from-us> <to-us> (streaming timeline, up to 512 MiB)
trace-workbench <local.trace.json> --memory-mib <16..128> (one validated read; up to 64 JSONL pid/tid/fromUs/toUs queries on stdin; EOF closes)
trace-focus <local.trace.json> [--mark label] [--hotspots] (auto renderer task/window and unique recorded profile; no names without explicit opt-in)
trace-profiles <local.trace.json> | trace-cpu <local.trace.json> <pid> <tid> <profile-id> <from-us> <to-us> --symbol <name> | --hotspots (opt-in bounded function-name projection)
heap-census <local.heapsnapshot> --class <constructor> (streamed counts and shallow bytes, not retained sizes)
heap-class-cut <local.heapsnapshot> --class <constructor> --memory-mib <16..384> (rooted reachability with/without the whole class)
trace-store-stdin <new.trace.json> --local-raw (framed owner capture; never attach)
heap-store-stdin <new.heapsnapshot> --local-raw --max-mib <1..32> (framed verified owner capture; no browser access)
trace-record <loopback-url> <1..10 seconds> <new.trace.json> --local-raw (new clean browser)
trace-index <trace.json> | trace-window <trace.json> <pid> <tid> <fromUs> <toUs> [--symbol name]
heap-record <own-lease> <new.heapsnapshot> --local-raw [--gc] | heap-inspect <snapshot> --class Name
heap-compare --class Name <older> <newer> [up to 8 ordered files] (no automatic leak verdict)
case-bundle <sealed-run> <local-checks.json> | case-replay <local-case.json> (portable count assertions only, no action replay)
Separate up to four queries with blank lines in a .glint file.
Read-only page metadata. Wait for armed before acting. All responses are JSON.";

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

fn attach(port: u16) -> Result<Value> {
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
    let mut runtime = Runtime::connect(port)?;
    let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).map_err(|_| IPC)?;
    listener.set_nonblocking(true).map_err(|_| IPC)?;
    let secret = Uuid::new_v4().to_string();
    let session = format!(
        "{}.{}",
        listener.local_addr().map_err(|_| IPC)?.port(),
        secret
    );
    println!(
        "{}",
        json!({"status":"ok","session":session,"pid":std::process::id(),"next":"Set TRACEGLINT_SESSION privately, then use pages."})
    );
    std::io::stdout().flush().map_err(|_| IPC)?;
    let mut last = Instant::now();
    let mut inbox: Vec<Incoming> = Vec::new();
    let mut closing = false;
    while last.elapsed() < Duration::from_secs(900) {
        if !closing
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
                        let answer = runtime.execute(&args).unwrap_or_else(Error::json);
                        peer.detach = args == ["detach"];
                        closing |= peer.detach;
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
    }
    Ok(())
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
        ["doctor"] => traceglint::artifacts::doctor(),
        ["demo"] => traceglint::artifacts::run_demo(),
        ["doctor" | "demo", ..] => Err(INPUT),
        ["__profile_guard"] => {
            traceglint::artifacts::serve_guard()?;
            std::process::exit(0)
        }
        ["mcp", "--investigation-manifest", path] => std::process::exit(mcp::run(path)),
        ["mcp", ..] => {
            eprintln!(
                "TraceGlint: INVALID_CONFIGURATION. Native stdio supports only mcp --investigation-manifest <absolute local grant.json>; use the Node adapter for sealed-session or offline exports."
            );
            std::process::exit(2)
        }
        ["--version"] => Ok(json!({"status":"ok","version":env!("CARGO_PKG_VERSION")})),
        ["capabilities"] => Ok(glint::capabilities()),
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
        ["trace-focus", path] => traceglint::large_trace::focus(path, None, false),
        ["trace-focus", path, "--hotspots"] => traceglint::large_trace::focus(path, None, true),
        ["trace-focus", path, "--mark", label] => {
            traceglint::large_trace::focus(path, Some(label), false)
        }
        ["trace-focus", path, "--mark", label, "--hotspots"]
        | ["trace-focus", path, "--hotspots", "--mark", label] => {
            traceglint::large_trace::focus(path, Some(label), true)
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
