//! Large local JSON artifacts only. Lexical admission bounds individual tokens and nested
//! records before serde can allocate them. Flat top-level tables may be hundreds of MB.
use crate::{
    Result,
    artifacts::{FILE, LIMIT},
    trace::FORMAT,
};
use std::{
    fs::{File, OpenOptions},
    io::{self, BufReader, Read, Seek, SeekFrom},
};
pub const BYTES: u64 = 512 * 1024 * 1024;
pub fn open(path: &str) -> Result<(File, u64)> {
    if path.starts_with(r"\\") || path.starts_with("//") {
        return Err(FILE);
    }
    let mut opts = OpenOptions::new();
    opts.read(true);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        opts.share_mode(1);
    }
    let f = opts.open(path).map_err(|_| FILE)?;
    let m = f.metadata().map_err(|_| FILE)?;
    if !m.is_file() {
        return Err(FILE);
    }
    if m.len() > BYTES {
        return Err(LIMIT);
    }
    Ok((f, m.len()))
}
pub fn rewind(f: &mut File) -> Result<()> {
    f.seek(SeekFrom::Start(0)).map_err(|_| FILE)?;
    Ok(())
}
pub fn error(e: serde_json::Error) -> crate::Error {
    if e.to_string().contains("ARTIFACT_LIMIT") {
        LIMIT
    } else {
        FORMAT
    }
}
pub struct Lex<R> {
    src: R,
    quoted: bool,
    esc: bool,
    token: usize,
    token_limit: usize,
    depth: usize,
    nested: Option<(usize, u64)>,
    pos: u64,
}
pub fn reader(f: &mut File) -> BufReader<Lex<&mut File>> {
    trace_reader(f)
}
pub(crate) fn trace_reader<R: Read>(source: R) -> BufReader<Lex<R>> {
    reader_with_token_limit(source, 256 * 1024)
}
/// The timeline projection intentionally ignores Chrome source-rundown payloads.
/// Permit an individual JSON token up to the existing 512 KiB record bound so
/// standard DevTools recordings with an opaque script-catchup event can be
/// scanned without decoding that script into the index. CPU and other readers
/// keep their original token limits; the record/depth/file bounds are unchanged.
pub(crate) fn timeline_reader<R: Read>(source: R) -> BufReader<Lex<R>> {
    reader_with_token_limit(source, 512 * 1024)
}
/// A real V8 string table can contain megabyte-scale script text. Admit one
/// bounded token at a time for this specific reader, never retain/output it.
pub fn heap_reader(f: &mut File) -> BufReader<Lex<&mut File>> {
    reader_with_token_limit(f, 4 * 1024 * 1024)
}
fn reader_with_token_limit<R: Read>(source: R, token_limit: usize) -> BufReader<Lex<R>> {
    BufReader::with_capacity(
        65536,
        Lex {
            src: source,
            quoted: false,
            esc: false,
            token: 0,
            token_limit,
            depth: 0,
            nested: None,
            pos: 0,
        },
    )
}
impl<R: Read> Read for Lex<R> {
    fn read(&mut self, b: &mut [u8]) -> io::Result<usize> {
        let n = self.src.read(b)?;
        let limit = || io::Error::new(io::ErrorKind::InvalidData, "ARTIFACT_LIMIT");
        for &c in &b[..n] {
            self.pos += 1;
            if self.pos > BYTES || self.nested.is_some_and(|(_, p)| self.pos - p > 512 * 1024) {
                return Err(limit());
            }
            if self.quoted {
                self.token += 1;
                if self.token > self.token_limit {
                    return Err(limit());
                }
                if self.esc {
                    self.esc = false
                } else if c == b'\\' {
                    self.esc = true
                } else if c == b'"' {
                    self.quoted = false
                }
                continue;
            }
            match c {
                b'"' => {
                    self.quoted = true;
                    self.token = 0
                }
                b'{' | b'[' => {
                    self.depth += 1;
                    if self.depth > 96 {
                        return Err(limit());
                    }
                    if c == b'{' && self.depth > 1 && self.nested.is_none() {
                        self.nested = Some((self.depth, self.pos))
                    }
                }
                b'}' | b']' => {
                    if self.nested.is_some_and(|(d, _)| d == self.depth) {
                        self.nested = None
                    }
                    self.depth = self.depth.saturating_sub(1)
                }
                _ => {}
            }
        }
        Ok(n)
    }
}
