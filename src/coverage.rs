//! One explicit local script reported by V8 precise coverage. Reduce only
//! binary nested ranges; no function names, raw source, other URLs or IDs.
use crate::{Error, INPUT, Result};
use serde_json::{Value, json};
const MAX_SCRIPTS: usize = 1024;
const MAX_FUNCTIONS: usize = 4096;
const MAX_RANGES: usize = 8192;
const MAX_OFFSET: u64 = 16 * 1024 * 1024;
const MAX_OUTPUT_RANGES: usize = 16;
const MALFORMED: Error = Error(
    "COVERAGE_MALFORMED",
    "The selected script's coverage ranges could not be interpreted; no coverage estimate returned.",
);
const AMBIGUOUS: Error = Error(
    "COVERAGE_AMBIGUOUS",
    "The selected script URL or nested coverage intervals are ambiguous; no coverage estimate returned.",
);
const LIMIT: Error = Error(
    "COVERAGE_LIMIT",
    "The precise coverage reply exceeds the selected script/range budget; narrow the isolated test.",
);
#[derive(Clone)]
pub(crate) struct Spec {
    path: String,
    url: String,
}
impl Spec {
    pub(crate) fn new(origin: &str, path: &str) -> Result<Self> {
        if path.len() > 160
            || path.len() < 2
            || !path.starts_with('/')
            || path.starts_with("//")
            || path.contains("..")
            || path.ends_with('/')
            || !path
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"/._-".contains(&b))
        {
            return Err(INPUT);
        }
        Ok(Self {
            path: path.into(),
            url: format!("{origin}{path}"),
        })
    }
    pub(crate) fn reduce(&self, raw: &Value) -> Result<Value> {
        let scripts = raw["result"].as_array().ok_or(MALFORMED)?;
        if scripts.len() > MAX_SCRIPTS {
            return Err(LIMIT);
        }
        let mut selected = None;
        for script in scripts {
            let url = script["url"].as_str().ok_or(MALFORMED)?;
            if url == self.url && selected.replace(script).is_some() {
                return Err(AMBIGUOUS);
            }
        }
        let Some(script) = selected else {
            return Ok(
                json!({"schema":"traceglint.js-coverage.v1","status":"partial","scriptPath":self.path,"observedScript":false,"representedUnits":null,"usedUnits":null,"uncoveredUnits":null,"unknownUnits":null,"uncoveredRanges":[],"uncoveredRangeCount":null,"meaning":"The exact selected script URL was not observed. No absence/dead-code conclusion.","scope":"one explicitly selected script URL label on a fresh sole document; no source identity proof"}),
            );
        };
        let functions = script["functions"]
            .as_array()
            .filter(|a| !a.is_empty())
            .ok_or(MALFORMED)?;
        if functions.len() > MAX_FUNCTIONS {
            return Err(LIMIT);
        }
        let mut spans = Vec::new();
        let mut coarse = 0;
        for f in functions {
            let block = f["isBlockCoverage"].as_bool().ok_or(MALFORMED)?;
            let ranges = f["ranges"]
                .as_array()
                .filter(|a| !a.is_empty())
                .ok_or(MALFORMED)?;
            if ranges.len() > MAX_RANGES - spans.len() {
                return Err(LIMIT);
            }
            let root = Span::parse(&ranges[0], block)?;
            if !block && ranges.len() != 1 {
                return Err(MALFORMED);
            }
            if root.state == RangeState::Unknown {
                coarse += 1;
            }
            for r in ranges {
                let x = Span::parse(r, block)?;
                if x.start < root.start || x.end > root.end {
                    return Err(MALFORMED);
                }
                spans.push(x);
            }
        }
        let intervals = reduce_spans(spans)?;
        let start = intervals.first().ok_or(MALFORMED)?.start;
        let end = intervals.last().ok_or(MALFORMED)?.end;
        let mut used = 0;
        let mut uncovered = 0;
        let mut unknown = 0;
        let mut unused: Vec<_> = Vec::new();
        for x in &intervals {
            match x.state {
                RangeState::Used => used += x.end - x.start,
                RangeState::Unused => {
                    uncovered += x.end - x.start;
                    unused.push(*x);
                }
                RangeState::Unknown => unknown += x.end - x.start,
            }
        }
        unused.sort_unstable_by_key(|r| (std::cmp::Reverse(r.end - r.start), r.start));
        let represented = used + uncovered + unknown;
        let gaps = end - start - represented;
        let count = unused.len();
        let uncovered_rows: Vec<_> = unused
            .iter()
            .take(MAX_OUTPUT_RANGES)
            .map(|v| json!({"startOffset":v.start,"endOffset":v.end}))
            .collect();
        Ok(
            json!({"schema":"traceglint.js-coverage.v1","status":if coarse>0||gaps>0||start>0{"partial"}else{"ok"},"scriptPath":self.path,"observedScript":true,"functionsReported":functions.len(),"executedFunctionGranularityOnly":coarse,"representedUnits":represented,"usedUnits":used,"uncoveredUnits":uncovered,"unknownUnits":unknown,"unrepresentedWithinEnvelope":gaps,"observedEnvelope":{"startOffset":start,"endOffset":end},"uncoveredRanges":uncovered_rows,"uncoveredRangeCount":count,"uncoveredRangesTruncated":count>MAX_OUTPUT_RANGES,"scope":"one explicitly selected script URL label on a fresh sole document; no source identity proof","units":"V8 source offsets, half-open ranges; not UTF-8 bytes","mode":"precise binary coverage, detailed requested; may affect application performance","meaning":"Most-specific reported intervals used/uncovered/unknown during this observation, never whole-file coverage, dead code or proof of execution outside reported ranges. An executed function without block detail remains unknown at offset granularity. Unreported source remains unknown; source content and function names are not returned."}),
        )
    }
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum RangeState {
    Used,
    Unused,
    Unknown,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct Span {
    start: u64,
    end: u64,
    state: RangeState,
}
impl Span {
    fn parse(r: &Value, block: bool) -> Result<Self> {
        let start = r["startOffset"].as_u64().ok_or(MALFORMED)?;
        let end = r["endOffset"].as_u64().ok_or(MALFORMED)?;
        if start >= end || end > MAX_OFFSET {
            return Err(MALFORMED);
        }
        Ok(Self {
            start,
            end,
            state: if r["count"].as_u64().ok_or(MALFORMED)? == 0 {
                RangeState::Unused
            } else if block {
                RangeState::Used
            } else {
                RangeState::Unknown
            },
        })
    }
}
fn emit(out: &mut Vec<Span>, start: u64, end: u64, state: RangeState) {
    if start >= end {
        return;
    }
    if let Some(last) = out
        .last_mut()
        .filter(|x| x.end == start && x.state == state)
    {
        last.end = end;
    } else {
        out.push(Span { start, end, state });
    }
}
fn reduce_spans(mut spans: Vec<Span>) -> Result<Vec<Span>> {
    spans.sort_unstable_by_key(|x| (x.start, std::cmp::Reverse(x.end)));
    for pair in spans.windows(2) {
        if pair[0].start == pair[1].start
            && pair[0].end == pair[1].end
            && pair[0].state != pair[1].state
        {
            return Err(AMBIGUOUS);
        }
    }
    spans.dedup();
    let mut stack: Vec<Span> = Vec::new();
    let mut out = Vec::new();
    let mut cursor = 0;
    for x in spans {
        while stack.last().is_some_and(|top| top.end <= x.start) {
            let top = stack.pop().ok_or(MALFORMED)?;
            emit(&mut out, cursor, top.end, top.state);
            cursor = top.end;
        }
        if let Some(top) = stack.last() {
            if x.end > top.end {
                return Err(AMBIGUOUS);
            }
            emit(&mut out, cursor, x.start, top.state);
        }
        cursor = x.start;
        stack.push(x);
    }
    while let Some(top) = stack.pop() {
        emit(&mut out, cursor, top.end, top.state);
        cursor = top.end;
    }
    Ok(out)
}
#[cfg(test)]
mod tests {
    use super::*;
    fn s(start: u64, end: u64, used: bool) -> Span {
        Span {
            start,
            end,
            state: if used {
                RangeState::Used
            } else {
                RangeState::Unused
            },
        }
    }
    #[test]
    fn innermost_range_not_union_of_positive() {
        assert_eq!(
            reduce_spans(vec![
                s(0, 20, true),
                s(2, 10, false),
                s(4, 5, true),
                s(25, 27, false),
                s(2, 10, false)
            ])
            .unwrap(),
            vec![
                s(0, 2, true),
                s(2, 4, false),
                s(4, 5, true),
                s(5, 10, false),
                s(10, 20, true),
                s(25, 27, false)
            ]
        );
        assert!(reduce_spans(vec![s(0, 5, true), s(3, 8, false)]).is_err());
        assert!(reduce_spans(vec![s(0, 5, true), s(0, 5, false)]).is_err());
    }
    #[test]
    fn coarse_executed_is_not_a_used_offset_estimate() {
        let spec = Spec::new("http://127.0.0.1:3000", "/app.js").unwrap();
        let v=spec.reduce(&json!({"result":[{"url":"http://127.0.0.1:3000/app.js","functions":[{"isBlockCoverage":false,"ranges":[{"startOffset":0,"endOffset":10,"count":1}]},{"isBlockCoverage":true,"ranges":[{"startOffset":2,"endOffset":4,"count":0}]}]}]})).unwrap();
        assert_eq!(v["status"], "partial");
        assert_eq!(v["usedUnits"], 0);
        assert_eq!(v["uncoveredUnits"], 2);
        assert_eq!(v["unknownUnits"], 8);
        assert_eq!(v["representedUnits"], 10);
    }
    #[test]
    fn one_script_no_source_or_names_partial_and_duplicate() {
        let s = Spec::new("http://127.0.0.1:3000", "/app.js").unwrap();
        assert!(Spec::new("http://127.0.0.1:3000", "//app.js").is_err());
        assert!(Spec::new("http://127.0.0.1:3000", "/app.js?private").is_err());
        let script = json!({"url":"http://127.0.0.1:3000/app.js","functions":[{"functionName":"FAKE_SECRET","isBlockCoverage":true,"ranges":[{"startOffset":0,"endOffset":20,"count":1},{"startOffset":2,"endOffset":5,"count":0}]}],"scriptId":"FAKE_SECRET"});
        let r=s.reduce(&json!({"result":[script.clone(),{"url":"http://127.0.0.1:3000/app.js?FAKE_SECRET","functions":[]}]})).unwrap();
        assert_eq!(r["usedUnits"], 17);
        assert_eq!(r["uncoveredUnits"], 3);
        assert!(!r.to_string().contains("FAKE_SECRET"));
        assert!(
            s.reduce(&json!({"result":[script.clone(),script]}))
                .is_err()
        );
        assert!(s.reduce(&json!({"result":[]})).unwrap()["usedUnits"].is_null());
    }
}
