//! Defensive wire projection for the MCP surface. Native runtime and Glint
//! remain the semantics authority; no target IDs, paths or raw replies escape.
use super::*;
pub(super) fn witness(v: Value, run: Option<u64>, plan: &Value, selected: Sources) -> R<Value> {
    if v["run"].as_u64() != run || v.get("watch").is_some() {
        return Err(INVALID.into());
    }
    let stat = status(&v)?;
    if v["state"] == "not-requested" {
        if plan["hasWatch"] != false || stat != "ok" {
            return Err(INVALID.into());
        }
        return Ok(json!({"status":"ok","state":"not-requested"}));
    }
    if plan["hasWatch"] != true
        || !((v["source"] == "network.requests" && selected.network())
            || (v["source"] == "console.events" && selected.console()))
    {
        return Err(INVALID.into());
    }
    if v["state"] == "unavailable" {
        if stat != "partial" {
            return Err(INVALID.into());
        }
        return Ok(json!({"status":stat,"state":"unavailable","source":v["source"]}));
    }
    if v["schema"] != "traceglint.metadata-watch.v1"
        || !matches!(
            v["state"].as_str(),
            Some(
                "armed" | "matched" | "deadline" | "sealed-before-match" | "lost-run" | "cancelled"
            )
        )
    {
        return Err(INVALID.into());
    }
    let matched = uint(&v["matched"])?;
    let minimum = positive(&v["min"])?;
    let from = uint(&v["fromRunMs"])?;
    let before = uint(&v["beforeRunMs"])?;
    let witnesses = v["witnesses"].as_array().ok_or(INVALID)?;
    if before <= from
        || before - from > 15000
        || witnesses.len() > 4
        || witnesses.len() as u64 > matched
        || v["state"] == "matched" && matched < minimum
        || !result_shape(&v["witnesses"], 0)
    {
        return Err(INVALID.into());
    }
    for key in ["firstSeq", "lastSeq"] {
        if !v.get(key).is_some_and(Value::is_null) {
            positive(&v[key])?;
        }
    }
    let stat = if stat == "partial"
        || matches!(
            v["state"].as_str(),
            Some("deadline" | "sealed-before-match" | "lost-run" | "cancelled")
        ) {
        "partial"
    } else {
        "ok"
    };
    Ok(
        json!({"status":stat,"state":v["state"],"source":v["source"],"matched":matched,"minimum":minimum,"unknown":uint(&v["unknownRows"])?,"fromRunMs":from,"beforeRunMs":before,"firstSeq":v["firstSeq"],"lastSeq":v["lastSeq"],"witnesses":v["witnesses"]}),
    )
}
pub(super) fn summary(v: Value, id: u64, selected: Sources) -> R<Value> {
    let stat = status(&v)?;
    let scope = &v["scope"];
    const EXT: &[&str] = &[
        "targets",
        "nestedTargets",
        "stream",
        "scalarStreamProjection",
        "correlationLedger",
        "responseMatchRequested",
        "responseValueRequested",
        "consoleValueRequested",
        "streamValueRequested",
    ];
    if v["schema"] != "traceglint.summary.v1"
        || v["run"] != id
        || !sealed_state(&v["state"])
        || scope["mainFrame"] != true
        || scope["contract"] != if selected == Sources::Both { 2 } else { 7 }
        || scope["additionalOrigin"] != false
        || scope["integerCodeRequested"] != false
        || scope.get("queryMetadataAllowed").is_some()
        || EXT.iter().any(|k| scope[*k] != false)
    {
        return Err(INVALID.into());
    }
    if selected == Sources::Both {
        if scope.get("networkEnabled").is_some() || scope.get("consoleEnabled").is_some() {
            return Err(INVALID.into());
        }
    } else if scope["networkEnabled"] != selected.network()
        || scope["consoleEnabled"] != selected.console()
    {
        return Err(INVALID.into());
    }
    let mut counts = Map::new();
    for k in [
        "requests",
        "console",
        "httpErrors",
        "finished",
        "redirects",
        "cancelled",
        "failed",
    ] {
        let enabled = if k == "console" {
            selected.console()
        } else {
            selected.network()
        };
        let n = if enabled {
            let n = uint(&v["counts"][k])?;
            if n > 4096 {
                return Err(INVALID.into());
            }
            Value::from(n)
        } else {
            if !v["counts"].get(k).is_some_and(Value::is_null) {
                return Err(INVALID.into());
            }
            Value::Null
        };
        counts.insert(k.into(), n);
    }
    let coverage = select_ints(&v["coverage"], &["dropped", "gaps", "pending", "excluded"])?;
    let cleanup = boolean(&v["cleanup"])?;
    if stat == "ok"
        && (!cleanup
            || v["state"] != "done"
            || ["dropped", "gaps", "pending"]
                .iter()
                .any(|k| coverage[*k] != 0))
        || !selected.network() && coverage["pending"] != 0
    {
        return Err(INVALID.into());
    }
    if selected.network() {
        let count = |k: &str| counts[k].as_u64().unwrap();
        if count("httpErrors") > count("requests")
            || ["finished", "redirects", "cancelled", "failed"]
                .iter()
                .map(|k| count(k))
                .sum::<u64>()
                > count("requests")
        {
            return Err(INVALID.into());
        }
    }
    let ext = EXT
        .iter()
        .map(|k| ((*k).to_string(), Value::Bool(false)))
        .collect::<Map<_, _>>();
    Ok(
        json!({"schema":"traceglint.summary.v1","run":id,"epochs":uint(&v["epochs"])?,"state":v["state"],"status":stat,"cleanup":cleanup,"counts":counts,"coverage":coverage,"scope":{"mainFrame":true,"additionalOrigin":false,"integerCodeRequested":false,"networkEnabled":selected.network(),"consoleEnabled":selected.console(),"queryMetadataAllowed":false,"extended":ext},"businessVerdict":"unknown"}),
    )
}
fn frozen_core(v: &Value, id: u64, name: &str) -> R<Value> {
    let stat = status(v)?;
    let assertions = v["assertions"].as_array().ok_or(INVALID)?;
    if v["schema"] != "traceglint.frozen-program.v1"
        || v["run"] != id
        || assertions.len() > 4
        || !v
            .get("verdict")
            .is_some_and(|x| x.is_null() || matches!(x.as_str(), Some("pass" | "fail" | "unknown")))
        || v.get("result").is_none()
        || !result_shape(&v["result"], 0)
        || !result_shape(&v["assertions"], 0)
        || assertions.iter().any(|x| {
            !x["name"].as_str().is_some_and(|n| ident(n, 32))
                || !matches!(x["verdict"].as_str(), Some("pass" | "fail" | "unknown"))
        })
        || !matches!(v["runStatus"].as_str(), Some("ok" | "partial"))
        || v["runStatus"] == "partial" && stat != "partial"
    {
        return Err(INVALID.into());
    }
    Ok(
        json!({"run":id,"program":name,"status":stat,"runStatus":v["runStatus"],"verdict":v["verdict"],"assertions":assertions,"result":v["result"],"unavailableReturnedFields":uint(&v["unavailableReturnedFields"])?}),
    )
}
pub(super) fn frozen_program(v: Value, id: u64, name: &str) -> R<Value> {
    let mut result = frozen_core(&v, id, name)?;
    let basis = v["metadataSourceBasis"].as_object().ok_or(INVALID)?;
    let mut projected = Map::new();
    for k in [
        "network.requests",
        "console.events",
        "transport.messages",
        "transport.channels",
    ] {
        let x = basis.get(k).ok_or(INVALID)?;
        if !matches!(
            x.as_str(),
            Some(
                "whole-run"
                    | "isolated-pending-http"
                    | "isolated-source-stack"
                    | "incomplete"
                    | "not-captured"
            )
        ) || v["runStatus"] == "partial" && x == "whole-run"
            || v["runStatus"] == "ok"
                && (x == "isolated-pending-http" || x == "isolated-source-stack")
            || x == "isolated-source-stack" && !matches!(k, "network.requests" | "console.events")
            || k == "network.requests" && x == "isolated-pending-http"
        {
            return Err(INVALID.into());
        }
        projected.insert(k.into(), x.clone());
    }
    if projected.len() != basis.len() {
        return Err(INVALID.into());
    }
    result["metadataSourceBasis"] = json!(projected);
    Ok(result)
}
/// The scoped policy uses the very same frozen program but returns only the
/// explicitly granted source bindings, never the legacy run-wide inventory.
pub(super) fn scoped_program(v: Value, id: u64, sources: &[String]) -> R<Value> {
    let mut result = frozen_core(&v, id, "adHoc")?;
    if v["scopedSources"] != json!(sources)
        || v.get("metadataSourceBasis").is_some()
        || v["businessVerdict"] != "unknown"
    {
        return Err(INVALID.into());
    }
    let bindings = v["bindings"]
        .as_array()
        .filter(|r| (1..=4).contains(&r.len()))
        .ok_or(INVALID)?;
    let mut seen = std::collections::BTreeSet::new();
    let mut projected = Vec::new();
    for b in bindings {
        let name = b["name"]
            .as_str()
            .filter(|n| ident(n, 32) && seen.insert(*n))
            .ok_or(INVALID)?;
        let source = b["source"]
            .as_str()
            .filter(|n| sources.iter().any(|s| s == n))
            .ok_or(INVALID)?;
        let state = b["state"]
            .as_str()
            .filter(|s| {
                matches!(
                    *s,
                    "observed" | "partial" | "not-captured" | "dependency-unknown"
                )
            })
            .ok_or(INVALID)?;
        let basis = b["completenessBasis"]
            .as_str()
            .filter(|s| {
                matches!(
                    *s,
                    "whole-run"
                        | "isolated-pending-http"
                        | "isolated-source-stack"
                        | "selected-worker"
                        | "incomplete"
                        | "not-captured"
                        | "dependency-unknown"
                )
            })
            .ok_or(INVALID)?;
        let complete = matches!(
            basis,
            "whole-run" | "isolated-pending-http" | "isolated-source-stack" | "selected-worker"
        );
        if (basis == "selected-worker" && source != "worker.requests")
            || (basis == "isolated-source-stack"
                && !matches!(source, "network.requests" | "console.events"))
            || (basis == "isolated-pending-http"
                && !matches!(
                    source,
                    "console.events" | "transport.messages" | "transport.channels"
                ))
            || (basis == "whole-run" && v["runStatus"] != "ok")
            || (matches!(basis, "isolated-source-stack" | "isolated-pending-http")
                && v["runStatus"] != "partial")
            || (state == "observed" && !complete)
            || (state != "observed" && v["status"] != "partial")
        {
            return Err(INVALID.into());
        }
        if matches!(state, "not-captured" | "dependency-unknown") {
            if state != basis || !b["rows"].is_null() {
                return Err(INVALID.into());
            }
        } else if matches!(basis, "not-captured" | "dependency-unknown")
            || b["rows"].as_u64().is_none_or(|n| n > 32)
        {
            return Err(INVALID.into());
        }
        projected.push(json!({"name":name,"source":source,"state":state,"completenessBasis":basis,"rows":b["rows"]}));
    }
    result["bindings"] = json!(projected);
    result["scopedSources"] = json!(sources);
    result["businessVerdict"] = json!("unknown");
    Ok(result)
}
