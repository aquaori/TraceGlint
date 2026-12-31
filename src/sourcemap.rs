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
#[derive(Deserialize)]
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
pub fn lookup(raw: &str, m: &Manifest, source: &str, line: u32, col: u32) -> Result<Point> {
    if raw.len() > 131072
        || line == 0
        || col == 0
        || source.is_empty()
        || source.len() > 160
        // A source is an opaque label compared for equality; unlike manifest
        // paths, it is NEVER passed to a URL resolver or a filesystem API.
        || source.chars().any(|x| x.is_control())
    {
        return Err(INPUT);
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
        .ok_or(MAP)?;
    let mut positions = sources
        .iter()
        .enumerate()
        .filter(|(_, v)| v.as_str() == Some(source));
    let idx = positions.next().ok_or(GAP)?.0;
    if positions.next().is_some() {
        return Err(GAP);
    }
    let names = v["names"].as_array().ok_or(MAP)?;
    let mappings = v["mappings"].as_str().ok_or(MAP)?;
    let (mut src, mut line0, mut col0, mut name) = (0i64, 0i64, 0i64, 0i64);
    let mut found: Option<Point> = None;
    let mut count = 0;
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
            count += 1;
            if count > 16000 {
                return Err(MAP);
            }
            let seg = segment(part)?;
            gen_col = add(gen_col, seg[0])?;
            if prev.is_some_and(|p| p >= gen_col) {
                return Err(MAP);
            }
            prev = Some(gen_col);
            if let Some(f) = found.as_mut()
                && f.line == ln as u32
                && f.end_column.is_none()
                && gen_col as u32 > f.column
            {
                f.end_column = Some(gen_col as u32)
            }
            if seg.len() == 1 {
                continue;
            }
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
            if src as usize == idx && line0 == i64::from(line - 1) && col0 == i64::from(col - 1) {
                if found.is_some() {
                    return Err(GAP);
                }
                found = Some(Point {
                    line: ln as u32,
                    column: gen_col as u32,
                    end_column: None,
                })
            }
        }
    }
    found.ok_or(GAP)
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
}
