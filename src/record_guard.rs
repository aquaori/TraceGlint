//! Private recording/demo browser owner. The requesting CLI owns the only write end of
//! a pipe. If it exits (even forcefully), EOF reaches this process, which owns
//! the exact new temp file and, for traces, the distinct private Chrome.
//! No arbitrary cleanup paths, inherited browser credentials or unsafe code.
use super::{CAP, FILE, LIMIT, Spool, chrome};
use crate::{Error, Result};
use serde_json::{Value, json};
use std::{
    io::{self, BufRead, BufReader, Read, Write},
    process::{Child, ChildStdout, Command, Stdio},
};
const MAGIC: &[u8; 8] = b"TGguard1";
pub(super) struct Recorder {
    child: Child,
    output: BufReader<ChildStdout>,
    bytes: usize,
    mode: u8,
    pub port: u16,
    pub browser_id: Option<uuid::Uuid>,
}
fn number(out: &mut impl BufRead) -> Result<u64> {
    let mut line = String::new();
    out.take(160).read_line(&mut line).map_err(|_| FILE)?;
    if !line.ends_with('\n') {
        return Err(FILE);
    }
    line.trim().parse().map_err(|_| FILE)
}
impl Recorder {
    pub fn open(path: &str, trace: bool) -> Result<Self> {
        Self::open_mode(path, u8::from(trace))
    }
    pub fn external_trace(path: &str) -> Result<Self> {
        Self::open_mode(path, 2)
    }
    pub fn external_heap(path: &str) -> Result<Self> {
        Self::open_mode(path, 3)
    }
    pub fn browser_only() -> Result<Self> {
        Self::open_mode("demo", 4)
    }
    // Independent fallback bounds the browser even if the foreground owner
    // gets stuck in a request. The public launch TTL starts after navigation.
    // Twenty seconds cover bounded startup/navigation plus cleanup grace.
    pub fn timed_browser(ttl_seconds: u64) -> Result<Self> {
        if !(2..=600).contains(&ttl_seconds) {
            return Err(FILE);
        }
        Self::open_mode(&ttl_seconds.to_string(), 5)
    }
    pub fn close_browser(mut self) -> Result<()> {
        if !matches!(self.mode, 4 | 5) {
            return Err(FILE);
        }
        self.child.stdin.take();
        let clean = number(&mut self.output)? == 0;
        let exited = self.child.wait().map_err(|_| FILE)?.success();
        if clean && exited {
            Ok(())
        } else {
            Err(Error(
                "CLEANUP_INCOMPLETE",
                "The disposable browser guardian did not confirm cleanup.",
            ))
        }
    }
    fn open_mode(path: &str, mode: u8) -> Result<Self> {
        let trace = matches!(mode, 1 | 4 | 5);
        if path.is_empty() || path.len() > 4096 {
            return Err(FILE);
        }
        let mut cmd = Command::new(std::env::current_exe().map_err(|_| FILE)?);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x08000000);
        }
        let mut child = cmd
            .arg("__profile_guard")
            .env_remove("TRACEGLINT_SESSION")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|_| FILE)?;
        let output = BufReader::new(child.stdout.take().ok_or(FILE)?);
        let mut owner = Self {
            child,
            output,
            bytes: 0,
            mode,
            port: 0,
            browser_id: None,
        };
        let input = owner.child.stdin.as_mut().ok_or(FILE)?;
        input
            .write_all(MAGIC)
            .and_then(|_| input.write_all(&[mode]))
            .and_then(|_| input.write_all(&(path.len() as u32).to_le_bytes()))
            .and_then(|_| input.write_all(path.as_bytes()))
            .and_then(|_| input.flush())
            .map_err(|_| FILE)?;
        let port = number(&mut owner.output)?;
        owner.port = u16::try_from(port).map_err(|_| FILE)?;
        if trace == (owner.port == 0) {
            return Err(FILE);
        }
        if trace {
            let mut id = [0; 16];
            owner.output.read_exact(&mut id).map_err(|_| FILE)?;
            owner.browser_id = Some(uuid::Uuid::from_bytes(id));
        }
        Ok(owner)
    }
    pub fn push(&mut self, data: &[u8]) -> Result<()> {
        if data.len() > CAP - self.bytes {
            return Err(LIMIT);
        }
        let output = self.child.stdin.as_mut().ok_or(FILE)?;
        for part in data.chunks(65536) {
            output
                .write_all(&(part.len() as u32).to_le_bytes())
                .and_then(|_| output.write_all(part))
                .map_err(|_| FILE)?;
        }
        self.bytes += data.len();
        Ok(())
    }
    pub fn publish(&mut self) -> Result<usize> {
        if self.bytes < 2 {
            return Err(FILE);
        }
        let input = self.child.stdin.as_mut().ok_or(FILE)?;
        input
            .write_all(&0u32.to_le_bytes())
            .and_then(|_| input.flush())
            .map_err(|_| FILE)?;
        if number(&mut self.output)? != self.bytes as u64 {
            return Err(FILE);
        }
        Ok(self.bytes)
    }
}
impl Drop for Recorder {
    fn drop(&mut self) {
        self.child.stdin.take();
        let _ = self.child.wait();
    }
}
fn read32(input: &mut impl Read) -> Result<u32> {
    let mut b = [0; 4];
    input.read_exact(&mut b).map_err(|_| FILE)?;
    Ok(u32::from_le_bytes(b))
}
fn wait_for_owner_eof(input: &mut impl Read) -> Result<()> {
    // EOF on the unique parent's pipe means explicit close or cancellation.
    // No browser commands, paths or arbitrary control are accepted here.
    let mut unexpected = [0u8; 1];
    if input.read(&mut unexpected).map_err(|_| FILE)? != 0 {
        return Err(FILE);
    }
    Ok(())
}
fn browser_only_guard(wait: impl FnOnce() -> Result<()>) -> Result<Value> {
    let (owner, mut browser, (port, id)) = chrome()?;
    let profile = owner.dir.clone();
    let mut output = io::stdout().lock();
    let receipt = (|| -> Result<()> {
        writeln!(output, "{port}").map_err(|_| FILE)?;
        output.write_all(id.as_bytes()).map_err(|_| FILE)?;
        output.flush().map_err(|_| FILE)?;
        wait()
    })();
    let _ = browser.call(None, "Browser.close", json!({}), |_| {});
    drop(browser);
    drop(owner);
    if profile.try_exists().map_err(|_| FILE)? {
        return Err(Error(
            "CLEANUP_INCOMPLETE",
            "The disposable browser profile did not disappear.",
        ));
    }
    receipt?;
    writeln!(output, "0").map_err(|_| FILE)?;
    output.flush().map_err(|_| FILE)?;
    Ok(json!({"status":"ok"}))
}
pub(super) fn serve() -> Result<Value> {
    let mut input = io::stdin().lock();
    let mut magic = [0; 8];
    let mut mode = [0; 1];
    input
        .read_exact(&mut magic)
        .and_then(|_| input.read_exact(&mut mode))
        .map_err(|_| FILE)?;
    if &magic != MAGIC || mode[0] > 5 {
        return Err(FILE);
    }
    let n = read32(&mut input)? as usize;
    if !(1..=4096).contains(&n) {
        return Err(FILE);
    }
    let mut p = vec![0; n];
    input.read_exact(&mut p).map_err(|_| FILE)?;
    if mode[0] == 4 {
        // Constant demo protocol, not a filesystem path. No spool or raw file.
        if p != b"demo" {
            return Err(FILE);
        }
        return browser_only_guard(|| wait_for_owner_eof(&mut input));
    }
    if mode[0] == 5 {
        let ttl = std::str::from_utf8(&p)
            .map_err(|_| FILE)?
            .parse::<u64>()
            .map_err(|_| FILE)?;
        if !(2..=600).contains(&ttl) {
            return Err(FILE);
        }
        // Release the original stdin lock before a private waiter obtains it.
        // Once the guardian exits, the process ends even if the reader has
        // not returned. Only this process's validated profile is closed.
        drop(input);
        return browser_only_guard(|| {
            let (tx, rx) = std::sync::mpsc::channel();
            std::thread::spawn(move || {
                let _ = tx.send(wait_for_owner_eof(&mut io::stdin().lock()));
            });
            match rx.recv_timeout(std::time::Duration::from_secs(ttl + 20)) {
                Ok(result) => result,
                Err(std::sync::mpsc::RecvTimeoutError::Timeout) => Ok(()),
                Err(_) => Err(FILE),
            }
        });
    }
    let mut spool = Spool::new(
        std::str::from_utf8(&p).map_err(|_| FILE)?,
        if matches!(mode[0], 1 | 2) {
            ".trace.json"
        } else {
            ".heapsnapshot"
        },
    )?;
    let mut browser = if mode[0] == 1 { Some(chrome()?) } else { None };
    let mut output = io::stdout().lock();
    let answer = (|| -> Result<()> {
        writeln!(
            output,
            "{}",
            browser.as_ref().map_or(0, |(_, _, (port, _))| *port)
        )
        .map_err(|_| FILE)?;
        if let Some((_, _, (_, id))) = browser.as_ref() {
            output.write_all(id.as_bytes()).map_err(|_| FILE)?;
        }
        output.flush().map_err(|_| FILE)?;
        let mut buf = vec![0; 65536];
        loop {
            let n = read32(&mut input)? as usize;
            if n == 0 {
                let bytes = if matches!(mode[0], 2 | 3) {
                    // Close the writer before the guarded reader opens the
                    // spool; Windows heap import disallows sharing with writers.
                    spool.seal()?;
                    let path = spool.tmp.to_str().ok_or(FILE)?;
                    if mode[0] == 2 {
                        let checked = crate::trace::index(path)?;
                        if checked["recordCount"].as_u64().unwrap_or(0) == 0 {
                            return Err(FILE);
                        }
                    } else {
                        // canonicalize on Windows returns a trusted local
                        // verbatim drive path. The public large-input reader
                        // intentionally rejects all UNC/verbatim strings, so
                        // normalize ONLY our verified local drive spool.
                        #[cfg(windows)]
                        let path = path
                            .strip_prefix(r"\\?\")
                            .filter(|p| {
                                let b = p.as_bytes();
                                b.len() >= 3
                                    && b[0].is_ascii_alphabetic()
                                    && b[1] == b':'
                                    && b[2] == b'\\'
                            })
                            .unwrap_or(path);
                        let checked = crate::large_heap::census(path, "TraceGlintValidationOnly")?;
                        if checked["status"] != "ok" || checked["nodes"].as_u64().unwrap_or(0) == 0
                        {
                            return Err(FILE);
                        }
                    }
                    spool.publish_sealed()?
                } else {
                    spool.publish()?
                };
                writeln!(output, "{bytes}")
                    .and_then(|_| output.flush())
                    .map_err(|_| FILE)?;
                break;
            }
            if n > buf.len() {
                return Err(LIMIT);
            }
            input.read_exact(&mut buf[..n]).map_err(|_| FILE)?;
            spool.push(&buf[..n])?;
        }
        Ok(())
    })();
    if let Some((_, b, _)) = browser.as_mut() {
        let _ = b.call(None, "Browser.close", json!({}), |_| {});
    }
    answer.map_err(|_| {
        Error(
            "RECORD_ABORTED",
            "Incomplete private recording was not published.",
        )
    })?;
    Ok(json!({"status":"ok"}))
}
