//! Strict, bounded Source Map v3 exact-position mapping. All public positions
//! are one-based. We reject unsupported/ambiguous segments rather than guessing.
use crate::{Error, INPUT, Result};
use serde::Deserialize;
use serde_json::Value;
pub const MAP: Error = Error(
    "MAP_MISMATCH",
    "Provide the authenticated build manifest and matching ordinary Source Map v3 for the isolated page.",
);
pub const GAP: Error = Error(
    "UNMAPPED",
    "No unique exact mapped source position; no breakpoint was placed.",
);
#[derive(Clone, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Manifest {
    pub generated: String,
    pub generated_sha256: String,
    pub map: String,
    pub map_sha256: String,
}
fn safe_path(p: &str) -> bool {
    p.starts_with('/')
        && !p.starts_with("//")
        && !p.contains("..")
        && p.len() <= 160
        && p.bytes()
            .all(|x| x.is_ascii_alphanumeric() || b"/._-".contains(&x))
}
fn hex(s: &str) -> bool {
    s.len() == 64
        && s.bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}
pub fn manifest(raw: &str) -> Result<Manifest> {
    if raw.len() > 2048 {
        return Err(INPUT);
    }
    let m: Manifest = serde_json::from_str(raw).map_err(|_| INPUT)?;
    validate_manifest(m)
}
fn validate_manifest(m: Manifest) -> Result<Manifest> {
    if !safe_path(&m.generated)
        || !safe_path(&m.map)
        || m.generated == m.map
        || !hex(&m.generated_sha256)
        || !hex(&m.map_sha256)
    {
        return Err(INPUT);
    }
    Ok(m)
}
// A stack map grant names exactly the original labels allowed to leave the
// running page's pinned map. Labels are opaque; never read or open a source.
#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct StackManifest {
    generated: String,
    generated_sha256: String,
    map: String,
    map_sha256: String,
    source_labels: Vec<String>,
    #[serde(default)]
    observe_network: bool,
}
fn public_label(s: &str) -> bool {
    let p = s.strip_prefix("../").unwrap_or(s);
    s.len() <= 160
        && !p.is_empty()
        && p.split('/').all(|part| {
            !part.is_empty()
                && !part.starts_with('.')
                && part
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
        })
        && matches!(
            p.rsplit_once('.').map(|(_, ext)| ext),
            Some("ts" | "tsx" | "js" | "jsx" | "mjs" | "cjs" | "mts" | "cts" | "vue" | "svelte")
        )
}
pub fn stack_manifest(raw: &str) -> Result<(Manifest, Vec<String>, bool)> {
    if raw.len() > 4096 {
        return Err(INPUT);
    }
    let m: StackManifest = serde_json::from_str(raw).map_err(|_| INPUT)?;
    if m.source_labels.is_empty() || m.source_labels.len() > 16 {
        return Err(INPUT);
    }
    for (i, label) in m.source_labels.iter().enumerate() {
        if !public_label(label) || m.source_labels[..i].contains(label) {
            return Err(INPUT);
        }
    }
    let manifest = validate_manifest(Manifest {
        generated: m.generated,
        generated_sha256: m.generated_sha256,
        map: m.map,
        map_sha256: m.map_sha256,
    })?;
    Ok((manifest, m.source_labels, m.observe_network))
}
#[derive(Debug, Copy, Clone)]
pub struct Point {
    pub line: u32,
    pub column: u32,
    pub end_column: Option<u32>,
}
fn digit(c: u8) -> Option<u32> {
    Some(match c {
        b'A'..=b'Z' => (c - b'A') as u32,
        b'a'..=b'z' => (c - b'a') as u32 + 26,
        b'0'..=b'9' => (c - b'0') as u32 + 52,
        b'+' => 62,
        b'/' => 63,
        _ => return None,
    })
}
fn segment(s: &str) -> Result<Vec<i64>> {
    let (mut v, mut shift) = (0u64, 0usize);
    let mut result = Vec::with_capacity(5);
    for c in s.bytes() {
        let n = digit(c).ok_or(MAP)?;
        if shift >= 35 {
            return Err(MAP);
        }
        v |= u64::from(n & 31) << shift;
        if n & 32 == 0 {
            let mag = i64::try_from(v >> 1).map_err(|_| MAP)?;
            if v == 1 || mag > i64::from(i32::MAX) {
                return Err(MAP);
            }
            result.push(if v & 1 != 0 { -mag } else { mag });
            if result.len() > 5 {
                return Err(MAP);
            }
            v = 0;
            shift = 0;
        } else {
            shift += 5
        }
    }
    if shift != 0 || !matches!(result.len(), 1 | 4 | 5) {
        return Err(MAP);
    }
    Ok(result)
}
fn add(prev: i64, delta: i64) -> Result<i64> {
    prev.checked_add(delta)
        .filter(|v| (0..=10_000_000).contains(v))
        .ok_or(MAP)
}
#[derive(Clone, Copy)]
struct Segment {
    generated_line: u32,
    generated_column: u32,
    source: Option<u32>,
    original_line: u32,
    original_column: u32,
}
fn decode(raw: &str, m: &Manifest) -> Result<(Vec<String>, Vec<Segment>)> {
    if raw.len() > 131072 {
        return Err(MAP);
    }
    let v: Value = serde_json::from_str(raw).map_err(|_| MAP)?;
    if v["version"] != 3
        || !v["sections"].is_null()
        || v["sourceRoot"].as_str().is_some_and(|s| !s.is_empty())
        || (!v["file"].is_null() && v["file"].as_str() != m.generated.rsplit('/').next())
    {
        return Err(MAP);
    }
    let sources = v["sources"]
        .as_array()
        .filter(|a| a.len() <= 128)
        .ok_or(MAP)?
        .iter()
        .map(|s| {
            s.as_str()
                .filter(|s| s.len() <= 160 && !s.chars().any(char::is_control))
                .map(str::to_owned)
                .ok_or(MAP)
        })
        .collect::<Result<Vec<_>>>()?;
    let names = v["names"]
        .as_array()
        .filter(|a| a.len() <= 8192)
        .ok_or(MAP)?;
    let mappings = v["mappings"].as_str().ok_or(MAP)?;
    let (mut src, mut line0, mut col0, mut name) = (0i64, 0i64, 0i64, 0i64);
    let mut segments = Vec::new();
    for (ln, row) in mappings.split(';').enumerate() {
        if ln > 65535 {
            return Err(MAP);
        }
        let mut gen_col = 0;
        let mut prev = None;
        if row.is_empty() {
            continue;
        }
        for part in row.split(',') {
            if segments.len() >= 16000 {
                return Err(MAP);
            }
            let seg = segment(part)?;
            gen_col = add(gen_col, seg[0])?;
            if prev.is_some_and(|p| p >= gen_col) {
                return Err(MAP);
            }
            prev = Some(gen_col);
            let source = if seg.len() == 1 {
                None
            } else {
                src = add(src, seg[1])?;
                line0 = add(line0, seg[2])?;
                col0 = add(col0, seg[3])?;
                if src as usize >= sources.len() {
                    return Err(MAP);
                }
                if seg.len() == 5 {
                    name = add(name, seg[4])?;
                    if name as usize >= names.len() {
                        return Err(MAP);
                    }
                }
                Some(src as u32)
            };
            segments.push(Segment {
                generated_line: ln as u32,
                generated_column: gen_col as u32,
                source,
                original_line: line0 as u32,
                original_column: col0 as u32,
            });
        }
    }
    Ok((sources, segments))
}
pub fn lookup(raw: &str, m: &Manifest, source: &str, line: u32, col: u32) -> Result<Point> {
    if raw.len() > 131072
        || line == 0
        || col == 0
        || source.is_empty()
        || source.len() > 160
        || source.chars().any(char::is_control)
    {
        return Err(INPUT);
    }
    let (sources, segments) = decode(raw, m)?;
    let mut positions = sources
        .iter()
        .enumerate()
        .filter(|(_, s)| s.as_str() == source);
    let idx = positions.next().ok_or(GAP)?.0;
    if positions.next().is_some() {
        return Err(GAP);
    }
    let mut found = None;
    for (i, s) in segments.iter().enumerate() {
        if s.source == Some(idx as u32)
            && s.original_line == line - 1
            && s.original_column == col - 1
        {
            if found.is_some() {
                return Err(GAP);
            }
            found = Some(Point {
                line: s.generated_line,
                column: s.generated_column,
                end_column: segments
                    .get(i + 1)
                    .filter(|next| next.generated_line == s.generated_line)
                    .map(|next| next.generated_column),
            });
        }
    }
    found.ok_or(GAP)
}
// Binary search on one generated line. Never treat a preceding line or an
// unmapped segment as a mapping. Positions inside a segment report its
// original anchor, not a guessed exact source column.
pub struct Forward {
    sources: Vec<String>,
    segments: Vec<Segment>,
}
pub enum ForwardLocation<'a> {
    Mapped {
        source: &'a str,
        line: u32,
        column: u32,
        start: u32,
        end: Option<u32>,
        exact: bool,
    },
    Unknown(&'static str),
}
impl Forward {
    pub fn new(raw: &str, m: &Manifest, allowed: &[String]) -> Result<Self> {
        let (mut sources, segments) = decode(raw, m)?;
        // Defense in depth: only explicitly granted, safe labels persist.
        for s in &mut sources {
            if !public_label(s) || !allowed.contains(s) {
                s.clear();
            }
        }
        Ok(Self { sources, segments })
    }
    pub fn at(&self, line: u32, col: u32) -> ForwardLocation<'_> {
        let key = (line, col);
        let n = self
            .segments
            .partition_point(|s| (s.generated_line, s.generated_column) <= key);
        let Some(s) = n
            .checked_sub(1)
            .and_then(|i| self.segments.get(i))
            .filter(|s| s.generated_line == line)
        else {
            return ForwardLocation::Unknown("unmapped");
        };
        let Some(index) = s.source else {
            return ForwardLocation::Unknown("unmapped");
        };
        let Some(label) = self.sources.get(index as usize).filter(|s| !s.is_empty()) else {
            return ForwardLocation::Unknown("source-not-granted");
        };
        if self.sources.iter().filter(|x| *x == label).count() != 1 {
            return ForwardLocation::Unknown("ambiguous-source-label");
        }
        ForwardLocation::Mapped {
            source: label,
            line: s.original_line + 1,
            column: s.original_column + 1,
            start: s.generated_column + 1,
            end: self
                .segments
                .get(n)
                .filter(|x| x.generated_line == line)
                .map(|x| x.generated_column + 1),
            exact: s.generated_column == col,
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    fn m() -> Manifest {
        Manifest {
            generated: "/bundle.js".into(),
            map: "/bundle.js.map".into(),
            generated_sha256: "a".repeat(64),
            map_sha256: "b".repeat(64),
        }
    }
    #[test]
    fn exact_v3_only() {
        let v = r#"{"version":3,"file":"bundle.js","sources":["a.ts"],"names":[],"mappings":"AAAA;AACA,K"}"#;
        let p = lookup(v, &m(), "a.ts", 2, 1).unwrap();
        assert_eq!((p.line, p.column, p.end_column), (1, 0, Some(5)));
        assert!(lookup(v, &m(), "a.ts", 2, 2).is_err());
        let compiler = v
            .replace("a.ts", "../src/类型.ts")
            .replace("\"file\":\"bundle.js\",", "");
        assert!(lookup(&compiler, &m(), "../src/类型.ts", 2, 1).is_ok());
        for bad in ["?", "AAAA,AAAA", "AAAA;AAAA", "g", "AABA"] {
            assert!(lookup(&v.replace("AAAA;AACA,K", bad), &m(), "a.ts", 1, 1).is_err());
        }
    }
    #[test]
    fn forward_stack_anchors_only_and_strict_granted_labels() {
        let raw = r#"{"version":3,"file":"bundle.js","sources":["../src/a.ts","src/b.ts"],"names":[],"mappings":"AAAA,K,KCIA;AACA"}"#;
        let a = Forward::new(raw, &m(), &["../src/a.ts".into()]).unwrap();
        assert!(matches!(
            a.at(0, 0),
            ForwardLocation::Mapped {
                source: "../src/a.ts",
                line: 1,
                column: 1,
                start: 1,
                end: Some(6),
                exact: true
            }
        ));
        assert!(matches!(
            a.at(0, 4),
            ForwardLocation::Mapped {
                source: "../src/a.ts",
                line: 1,
                column: 1,
                start: 1,
                end: Some(6),
                exact: false
            }
        ));
        assert!(matches!(a.at(0, 6), ForwardLocation::Unknown("unmapped")));
        assert!(matches!(
            a.at(0, 11),
            ForwardLocation::Unknown("source-not-granted")
        ));
        assert!(matches!(a.at(2, 0), ForwardLocation::Unknown("unmapped")));
        let duplicate = raw.replace("src/b.ts", "../src/a.ts");
        let a = Forward::new(&duplicate, &m(), &["../src/a.ts".into()]).unwrap();
        assert!(matches!(
            a.at(0, 0),
            ForwardLocation::Unknown("ambiguous-source-label")
        ));
        let mut grant = serde_json::json!({"generated":"/bundle.js","generatedSha256":"a".repeat(64),"map":"/bundle.js.map","mapSha256":"b".repeat(64),"sourceLabels":["../src/a.ts"]});
        assert!(stack_manifest(&grant.to_string()).is_ok());
        for bad in [
            "../../src/a.ts",
            "C:/private/source.ts",
            "/src/a.ts",
            "src/.hidden.js",
            "src/secret.key",
            "src/../a.ts",
            "src/a.ts?secret",
            "src/ts",
        ] {
            grant["sourceLabels"] = serde_json::json!([bad]);
            assert!(stack_manifest(&grant.to_string()).is_err(), "{bad}")
        }
        grant["sourceLabels"] = serde_json::json!(["src/a.ts", "src/a.ts"]);
        assert!(stack_manifest(&grant.to_string()).is_err());
    }
}
