//! One bounded probe on an explicitly disposable, pinned build. No general
//! expressions, raw strings, persistent stack handles, or resume of distinguishable foreign
//! pauses. The operator must maintain exclusive control of the disposable lease: CDP does not
//! certify another session's coincident breakpoint ownership.
use crate::{
    BUSY, Error, INPUT, Result, TIMEOUT,
    cdp::{Browser, Packet},
    debugger::{self, Owner},
    sourcemap::{self, Manifest, Point},
};
use serde_json::{Value, json};
use std::{
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, Ordering},
        mpsc,
    },
    thread,
    time::{Duration, Instant},
};
const CLEAN: Error = Error(
    "CLEANUP_INCOMPLETE",
    "Probe cleanup was not confirmed; end the disposable lease. No borrowed page was controlled.",
);
pub struct Spec {
    pub port: u16,
    pub target: String,
    pub context: String,
    pub origin: String,
    pub due: Instant,
    pub manifest: Manifest,
    pub source: String,
    pub line: u32,
    pub column: u32,
    pub local: String,
    pub shape: Option<crate::projection::Shape>,
}
pub struct Job {
    cancel: Arc<AtomicBool>,
    info: Arc<Mutex<Value>>,
    thread: Option<thread::JoinHandle<()>>,
}
impl Job {
    pub fn done(&self) -> bool {
        self.thread.as_ref().is_none_or(|t| t.is_finished())
    }
    pub fn status(&self) -> Result<Value> {
        self.info.lock().map(|v| v.clone()).map_err(|_| CLEAN)
    }
    pub fn stop(&mut self) -> Result<Value> {
        self.cancel.store(true, Ordering::Release);
        if let Some(t) = self.thread.take() {
            t.join().map_err(|_| CLEAN)?
        }
        self.status()
    }
    pub fn arm(s: Spec) -> Result<Self> {
        if !ident(&s.local) || s.due <= Instant::now() + Duration::from_millis(200) {
            return Err(INPUT);
        }
        let cancel = Arc::new(AtomicBool::new(false));
        let info = Arc::new(Mutex::new(json!({"status":"ok","phase":"starting"})));
        let (ready, rx) = mpsc::sync_channel(1);
        let c = cancel.clone();
        let state = info.clone();
        let th = thread::Builder::new()
            .name("traceglint-owned-probe".into())
            .spawn(move || {
                let mut ready = Some(ready);
                let result = run(s, &c, &state, &mut ready);
                if let Some(tx) = ready {
                    let _ = tx.send(Err(result.as_ref().err().copied().unwrap_or(CLEAN)));
                }
                if let Ok(mut v) = state.lock() {
                    *v = result.unwrap_or_else(|e| e.json());
                }
            })
            .map_err(|_| BUSY)?;
        let job = Self {
            cancel,
            info,
            thread: Some(th),
        };
        rx.recv_timeout(Duration::from_secs(12))
            .map_err(|_| TIMEOUT)??;
        Ok(job)
    }
}
impl Drop for Job {
    fn drop(&mut self) {
        self.cancel.store(true, Ordering::Release);
        if let Some(t) = self.thread.take() {
            let _ = t.join();
        }
    }
}
fn ident(s: &str) -> bool {
    let mut chars = s.bytes();
    let protected = s.to_ascii_lowercase();
    s.len() <= 32
        && chars
            .next()
            .is_some_and(|b| b.is_ascii_alphabetic() || b == b'_')
        && chars.all(|b| b.is_ascii_alphanumeric() || b == b'_')
        && ![
            "undefined",
            "true",
            "false",
            "null",
            "nan",
            "infinity",
            "this",
            "window",
            "document",
            "globalthis",
            "self",
            "constructor",
            "__proto__",
            "prototype",
            "arguments",
            "eval",
            "location",
            "process",
        ]
        .contains(&protected.as_str())
        && ![
            "secret", "pass", "token", "cookie", "cred", "auth", "private", "session", "key",
        ]
        .iter()
        .any(|s| protected.contains(s))
}
type Ready = Option<mpsc::SyncSender<Result<()>>>;
fn run(s: Spec, c: &AtomicBool, state: &Mutex<Value>, ready: &mut Ready) -> Result<Value> {
    let mut b = Browser::open(s.port)?;
    let o = Owner {
        target: &s.target,
        context: &s.context,
        origin: &s.origin,
    };
    let sid = debugger::attach(&mut b, &o)?;
    let result = (|| {
        let r = debugger::resolve(&mut b, &sid, &o, &s.manifest, (&s.source, s.line, s.column))?;
        let mut pending = None;
        let placed=b.call(Some(&sid),"Debugger.setBreakpoint",json!({"location":{"scriptId":r.script,"lineNumber":r.point.line,"columnNumber":r.point.column}}),|p|take_pause(&mut pending,p,&sid))?;
        let id = placed["breakpointId"]
            .as_str()
            .filter(|id| !id.is_empty() && id.len() < 512)
            .ok_or(CLEAN)?;
        let loc = &placed["actualLocation"];
        let result = (|| {
            if !within(loc, &r.script, r.point) {
                return Err(sourcemap::GAP);
            }
            let arm = json!({"status":"ok","phase":"armed","generated":{"path":s.manifest.generated,"line":r.point.line+1,"column":loc["columnNumber"].as_u64().ok_or(CLEAN)?+1},"sampleLimit":1,"automaticResume":"visible exact breakpoint only; requires exclusive debugger operation of this lease"});
            *state.lock().map_err(|_| CLEAN)? = arm;
            ready.take().ok_or(CLEAN)?.send(Ok(())).map_err(|_| CLEAN)?;
            loop {
                if let Some(p) = pending.take() {
                    let frame = &p["callFrames"][0];
                    if !p["hitBreakpoints"]
                        .as_array()
                        .is_some_and(|v| v.len() == 1 && v[0] == id)
                        || frame["location"] != *loc
                        || p["reason"] != "other"
                    {
                        return Err(debugger::FOREIGN);
                    }
                    // Exactly our breakpoint. The sample can fail; that does not excuse leaving the owned page paused.
                    let sample = (|| {
                        let scope = frame["scopeChain"]
                            .as_array()
                            .and_then(|v| v.iter().find(|s| s["type"] == "local"))
                            .and_then(|v| v["object"]["objectId"].as_str())
                            .ok_or(CLEAN)?;
                        if let Some(shape) = &s.shape {
                            return crate::debug_values::sample(
                                &mut b, &sid, scope, &s.local, shape, s.due,
                            );
                        }
                        let js = "function(name){const d=Object.getOwnPropertyDescriptor(this,name);if(!d||!('value' in d))return 'unavailable';const v=d.value;return v===null?'null':typeof v==='boolean'?v:typeof v==='number'&&v>=-1000000&&v<=1000000?v:'unavailable'}";
                        let value=b.call(Some(&sid),"Runtime.callFunctionOn",json!({"objectId":scope,"functionDeclaration":js,"arguments":[{"value":s.local}],"silent":true,"throwOnSideEffect":true,"returnByValue":true}),|_|{})?;
                        if !value["exceptionDetails"].is_null() {
                            return Ok::<_, Error>(json!({"kind":"unavailable"}));
                        }
                        let v = &value["result"]["value"];
                        Ok(if v.is_boolean() {
                            json!({"kind":"boolean","value":v})
                        } else if v.is_number() {
                            json!({"kind":"number","value":v})
                        } else if v == "null" {
                            json!({"kind":"null"})
                        } else {
                            json!({"kind":"unavailable"})
                        })
                    })();
                    // Remove first to preclude a second hit between resume and detach.
                    b.call(
                        Some(&sid),
                        "Debugger.removeBreakpoint",
                        json!({"breakpointId":id}),
                        |_| {},
                    )
                    .map_err(|_| CLEAN)?;
                    let mut resumed = false;
                    let mut event = |p: Packet| {
                        if p.session_id.as_deref() == Some(&sid)
                            && p.method.as_deref() == Some("Debugger.resumed")
                        {
                            resumed = true
                        }
                    };
                    b.call(Some(&sid), "Debugger.resume", json!({}), &mut event)
                        .map_err(|_| CLEAN)?;
                    b.call(Some(&sid), "Page.getFrameTree", json!({}), &mut event)
                        .map_err(|_| CLEAN)?;
                    if !resumed {
                        return Err(CLEAN);
                    }
                    let sample = sample?;
                    let partial =
                        sample["kind"] == "projected" && sample["projection"]["complete"] != true;
                    return Ok(
                        json!({"status":if partial{"partial"}else{"ok"},"phase":"sampled","source":r.report["original"],"generated":{"path":s.manifest.generated,"line":r.point.line+1,"column":loc["columnNumber"].as_u64().ok_or(CLEAN)?+1},"local":s.local,"sample":sample,"resumed":true,"breakpointRemoved":true,"liveFrameExported":false}),
                    );
                }
                if let Some(p) = b.poll()? {
                    take_pause(&mut pending, p, &sid)
                }
                if pending.is_none() && (c.load(Ordering::Acquire) || Instant::now() >= s.due) {
                    return Ok(
                        json!({"status":"ok","phase":if c.load(Ordering::Acquire){"cancelled"}else{"expired"},"sample":null,"liveFrameExported":false}),
                    );
                }
            }
        })();
        if result.as_ref().is_ok_and(|v| v["phase"] == "sampled") {
            return result;
        }
        // A hit can race the remove acknowledgement: drain through a protocol
        // barrier and resume only that single, exact, demonstrably ours hit.
        let mut late = None;
        b.call(
            Some(&sid),
            "Debugger.removeBreakpoint",
            json!({"breakpointId":id}),
            |p| take_pause(&mut late, p, &sid),
        )
        .map_err(|_| CLEAN)?;
        b.call(Some(&sid), "Page.getFrameTree", json!({}), |p| {
            take_pause(&mut late, p, &sid)
        })
        .map_err(|_| CLEAN)?;
        if let Some(p) = late {
            if p["reason"] != "other"
                || !p["hitBreakpoints"]
                    .as_array()
                    .is_some_and(|x| x.len() == 1 && x[0] == id)
                || p["callFrames"][0]["location"] != *loc
            {
                return Err(debugger::FOREIGN);
            }
            let mut restored = false;
            let mut observe = |p: Packet| {
                if p.session_id.as_deref() == Some(&sid)
                    && p.method.as_deref() == Some("Debugger.resumed")
                {
                    restored = true
                }
            };
            b.call(Some(&sid), "Debugger.resume", json!({}), &mut observe)
                .map_err(|_| CLEAN)?;
            b.call(Some(&sid), "Page.getFrameTree", json!({}), &mut observe)
                .map_err(|_| CLEAN)?;
            if !restored {
                return Err(CLEAN);
            }
        }
        result
    })();
    debugger::detach(&mut b, &sid)?;
    result
}
fn within(loc: &Value, script: &str, p: Point) -> bool {
    loc["scriptId"] == script
        && loc["lineNumber"] == p.line
        && loc["columnNumber"].as_u64().is_some_and(|x| {
            x >= p.column as u64 && p.end_column.is_none_or(|end| x < (end as u64))
        })
}
fn take_pause(dst: &mut Option<Value>, p: Packet, sid: &str) {
    if dst.is_none()
        && p.session_id.as_deref() == Some(sid)
        && p.method.as_deref() == Some("Debugger.paused")
    {
        *dst = Some(p.params)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn local_is_a_single_harmless_identifier() {
        for s in [
            "",
            "document",
            "globalThis",
            "item.value",
            "value()",
            "authToken",
            "a;b",
            "class.field",
            "x\n",
            "__proto__",
        ] {
            assert!(!ident(s))
        }
        assert!(ident("maybe"));
        assert!(ident("row_count2"));
    }
}
