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
    key_limit: Option<usize>,
    closed_token: Option<usize>,
    utf8_tail: [u8; 4],
    utf8_len: usize,
    depth: usize,
    nested: Option<(usize, u64)>,
    pos: u64,
}
pub fn reader(f: &mut File) -> BufReader<Lex<&mut File>> {
    trace_reader(f)
}
pub(crate) fn trace_reader<R: Read>(source: R) -> BufReader<Lex<R>> {
    // Trace readers use a selective field projection. Opaque values skipped
    // by serde may occupy the existing bounded record; retained string fields
    // separately enforce 256 KiB in trace_input. Never admit an unbounded row.
    reader_with_token_limit(source, 512 * 1024, Some(256 * 1024))
}
pub(crate) fn timeline_reader<R: Read>(source: R) -> BufReader<Lex<R>> {
    trace_reader(source)
}
/// A real V8 string table can contain megabyte-scale script text. Admit one
/// bounded token at a time for this specific reader, never retain/output it.
pub fn heap_reader(f: &mut File) -> BufReader<Lex<&mut File>> {
    reader_with_token_limit(f, 4 * 1024 * 1024, None)
}
fn reader_with_token_limit<R: Read>(
    source: R,
    token_limit: usize,
    key_limit: Option<usize>,
) -> BufReader<Lex<R>> {
    BufReader::with_capacity(
        65536,
        Lex {
            src: source,
            quoted: false,
            esc: false,
            token: 0,
            token_limit,
            key_limit,
            closed_token: None,
            utf8_tail: [0; 4],
            utf8_len: 0,
            depth: 0,
            nested: None,
            pos: 0,
        },
    )
}
impl<R: Read> Read for Lex<R> {
    fn read(&mut self, b: &mut [u8]) -> io::Result<usize> {
        if b.is_empty() {
            return Ok(0);
        }
        let n = self.src.read(b)?;
        if self.key_limit.is_some() {
            // IgnoredAny can skip a quoted payload without materializing
            // the string. Validate raw UTF-8 independently, even for that
            // opaque payload, carrying at most a partial codepoint.
            self.validate_utf8(&b[..n])?;
        }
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
                    self.quoted = false;
                    self.closed_token = self.key_limit.map(|_| self.token);
                }
                continue;
            }
            if !c.is_ascii_whitespace()
                && let Some(n) = self.closed_token.take()
                && c == b':'
                && self.key_limit.is_some_and(|max| n > max)
            {
                return Err(limit());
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
                    // The traceEvents array itself is depth 2, not a record.
                    // An invalid nested array in its place must not bypass
                    // the record cap merely because it isn't an object.
                    if (c == b'{' && self.depth > 1
                        || self.key_limit.is_some() && c == b'[' && self.depth > 2)
                        && self.nested.is_none()
                    {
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

impl<R> Lex<R> {
    fn validate_utf8(&mut self, mut bytes: &[u8]) -> io::Result<()> {
        let invalid = || io::Error::new(io::ErrorKind::InvalidData, "ARTIFACT_FORMAT");
        if bytes.is_empty() && self.utf8_len != 0 {
            return Err(invalid());
        }
        while self.utf8_len > 0 && !bytes.is_empty() {
            if self.utf8_len == self.utf8_tail.len() {
                return Err(invalid());
            }
            self.utf8_tail[self.utf8_len] = bytes[0];
            self.utf8_len += 1;
            bytes = &bytes[1..];
            match std::str::from_utf8(&self.utf8_tail[..self.utf8_len]) {
                Ok(_) => self.utf8_len = 0,
                Err(e) if e.error_len().is_some() => return Err(invalid()),
                Err(_) => {}
            }
        }
        if self.utf8_len != 0 {
            return Ok(());
        }
        if let Err(e) = std::str::from_utf8(bytes) {
            if e.error_len().is_some() {
                return Err(invalid());
            }
            let tail = &bytes[e.valid_up_to()..];
            if tail.is_empty() || tail.len() > 3 {
                return Err(invalid());
            }
            self.utf8_tail[..tail.len()].copy_from_slice(tail);
            self.utf8_len = tail.len();
        }
        Ok(())
    }
}
