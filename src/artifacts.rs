//! Explicit raw local artifacts. Never publish a partial file and never replace
//! an existing one. Heavy gathering is in the short-lived CLI, not the daemon.
use crate::{
    DENIED, Error, Result, STALE, TIMEOUT,
    capture::local,
    cdp::{Browser, Packet},
    debugger::{self, Owner},
    storage,
};
use serde_json::{Value, json};
use std::{
    fs::{self, File, OpenOptions},
    io::Write,
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    thread,
    time::{Duration, Instant},
};
use uuid::Uuid;
#[path = "demo.rs"]
mod demo;
#[path = "record_guard.rs"]
mod guard;
#[path = "launch.rs"]
mod launch;
pub use demo::{doctor, run_demo};
pub use launch::OwnedLaunch;
pub fn serve_guard() -> Result<Value> {
    guard::serve()
}
pub const FILE: Error = Error(
    "ARTIFACT_IO",
    "Choose a new ordinary local artifact path in an existing directory. Never overwrite the source.",
);
pub const LIMIT: Error = Error(
    "ARTIFACT_LIMIT",
    "Artifact exceeds the selected budget. For large offline files try trace-scan, trace-slice or heap-census (512 MiB cap); retained/call-tree and live recording limits are separate.",
);
const CAP: usize = 32 << 20;
struct Spool {
    file: Option<File>,
    tmp: PathBuf,
    dest: PathBuf,
    bytes: usize,
}
impl Spool {
    fn new(name: &str, ext: &str) -> Result<Self> {
        let path = Path::new(name);
        let basename = path.file_name().and_then(|s| s.to_str()).ok_or(FILE)?;
        if name.starts_with(r"\\")
            || !basename.ends_with(ext)
            || basename.len() > 160
            || !basename
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
            || path.exists()
        {
            return Err(FILE);
        }
        let parent = path
            .parent()
            .filter(|p| !p.as_os_str().is_empty())
            .unwrap_or(Path::new("."))
            .canonicalize()
            .map_err(|_| FILE)?;
        if !parent.is_dir() || parent.to_string_lossy().starts_with(r"\\?\UNC\") {
            return Err(FILE);
        }
        let tmp = parent.join(format!(".tg-{}.partial", Uuid::new_v4().simple()));
        let file = OpenOptions::new()
            .create_new(true)
            .write(true)
            .open(&tmp)
            .map_err(|_| FILE)?;
        Ok(Self {
            file: Some(file),
            tmp,
            dest: parent.join(basename),
            bytes: 0,
        })
    }
    fn push(&mut self, bytes: &[u8]) -> Result<()> {
        if bytes.len() > CAP - self.bytes {
            return Err(LIMIT);
        }
        self.file
            .as_mut()
            .ok_or(FILE)?
            .write_all(bytes)
            .map_err(|_| FILE)?;
        self.bytes += bytes.len();
        Ok(())
    }
    fn seal(&mut self) -> Result<()> {
        self.file.take().ok_or(FILE)?.sync_all().map_err(|_| FILE)?;
        if self.bytes < 2 {
            return Err(FILE);
        }
        Ok(())
    }
    fn publish_sealed(&self) -> Result<usize> {
        if self.file.is_some() || self.bytes < 2 {
            return Err(FILE);
        }
        fs::hard_link(&self.tmp, &self.dest).map_err(|_| FILE)?;
        Ok(self.bytes)
    }
    fn publish(&mut self) -> Result<usize> {
        self.seal()?;
        self.publish_sealed()
    }
}
impl Drop for Spool {
    fn drop(&mut self) {
        self.file.take();
        let _ = fs::remove_file(&self.tmp);
    }
}
struct PrivateChrome {
    child: Option<Child>,
    dir: PathBuf,
    base: PathBuf,
}
impl Drop for PrivateChrome {
    fn drop(&mut self) {
        if let Some(c) = self.child.as_mut() {
            let due = Instant::now() + Duration::from_millis(650);
            while c.try_wait().ok().flatten().is_none() && Instant::now() < due {
                thread::sleep(Duration::from_millis(25))
            }
            if c.try_wait().ok().flatten().is_none() {
                let _ = c.kill();
                let _ = c.wait();
            }
        }
        // Fresh create_dir, exact canonical parent and UUID name: never delete a user profile.
        if self.dir.canonicalize().ok().as_ref() == Some(&self.dir)
            && self.dir.parent() == Some(self.base.as_path())
            && self
                .dir
                .file_name()
                .and_then(|v| v.to_str())
                .and_then(|s| s.strip_prefix("traceglint-profile-"))
                .is_some_and(|s| Uuid::parse_str(s).is_ok())
        {
            for _ in 0..8 {
                if fs::remove_dir_all(&self.dir).is_ok() {
                    break;
                }
                thread::sleep(Duration::from_millis(100))
            }
        }
    }
}
fn chrome_program() -> PathBuf {
    if cfg!(windows) {
        PathBuf::from(r"C:\Program Files\Google\Chrome\Application\chrome.exe")
    } else if cfg!(target_os = "macos") {
        PathBuf::from("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
    } else if cfg!(target_os = "linux") {
        [
            "/usr/bin/google-chrome",
            "/usr/bin/google-chrome-stable",
            "/usr/bin/chromium",
        ]
        .into_iter()
        .map(PathBuf::from)
        .find(|p| p.is_file())
        .unwrap_or_else(|| PathBuf::from("/usr/bin/chromium"))
    } else {
        PathBuf::from("/usr/bin/chromium")
    }
}
fn chrome() -> Result<(PrivateChrome, Browser, (u16, Uuid))> {
    let program = chrome_program();
    if !program.is_file() {
        return Err(Error(
            "UNSUPPORTED",
            "Install Chromium at the documented system location. A private profiling browser is required.",
        ));
    }
    let base = std::env::temp_dir().canonicalize().map_err(|_| FILE)?;
    let dir = base.join(format!("traceglint-profile-{}", Uuid::new_v4().simple()));
    fs::create_dir(&dir).map_err(|_| FILE)?;
    let mut owner = PrivateChrome {
        child: None,
        dir,
        base,
    };
    let mut c = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x08000000);
    }
    c.arg(format!("--user-data-dir={}", owner.dir.display()))
        .args([
            "--headless=new",
            "--no-first-run",
            "--no-default-browser-check",
            "--disable-background-networking",
            "--disable-sync",
            "--disable-extensions",
            "--remote-debugging-address=127.0.0.1",
            "--remote-debugging-port=0",
            "about:blank",
        ])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    owner.child = Some(c.spawn().map_err(|_| FILE)?);
    let due = Instant::now() + Duration::from_secs(10);
    while Instant::now() < due {
        if owner
            .child
            .as_mut()
            .ok_or(FILE)?
            .try_wait()
            .map_err(|_| FILE)?
            .is_some()
        {
            return Err(FILE);
        }
        if let Ok(s) = fs::read_to_string(owner.dir.join("DevToolsActivePort"))
            && s.len() < 512
            && let Some(port) = s.lines().next().and_then(|s| s.parse::<u16>().ok())
            && let Some(id) = s
                .lines()
                .nth(1)
                .and_then(|v| v.strip_prefix("/devtools/browser/"))
                .and_then(|s| Uuid::parse_str(s).ok())
            && let Ok(b) = Browser::open_owned(port, id)
        {
            return Ok((owner, b, (port, id)));
        }
        thread::sleep(Duration::from_millis(40));
    }
    Err(TIMEOUT)
}
/// Framed, explicit handoff from the application-owned Playwright recorder.
pub fn store_existing_trace(out: &str) -> Result<Value> {
    store_existing(out, None)
}
pub fn store_existing_heap(out: &str, budget_mib: u32) -> Result<Value> {
    if !(1..=32).contains(&budget_mib) {
        return Err(crate::INPUT);
    }
    store_existing(out, Some(budget_mib as usize * (1 << 20)))
}
fn store_existing(out: &str, heap_budget: Option<usize>) -> Result<Value> {
    use std::io::Read;
    let mut d = if heap_budget.is_some() {
        guard::Recorder::external_heap(out)?
    } else {
        guard::Recorder::external_trace(out)?
    };
    let mut input = std::io::stdin().lock();
    let mut m = [0; 8];
    input.read_exact(&mut m).map_err(|_| FILE)?;
    if &m
        != if heap_budget.is_some() {
            b"TGHEAP01"
        } else {
            b"TGTRACE1"
        }
    {
        return Err(FILE);
    }
    let mut charged = 0usize;
    let mut buf = vec![0; 65536];
    loop {
        let mut n = [0; 4];
        input.read_exact(&mut n).map_err(|_| FILE)?;
        let n = u32::from_le_bytes(n) as usize;
        if n == 0 {
            let mut extra = [0; 1];
            if input.read(&mut extra).map_err(|_| FILE)? != 0 {
                return Err(FILE);
            };
            break;
        }
        if n > buf.len() || n > heap_budget.unwrap_or(CAP).saturating_sub(charged) {
            return Err(LIMIT);
        }
        input.read_exact(&mut buf[..n]).map_err(|_| FILE)?;
        d.push(&buf[..n])?;
        charged += n;
    }
    let bytes = d.publish()?;
    if let Some(max_bytes) = heap_budget {
        return Ok(
            json!({"status":"ok","kind":"v8-heapsnapshot","bytes":bytes,"maxBytes":max_bytes,"scope":"explicit local framed input; browser identity and capture scope verified separately by owner-side recorder","parsedBeforePublish":true}),
        );
    }
    Ok(
        json!({"status":"ok","kind":"chrome-trace-json","bytes":bytes,"scope":"explicit local framed input; browser identity and capture scope are verified separately by the owner-side recorder","parsedBeforePublish":true}),
    )
}
pub fn record_trace(raw: &str, secs: u64, out: &str) -> Result<Value> {
    let url = local(raw)?;
    if !(1..=10).contains(&secs)
        || url.query().is_some()
        || url.fragment().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.path().len() > 200
    {
        return Err(DENIED);
    }
    let mut dest = guard::Recorder::open(out, true)?;
    let mut b = Browser::open_owned(dest.port, dest.browser_id.ok_or(STALE)?)?;
    {
        let targets = b.call(None, "Target.getTargets", json!({}), |_| {})?;
        let pages: Vec<_> = targets["targetInfos"]
            .as_array()
            .ok_or(STALE)?
            .iter()
            .filter(|t| t["type"] == "page")
            .collect();
        let [p] = pages.as_slice() else {
            return Err(STALE);
        };
        if p["url"] != "about:blank" {
            return Err(STALE);
        }
        let tab = p["targetId"].as_str().ok_or(STALE)?;
        let session = b.call(
            None,
            "Target.attachToTarget",
            json!({"targetId":tab,"flatten":true}),
            |_| {},
        )?;
        let sid = session["sessionId"].as_str().ok_or(STALE)?;
        b.call(Some(sid), "Page.enable", json!({}), |_| {})?;
        b.call(Some(sid),"Tracing.start",json!({"transferMode":"ReturnAsStream","streamFormat":"json","streamCompression":"none","traceConfig":{"recordMode":"recordUntilFull","traceBufferSizeInKb":8192,"includedCategories":["devtools.timeline","disabled-by-default-devtools.timeline","disabled-by-default-devtools.timeline.frame","blink.user_timing","toplevel","v8.execute","disabled-by-default-v8.cpu_profiler"]}}),|_|{})?;
        let nav = b.call(Some(sid), "Page.navigate", json!({"url":raw}), |_| {})?;
        if !nav["errorText"].is_null() {
            return Err(STALE);
        }
        let end = Instant::now() + Duration::from_secs(secs);
        while Instant::now() < end {
            b.poll()?;
        }
        let tree = b.call(Some(sid), "Page.getFrameTree", json!({}), |_| {})?;
        if tree["frameTree"]["frame"]["url"].as_str() != Some(raw) {
            return Err(STALE);
        }
        let mut finish = None;
        let check = |p: Packet, store: &mut Option<Value>| {
            if p.session_id.as_deref() == Some(sid)
                && p.method.as_deref() == Some("Tracing.tracingComplete")
            {
                *store = Some(p.params)
            }
        };
        b.call(Some(sid), "Tracing.end", json!({}), |p| {
            check(p, &mut finish)
        })?;
        let due = Instant::now() + Duration::from_secs(10);
        while finish.is_none() && Instant::now() < due {
            if let Some(p) = b.poll()? {
                check(p, &mut finish)
            }
        }
        let done = finish.ok_or(TIMEOUT)?;
        let handle = done["stream"].as_str().ok_or(STALE)?;
        let mut eof = false;
        for _ in 0..4096 {
            let x = b.call(
                Some(sid),
                "IO.read",
                json!({"handle":handle,"size":65536}),
                |_| {},
            )?;
            if x["base64Encoded"] == true {
                return Err(FILE);
            }
            dest.push(x["data"].as_str().ok_or(FILE)?.as_bytes())?;
            if x["eof"] == true {
                eof = true;
                break;
            }
        }
        b.call(Some(sid), "IO.close", json!({"handle":handle}), |_| {})?;
        if !eof {
            return Err(LIMIT);
        }
        let n = dest.publish()?;
        let lost = done["dataLossOccurred"].as_bool();
        Ok(
            json!({"status":if lost==Some(false){"ok"}else{"partial"},"kind":"chrome-trace-json","bytes":n,"observedLoss":lost,"recordSeconds":secs,"scope":"new private Chrome instance only; raw local artifact, may include application metadata","sandboxDisabled":false}),
        )
    }
}
pub fn record_heap(permit: &Value, out: &str, gc: bool) -> Result<Value> {
    let port = permit["port"]
        .as_u64()
        .and_then(|n| u16::try_from(n).ok())
        .ok_or(STALE)?;
    let own = Owner {
        target: permit["target"].as_str().ok_or(STALE)?,
        context: permit["context"].as_str().ok_or(STALE)?,
        origin: permit["origin"].as_str().ok_or(STALE)?,
    };
    let mut dest = guard::Recorder::open(out, false)?;
    let mut b = Browser::open(port)?;
    let sid = debugger::attach(&mut b, &own)?;
    let result = (|| {
        b.call(Some(&sid), "Page.enable", json!({}), |_| {})?;
        let first = storage::document(&mut b, &sid, own.origin)?;
        b.call(Some(&sid), "HeapProfiler.enable", json!({}), |_| {})?;
        if gc {
            b.call_until(
                Some(&sid),
                "HeapProfiler.collectGarbage",
                json!({}),
                Duration::from_secs(10),
                |_| {},
            )?;
        }
        let mut error = None;
        let mut chunks = 0;
        b.call_until(
            Some(&sid),
            "HeapProfiler.takeHeapSnapshot",
            json!({"reportProgress":false,"captureNumericValue":false,"exposeInternals":false}),
            Duration::from_secs(30),
            |p| {
                if p.session_id.as_deref() != Some(&sid) {
                    return;
                }
                if p.method.as_deref() == Some("Page.frameNavigated")
                    && p.params["frame"]["parentId"].is_null()
                {
                    error = Some(STALE)
                }
                if error.is_none()
                    && p.method.as_deref() == Some("HeapProfiler.addHeapSnapshotChunk")
                {
                    chunks += 1;
                    error = p.params["chunk"]
                        .as_str()
                        .ok_or(FILE)
                        .and_then(|s| dest.push(s.as_bytes()))
                        .err();
                }
            },
        )?;
        if let Some(e) = error {
            return Err(e);
        }
        if chunks == 0 || storage::document(&mut b, &sid, own.origin)? != first {
            return Err(STALE);
        }
        b.call(Some(&sid), "HeapProfiler.disable", json!({}), |_| {})?;
        Ok(chunks)
    })();
    debugger::detach(&mut b, &sid)?;
    let n = result?;
    let bytes = dest.publish()?;
    Ok(
        json!({"status":"ok","kind":"v8-heapsnapshot","chunks":n,"bytes":bytes,"explicitGC":gc,"scope":"exclusive temporary target only; raw local artifact may contain page strings; no contents exported in CLI response"}),
    )
}
