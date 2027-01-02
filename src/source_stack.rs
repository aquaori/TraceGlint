//! One explicit pinned script's passive exception stack mapping. No source
//! text, arbitrary evaluation, script identifiers or unrelated frame labels.
use crate::{
    INPUT, Result,
    debugger::LoadedScript,
    sourcemap::{Forward, ForwardLocation, Manifest},
};
use serde_json::{Value, json};
pub(crate) const RESERVE: usize = 512 * 1024;
const MAX_EXCEPTIONS: usize = 16;
pub(crate) const FIELDS: &[&str] = &[
    "consoleSeq",
    "atMs",
    "frameOrdinal",
    "generatedPath",
    "generatedLine",
    "generatedColumn",
    "mappingState",
    "originalSource",
    "originalLine",
    "originalColumn",
    "exactSegmentStart",
    "stackTruncatedOrAsync",
];

pub(crate) struct Observation {
    pub manifest: Manifest,
    pub identity: LoadedScript,
    pub owner_context: String,
    pub network_authorized: bool,
    absolute: String,
    map: Option<Forward>,
    rows: Vec<Value>,
    seen: u64,
    selected: u64,
    mapped: u64,
    dropped: u64,
    incomplete: bool,
    sealed: bool,
    confirmed: bool,
    reason: Option<&'static str>,
}
impl Observation {
    pub fn new(
        manifest: Manifest,
        identity: LoadedScript,
        owner_context: String,
        origin: &str,
        map: Forward,
        network_authorized: bool,
    ) -> Self {
        let absolute = format!("{}{}", origin, manifest.generated);
        Self {
            manifest,
            identity,
            owner_context,
            network_authorized,
            absolute,
            map: Some(map),
            rows: Vec::new(),
            seen: 0,
            selected: 0,
            mapped: 0,
            dropped: 0,
            incomplete: false,
            sealed: false,
            confirmed: false,
            reason: None,
        }
    }
    // Called only for an admitted default-world Runtime.exceptionThrown. The
    // original raw messages/stack script IDs never enter normal console rows.
    pub fn observe(&mut self, seq: usize, details: &Value, epoch: u64) {
        self.seen += 1;
        if self.rows.len() >= MAX_EXCEPTIONS {
            self.dropped += 1;
            self.incomplete = true;
            return;
        }
        if epoch != 1 || details["executionContextId"].as_i64() != Some(self.identity.context) {
            self.incomplete = true;
            return;
        }
        let stack = &details["stackTrace"];
        let all = stack["callFrames"].as_array();
        let truncated = all.is_none_or(|a| a.len() > 4)
            || !stack["parentId"].is_null()
            || !stack["parent"].is_null();
        let mut frames = Vec::new();
        let mut unselected = 0;
        if truncated {
            self.incomplete = true;
        }
        for (i, f) in all.into_iter().flatten().take(4).enumerate() {
            if f["url"].as_str() != Some(self.absolute.as_str()) {
                unselected += 1;
                continue;
            }
            self.selected += 1;
            let coord = |key: &str| {
                f[key]
                    .as_u64()
                    .and_then(|n| u32::try_from(n).ok())
                    .filter(|n| *n <= 10_000_000)
            };
            let (line, col) = (coord("lineNumber"), coord("columnNumber"));
            let mut row = json!({"frameOrdinal":i+1,"generated":{"path":self.manifest.generated,"line":line.map(|x|x+1),"column":col.map(|x|x+1)},"original":null});
            let result = if f["scriptId"].as_str() != Some(self.identity.script.as_str()) {
                ForwardLocation::Unknown("script-identity-mismatch")
            } else if let (Some(line), Some(col), Some(map)) = (line, col, self.map.as_ref()) {
                map.at(line, col)
            } else {
                ForwardLocation::Unknown("invalid-generated-position")
            };
            match result {
                ForwardLocation::Mapped {
                    source,
                    line,
                    column,
                    start,
                    end,
                    exact,
                } => {
                    self.mapped += 1;
                    row["state"] = json!("mapped");
                    row["original"] = json!({"source":source,"line":line,"column":column,"position":"mapped-segment-anchor","exactSegmentStart":exact});
                    row["generatedSegment"] = json!({"column":start,"endColumnExclusive":end});
                }
                ForwardLocation::Unknown(reason) => {
                    self.incomplete = true;
                    row["state"] = json!(reason);
                }
            }
            frames.push(row);
        }
        self.rows.push(json!({"consoleSeq":seq,"stackTruncatedOrAsync":truncated,"unselectedTopFrames":unselected,"selectedFrames":frames}));
    }
    pub fn finish(&mut self, confirmed: bool, reason: Option<&'static str>) {
        self.sealed = true;
        self.confirmed = confirmed;
        self.reason = reason;
        self.map = None;
        if !confirmed {
            self.rows.clear();
        }
    }
    pub fn verified_seal(&self) -> bool {
        self.sealed && self.confirmed
    }
    pub fn incomplete(&self) -> bool {
        self.sealed && (!self.confirmed || self.incomplete)
    }
    pub fn brief(&self) -> Value {
        let visible = self.sealed && self.confirmed;
        json!({"scriptPath":self.manifest.generated,"networkAuthorized":self.network_authorized,"state":if !self.sealed{"observing"}else if self.confirmed{"sealed"}else{"refused"},"reason":self.reason,"scriptHashVerifiedAtArm":true,"scriptHashVerifiedAtSeal":if self.sealed{Some(self.confirmed)}else{None},"exceptions":visible.then_some(self.seen),"selectedFrames":visible.then_some(self.selected),"mappedFrames":visible.then_some(self.mapped),"droppedExceptions":visible.then_some(self.dropped),"earlierHistory":"unknown"})
    }
    // Flatten only the already granted, retained selected-frame metadata. The
    // seq link is exact within this run; timing comes from that same console row.
    pub fn query_rows(&self, logs: &[Value]) -> (Vec<Value>, bool) {
        let mut rows = Vec::new();
        let mut linked = true;
        for event in &self.rows {
            let seq = event["consoleSeq"]
                .as_u64()
                .and_then(|n| usize::try_from(n).ok());
            let log = seq
                .and_then(|n| n.checked_sub(1))
                .and_then(|n| logs.get(n))
                .filter(|l| l["seq"] == event["consoleSeq"] && l["level"] == "exception");
            let at = log.and_then(|l| l.get("atMs")).filter(|v| v.is_number());
            linked &= at.is_some();
            for frame in event["selectedFrames"].as_array().into_iter().flatten() {
                rows.push(json!({"consoleSeq":event["consoleSeq"],"atMs":at,"frameOrdinal":frame["frameOrdinal"],"generatedPath":frame["generated"]["path"],"generatedLine":frame["generated"]["line"],"generatedColumn":frame["generated"]["column"],"mappingState":frame["state"],"originalSource":frame["original"]["source"],"originalLine":frame["original"]["line"],"originalColumn":frame["original"]["column"],"exactSegmentStart":frame["original"]["exactSegmentStart"],"stackTruncatedOrAsync":event["stackTruncatedOrAsync"]}));
            }
        }
        (rows, linked)
    }
    pub fn report(&self, run: u64, offset: usize, global_partial: bool) -> Result<Value> {
        if self.sealed && self.confirmed {
            if offset > self.rows.len() {
                return Err(INPUT);
            }
        } else if offset != 0 {
            return Err(INPUT);
        }
        let visible = self.sealed && self.confirmed;
        let rows: Vec<_> = if visible {
            self.rows
                .iter()
                .skip(offset)
                .take(if self.network_authorized { 2 } else { 3 })
                .cloned()
                .collect()
        } else {
            Vec::new()
        };
        let complete = visible && !self.incomplete && !global_partial;
        Ok(
            json!({"schema":"traceglint.source-stack.v1","run":run,"status":if self.sealed&&!complete{"partial"}else{"ok"},"sourceStack":self.brief(),"sourceComplete":if self.sealed{Some(complete)}else{None},"verifiedBuild":{"generatedSha256":self.manifest.generated_sha256,"mapSha256":self.manifest.map_sha256,"mapPath":self.manifest.map},"rows":rows,"offset":offset,"totalRows":visible.then_some(self.rows.len()),"cursor":(visible&&offset+rows.len()<self.rows.len()).then_some(offset+rows.len()),"scope":"single explicitly pinned script; default-world uncaught Runtime exceptions after arm, at most 4 top frames; no unrelated source labels, raw script IDs, source contents or pause; original coordinates are mapped segment anchors, not inferred columns"}),
        )
    }
}
