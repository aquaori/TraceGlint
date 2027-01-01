//! Portable, executable assertions over sealed aggregate evidence. Never replays a browser action.
use crate::{Error, INPUT, Result};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
const BAD: Error = Error(
    "INVALID_EVIDENCE",
    "Expected a consistent, bounded sealed TraceGlint summary. No case was evaluated.",
);
pub(crate) const METRICS: [&str; 7] = [
    "requests",
    "console",
    "httpErrors",
    "finished",
    "redirects",
    "cancelled",
    "failed",
];
const COVER: [&str; 4] = ["pending", "gaps", "dropped", "excluded"];
const FLAGS: [&str; 5] = [
    "targets",
    "nestedTargets",
    "stream",
    "scalarStreamProjection",
    "correlationLedger",
];
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Check {
    metric: String,
    op: String,
    value: u64,
}
pub fn input(path: &str) -> Result<String> {
    use std::{
        fs::{File, symlink_metadata},
        io::Read,
    };
    if path.is_empty() || path.starts_with(r"\\") || path.starts_with("//") {
        return Err(INPUT);
    }
    let st = symlink_metadata(path).map_err(|_| INPUT)?;
    if !st.is_file() || st.len() > 8192 {
        return Err(INPUT);
    }
    let f = File::open(path).map_err(|_| INPUT)?;
    if !f.metadata().map_err(|_| INPUT)?.is_file() {
        return Err(INPUT);
    }
    let mut s = String::new();
    f.take(8193).read_to_string(&mut s).map_err(|_| INPUT)?;
    if s.len() > 8192 {
        return Err(INPUT);
    }
    Ok(s)
}
fn checks(v: &Value) -> Result<Vec<Check>> {
    let c: Vec<Check> = serde_json::from_value(v.clone()).map_err(|_| INPUT)?;
    if c.is_empty()
        || c.len() > 8
        || c.iter().any(|x| {
            !METRICS.contains(&x.metric.as_str())
                || !["eq", "le", "ge"].contains(&x.op.as_str())
                || x.value > 4096
        })
    {
        return Err(INPUT);
    }
    Ok(c)
}
fn numbers(src: &Value, cols: &[&str]) -> Result<Value> {
    let mut out = json!({});
    for k in cols {
        out[*k] = json!(src[*k].as_u64().ok_or(BAD)?);
    }
    Ok(out)
}
fn bools(src: &Value, cols: &[&str]) -> Result<Value> {
    let mut out = json!({});
    for k in cols {
        out[*k] = json!(src[*k].as_bool().ok_or(BAD)?);
    }
    Ok(out)
}
fn sanitize(s: &Value) -> Result<Value> {
    if s["schema"] != "traceglint.summary.v1"
        || !matches!(s["status"].as_str(), Some("ok" | "partial"))
        || !matches!(
            s["state"].as_str(),
            Some(
                "done"
                    | "cancelled"
                    | "expired"
                    | "target_closed"
                    | "scope_changed"
                    | "disconnected"
            )
        )
    {
        return Err(BAD);
    }
    let run = s["run"].as_u64().filter(|r| *r > 0).ok_or(BAD)?;
    let epochs = s["epochs"].as_u64().ok_or(BAD)?;
    let cleanup = s["cleanup"].as_bool().ok_or(BAD)?;
    let mut coverage = numbers(&s["coverage"], &COVER)?;
    let scope = &s["scope"];
    if let Some(v) = s["coverage"].get("transportUrlExcluded") {
        let n = v.as_u64().ok_or(BAD)?;
        if scope["stream"] != true || (n > 0 && s["status"] == "ok") {
            return Err(BAD);
        }
        coverage["transportUrlExcluded"] = json!(n);
    }
    if (scope["contract"] != 8 && scope.get("queryMetadataAllowed").is_some())
        || (scope["contract"] == 8 && coverage.get("transportUrlExcluded").is_none())
    {
        return Err(BAD);
    }
    let selective = scope["contract"] == 7;
    let (network, console) = if selective {
        let pair = (
            scope["networkEnabled"].as_bool().ok_or(BAD)?,
            scope["consoleEnabled"].as_bool().ok_or(BAD)?,
        );
        if pair.0 == pair.1 {
            return Err(BAD);
        }
        pair
    } else {
        if scope.get("networkEnabled").is_some() || scope.get("consoleEnabled").is_some() {
            return Err(BAD);
        }
        (true, true)
    };
    let mut counts = json!({});
    for metric in METRICS {
        let enabled = if metric == "console" {
            console
        } else {
            network
        };
        let value = s["counts"].get(metric).ok_or(BAD)?;
        counts[metric] = if enabled {
            json!(value.as_u64().ok_or(BAD)?)
        } else {
            if !value.is_null() {
                return Err(BAD);
            }
            Value::Null
        };
    }
    let mut scopes = bools(
        scope,
        &["mainFrame", "additionalOrigin", "integerCodeRequested"],
    )?;
    if !scopes["mainFrame"].as_bool().unwrap_or(false)
        || counts["requests"].as_u64() > Some(4096)
        || counts["console"].as_u64() > Some(4096)
    {
        return Err(BAD);
    }
    if network {
        let rq = counts["requests"].as_u64().ok_or(BAD)?;
        let outcomes = METRICS[3..]
            .iter()
            .try_fold(0u64, |n, k| n.checked_add(counts[*k].as_u64()?))
            .ok_or(BAD)?;
        if outcomes > rq || counts["httpErrors"].as_u64() > Some(rq) {
            return Err(BAD);
        }
    } else if coverage["pending"] != 0 {
        return Err(BAD);
    }
    if s["status"] == "ok"
        && (!cleanup || s["state"] != "done" || COVER[..3].iter().any(|k| coverage[*k] != 0))
    {
        return Err(BAD);
    }
    if let Some(c) = scope.get("contract") {
        if c != 2 && c != 3 && c != 4 && c != 5 && c != 6 && c != 7 && c != 8 {
            return Err(BAD);
        };
        let ext = bools(scope, &FLAGS)?;
        if (ext["nestedTargets"] == true && ext["targets"] != true)
            || ((ext["correlationLedger"] == true || ext["scalarStreamProjection"] == true)
                && ext["stream"] != true)
        {
            return Err(BAD);
        }
        scopes["contract"] = c.clone();
        if (c != 3 && scope["responseMatchRequested"] == true)
            || (c != 4
                && c != 6
                && (scope["responseValueRequested"] == true
                    || scope["consoleValueRequested"] == true))
            || (c != 5 && c != 6 && scope["streamValueRequested"] == true)
        {
            return Err(BAD);
        }
        if c == 8 {
            if scope["queryMetadataAllowed"] != true
                || ext["stream"] != true
                || FLAGS
                    .iter()
                    .filter(|k| **k != "stream")
                    .any(|k| ext[*k] != false)
                || scopes["integerCodeRequested"] != false
                || scopes["additionalOrigin"] != false
                || [
                    "responseMatchRequested",
                    "responseValueRequested",
                    "consoleValueRequested",
                    "streamValueRequested",
                ]
                .iter()
                .any(|k| scope[*k] != false)
            {
                return Err(BAD);
            }
            scopes["queryMetadataAllowed"] = json!(true);
            for k in [
                "responseMatchRequested",
                "responseValueRequested",
                "consoleValueRequested",
                "streamValueRequested",
            ] {
                scopes[k] = json!(false);
            }
        }
        if c == 7 {
            if scopes["integerCodeRequested"] != false
                || scopes["additionalOrigin"] != false
                || FLAGS.iter().any(|k| ext[*k] != false)
                || [
                    "responseMatchRequested",
                    "responseValueRequested",
                    "consoleValueRequested",
                    "streamValueRequested",
                ]
                .iter()
                .any(|k| scope[*k] != false)
            {
                return Err(BAD);
            }
            scopes["networkEnabled"] = json!(network);
            scopes["consoleEnabled"] = json!(console);
            for key in [
                "responseMatchRequested",
                "responseValueRequested",
                "consoleValueRequested",
                "streamValueRequested",
            ] {
                scopes[key] = json!(false);
            }
        }
        if c == 4 {
            let h = scope["responseValueRequested"] == true;
            let con = scope["consoleValueRequested"] == true;
            if h == con || scopes["integerCodeRequested"] != false {
                return Err(BAD);
            }
            scopes["responseValueRequested"] = json!(h);
            scopes["consoleValueRequested"] = json!(con);
        }
        if c == 5 {
            if scope["streamValueRequested"] != true
                || scopes["integerCodeRequested"] != false
                || ext["stream"] != true
                || ext["scalarStreamProjection"] != false
                || ext["correlationLedger"] != false
            {
                return Err(BAD);
            }
            scopes["streamValueRequested"] = json!(true);
        }
        if c == 6 {
            let h = scope["responseValueRequested"].as_bool().ok_or(BAD)?;
            let con = scope["consoleValueRequested"].as_bool().ok_or(BAD)?;
            let stream = scope["streamValueRequested"].as_bool().ok_or(BAD)?;
            if usize::from(h) + usize::from(con) + usize::from(stream) < 2
                || scopes["integerCodeRequested"] != false
                || ext["stream"] != stream
                || ext["scalarStreamProjection"] != false
                || ext["correlationLedger"] != false
                || ext["targets"] != false
                || scopes["additionalOrigin"] != false
            {
                return Err(BAD);
            }
            scopes["responseValueRequested"] = json!(h);
            scopes["consoleValueRequested"] = json!(con);
            scopes["streamValueRequested"] = json!(stream);
        }
        if c == 3 {
            if scope["responseMatchRequested"] != true || scopes["integerCodeRequested"] != false {
                return Err(BAD);
            }
            scopes["responseMatchRequested"] = json!(true);
        }
        for k in FLAGS {
            scopes[k] = ext[k].clone();
        }
    }
    Ok(
        json!({"schema":"traceglint.summary.v1","run":run,"epochs":epochs,"status":s["status"],"state":s["state"],"cleanup":cleanup,"scope":scopes,"counts":counts,"coverage":coverage}),
    )
}
pub fn bundle(s: &Value, criteria: &str) -> Result<Value> {
    if s.get("error").is_some() {
        return Ok(s.clone());
    }
    let spec: Value = serde_json::from_str(criteria).map_err(|_| INPUT)?;
    let c = checks(&spec)?;
    let safe = sanitize(s)?;
    // The top-level status is that of the embedded observation, not a successful business operation.
    Ok(json!({"schema":"traceglint.case.v1","status":safe["status"],"summary":safe,"checks":c}))
}
pub fn replay(raw: &str) -> Result<Value> {
    let v: Value = serde_json::from_str(raw).map_err(|_| INPUT)?;
    if v["schema"] != "traceglint.case.v1"
        || v.as_object().is_none_or(|o| {
            o.len() != 4
                || !o.contains_key("checks")
                || !o.contains_key("summary")
                || !o.contains_key("status")
        })
    {
        return Err(INPUT);
    }
    let c = checks(&v["checks"])?;
    let s = sanitize(&v["summary"])?;
    if v["status"] != s["status"] {
        return Err(BAD);
    }
    let complete = s["status"] == "ok";
    let mut any_fail = false;
    let mut any_unknown = false;
    let evaluated=c.iter().map(|check|{
 let Some(n)=s["counts"][&check.metric].as_u64() else {any_unknown=true;return json!({"metric":check.metric,"op":check.op,"expected":check.value,"observed":null,"observedSatisfies":null,"verdict":"unknown"});};
 let satisfied=match check.op.as_str(){"eq"=>n==check.value,"le"=>n<=check.value,_=>n>=check.value};
 // Observed counts are lower bounds on partial records. An exceeded maximum/equality threshold
 // is a real violation. No partial case can return pass, even when an observed minimum is met.
 let result=if complete{if satisfied{"pass"}else{"fail"}}else if n>check.value && check.op!="ge"{"fail"}else{"unknown"};
 any_fail|=result=="fail";any_unknown|=result=="unknown";
 json!({"metric":check.metric,"op":check.op,"expected":check.value,"observed":n,"observedSatisfies":satisfied,"verdict":result})
 }).collect::<Vec<_>>();
    Ok(
        json!({"schema":"traceglint.case-result.v1","status":if any_unknown{"partial"}else{s["status"].as_str().ok_or(BAD)?},"run":s["run"],"coverage":s["coverage"],"scope":s["scope"],"checks":evaluated,"verdict":if any_fail{"fail"}else if any_unknown{"unknown"}else{"pass"},"businessVerdict":"unknown","replayed":"sealed aggregate assertions only; no application actions or network requests","provenance":"operator-supplied, not authenticated"}),
    )
}
#[cfg(test)]
mod tests {
    use super::*;
    fn summary() -> Value {
        json!({"schema":"traceglint.summary.v1","status":"ok","state":"done","run":1,"epochs":1,"cleanup":true,"scope":{"mainFrame":true,"additionalOrigin":false,"integerCodeRequested":false},"counts":{"requests":2,"console":0,"httpErrors":1,"finished":2,"redirects":0,"cancelled":0,"failed":0},"coverage":{"pending":0,"gaps":0,"dropped":0,"excluded":1},"label":"UNTRUSTED_PRIVATE"})
    }
    #[test]
    fn selective_counts_remain_unobserved() {
        let mut s = summary();
        s["scope"]["contract"] = json!(7);
        s["scope"]["networkEnabled"] = json!(false);
        s["scope"]["consoleEnabled"] = json!(true);
        for k in FLAGS {
            s["scope"][k] = json!(false);
        }
        for k in [
            "responseMatchRequested",
            "responseValueRequested",
            "consoleValueRequested",
            "streamValueRequested",
        ] {
            s["scope"][k] = json!(false);
        }
        for k in METRICS {
            if k != "console" {
                s["counts"][k] = Value::Null;
            }
        }
        let criteria = r#"[{"metric":"requests","op":"eq","value":0},{"metric":"console","op":"eq","value":0}]"#;
        let case = bundle(&s, criteria).unwrap();
        let output = replay(&case.to_string()).unwrap();
        assert_eq!(output["verdict"], "unknown");
        assert_eq!(output["status"], "partial");
        assert_eq!(output["checks"][0]["observed"], Value::Null);
        assert_eq!(output["checks"][1]["verdict"], "pass");
        s["counts"]["requests"] = json!(0);
        assert!(bundle(&s, criteria).is_err());
    }
    #[test]
    fn counts_and_coverage() {
        for (status, op, value, expected) in [
            ("ok", "eq", 1, "pass"),
            ("ok", "eq", 0, "fail"),
            ("partial", "ge", 1, "unknown"),
            ("partial", "eq", 0, "fail"),
            ("partial", "le", 1, "unknown"),
            ("partial", "eq", 3, "unknown"),
        ] {
            let mut s = summary();
            s["status"] = json!(status);
            let case = bundle(
                &s,
                &json!([{"metric":"httpErrors","op":op,"value":value}]).to_string(),
            )
            .unwrap();
            assert!(!case.to_string().contains("UNTRUSTED_PRIVATE"));
            let got = replay(&case.to_string()).unwrap();
            assert_eq!(got["verdict"], expected);
            assert_eq!(got["businessVerdict"], "unknown");
        }
    }
    #[test]
    fn malformed_counts_never_zero() {
        let mut s = summary();
        s["counts"]["httpErrors"] = Value::Null;
        assert!(sanitize(&s).is_err());
        s = summary();
        s["coverage"]["gaps"] = json!(1);
        assert!(sanitize(&s).is_err());
        assert!(checks(&json!([{"metric":"path","op":"eq","value":0}])).is_err());
    }
}
