//! First-use checks and a real, self-contained disposable app demonstration.
//! No user browser, dependency installation, external service or raw artifact.
use super::{FILE, chrome_program, guard::Recorder};
use crate::{Error, Result, Runtime, TIMEOUT, cdp::Browser};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    env,
    fs::File,
    io::{self, Read, Write},
    net::{Ipv4Addr, TcpListener, TcpStream},
    sync::{
        Arc,
        atomic::{AtomicBool, AtomicU32, Ordering},
    },
    thread,
    time::{Duration, Instant},
};
use uuid::Uuid;
const DEMO: Error = Error(
    "DEMO_EVIDENCE",
    "The isolated demo did not produce the expected independently verified state. No success is inferred. Run doctor and retry only this disposable demo.",
);
const CLEAN: Error = Error(
    "CLEANUP_INCOMPLETE",
    "The demo guardian could not confirm its disposable browser cleanup.",
);
pub fn doctor() -> Result<Value> {
    // Read-only: do not launch or inspect any system/personal browser or session.
    let exe = env::current_exe().map_err(|_| FILE)?;
    let f = File::open(&exe).map_err(|_| FILE)?;
    let bytes = f.metadata().map_err(|_| FILE)?.len();
    if !(1..=64 * 1024 * 1024).contains(&bytes) {
        return Err(FILE);
    }
    let mut h = Sha256::new();
    let mut n = 0u64;
    let mut f = f.take(64 * 1024 * 1024 + 1);
    let mut buffer = [0u8; 8192];
    loop {
        let got = f.read(&mut buffer).map_err(|_| FILE)?;
        if got == 0 {
            break;
        }
        n += got as u64;
        h.update(&buffer[..got]);
    }
    if n != bytes {
        return Err(FILE);
    }
    let program = chrome_program();
    let found = program.is_file();
    Ok(
        json!({"schema":"traceglint.doctor.v1","status":"ok","version":env!("CARGO_PKG_VERSION"),
        "platform":{"os":env::consts::OS,"arch":env::consts::ARCH,"qualification":if cfg!(all(windows,target_arch="x86_64")){"windows-x64-tested"}else{"not-yet-qualified"}},
        "binary":{"bytes":bytes,"sha256":data_encoding::HEXLOWER.encode(&h.finalize())},
        "chrome":{"systemExecutableFound":found,"systemPath":program,"launchTested":false},
        "demoAvailable":found,"sessionInspected":false,"externalNetworkUsed":false,
        "next":if found{"Run traceglint demo for an isolated real browser diagnosis and independent retest."}else{"Install Chrome/Chromium at the documented system location for the demo. Offline: traceglint trace-index examples/mini-timeline.json."},
        "meaning":"Read-only local check. The demo starts its own temporary Chromium; an executable's presence is not proof it can launch."}),
    )
}
#[derive(Default)]
struct Model {
    accepting: AtomicBool,
    attempts: AtomicU32,
    stored: AtomicU32,
    loads: AtomicU32,
    accepted: AtomicU32,
    io_errors: AtomicU32,
    received: AtomicU32,
    read_timeouts: AtomicU32,
    eof: AtomicU32,
    malformed: AtomicU32,
    other_request: AtomicU32,
}
impl Model {
    fn report_readiness(&self) {
        eprintln!(
            "TraceGlint demo readiness document loads: {}",
            self.loads.load(Ordering::SeqCst)
        );
        eprintln!(
            "TraceGlint demo fixture accepted connections: {}; I/O errors: {}",
            self.accepted.load(Ordering::Relaxed),
            self.io_errors.load(Ordering::Relaxed)
        );
        eprintln!(
            "TraceGlint demo fixture received: {}; read timeouts: {}; EOF: {}; malformed: {}; other request: {}",
            self.received.load(Ordering::Relaxed),
            self.read_timeouts.load(Ordering::Relaxed),
            self.eof.load(Ordering::Relaxed),
            self.malformed.load(Ordering::Relaxed),
            self.other_request.load(Ordering::Relaxed)
        );
    }
    fn current(&self) -> (u32, u32) {
        (
            self.attempts.load(Ordering::SeqCst),
            self.stored.load(Ordering::SeqCst),
        )
    }
}
struct Fixture {
    origin: String,
    stop: Arc<AtomicBool>,
    model: Arc<Model>,
    worker: Option<thread::JoinHandle<()>>,
}
impl Fixture {
    fn new() -> Result<Self> {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).map_err(|_| DEMO)?;
        listener.set_nonblocking(true).map_err(|_| DEMO)?;
        let port = listener.local_addr().map_err(|_| DEMO)?.port();
        let stop = Arc::new(AtomicBool::new(false));
        let model = Arc::new(Model::default());
        let (end, db) = (stop.clone(), model.clone());
        let worker = thread::spawn(move || {
            while !end.load(Ordering::Acquire) {
                match listener.accept() {
                    Ok((socket, _)) => {
                        db.accepted.fetch_add(1, Ordering::Relaxed);
                        if serve_fixture(socket, &db).is_err() {
                            db.io_errors.fetch_add(1, Ordering::Relaxed);
                        }
                    }
                    Err(e) if e.kind() == io::ErrorKind::WouldBlock => {
                        thread::sleep(Duration::from_millis(3))
                    }
                    Err(_) => break,
                }
            }
        });
        Ok(Self {
            origin: format!("http://127.0.0.1:{port}"),
            stop,
            model,
            worker: Some(worker),
        })
    }
}
impl Drop for Fixture {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Release);
        if let Some(worker) = self.worker.take() {
            let _ = worker.join();
        }
    }
}
const PAGE_HEAD: &str = r#"<!doctype html><html><head><meta charset="utf-8"><link rel="icon" href="data:,"><title>TraceGlint demo</title></head><body><h1>Local draft</h1><button id="save">Save</button><output id="result">"#;
const PAGE_END: &str = r#"</output><script>
const button=document.getElementById('save'),out=document.getElementById('result');
button.onclick=async()=>{
    button.disabled=true;
    try{
        const r=await fetch('/save',{method:'POST'});
        await r.text();
        if(r.status===409){console.warn('save rejected');out.textContent='Conflict: not saved'}
        else if(r.status===204){out.textContent='Saved'}
        else{out.textContent='Unexpected response'}
    }catch{out.textContent='Network error'}
    button.disabled=false;
};
</script></body></html>"#;
fn serve_fixture(mut stream: TcpStream, model: &Model) -> io::Result<()> {
    // BSD accept can inherit O_NONBLOCK from our polling listener. Explicitly
    // normalize accepted connections so the bounded read timeout works even
    // when the HTTP bytes do not arrive at the instant of acceptance.
    stream.set_nonblocking(false)?;
    stream.set_read_timeout(Some(Duration::from_millis(200)))?;
    stream.set_write_timeout(Some(Duration::from_millis(200)))?;
    let mut data = Vec::new();
    let mut buf = [0u8; 1024];
    // Fixed synthetic protocol. No caller request body is recorded or needed.
    let deadline = Instant::now() + Duration::from_millis(400);
    while !data.windows(4).any(|x| x == b"\r\n\r\n") {
        if Instant::now() >= deadline {
            model.read_timeouts.fetch_add(1, Ordering::Relaxed);
            return Ok(());
        }
        let n = match stream.read(&mut buf) {
            Ok(n) => n,
            Err(e) => {
                if matches!(
                    e.kind(),
                    io::ErrorKind::TimedOut | io::ErrorKind::WouldBlock
                ) {
                    model.read_timeouts.fetch_add(1, Ordering::Relaxed);
                }
                return Err(e);
            }
        };
        if n == 0 {
            model.eof.fetch_add(1, Ordering::Relaxed);
            return Ok(());
        }
        if data.is_empty() {
            model.received.fetch_add(1, Ordering::Relaxed);
        }
        if data.len() + n > 8192 {
            model.malformed.fetch_add(1, Ordering::Relaxed);
            return Ok(());
        }
        data.extend_from_slice(&buf[..n]);
    }
    let Some(line) = std::str::from_utf8(&data)
        .ok()
        .and_then(|s| s.lines().next())
    else {
        model.malformed.fetch_add(1, Ordering::Relaxed);
        return Ok(());
    };
    let (status, kind, body) = match line {
        "GET / HTTP/1.1" => {
            let state = if model.stored.load(Ordering::SeqCst) > 0 {
                "Saved"
            } else {
                "Ready"
            };
            (
                "200 OK",
                "text/html; charset=utf-8",
                format!(
                    "{}{state}{PAGE_END}",
                    PAGE_HEAD.replace(
                        "<body>",
                        &format!(
                            "<body data-load=\"{}\">",
                            model.loads.fetch_add(1, Ordering::SeqCst) + 1
                        )
                    )
                ),
            )
        }
        "POST /save HTTP/1.1" => {
            model.attempts.fetch_add(1, Ordering::SeqCst);
            if model.accepting.load(Ordering::SeqCst) {
                model.stored.fetch_add(1, Ordering::SeqCst);
                ("204 No Content", "text/plain", String::new())
            } else {
                ("409 Conflict", "text/plain", "conflict".to_owned())
            }
        }
        "GET /favicon.ico HTTP/1.1" => ("204 No Content", "text/plain", String::new()),
        _ => {
            // Classify an unexpected synthetic request without retaining or
            // logging its path, method, headers, contents, or peer address.
            model.other_request.fetch_add(1, Ordering::Relaxed);
            ("404 Not Found", "text/plain", String::new())
        }
    };
    write!(
        stream,
        "HTTP/1.1 {status}\r\nContent-Type: {kind}\r\nContent-Length: {}\r\nConnection: close\r\nCache-Control: no-store\r\nContent-Security-Policy: default-src 'none'; script-src 'unsafe-inline'; connect-src 'self'; img-src data:; form-action 'none'; base-uri 'none'\r\n\r\n",
        body.len()
    )?;
    stream.write_all(body.as_bytes())?;
    stream.flush()
}
/// The private demo driver is intentionally distinct from the observation
/// runtime. All expressions and input events below are compile-time constants
/// operating on our unique local fixture; no external evaluator API.
fn evaluate(driver: &mut Browser, sid: &str, expression: &str) -> Result<Value> {
    let answer = driver.call(
        Some(sid),
        "Runtime.evaluate",
        json!({"expression":expression,"returnByValue":true}),
        |_| {},
    )?;
    if answer.get("exceptionDetails").is_some() {
        return Err(DEMO);
    }
    answer["result"].get("value").cloned().ok_or(DEMO)
}
const OUTPUT: &str = "document.getElementById('result')?.textContent ?? ''";
fn wait_output(driver: &mut Browser, sid: &str, expected: &str) -> Result<()> {
    let until = Instant::now() + Duration::from_secs(4);
    while Instant::now() < until {
        if evaluate(driver, sid, OUTPUT)
            .ok()
            .as_ref()
            .and_then(Value::as_str)
            == Some(expected)
        {
            return Ok(());
        }
        thread::sleep(Duration::from_millis(20));
    }
    Err(TIMEOUT)
}
fn click(driver: &mut Browser, sid: &str) -> Result<()> {
    let r = evaluate(
        driver,
        sid,
        "(()=>{const b=document.getElementById('save');if(!b||b.disabled)return null;const r=b.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()",
    )?;
    let x = r[0]
        .as_f64()
        .filter(|x| (0.0..=4096.0).contains(x))
        .ok_or(DEMO)?;
    let y = r[1]
        .as_f64()
        .filter(|x| (0.0..=4096.0).contains(x))
        .ok_or(DEMO)?;
    for event in ["mousePressed", "mouseReleased"] {
        driver.call(
            Some(sid),
            "Input.dispatchMouseEvent",
            json!({"type":event,"x":x,"y":y,"button":"left","clickCount":1}),
            |_| {},
        )?;
    }
    Ok(())
}
fn cmd(runtime: &mut Runtime, args: &[&str]) -> Result<Value> {
    runtime.execute(&args.iter().map(|s| (*s).to_owned()).collect::<Vec<_>>())
}
struct Case<'a> {
    status: u32,
    attempts: u32,
    stored: u32,
    ui: &'a str,
}
fn observe_save(
    fx: &Fixture,
    observer: &mut Runtime,
    driver: &mut Browser,
    target: &str,
    sid: &str,
    case: Case<'_>,
) -> Result<Value> {
    let Case {
        status: expected_status,
        attempts: expected_attempts,
        stored: expected_stored,
        ui: expected_ui,
    } = case;
    let warnings = u32::from(expected_status == 409);
    let plan = format!(
        "investigate within 15s observe network,console\nwatch network.requests within 5s | where status == {expected_status} | min 1 | select method,status | retain 1\nthen let req = network.requests | where method == \"POST\" | count\nlet wire = network.requests | where status == {expected_status} | first status,method\nlet warnings = console.events | where level == \"warning\" | count\nassert oneRequest: req.count == 1\nassert expectedWire: wire.status == {expected_status}\nassert expectedWarningCount: warnings.count == {warnings}\nreturn {{requests:req.count,httpStatus:wire.status,warnings:warnings.count}}"
    );
    let ticket = Uuid::new_v4().to_string();
    let armed = cmd(
        observer,
        &[
            "capture-plan-arm",
            &ticket,
            target,
            &fx.origin,
            "15",
            "both",
            &plan,
        ],
    )?;
    if armed["state"] != "armed" || armed["target"] != target || armed["plan"]["hasWatch"] != true {
        eprintln!(
            "Demo could not arm the bounded investigation: {}",
            armed["error"]["code"]
        );
        return Err(DEMO);
    }
    let run = armed["run"].as_u64().ok_or(DEMO)?.to_string();
    click(driver, sid)?;
    let until = Instant::now() + Duration::from_secs(4);
    let mut seen = false;
    while Instant::now() < until {
        observer.tick();
        let state = cmd(observer, &["capture-plan-status", &ticket])?;
        if state["state"] != "armed" {
            return Err(DEMO);
        }
        let coverage = &state["coverage"];
        if fx.model.current() == (expected_attempts, expected_stored)
            && evaluate(driver, sid, OUTPUT)?.as_str() == Some(expected_ui)
            && coverage["requests"] == 1
            && coverage["pending"] == 0
            && coverage["console"] == warnings
        {
            seen = true;
            break;
        }
        thread::sleep(Duration::from_millis(12));
    }
    if !seen {
        let state = cmd(observer, &["capture-plan-status", &ticket])?;
        eprintln!(
            "Demo synthetic observation mismatch: {}",
            json!({"expectedStatus":expected_status,"attempts":fx.model.current().0,"stored":fx.model.current().1,"loads":fx.model.loads.load(Ordering::SeqCst),"requests":state["coverage"]["requests"],"pending":state["coverage"]["pending"],"console":state["coverage"]["console"],"gaps":state["coverage"]["gaps"],"uiMatches":evaluate(driver,sid,OUTPUT).ok().as_ref().and_then(Value::as_str)==Some(expected_ui)})
        );
        return Err(DEMO);
    }
    let witness = cmd(observer, &["capture-plan-watch", &ticket])?;
    if witness["state"] != "matched"
        || witness["witnesses"][0]["fields"] != json!({"method":"POST","status":expected_status})
    {
        eprintln!(
            "Demo expected a positive HTTP watch witness; got state {}",
            witness["state"]
        );
        return Err(DEMO);
    }
    let end = cmd(observer, &["capture-stop", &ticket])?;
    if end["status"] != "ok" || end["state"] != "done" || end["cleanup"] != true {
        eprintln!(
            "Demo capture could not be sealed complete: status {}, cleanup {}",
            end["status"], end["cleanup"]
        );
        return Err(DEMO);
    }
    let report = cmd(observer, &["capture-plan-program", &ticket])?;
    let summary = cmd(observer, &["export", &run])?;
    let expected = json!({"requests":1,"httpStatus":expected_status,"warnings":warnings});
    if report["verdict"] != "pass"
        || report["status"] != "ok"
        || report["result"] != expected
        || summary["status"] != "ok"
        || summary["counts"]["requests"] != 1
        || summary["counts"]["console"] != warnings
        || fx.model.current() != (expected_attempts, expected_stored)
        || evaluate(driver, sid, OUTPUT)?.as_str() != Some(expected_ui)
    {
        eprintln!(
            "Demo sealed hypothesis mismatch: {}",
            json!({"status":report["status"],"verdict":report["verdict"],"result":report["result"],"counts":summary["counts"]})
        );
        return Err(DEMO);
    }
    Ok(
        json!({"observed":expected,"coverage":summary["coverage"],"diagnosticHypothesis":report["verdict"],"watchWitness":witness["witnesses"][0]["fields"],"independentApp":{"saveAttempts":expected_attempts,"storedRecords":expected_stored,"visibleState":expected_ui}}),
    )
}
// A fixed phase and static native error code make an isolated hosted demo
// failure diagnosable without printing URLs, sessions, browser output or
// raw values. No success condition/timeout/authorization is changed.
fn stage<T>(phase: &'static str, result: Result<T>) -> Result<T> {
    if let Err(e) = &result {
        eprintln!("TraceGlint demo stage {phase} failed: {}", e.0);
    }
    result
}
fn navigation_failure(nav: &Value) -> &'static str {
    if nav["isDownload"] == true {
        return "download";
    }
    match nav["errorText"].as_str() {
        Some("net::ERR_CONNECTION_REFUSED") => "connection-refused",
        Some("net::ERR_CONNECTION_RESET") => "connection-reset",
        Some("net::ERR_TIMED_OUT" | "net::ERR_CONNECTION_TIMED_OUT") => "timed-out",
        Some("net::ERR_ADDRESS_UNREACHABLE") => "address-unreachable",
        Some("net::ERR_ABORTED") => "aborted",
        Some("net::ERR_NETWORK_ACCESS_DENIED") => "network-access-denied",
        Some("net::ERR_BLOCKED_BY_CLIENT" | "net::ERR_BLOCKED_BY_ADMINISTRATOR") => "blocked",
        Some("net::ERR_SSL_PROTOCOL_ERROR") => "ssl-protocol",
        Some("net::ERR_EMPTY_RESPONSE") => "empty-response",
        Some("net::ERR_INVALID_HTTP_RESPONSE") => "invalid-http-response",
        _ => "other",
    }
}
fn exercise(fx: &Fixture, guardian: &Recorder) -> Result<Value> {
    let id = guardian.browser_id.ok_or(DEMO)?;
    let mut driver = stage("driver-connect", Browser::open_owned(guardian.port, id))?;
    // Use the guardian's sole existing blank page, as the owned launch path
    // does. Explicit navigation gives a real CDP result rather than assuming
    // createTarget(url) performed a successful network navigation.
    let targets = stage(
        "list-targets",
        driver.call(None, "Target.getTargets", json!({}), |_| {}),
    )?;
    let pages: Vec<_> = targets["targetInfos"]
        .as_array()
        .ok_or(DEMO)?
        .iter()
        .filter(|v| v["type"] == "page")
        .collect();
    if pages.len() != 1 || pages[0]["url"] != "about:blank" {
        return stage("blank-target", Err(DEMO));
    }
    let target = pages[0]["targetId"].as_str().ok_or(DEMO)?;
    let attached = stage(
        "attach-target",
        driver.call(
            None,
            "Target.attachToTarget",
            json!({"targetId":target,"flatten":true}),
            |_| {},
        ),
    )?;
    let sid = attached["sessionId"].as_str().ok_or(DEMO)?;
    stage(
        "enable-page",
        driver.call(Some(sid), "Page.enable", json!({}), |_| {}),
    )?;
    let nav = driver.call(
        Some(sid),
        "Page.navigate",
        json!({"url":format!("{}/",fx.origin)}),
        |_| {},
    );
    if nav.is_err() {
        fx.model.report_readiness();
    }
    let nav = stage("navigate", nav)?;
    if nav["errorText"].is_string() || nav["isDownload"] == true {
        eprintln!(
            "TraceGlint demo navigation result: {}",
            navigation_failure(&nav)
        );
        fx.model.report_readiness();
        return stage("navigate-result", Err(DEMO));
    }
    let frame = nav["frameId"].as_str().ok_or(DEMO)?;
    let loader = nav["loaderId"].as_str().ok_or(DEMO)?;
    let ready = wait_output(&mut driver, sid, "Ready");
    if ready.is_err() {
        fx.model.report_readiness();
    }
    stage("ready-document", ready)?;
    let tree = stage(
        "ready-frame",
        driver.call(Some(sid), "Page.getFrameTree", json!({}), |_| {}),
    )?;
    let current = &tree["frameTree"]["frame"];
    if current["id"] != frame || current["loaderId"] != loader {
        return stage("ready-frame", Err(DEMO));
    }
    if fx.model.loads.load(Ordering::SeqCst) != 1 {
        return Err(DEMO);
    }
    // A ready DOM and exact origin precede arming. Both connections identify
    // the private guardian's browser endpoint, not a user's profile.
    if stage("origin-read", evaluate(&mut driver, sid, "location.origin"))?.as_str()
        != Some(&fx.origin)
    {
        return stage("origin-mismatch", Err(DEMO));
    }
    let mut observer = stage(
        "observer-connect",
        Runtime::connect_owned(guardian.port, id),
    )?;
    if stage("observer-bind", cmd(&mut observer, &["bind", target]))?["origin"] != fx.origin {
        return stage("observer-bind-scope", Err(DEMO));
    }
    thread::sleep(Duration::from_millis(100));
    let failure = stage(
        "first-save",
        observe_save(
            fx,
            &mut observer,
            &mut driver,
            target,
            sid,
            Case {
                status: 409,
                attempts: 1,
                stored: 0,
                ui: "Conflict: not saved",
            },
        ),
    )?;
    // Fixed synthetic handler for a controlled retest, not a real user's write.
    fx.model.accepting.store(true, Ordering::SeqCst);
    let success = stage(
        "second-save",
        observe_save(
            fx,
            &mut observer,
            &mut driver,
            target,
            sid,
            Case {
                status: 204,
                attempts: 2,
                stored: 1,
                ui: "Saved",
            },
        ),
    )?;
    // Independent reload of the same synthetic app after capture sealed. The
    // initial HTML reflects the server's state; this is not a 2xx inference.
    stage(
        "reload-start",
        driver.call(Some(sid), "Page.reload", json!({}), |_| {}),
    )?;
    let until = Instant::now() + Duration::from_secs(4);
    let mut reloaded = false;
    while Instant::now() < until {
        if fx.model.loads.load(Ordering::SeqCst) == 2
            && evaluate(&mut driver, sid, "Number(document.body?.dataset.load ?? 0)")
                .ok()
                .and_then(|v| v.as_u64())
                == Some(2)
            && evaluate(&mut driver, sid, OUTPUT)
                .ok()
                .as_ref()
                .and_then(Value::as_str)
                == Some("Saved")
        {
            reloaded = true;
            break;
        }
        thread::sleep(Duration::from_millis(20));
    }
    if !reloaded || fx.model.current() != (2, 1) {
        return stage("reload-state", Err(DEMO));
    }
    let detached = stage("observer-detach", cmd(&mut observer, &["detach"]))?;
    if detached["status"] != "ok" || detached["browserClosed"] != false {
        return stage("observer-detach-receipt", Err(CLEAN));
    }
    Ok(
        json!({"before":failure,"after":success,"independentReload":{"visibleState":"Saved","storedRecords":1,"documentLoads":2},
        "diagnosis":"The first save was rejected by the server (HTTP 409), and no record was stored. The controlled retest returned HTTP 204, and the independent server state and reload confirmed one stored record.",
        "lesson":"A passing Glint assertion confirmed the diagnostic hypothesis, not business success. Verify application state independently."}),
    )
}
pub fn run_demo() -> Result<Value> {
    if !chrome_program().is_file() {
        return Err(Error(
            "UNSUPPORTED",
            "The isolated demo needs Chrome/Chromium at the documented system location. Run traceglint doctor.",
        ));
    }
    let fixture = Fixture::new().map_err(|_| {
        Error(
            "DEMO_STARTUP",
            "The demo could not start its local loopback fixture. Check local listening permissions and retry; no diagnosis was made.",
        )
    })?;
    let guardian = Recorder::browser_only().map_err(|_| {
        Error(
            "BROWSER_STARTUP",
            "The demo could not start its private Chromium or open its debugging connection. Run traceglint doctor; check Chromium startup permission and a writable temporary directory. Keep the browser sandbox enabled.",
        )
    })?;
    let result = exercise(&fixture, &guardian);
    // Close only the guard-owned profile even if the independent or observed
    // state failed. Do not claim a pass if cleanup cannot be confirmed.
    stage("guardian-cleanup", guardian.close_browser())?;
    drop(fixture);
    let result = result?;
    Ok(
        json!({"schema":"traceglint.demo.v1","status":"ok","scope":"synthetic localhost app; fresh private Chromium, external driver and TraceGlint observer; no user browser or raw recording",
        "result":result,"cleanup":{"privateBrowserClosed":true,"temporaryProfileRemoved":true,"fixtureStopped":true},"next":"For your own isolated test page, use attach, pages, bind, start, stop and query, or a bounded Glint investigation."}),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn navigation_failure_diagnostic_never_exports_unrecognized_error_text() {
        assert_eq!(
            navigation_failure(&json!({"errorText":"net::ERR_CONNECTION_REFUSED"})),
            "connection-refused"
        );
        assert_eq!(
            navigation_failure(&json!({"errorText":"private unrecognized data"})),
            "other"
        );
        assert_eq!(navigation_failure(&json!({"isDownload":true})), "download");
    }

    #[test]
    fn fixture_accepts_delayed_http_on_inherited_nonblocking_socket() {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
        let address = listener.local_addr().unwrap();
        let model = Arc::new(Model::default());
        let db = model.clone();
        let (accepted, notice) = std::sync::mpsc::channel();
        let worker = thread::spawn(move || {
            let (socket, _) = listener.accept().unwrap();
            // Reproduce a BSD-style accepted socket on every OS, including
            // platforms whose accept deliberately clears nonblocking mode.
            socket.set_nonblocking(true).unwrap();
            accepted.send(()).unwrap();
            serve_fixture(socket, &db).unwrap();
        });
        let mut client = TcpStream::connect(address).unwrap();
        client
            .set_read_timeout(Some(Duration::from_secs(2)))
            .unwrap();
        notice.recv_timeout(Duration::from_secs(1)).unwrap();
        thread::sleep(Duration::from_millis(40));
        client
            .write_all(b"GET / HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n")
            .unwrap();
        let mut response = String::new();
        client.read_to_string(&mut response).unwrap();
        worker.join().unwrap();
        assert!(response.starts_with("HTTP/1.1 200 OK"));
        assert!(response.contains("<output id=\"result\">Ready</output>"));
        assert_eq!(model.loads.load(Ordering::SeqCst), 1);
        assert_eq!(model.received.load(Ordering::Relaxed), 1);
        assert_eq!(model.read_timeouts.load(Ordering::Relaxed), 0);
    }
}
