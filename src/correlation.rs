//! Application cooperation, not network inference. Exact run/operation plus an
//! ordered app ledger. Never accept arbitrary JS, console strings or assertion code.
use crate::{MISSING, Result, capture::Run};
use serde_json::{Value, json};
const PHASES: [&str; 9] = [
    "begin",
    "decoded",
    "applied",
    "scheduled",
    "paintCallback",
    "workerAck",
    "duplicate",
    "gap",
    "end",
];
struct Mark {
    seq: u32,
    generation: u32,
    phase: usize,
}
pub struct Ledger {
    op: u32,
    marks: Vec<Mark>,
    lost: bool,
}
impl Ledger {
    pub fn new(op: u32) -> Self {
        Self {
            op,
            marks: Vec::new(),
            lost: false,
        }
    }
    pub(crate) fn scope_operation(&self) -> u32 {
        self.op
    }
    pub fn observe(&mut self, p: &Value, budget: usize) -> usize {
        let Some(a) = p["args"].as_array() else {
            return 0;
        };
        if a.first()
            .is_none_or(|x| x["value"] != "traceglint.application.v1")
            || p["type"] != "debug"
        {
            return 0;
        }
        if a.get(1)
            .is_none_or(|x| x["type"] != "number" || x["value"] != self.op)
        {
            return 0;
        }
        let n = |i: usize| {
            a.get(i)
                .filter(|x| x["type"] == "number")
                .and_then(|v| v["value"].as_u64())
                .and_then(|v| u32::try_from(v).ok())
        };
        let phase = a
            .get(4)
            .filter(|x| x["type"] == "string")
            .and_then(|v| v["value"].as_str())
            .and_then(|s| PHASES.iter().position(|p| *p == s));
        let (Some(seq), Some(generation), Some(phase)) = (n(2), n(3), phase) else {
            self.lost = true;
            return 0;
        };
        if self.marks.len() >= 64
            || budget < 64
            || a.len() != 5
            || seq == 0
            || generation > 1_000_000
        {
            self.lost = true;
            return 0;
        }
        if seq as usize != self.marks.len() + 1
            || self.marks.last().is_some_and(|m| m.phase == 8)
            || ((phase == 0) != self.marks.is_empty())
            || phase == 7
        {
            self.lost = true
        }
        self.marks.push(Mark {
            seq,
            generation,
            phase,
        });
        64
    }
    pub fn damaged(&self) -> bool {
        self.lost
    }
}
pub fn report(r: &Run) -> Result<Value> {
    let l = r.ledger.as_ref().ok_or(MISSING)?;
    let t = r.topic.as_ref().ok_or(MISSING)?;
    if r.end.is_none() {
        return Err(MISSING);
    }
    let complete = r.closed_app_scope()
        && !l.lost
        && r.epoch == 1
        && l.marks.first().is_some_and(|m| m.phase == 0 && m.seq == 1)
        && l.marks.last().is_some_and(|m| m.phase == 8);
    let rx = t
        .rows
        .iter()
        .filter(|v| v["direction"] == "received")
        .collect::<Vec<_>>();
    let opaque = rx
        .iter()
        .filter(|v| v["operations"].as_array().is_none())
        .count();
    let occurrences = rx
        .iter()
        .filter_map(|v| v["operations"].as_array())
        .flatten()
        .filter(|v| **v == l.op)
        .count();
    let matched_frames = rx
        .iter()
        .filter(|v| {
            v["operations"]
                .as_array()
                .is_some_and(|a| a.iter().any(|x| *x == l.op))
        })
        .count();
    let count = |p| l.marks.iter().filter(|m| m.phase == p).count();

    let worker: Vec<_> = l
        .marks
        .iter()
        .filter(|m| m.phase == 5)
        .map(|m| json!({"seq":m.seq,"appGeneration":m.generation}))
        .take(16)
        .collect();
    let target: usize = r.generations.as_ref().map_or(0, |g| {
        g.rows
            .iter()
            .filter(|v| v["kind"] == "dedicated-worker" && v["event"] == "first-seen")
            .count()
    });
    let mut seen_scheduled = false;
    let mut seen_applied = false;
    let mut seen_decode = false;
    let mut order = true;
    for m in &l.marks {
        match m.phase {
            1 => seen_decode = true,
            2 => {
                if !seen_decode {
                    order = false
                }
                seen_applied = true
            }
            3 => {
                if !seen_applied {
                    order = false
                }
                seen_scheduled = true
            }
            4 if !seen_scheduled => order = false,
            _ => {}
        }
    }
    let closed = complete && order;
    let observed = |n| {
        if n > 0 {
            "observed"
        } else if closed {
            "not-reported-in-closed-interval"
        } else {
            "unknown"
        }
    };
    Ok(
        json!({"status":if !r.partial()&&closed&&opaque==0{"ok"}else{"partial"},"run":r.id,"operation":l.op,
 "transport":{"matchingPhysicalFrames":matched_frames,"matchingOccurrences":occurrences,"opaqueReceivedFrames":opaque,"otherDecodedReceivedFrames":rx.len()-opaque-matched_frames,"receipt":if matched_frames>0{"observed"}else if !r.partial()&&opaque==0{"not-observed-in-capture"}else{"unknown"}},
 "application":{"source":"opt-in application markers, not independently observed internals","closedContinuousWindow":closed,"decoded":observed(count(1)),"applied":observed(count(2)),"applyCountObserved":count(2),"schedule":if !order&&count(3)==0{"unknown"}else{observed(count(3))},"paintCallback":observed(count(4)),"duplicateDecisionsObserved":count(6),"workerAcknowledgements":worker,"workerAckTruncated":count(5)>16,"markerCount":l.marks.len(),"explicitOrSequenceGap":l.lost,"phaseOrderConsistent":order},
 "lifetime":{"dedicatedWorkersFirstSeen":target,"workerIdentity":"app generation labels are not CDP target IDs","earlierHistory":"unknown"},
 "visiblePixels":"unknown; compare independently captured pixels at matched times","retryMeaning":"Repeated transport occurrences are not independent applications. A repeated identifier alone does not establish deduplication."}),
    )
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn discontinuous_ledger_never_closes() {
        let mut l = Ledger::new(42);
        for (i, s) in [(1, "begin"), (3, "applied"), (4, "end")] {
            let v = json!({"type":"debug","args":[{"value":"traceglint.application.v1"},{"type":"number","value":42},{"type":"number","value":i},{"type":"number","value":0},{"type":"string","value":s}]});
            assert_eq!(l.observe(&v, 64), 64)
        }
        assert!(l.damaged());
    }
}
