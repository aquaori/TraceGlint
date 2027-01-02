//! A single retained evidence source resolver. Captures and host disclosure
//! grants are separate; resolving a source never arms a domain or authorizes a reader.
use crate::{Error, MISSING, Result, capture::Run};
use serde_json::Value;
use std::borrow::Cow;

pub(crate) const STACK: &str = "source.stack_frames";
pub(crate) const WORKER: &str = "worker.requests";
pub(crate) const ERRORS: &str = crate::error_context::SOURCE;
pub(crate) const LEGACY: [&str; 7] = [
    crate::projected_rows::SOURCE,
    "run.coverage",
    "network.requests",
    "console.events",
    "transport.messages",
    "transport.channels",
    "targets.events",
];
pub(crate) const ALL: [&str; 10] = [
    LEGACY[0], LEGACY[1], LEGACY[2], LEGACY[3], LEGACY[4], LEGACY[5], LEGACY[6], STACK, WORKER,
    ERRORS,
];
pub(crate) fn advanced(name: &str) -> bool {
    matches!(name, STACK | WORKER | ERRORS)
}
pub(crate) struct Evidence<'a> {
    pub rows: Cow<'a, [Value]>,
    pub basis: &'static str,
    // Keep legacy query status behavior for independently partial projections.
    pub locally_complete: bool,
}
const SEAL: Error = Error(
    "SEAL_FIRST",
    "Seal the explicitly scoped capture before reading its derived evidence.",
);
pub(crate) fn resolve<'a>(r: &'a Run, name: &str) -> Result<Evidence<'a>> {
    let mut locally_complete = true;
    let mut basis = r.evidence_basis(name);
    let rows = match name {
        crate::projected_rows::SOURCE => {
            let (rows, complete) = crate::projected_rows::derive(r)?;
            locally_complete = complete;
            Cow::Owned(rows)
        }
        "run.coverage" => Cow::Owned(crate::program::coverage(r)),
        "network.requests" if r.sources.network() => Cow::Borrowed(r.requests.as_slice()),
        "console.events" if r.sources.console() => Cow::Borrowed(r.logs.as_slice()),
        "targets.events" => Cow::Borrowed(r.generations.as_ref().ok_or(MISSING)?.rows.as_slice()),
        "transport.messages" => Cow::Borrowed(r.topic.as_ref().ok_or(MISSING)?.rows.as_slice()),
        "transport.channels" => {
            let t = r.topic.as_ref().ok_or(MISSING)?;
            locally_complete = t.channel_gaps == 0 && t.channel_drops == 0;
            Cow::Borrowed(t.channel_rows.as_slice())
        }
        ERRORS => {
            let d = r.error_context.as_ref().ok_or(MISSING)?;
            if r.end.is_none() {
                return Err(SEAL);
            }
            // Context data is disclosed only from an explicitly granted, sealed,
            // same exact document and default context. Partial rows do not certify
            // absence, delivery, or causal relationship.
            if r.state != "done"
                || !r.cleanup
                || !r.same_document_stop
                || r.epoch != 1
                || !r.context_stable
                || r.context.is_none()
            {
                return Err(MISSING);
            }
            locally_complete = d.complete() && !r.partial();
            basis = if locally_complete {
                "whole-run"
            } else {
                "incomplete"
            };
            Cow::Borrowed(d.rows.as_slice())
        }
        STACK => {
            let stack = r.source_stack.as_ref().ok_or(MISSING)?;
            if r.end.is_none() {
                return Err(SEAL);
            }
            if !stack.verified_seal() {
                return Err(MISSING);
            }
            let (rows, linked) = stack.query_rows(&r.logs);
            // Identical scope as the existing sealed source-stack receipt, plus
            // verify each flattened row still points at its original console event.
            locally_complete = linked && !stack.incomplete() && !r.partial();
            basis = if locally_complete {
                "whole-run"
            } else {
                "incomplete"
            };
            Cow::Owned(rows)
        }
        WORKER => {
            let worker = r.worker_http.as_ref().ok_or(MISSING)?;
            if r.end.is_none() {
                return Err(SEAL);
            }
            let rows = worker.query_rows()?;
            // Existing independently witnessed worker lifecycle boundary only.
            // No change to page-request completeness or the global run status.
            locally_complete = worker.scope_complete();
            basis = if locally_complete {
                "selected-worker"
            } else {
                "incomplete"
            };
            Cow::Owned(rows)
        }
        "network.requests" | "console.events" => return Err(MISSING),
        _ => {
            return Err(Error(
                "UNKNOWN_SOURCE",
                "Use capabilities sources for registered rows.",
            ));
        }
    };
    if !locally_complete {
        basis = "incomplete";
    }
    Ok(Evidence {
        rows,
        basis,
        locally_complete,
    })
}

// Keep the original four-key report contract intact. A caller can additionally
// request an exact resolved source proof, not infer it from global status.
pub(crate) fn legacy_basis(r: &Run, name: &str) -> &'static str {
    let enabled = match name {
        "network.requests" => r.sources.network(),
        "console.events" => r.sources.console(),
        "transport.messages" | "transport.channels" => r.topic.is_some(),
        _ => false,
    };
    if enabled {
        r.evidence_basis(name)
    } else {
        "not-captured"
    }
}

/// A window used as a condition in a frozen program must be wholly inside
/// the witnessed interval, not simply a filter over whatever rows survived.
/// The selected worker begins only after its Network enable acknowledgement.
pub(crate) fn window_covered(r: &Run, plan: &crate::glint::Plan) -> bool {
    let windows = plan.steps.iter().filter_map(|s| match s {
        crate::glint::Step::Window(a, b) => Some((*a, *b)),
        _ => None,
    });
    let bounds = if plan.source == WORKER {
        r.worker_http.as_ref().and_then(|w| w.query_interval())
    } else {
        r.end.map(|d| (0, d.as_millis() as u64))
    };
    windows
        .into_iter()
        .all(|(a, b)| bounds.is_some_and(|(start, end)| a >= start && b <= end))
}
