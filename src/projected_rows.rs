//! Flatten only the by-value, explicitly schema-projected data already retained on this run.
//! No new CDP calls, raw bodies, log contents or debugger handles. All rows are derived on demand.
use crate::{Error, MISSING, Result, capture::Run};
use serde_json::{Value, json};
const LIMIT: usize = 192; // Per source: at most three retained events, each capped at 64 schema nodes.
pub const SOURCE: &str = "diagnostics.projected";
pub const FIELDS: &[&str] = &[
    "sourceName",
    "eventSeq",
    "epoch",
    "atMs",
    "valuePath",
    "valueKind",
    "textValue",
    "numberValue",
    "booleanValue",
    "unavailableReason",
    "projectionComplete",
];
pub const NO_GRANT: Error = Error(
    "VALUES_NOT_GRANTED",
    "Explicitly authorize projected-value composition for this program.",
);
struct Projected<'a> {
    row: &'a Value,
    source: &'static str,
    complete: bool,
    issues: &'a [Value],
    unlisted: bool,
}
impl Projected<'_> {
    fn flatten(&self, value: &Value, path: &str, out: &mut Vec<Value>, depth: usize) -> Result<()> {
        if depth > 6 || path.len() > 128 || out.len() >= LIMIT {
            return Err(Error(
                "PROJECTION_LIMIT",
                "Narrow the authorized projection schema.",
            ));
        }
        match value {
            Value::Object(map) if !map.is_empty() => {
                // Keys were validated when the operator selected the capture shape.
                for (key, child) in map {
                    self.flatten(child, &format!("{path}.{key}"), out, depth + 1)?;
                }
                return Ok(());
            }
            Value::Array(a) if !a.is_empty() => {
                for (i, child) in a.iter().enumerate() {
                    self.flatten(child, &format!("{path}[{i}]"), out, depth + 1)?;
                }
                return Ok(());
            }
            _ => {}
        }
        let reason = if value.is_null() {
            self.issues
                .iter()
                .find_map(|i| {
                    let p = i["path"].as_str()?;
                    let why = i["reason"].as_str()?;
                    (p == path
                        || why != "item-limit"
                            && path
                                .strip_prefix(p)
                                .is_some_and(|rest| rest.starts_with('.') || rest.starts_with('[')))
                    .then_some(why)
                })
                .or(if self.unlisted {
                    Some("unlisted-issue")
                } else {
                    None
                })
        } else {
            None
        };
        let kind = if reason.is_some() {
            "unavailable"
        } else if value.is_null() {
            "null"
        } else if value.is_string() {
            "text"
        } else if value.is_number() {
            "number"
        } else if value.is_boolean() {
            "boolean"
        } else if value.is_array() {
            "empty-array"
        } else if value.is_object() {
            "empty-object"
        } else {
            return Err(MISSING);
        };
        out.push(json!({
            "sourceName":self.source,"eventSeq":self.row["seq"],"epoch":self.row["epoch"],"atMs":self.row["atMs"],
            "valuePath":path,"valueKind":kind,"projectionComplete":self.complete,"unavailableReason":reason,
            "textValue":if kind=="text"{value.clone()}else{Value::Null},
            "numberValue":if kind=="number"{value.clone()}else{Value::Null},
            "booleanValue":if kind=="boolean"{value.clone()}else{Value::Null}
        }));
        Ok(())
    }
}
fn derive_rows(
    rows: &[Value],
    field: &'static str,
    source: &'static str,
) -> Result<(Vec<Value>, bool, usize)> {
    let mut out = Vec::new();
    let mut complete = true;
    let mut events = 0;
    for row in rows {
        let Some(p) = row.get(field).filter(|p| p.is_object()) else {
            continue;
        };
        let is_complete = p["complete"].as_bool().ok_or(MISSING)?;
        let issue_count = p["issueCount"].as_u64().ok_or(MISSING)?;
        let issues = p["issues"].as_array().ok_or(MISSING)?;
        // If a capped issue list omits a reason, do not report a JSON null as observed null.
        complete &= is_complete;
        events += 1;
        Projected {
            row,
            source,
            complete: is_complete,
            issues,
            unlisted: issue_count > issues.len() as u64,
        }
        .flatten(p.get("value").ok_or(MISSING)?, "$", &mut out, 0)?;
    }
    Ok((out, complete, events))
}
// Same leaf semantics for one already-authorized, retained JSON storage
// projection. No new input access, and no event identity is implied.
pub(crate) fn storage_leaves(projection: &Value) -> Result<Vec<Value>> {
    let (mut rows, _, events) = derive_rows(
        &[json!({"projection":projection})],
        "projection",
        crate::storage::JSON_BOUNDARY_SOURCE,
    )?;
    if events != 1 || rows.len() > 64 {
        return Err(MISSING);
    }
    for row in &mut rows {
        let map = row.as_object_mut().ok_or(MISSING)?;
        for key in ["sourceName", "eventSeq", "epoch", "atMs"] {
            map.remove(key);
        }
    }
    Ok(rows)
}
pub fn derive(run: &Run) -> Result<(Vec<Value>, bool)> {
    if run.end.is_none() {
        return Err(Error(
            "SEAL_FIRST",
            "Stop the explicitly granted projection run before querying derived values.",
        ));
    }
    if run.projection_count() == 0 {
        return Err(MISSING);
    }
    let mut all = Vec::new();
    let mut known = true;
    if run.value_projection.is_some() {
        let (rows, complete, events) =
            derive_rows(&run.requests, "responseProjection", "network.requests")?;
        known &= complete && events == 1;
        all.extend(rows);
    }
    if run.console_projection.is_some() {
        let (rows, complete, events) =
            derive_rows(&run.logs, "consoleProjection", "console.events")?;
        known &= complete && events > 0 && events == run.console_projection_seen;
        all.extend(rows);
    }
    if let Some(t) = run.topic.as_ref().filter(|t| t.projection.is_some()) {
        let (rows, complete, events) =
            derive_rows(&t.rows, "streamProjection", "transport.messages")?;
        known &= complete && events > 0 && events == t.projection_seen && t.projection_drops == 0;
        all.extend(rows);
    }
    // One HTTP and at most three events in each other source; sourceName+eventSeq is identity.
    if all.len() > 7 * 64 {
        return Err(Error(
            "PROJECTION_LIMIT",
            "Narrow the authorized projection schemas.",
        ));
    }
    Ok((all, known))
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::projection::Shape;
    #[test]
    fn observed_null_is_not_a_redacted_or_missing_null() {
        let s=Shape::parse(r#"{"fields":{"here":"null","gone":{"text":8},"items":{"items":{"fields":{"label":{"text":16},"score":"number"}},"maxItems":2}}}"#).unwrap();
        let p=s.apply(&json!({"here":null,"items":[{"label":"safe","score":0},{"label":"Bearer abc","score":7},{"score":1}]}));
        let (rows, complete, events) = derive_rows(
            &[json!({"responseProjection":p,"seq":4,"epoch":1,"atMs":25})],
            "responseProjection",
            "network.requests",
        )
        .unwrap();
        assert_eq!(events, 1);
        assert!(!complete);
        let at = |path: &str| rows.iter().find(|r| r["valuePath"] == path).unwrap();
        assert_eq!(at("$.here")["valueKind"], "null");
        assert_eq!(at("$.gone")["unavailableReason"], "missing");
        assert_eq!(at("$.items[0].score")["numberValue"], 0);
        assert_eq!(at("$.items[1].label")["unavailableReason"], "redacted");
        assert!(!rows.iter().any(|r| r.to_string().contains("Bearer abc")));
    }
}
