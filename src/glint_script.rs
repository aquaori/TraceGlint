//! Bounded textual front end. It only constructs the existing typed plans/JSON IR;
//! it cannot perform browser actions, acquire a lease or itself execute a program.
use crate::{
    Error, INPUT,
    glint::{self, Plan, Step},
    program,
};
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet};

const SYNTAX: Error = Error(
    "GLINT_SYNTAX",
    "See help glint. Use quoted JSON strings, explicit scalar columns and one form per file; if shell quoting is uncertain, check a .glint file.",
);
const PLAN_SYNTAX: Error = Error(
    "GLINT_SYNTAX",
    "Unexpected token after a query step. Use 'where a op value and b op value' or separate | where steps; OR is not supported. Check pipe boundaries and JSON quotes (one pair, not doubled quotes).",
);
const REFERENCE_FORM: Error = Error(
    "GLINT_SYNTAX",
    "Use binding.field or binding[2].field; for bounded grouped returns use rows(binding,8,bucket,count) with explicit columns, not a bare binding.",
);
const REF: Error = Error(
    "PROGRAM_REF",
    "Reference an earlier binding and an explicitly selected scalar field.",
);
const LIMIT: Error = Error(
    "GLINT_LIMIT",
    "Narrow the file to the existing program, watch and projection limits.",
);
const FORM: Error = Error(
    "GLINT_FORM",
    "Use run for queries/programs, watch for a watch form, project with an owned lease, or an operator-granted investigation. See help glint.",
);
const TYPE: Error = Error(
    "TYPE_ERROR",
    "Check field types and use capabilities/help glint.",
);
const DURATION: Error = Error(
    "GLINT_DURATION",
    "Use whole units, e.g. 20s or 500ms. Investigate/project use whole seconds (1..60/1..30s); watch uses 100..15000ms and cannot exceed its capture. Bare numbers keep their previous context units.",
);
const OBSERVE_SOURCE: Error = Error(
    "GLINT_SOURCE",
    "Observe network, console, or network,console (both); do not repeat a source. Workers and other sources are not supported by this investigation form.",
);
pub const HELP: &str = concat!(
    "Glint: query RUN TEXT (inline pipeline or sealed let/assert/return program); check FILE / compile FILE (offline); run RUN FILE (same program); watch ACTIVE_RUN FILE; project OWN_LEASE FILE. Keep the session private.\n",
    "Program: let failed = network.requests | where status >= 500 | first status,method\n",
    "let failures = network.requests | where status >= 500 | count\n",
    "assert oneFailure: failures.count == 1\n",
    "return {status: failed.status, failures: failures.count}\n",
    "Filters: where status >= 200 and status < 300 (same as two | where steps). Every conjunct counts toward the original step limit; no OR. Network status is effective HTTP (unknown is null); outcome is transport: finished (even HTTP 503), failed, cancelled, redirect, pending. HTTP errors: status >= 400; transport failures: outcome == \"failed\". Console level is \"warning\", not \"warn\"; metadata has path, not raw URL/headers/message.\n",
    "Refs: binding.field (row 0), binding[2].field, rows(binding,4,status,method); grouped rows use rows(binding,8,bucket,count), never a bare binding. Within lets, first fields is select+take 1; standalone pipelines use select fields | take 1. Console warning level is \"warning\". For a granted integer snapshot use let name = view \"@actual-ref\" and name.integer; for a projected JSON number leaf use view \"@actual-ref\" path \"$.field\" and name.numberValue. Add 'allow projected values' only for authorized values; view types checked at runtime. Four lets/asserts; no loops or effects.\n",
    "Watch: watch network.requests within 5000ms | where status >= 500 | min 1 | select method,status | retain 1\n",
    "Open before your external test action; await WATCH 3000, watch-status WATCH, watch-cancel WATCH. Positive retained witnesses, not proof of absence. Use explicit ms/s; legacy bare watch within is milliseconds.\n",
    "Projection: project within 20s\nhttp \"/save\" {code: number, state: text(24)}\n",
    "console info prefix \"apply:\" max 1 json [1] {arg1: {revision: number}}\n",
    "stream \"/events\" received {op: {id: text(24)}}\n",
    "Capture/project duration is whole seconds (explicit s or exact ms). Bare numbers keep seconds. Choose only the one to three explicitly authorized sources. Shapes: number, boolean, null, text(n), {field: shape}, list(n, shape). Own fresh lease required; project only arms, never drives UI. Seal before values. Explicit operator policy remains required.\n",
    "Investigation: investigate within 20s observe network\nwatch network.requests within 5000ms | where status >= 500 | min 1 | select method,status | retain 1\nthen let errors = network.requests | where status >= 500 | count\nreturn errors.count\n",
    "Use an explicit operator-granted one-shot investigation; observe network, console, network,console (or both); optional watch; then one sealed metadata program. No browser action, value grant or imported view.\n",
    "Legacy pipe-only .glint files remain supported. # comments and semicolons are allowed in new forms. Errors give a one-based line/column. Use capabilities sources for exact fields and unambiguous text aliases."
);
#[derive(Debug)]
pub struct Diagnostic {
    error: Error,
    line: usize,
    column: usize,
}
impl Diagnostic {
    fn at(input: &str, offset: usize, error: Error) -> Self {
        let prefix = &input[..offset.min(input.len())];
        Self {
            error,
            line: 1 + prefix.bytes().filter(|b| *b == b'\n').count(),
            column: 1 + prefix.rsplit('\n').next().unwrap_or("").chars().count(),
        }
    }
    pub fn json(&self) -> Value {
        let mut v = self.error.json();
        v["error"]["line"] = json!(self.line);
        v["error"]["column"] = json!(self.column);
        v
    }
}
type CResult<T> = std::result::Result<T, Diagnostic>;
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Kind {
    Word,
    Text,
    Number,
    Symbol,
    End,
}
#[derive(Clone, Debug)]
struct Token {
    kind: Kind,
    text: String,
    at: usize,
}
fn lex(input: &str) -> CResult<Vec<Token>> {
    if input.len() > 8192 {
        return Err(Diagnostic::at(input, 0, LIMIT));
    }
    let b = input.as_bytes();
    let mut i = 0;
    let mut out = Vec::new();
    while i < b.len() {
        if b[i].is_ascii_whitespace() {
            i += 1;
            continue;
        }
        if b[i] == b'#' {
            while i < b.len() && b[i] != b'\n' {
                i += 1
            }
            continue;
        }
        let at = i;
        let (kind, text) = if b[i] == b'"' {
            i += 1;
            let mut end = false;
            while i < b.len() {
                if b[i] == b'\\' {
                    i = (i + 2).min(b.len());
                    continue;
                }
                if b[i] == b'"' {
                    i += 1;
                    end = true;
                    break;
                }
                i += 1
            }
            if !end {
                return Err(Diagnostic::at(input, at, SYNTAX));
            }
            let v: String = serde_json::from_str(&input[at..i])
                .map_err(|_| Diagnostic::at(input, at, SYNTAX))?;
            (Kind::Text, v)
        } else if b[i].is_ascii_alphabetic() || b[i] == b'_' {
            i += 1;
            while i < b.len() && (b[i].is_ascii_alphanumeric() || b[i] == b'_') {
                i += 1
            }
            (Kind::Word, input[at..i].to_owned())
        } else if b[i].is_ascii_digit() || b[i] == b'-' {
            i += 1;
            while i < b.len()
                && (b[i].is_ascii_digit() || matches!(b[i], b'.' | b'e' | b'E' | b'+' | b'-'))
            {
                i += 1
            }
            (Kind::Number, input[at..i].to_owned())
        } else if b"|.,:;{}[]=!<> ()".contains(&b[i]) {
            i += 1;
            if matches!(b[at], b'=' | b'!' | b'<' | b'>') && b.get(i) == Some(&b'=') {
                i += 1
            }
            (Kind::Symbol, input[at..i].to_owned())
        } else {
            return Err(Diagnostic::at(input, at, SYNTAX));
        };
        out.push(Token { kind, text, at });
        if out.len() > 4096 {
            return Err(Diagnostic::at(input, at, LIMIT));
        }
    }
    out.push(Token {
        kind: Kind::End,
        text: String::new(),
        at: input.len(),
    });
    Ok(out)
}
fn valid_ident(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 32
        && s.as_bytes()[0].is_ascii_alphabetic()
        && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
        && !matches!(s, "constructor" | "prototype" | "__proto__")
}
struct Reference {
    value: Value,
    kind: Option<&'static str>,
}
struct Parser<'a> {
    input: &'a str,
    tokens: Vec<Token>,
    cursor: usize,
    env: BTreeMap<String, Option<program::Columns>>,
    deferred: bool,
    ret_nodes: usize,
}
impl<'a> Parser<'a> {
    fn new(input: &'a str) -> CResult<Self> {
        Ok(Self {
            input,
            tokens: lex(input)?,
            cursor: 0,
            env: BTreeMap::new(),
            deferred: false,
            ret_nodes: 0,
        })
    }
    fn here(&self) -> &Token {
        &self.tokens[self.cursor]
    }
    fn err(&self, error: Error) -> Diagnostic {
        Diagnostic::at(self.input, self.here().at, error)
    }
    fn at(&self, at: usize, error: Error) -> Diagnostic {
        Diagnostic::at(self.input, at, error)
    }
    fn is(&self, s: &str) -> bool {
        self.here().kind != Kind::Text && self.here().text == s
    }
    fn eat(&mut self, s: &str) -> bool {
        if self.is(s) {
            self.cursor += 1;
            true
        } else {
            false
        }
    }
    fn require(&mut self, s: &str) -> CResult<()> {
        if self.eat(s) {
            Ok(())
        } else {
            Err(self.err(SYNTAX))
        }
    }
    fn token(&mut self, k: Kind) -> CResult<Token> {
        let t = self.here();
        if t.kind != k {
            return Err(self.err(SYNTAX));
        }
        let t = t.clone();
        self.cursor += 1;
        Ok(t)
    }
    fn ident(&mut self) -> CResult<String> {
        let t = self.token(Kind::Word)?;
        if !valid_ident(&t.text) {
            return Err(self.at(t.at, SYNTAX));
        }
        Ok(t.text)
    }
    fn text(&mut self) -> CResult<String> {
        let t = self.token(Kind::Text)?;
        if t.text.len() > 256 {
            return Err(self.at(t.at, LIMIT));
        }
        Ok(t.text)
    }
    fn number(&mut self) -> CResult<usize> {
        let t = self.token(Kind::Number)?;
        t.text.parse::<usize>().map_err(|_| self.at(t.at, TYPE))
    }
    // Canonicalize explicitly suffixed integer durations to the existing IR.
    // No rounding, floating-point arithmetic or broader capture authority.
    // Bare numbers retain the legacy context-specific unit.
    fn duration(&mut self, want_ms: bool, min: u64, max: u64) -> CResult<u64> {
        if self.here().kind != Kind::Number {
            return Err(self.err(DURATION));
        }
        let t = self.token(Kind::Number)?;
        let n = t.text.parse::<u64>().map_err(|_| self.at(t.at, DURATION))?;
        let from_ms = if self.eat("ms") {
            true
        } else if self.eat("s") {
            false
        } else {
            // An attached unknown suffix is not a legacy bare duration.
            if self.here().kind == Kind::Word && self.here().at == t.at + t.text.len() {
                return Err(self.err(DURATION));
            }
            want_ms
        };
        let converted = match (from_ms, want_ms) {
            (true, false) if n % 1000 == 0 => Some(n / 1000),
            (false, true) => n.checked_mul(1000),
            (true, false) => None,
            _ => Some(n),
        };
        converted
            .filter(|n| (min..=max).contains(n))
            .ok_or_else(|| self.at(t.at, DURATION))
    }
    fn op(&mut self) -> CResult<String> {
        let t = self.token(Kind::Symbol)?;
        if !matches!(t.text.as_str(), "==" | "!=" | ">" | ">=" | "<" | "<=") {
            return Err(self.at(t.at, SYNTAX));
        }
        Ok(t.text)
    }
    fn source(&mut self) -> CResult<String> {
        let at = self.here().at;
        let a = self.ident()?;
        let name = if self.eat(".") {
            format!("{a}.{}", self.ident()?)
        } else {
            a
        };
        glint::canonical_source(&name)
            .map(str::to_owned)
            .map_err(|e| self.at(at, e))
    }
    fn keys(&mut self) -> CResult<Vec<String>> {
        let mut a = vec![self.ident()?];
        while self.eat(",") {
            a.push(self.ident()?)
        }
        let unique: BTreeSet<_> = a.iter().collect();
        if a.len() > 8 || unique.len() != a.len() {
            return Err(self.err(LIMIT));
        }
        Ok(a)
    }
    fn end(&mut self) -> CResult<()> {
        while self.eat(";") {}
        if self.here().kind == Kind::End {
            Ok(())
        } else {
            Err(self.err(SYNTAX))
        }
    }
    fn column(&self, name: &str, key: &str) -> CResult<Option<&'static str>> {
        let cols = self.env.get(name).ok_or_else(|| self.err(REF))?;
        match cols {
            Some(c) => c.get(key).copied().map(Some).ok_or_else(|| self.err(REF)),
            None => Ok(None),
        }
    }
    fn reference(&mut self) -> CResult<Reference> {
        let name = self.ident()?;
        let row = if self.eat("[") {
            let n = self.number()?;
            self.require("]")?;
            n
        } else {
            0
        };
        if row >= 32 {
            return Err(self.err(LIMIT));
        }
        if !self.eat(".") {
            return Err(self.err(REFERENCE_FORM));
        }
        let k = self.ident()?;
        let kind = self.column(&name, &k)?;
        Ok(Reference {
            value: json!({"from":name,"row":row,"field":k}),
            kind,
        })
    }
    fn literal(&mut self) -> CResult<(Value, &'static str)> {
        let t = self.here().clone();
        let (v, k) = match t.kind {
            Kind::Text => {
                if t.text.len() > 128 {
                    return Err(self.at(t.at, LIMIT));
                }
                (json!(t.text), "string")
            }
            Kind::Number => {
                let v: Value = serde_json::from_str(&t.text).map_err(|_| self.at(t.at, TYPE))?;
                if !v.is_number() {
                    return Err(self.at(t.at, TYPE));
                }
                (v, "number")
            }
            Kind::Word if t.text == "true" || t.text == "false" => {
                (json!(t.text == "true"), "boolean")
            }
            _ => return Err(self.at(t.at, TYPE)),
        };
        self.cursor += 1;
        Ok((v, k))
    }
    fn operand(&mut self) -> CResult<Reference> {
        if self.here().kind == Kind::Word && !self.is("true") && !self.is("false") {
            self.reference()
        } else {
            let (v, k) = self.literal()?;
            Ok(Reference {
                value: v,
                kind: Some(k),
            })
        }
    }
    fn plan(&mut self, allow: bool) -> CResult<(Plan, program::Columns)> {
        let at = self.here().at;
        let source = self.source()?;
        if source == crate::projected_rows::SOURCE && !allow {
            return Err(self.at(at, crate::projected_rows::NO_GRANT));
        }
        let mut steps = Vec::new();
        let mut checked = Vec::new();
        let mut positions = Vec::new();
        while self.eat("|") {
            let clause = self.here().at;
            let word = self.ident()?;
            positions.push(clause);
            match word.as_str() {
                "where" => {
                    let mut predicate_at = clause;
                    loop {
                        let k = self.ident()?;
                        let op = self.op()?;
                        let v = self.operand()?;
                        let desired = glint::field_kind(&k);
                        if v.kind.is_some_and(|got| got != desired) {
                            return Err(self.at(predicate_at, TYPE));
                        }
                        let dummy = if v.value.is_object() {
                            match desired {
                                "number" => json!(0),
                                "boolean" => json!(false),
                                "string" => json!(""),
                                _ => return Err(self.at(predicate_at, TYPE)),
                            }
                        } else {
                            v.value.clone()
                        };
                        checked.push(Step::Where(k.clone(), op.clone(), dummy));
                        steps.push(Step::Where(k, op, v.value));
                        if steps.len() > 16 {
                            return Err(self.at(predicate_at, LIMIT));
                        }
                        if !self.eat("and") {
                            break;
                        }
                        predicate_at = self.here().at;
                        positions.push(predicate_at);
                    }
                    continue;
                }
                "first" => {
                    // Explicit fields are required for row reads. first fields is select+take 1.
                    if self.here().kind == Kind::Word
                        && !matches!(self.here().text.as_str(), "let" | "assert" | "return")
                    {
                        let fields = self.keys()?;
                        checked.push(Step::Select(fields.clone()));
                        steps.push(Step::Select(fields));
                        positions.push(clause)
                    }
                    checked.push(Step::Take(1));
                    steps.push(Step::Take(1));
                    continue;
                }
                "sort" => {
                    let k = self.ident()?;
                    let d = self.ident()?;
                    checked.push(Step::Sort(k.clone(), d.clone()));
                    steps.push(Step::Sort(k, d))
                }
                "select" => {
                    let a = self.keys()?;
                    checked.push(Step::Select(a.clone()));
                    steps.push(Step::Select(a))
                }
                "take" => {
                    let n = self.number()?;
                    checked.push(Step::Take(n));
                    steps.push(Step::Take(n))
                }
                "count" => {
                    checked.push(Step::Count);
                    steps.push(Step::Count)
                }
                "window" => {
                    let a = self.number()? as u64;
                    let b = self.number()? as u64;
                    checked.push(Step::Window(a, b));
                    steps.push(Step::Window(a, b))
                }
                "group" => {
                    let k = self.ident()?;
                    checked.push(Step::Group(k.clone()));
                    steps.push(Step::Group(k))
                }
                "summarize" => {
                    let k = self.ident()?;
                    checked.push(Step::Summarize(k.clone()));
                    steps.push(Step::Summarize(k))
                }
                _ => return Err(self.at(clause, SYNTAX)),
            }
            if steps.len() > 16 {
                return Err(self.at(clause, LIMIT));
            }
        }
        // A let plan ends only at its statement boundary. In particular, an
        // accidentally doubled string quote can leave a word after an empty
        // literal. Report the leftover token before shape validation mistakes
        // this truncated plan for a genuine missing bounded terminal.
        if self.here().kind != Kind::End
            && !self.is(";")
            && !self.is("let")
            && !self.is("assert")
            && !self.is("return")
        {
            return Err(self.err(PLAN_SYNTAX));
        }
        let check = Plan {
            source: source.clone(),
            steps: checked,
        };
        for i in 1..=check.steps.len() {
            Plan {
                source: check.source.clone(),
                steps: check.steps[..i].to_vec(),
            }
            .check()
            .map_err(|e| self.at(positions[i - 1], e))?;
        }
        check.check().map_err(|e| self.at(at, e))?;
        let cols = program::shape(&check).map_err(|e| self.at(at, e))?;
        Ok((Plan { source, steps }, cols))
    }
    fn returning(&mut self, depth: usize) -> CResult<Value> {
        self.ret_nodes += 1;
        if depth > 5 || self.ret_nodes > 64 {
            return Err(self.err(LIMIT));
        }
        if self.eat("{") {
            let mut m = serde_json::Map::new();
            loop {
                let k = self.ident()?;
                self.require(":")?;
                let v = self.returning(depth + 1)?;
                if k == "from" || m.insert(k, v).is_some() || m.len() > 8 {
                    return Err(self.err(REF));
                }
                if !self.eat(",") {
                    break;
                }
            }
            self.require("}")?;
            return Ok(Value::Object(m));
        }
        if self.eat("[") {
            let mut a = vec![self.returning(depth + 1)?];
            while self.eat(",") {
                a.push(self.returning(depth + 1)?);
                if a.len() > 8 {
                    return Err(self.err(LIMIT));
                }
            }
            self.require("]")?;
            return Ok(json!(a));
        }
        if self.is("rows")
            && self
                .tokens
                .get(self.cursor + 1)
                .is_some_and(|t| t.kind == Kind::Symbol && t.text == "(")
        {
            self.cursor += 1;
            self.require("(")?;
            let name = self.ident()?;
            self.require(",")?;
            let take = self.number()?;
            self.require(",")?;
            let fields = self.keys()?;
            self.require(")")?;
            if !(1..=16).contains(&take) {
                return Err(self.err(LIMIT));
            }
            for k in &fields {
                self.column(&name, k)?;
            }
            return Ok(json!({"from":name,"columns":fields,"take":take}));
        }
        Ok(self.reference()?.value)
    }
    fn program(mut self) -> CResult<Compiled> {
        let allow = if self.eat("allow") {
            self.require("projected")?;
            self.require("values")?;
            self.eat(";");
            true
        } else {
            false
        };
        let mut lets = Vec::new();
        let mut checks = Vec::new();
        let mut check_names = BTreeSet::new();
        while self.eat("let") {
            let at = self.here().at;
            let name = self.ident()?;
            if self.env.contains_key(&name) || lets.len() >= 4 {
                return Err(self.at(at, LIMIT));
            }
            self.require("=")?;
            if self.eat("view") {
                let key = self.text()?;
                if !key.starts_with('@') || key.len() > 96 {
                    return Err(self.err(REF));
                }
                self.env.insert(name.clone(), None);
                self.deferred = true;
                let mut binding = json!({"name":name,"view":key});
                if self.eat("path") {
                    if !allow {
                        return Err(self.err(crate::projected_rows::NO_GRANT));
                    }
                    let path = self.text()?;
                    if !crate::storage::valid_leaf_path(&path) {
                        return Err(self.err(REF));
                    }
                    binding["viewPath"] = json!(path);
                }
                lets.push(binding);
            } else {
                let (q, cols) = self.plan(allow)?;
                self.env.insert(name.clone(), Some(cols));
                lets.push(json!({"name":name,"query":q}));
            }
            self.eat(";");
        }
        if lets.is_empty() {
            return Err(self.err(SYNTAX));
        }
        let mut ret = None;
        loop {
            if self.eat("assert") {
                let at = self.here().at;
                let name = self.ident()?;
                self.require(":")?;
                let left = self.reference()?;
                let op = self.op()?;
                let right = self.operand()?;
                if !check_names.insert(name.clone()) || checks.len() >= 4 {
                    return Err(self.at(at, LIMIT));
                }
                if let (Some(a), Some(b)) = (left.kind, right.kind)
                    && (a != b || a == "boolean" && !matches!(op.as_str(), "==" | "!="))
                {
                    return Err(self.at(at, TYPE));
                }
                checks.push(json!({"name":name,"left":left.value,"op":op,"right":if right.value.is_object(){right.value}else{json!({"literal":right.value})}}));
                self.eat(";");
            } else if self.eat("return") {
                if ret.is_some() {
                    return Err(self.err(SYNTAX));
                }
                ret = Some(self.returning(0)?);
                self.eat(";");
            } else {
                break;
            }
        }
        self.end()?;
        let ir = json!({"let":lets,"return":ret.ok_or_else(||self.err(SYNTAX))?,"assert":checks,"allowProjectedValues":allow});
        // Non-view programs have all column types at compile time. Exercise the
        // same validator/shape/reference machinery using empty synthetic evidence,
        // never return the synthetic verdict or call a runtime.
        if !self.deferred {
            program::execute(
                1,
                &ir.to_string(),
                32768,
                |_| Ok((vec![], false, "incomplete".to_owned())),
                |_| Err(REF),
            )
            .map_err(|e| self.at(0, e))?;
        }
        bounded(self.input, &ir)?;
        Ok(Compiled::Program {
            ir,
            deferred: self.deferred,
        })
    }
    fn watch_part(&mut self) -> CResult<(u64, Value)> {
        self.require("watch")?;
        let at = self.here().at;
        let source = self.source()?;
        self.require("within")?;
        let ms = self.duration(true, 100, 15000)?;
        let mut filters = Vec::new();
        let mut min = None;
        let mut select = None;
        let mut retain = None;
        while self.eat("|") {
            let clause = self.here().at;
            let what = self.ident()?;
            match what.as_str() {
                "where" => {
                    let key = self.ident()?;
                    let op = self.op()?;
                    let (v, _) = self.literal()?;
                    filters.push(json!([key, op, v]));
                }
                "min" if min.is_none() => min = Some(self.number()?),
                "select" if select.is_none() => select = Some(self.keys()?),
                "retain" if retain.is_none() => retain = Some(self.number()?),
                _ => return Err(self.at(clause, SYNTAX)),
            }
        }
        let fields = select.unwrap_or_default();
        let keep = retain.unwrap_or(if fields.is_empty() { 0 } else { 1 });
        let ir = json!({"source":source,"where":filters,"min":min.unwrap_or(1),"select":fields,"retain":keep});
        crate::watches::check_spec(ms, &ir.to_string()).map_err(|e| self.at(at, e))?;
        Ok((ms, ir))
    }
    fn watch(mut self) -> CResult<Compiled> {
        let (ms, ir) = self.watch_part()?;
        self.end()?;
        Ok(Compiled::Watch { ms, ir })
    }
    fn investigation(mut self) -> CResult<Compiled> {
        self.require("investigate")?;
        self.require("within")?;
        let secs = self.duration(false, 1, 60)?;
        self.eat(";");
        self.require("observe")?;
        let source_at = self.here().at;
        let first = self.ident()?;
        let source = if self.eat(",") {
            let second_at = self.here().at;
            let second = self.ident()?;
            if !matches!(
                (first.as_str(), second.as_str()),
                ("network", "console") | ("console", "network")
            ) {
                return Err(self.at(second_at, OBSERVE_SOURCE));
            }
            if self.is(",") {
                return Err(self.err(OBSERVE_SOURCE));
            }
            "both".to_owned()
        } else {
            if !matches!(first.as_str(), "network" | "console" | "both") {
                return Err(self.at(source_at, OBSERVE_SOURCE));
            }
            first
        };
        self.eat(";");
        let allowed = |s: &str| {
            s == "network.requests" && source != "console"
                || s == "console.events" && source != "network"
        };
        let watch = if self.here().text == "watch" {
            let (ms, ir) = self.watch_part()?;
            if ms > secs * 1000 {
                return Err(self.err(DURATION));
            }
            if !ir["source"].as_str().is_some_and(allowed) {
                return Err(self.err(OBSERVE_SOURCE));
            }
            if ir["where"]
                .as_array()
                .is_some_and(|xs| xs.iter().any(|x| x[0] == "code"))
                || ir["select"]
                    .as_array()
                    .is_some_and(|xs| xs.iter().any(|x| x == "code"))
            {
                return Err(self.err(crate::projected_rows::NO_GRANT));
            }
            self.eat(";");
            Some(json!({"ttlMs":ms,"spec":ir}))
        } else {
            None
        };
        self.require("then")?;
        let input = self.input;
        let compiled = self.program()?;
        let program = compiled
            .ad_hoc(false)
            .map_err(|e| Diagnostic::at(input, 0, e))?;
        if program["let"].as_array().is_none_or(|xs| {
            xs.iter().any(|x| {
                let s = x["query"]["source"].as_str().unwrap_or("");
                !allowed(s) && s != "run.coverage"
            })
        }) {
            return Err(Diagnostic::at(input, 0, INPUT));
        }
        let ir = json!({"ttlSeconds":secs,"sources":source,"watch":watch,"program":program});
        bounded(input, &ir)?;
        Ok(Compiled::Investigation { ir })
    }
    fn shape(&mut self, depth: usize) -> CResult<Value> {
        if depth > 4 {
            return Err(self.err(LIMIT));
        }
        if self.eat("{") {
            let mut fields = serde_json::Map::new();
            loop {
                let k = self.ident()?;
                self.require(":")?;
                let v = self.shape(depth + 1)?;
                if fields.insert(k, v).is_some() || fields.len() > 8 {
                    return Err(self.err(LIMIT));
                }
                if !self.eat(",") {
                    break;
                }
            }
            self.require("}")?;
            return Ok(json!({"fields":fields}));
        }
        let at = self.here().at;
        let k = self.ident()?;
        match k.as_str() {
            "number" | "boolean" | "null" => Ok(json!(k)),
            "text" => {
                self.require("(")?;
                let n = self.number()?;
                self.require(")")?;
                Ok(json!({"text":n}))
            }
            "list" => {
                self.require("(")?;
                let n = self.number()?;
                self.require(",")?;
                let s = self.shape(depth + 1)?;
                self.require(")")?;
                Ok(json!({"items":s,"maxItems":n}))
            }
            _ => Err(self.at(at, SYNTAX)),
        }
    }
    fn project(mut self) -> CResult<Compiled> {
        self.require("project")?;
        self.require("within")?;
        let secs = self.duration(false, 1, 30)?;
        self.eat(";");
        let mut grants = serde_json::Map::new();
        while self.here().kind != Kind::End {
            let at = self.here().at;
            let kind = self.ident()?;
            let cfg = match kind.as_str() {
                "http" => {
                    let route = self.text()?;
                    crate::projected_capture::validate_http_route(&route)
                        .map_err(|e| self.at(at, e))?;
                    let s = self.shape(0)?;
                    crate::projection::Shape::parse(&s.to_string()).map_err(|e| self.at(at, e))?;
                    json!({"route":route,"shape":s})
                }
                "stream" => {
                    let route = self.text()?;
                    let direction = self.ident()?;
                    let s = self.shape(0)?;
                    crate::projected_capture::Grants::stream(&route, &direction, &s.to_string())
                        .map_err(|e| self.at(at, e))?;
                    json!({"route":route,"direction":direction,"shape":s})
                }
                "console" => {
                    let level = self.ident()?;
                    self.require("prefix")?;
                    let prefix = self.text()?;
                    self.require("max")?;
                    let max = self.number()?;
                    let mut args = Vec::new();
                    if self.eat("json") {
                        self.require("[")?;
                        args.push(self.number()?);
                        while self.eat(",") {
                            args.push(self.number()?)
                        }
                        self.require("]")?
                    }
                    let s = self.shape(0)?;
                    let fields = s.get("fields").ok_or_else(|| self.at(at, TYPE))?;
                    let c = json!({"level":level,"prefix":prefix,"maxEvents":max,"jsonArgs":args,"fields":fields});
                    crate::console_values::Config::new(&c.to_string())
                        .map_err(|e| self.at(at, e))?;
                    c
                }
                _ => return Err(self.at(at, SYNTAX)),
            };
            if grants.insert(kind, cfg).is_some() {
                return Err(self.at(at, INPUT));
            }
            self.eat(";");
        }
        let ir = Value::Object(grants);
        crate::projected_capture::Grants::parse_min(&ir.to_string(), 1)
            .map_err(|e| self.at(0, e))?;
        bounded(self.input, &ir)?;
        Ok(Compiled::Project { secs, ir })
    }
}
fn bounded(input: &str, ir: &Value) -> CResult<()> {
    // Leave room for the opaque handle, command name and IPC framing. No arbitrary evaluator.
    if serde_json::to_string(&ir.to_string()).map_or(usize::MAX, |v| v.len()) > 7400 {
        return Err(Diagnostic::at(input, 0, LIMIT));
    }
    Ok(())
}
#[derive(Debug)]
pub enum Compiled {
    Legacy {
        raw: String,
        ir: Value,
        pipelines: usize,
    },
    Program {
        ir: Value,
        deferred: bool,
    },
    Watch {
        ms: u64,
        ir: Value,
    },
    Project {
        secs: u64,
        ir: Value,
    },
    Investigation {
        ir: Value,
    },
}
impl Compiled {
    // Ad-hoc sealed use has an additional host value gate and cannot import
    // arbitrary snapshot references. Registered recipes retain their explicit refs.
    pub(crate) fn ad_hoc(&self, allow_values: bool) -> crate::Result<&Value> {
        self.ad_hoc_with(allow_values, None)
    }
    fn ad_hoc_with(
        &self,
        allow_values: bool,
        scoped: Option<&ScopedSources>,
    ) -> crate::Result<&Value> {
        let Self::Program { ir, deferred } = self else {
            return Err(FORM);
        };
        if *deferred {
            return Err(Error(
                "VIEW_NOT_GRANTED",
                "Use an operator-registered program for explicit frozen view references.",
            ));
        }
        let explicit = ir["allowProjectedValues"] == true;
        if explicit && !allow_values {
            return Err(crate::projected_rows::NO_GRANT);
        }
        for decl in ir["let"].as_array().ok_or(FORM)? {
            let q: Plan = serde_json::from_value(decl["query"].clone()).map_err(|_| FORM)?;
            if scoped.is_some_and(|s| !s.names.contains(&q.source))
                || (scoped.is_none() && crate::evidence_source::advanced(&q.source))
            {
                return Err(crate::DENIED);
            }
            // Legacy integer response code is also explicitly selected application data.
            // A filter over it can reveal it just as a direct return can.
            let code = q.source == "network.requests"
                && q.steps.iter().any(|s| match s {
                    Step::Where(k, ..)
                    | Step::Expect(k, ..)
                    | Step::Sort(k, _)
                    | Step::Summarize(k)
                    | Step::Group(k) => k == "code",
                    Step::Select(v) => v.iter().any(|k| k == "code"),
                    _ => false,
                });
            if (q.source == crate::projected_rows::SOURCE || code) && !(allow_values && explicit) {
                return Err(crate::projected_rows::NO_GRANT);
            }
        }
        Ok(ir)
    }
    pub(crate) fn investigation_ir(&self) -> crate::Result<&Value> {
        match self {
            Self::Investigation { ir } => Ok(ir),
            _ => Err(FORM),
        }
    }
    pub fn describe(&self, full: bool) -> Value {
        let (kind, ir, mut v) = match self {
            Self::Legacy { ir, pipelines, .. } => ("queries", ir, json!({"pipelines":pipelines})),
            Self::Program { ir, deferred } => (
                "program",
                ir,
                json!({"bindings":ir["let"].as_array().map_or(0,Vec::len),"semantic":if *deferred{"view-types-deferred-to-runtime"}else{"checked"}}),
            ),
            Self::Watch { ms, ir } => ("watch", ir, json!({"ttlMs":ms})),
            Self::Project { secs, ir } => (
                "project",
                ir,
                json!({"ttlSeconds":secs,"grants":ir.as_object().map_or(0,serde_json::Map::len)}),
            ),
            Self::Investigation { ir } => (
                "investigation",
                ir,
                json!({"ttlSeconds":ir["ttlSeconds"],"sources":ir["sources"],"hasWatch":ir["watch"].is_object()}),
            ),
        };
        v["status"] = json!("ok");
        v["kind"] = json!(kind);
        if full {
            v["ir"] = ir.clone()
        }
        v
    }
    pub fn request(&self, verb: &str, handle: &str) -> crate::Result<Vec<String>> {
        let h = handle.to_owned();
        Ok(match (verb, self) {
            ("run", Self::Legacy { raw, .. }) => vec!["query".into(), h, raw.clone()],
            ("run", Self::Program { ir, .. }) => vec!["program".into(), h, ir.to_string()],
            ("watch", Self::Watch { ms, ir }) => {
                vec!["watch-open".into(), h, ms.to_string(), ir.to_string()]
            }
            ("project", Self::Project { secs, ir }) => {
                let mut a = vec!["sandbox".into(), h];
                let obj = ir.as_object().ok_or(FORM)?;
                if obj.len() > 1 {
                    a.extend(["project-capture".into(), secs.to_string(), ir.to_string()]);
                } else if let Some(x) = obj.get("http") {
                    a.extend([
                        "response-project".into(),
                        secs.to_string(),
                        x["route"].as_str().ok_or(FORM)?.to_owned(),
                        x["shape"].to_string(),
                    ]);
                } else if let Some(x) = obj.get("console") {
                    a.extend(["console-project".into(), secs.to_string(), x.to_string()]);
                } else if let Some(x) = obj.get("stream") {
                    a.extend([
                        "stream-project".into(),
                        secs.to_string(),
                        x["route"].as_str().ok_or(FORM)?.to_owned(),
                        x["direction"].as_str().ok_or(FORM)?.to_owned(),
                        x["shape"].to_string(),
                    ]);
                } else {
                    return Err(FORM);
                }
                a
            }
            _ => return Err(FORM),
        })
    }
}
pub(crate) fn first_form(input: &str) -> &str {
    let first = input
        .lines()
        .map(str::trim_start)
        .find(|s| !s.trim().is_empty() && !s.starts_with('#'))
        .unwrap_or("");
    first
        .split(|c: char| !c.is_ascii_alphanumeric() && c != '_')
        .next()
        .unwrap_or("")
}
pub fn compile(input: &str) -> CResult<Compiled> {
    if input.len() > 8192 {
        return Err(Diagnostic::at(input, 0, LIMIT));
    }
    // Legacy files may contain JSON strings and standard pipeline punctuation;
    // delegate their established grammar instead of altering compatibility.
    let word = first_form(input);
    match word {
        "let" | "allow" | "assert" | "return" => Parser::new(input)?.program(),
        "watch" => Parser::new(input)?.watch(),
        "project" => Parser::new(input)?.project(),
        "investigate" => Parser::new(input)?.investigation(),
        _ => {
            let plans = glint::program(input).map_err(|e| Diagnostic::at(input, 0, e))?;
            let pipelines = plans.len();
            let ir = serde_json::to_value(plans).map_err(|_| Diagnostic::at(input, 0, INPUT))?;
            Ok(Compiled::Legacy {
                raw: input.to_owned(),
                ir,
                pipelines,
            })
        }
    }
}

/// Immutable explicit host grant for the existing typed sealed Glint program.
/// No projected values, run-wide coverage or imported views through this grant.
/// Capturing a source still requires its own independent native authorization.
#[derive(Clone, Debug)]
pub struct ScopedSources {
    names: Vec<String>,
}
impl ScopedSources {
    pub fn new(names: Vec<String>) -> crate::Result<Self> {
        if !(1..=7).contains(&names.len())
            || names.iter().enumerate().any(|(i, n)| {
                !crate::evidence_source::ALL.contains(&n.as_str())
                    || n == crate::projected_rows::SOURCE
                    || n == "run.coverage"
                    || names[..i].contains(n)
            })
        {
            return Err(INPUT);
        }
        Ok(Self { names })
    }
    pub fn parse(text: &str) -> crate::Result<Self> {
        if text.len() > 512 {
            return Err(INPUT);
        }
        Self::new(serde_json::from_str(text).map_err(|_| INPUT)?)
    }
    pub fn names(&self) -> &[String] {
        &self.names
    }
    pub fn group_dimensions(&self, source: &str) -> Vec<&'static str> {
        if self.names.iter().any(|s| s == source) {
            glint::group_dimensions(source)
        } else {
            Vec::new()
        }
    }
    pub fn policy(&self) -> String {
        serde_json::to_string(&self.names).expect("string vector")
    }
    pub(crate) fn validate<'a>(&self, c: &'a Compiled) -> crate::Result<&'a Value> {
        c.ad_hoc_with(false, Some(self))
    }
    /// The same authorized scalar schema drives discovery and the structured
    /// native tool. No view, projection or response-code grant is inferred.
    pub fn scalar_fields(&self) -> Value {
        let fields = glint::field_catalog();
        let mut scoped = json!({});
        for name in &self.names {
            let mut cols = fields[name].as_object().expect("registered source").clone();
            cols.retain(|key, ty| {
                ty != "projection" && !(name == "network.requests" && key == "code")
            });
            scoped[name] = Value::Object(cols);
        }
        scoped
    }
    pub fn catalog(&self) -> Value {
        let mut result = ad_hoc_catalog(false);
        result["sources"] = self.scalar_fields();
        // Examples only use independently granted names; never add source
        // authority or insert untrusted page contents into Glint.
        let has = |name: &str| self.names.iter().any(|s| s == name);
        let example = if has(crate::evidence_source::ERRORS) && has("network.requests") {
            "let d = error_context | where phase == \"cors-failed-header\" | select name,eventSeq | take 1\nlet w = error_context | where phase == \"console-fragment\" | select textValue | take 1\nlet n = requests | where outcome == \"failed\" | count\nreturn {header:d.name,warning:w.textValue,transportFailures:n.count}".to_owned()
        } else if has("network.requests") && has("console.events") {
            "let ok = requests | where status >= 200 and status < 300 | count\nlet http = requests | where status >= 400 | count\nlet c = logs | where level == \"warning\" | count\nreturn {httpSuccesses:ok.count,httpErrors:http.count,warnings:c.count}".to_owned()
        } else {
            format!(
                "let observed = {} | count\nreturn {{observed:observed.count}}",
                self.names[0]
            )
        };
        result["example"] = json!(example);
        let mut notes = json!({});
        if has("network.requests") {
            notes["network.requests"] = json!({
                "status":"Effective HTTP status; null=unknown. Count 2xx with status >= 200 and status < 300; HTTP errors status >= 400.",
                "outcome":"Transport, not HTTP success: finished (even HTTP 503), failed, cancelled, redirect, pending.",
                "path":"Sanitized path; no raw URL query, headers or body."
            });
        }
        if has("console.events") {
            notes["console.events"] = json!({"level":"warning (not warn), error, exception, info, log, debug and other recorded console types; metadata has no raw message."});
        }
        if has("transport.channels") {
            notes["transport.channels"] = json!({
                "closedAtMs":"Observed close time or null; not a closed boolean. Null does not prove still open.",
                "handshakeStatus":"Observed browser handshake status or null; do not infer a status from errorCount, silence or external proxy observations.",
            });
        }
        if notes.as_object().is_some_and(|x| !x.is_empty()) {
            result["fieldNotes"] = notes;
        }
        result["scopedSources"] = json!(self.names);
        result["syntax"] = json!(
            "let name = source | where field op literalOrEarlierRef [and field op literalOrEarlierRef] | first fields; or select fields | take N; or count/group/summarize. Return binding.field, binding[2].field, or rows(binding,8,column1,column2), never a bare binding. Binding capacity is 32; each returned rows(...) list is limited to 16. Only listed scalar sources; no values, view imports, action or capture. Partial bindings are observed lower bounds, not assertions of absence."
        );
        result
    }
}

/// Native metadata-only discovery. The same catalog backs the authenticated
/// daemon endpoint; there is no second catalog or parser in the MCP transport.
pub fn metadata_catalog() -> Value {
    ad_hoc_catalog(false)
}
pub(crate) fn ad_hoc_catalog(allow_values: bool) -> Value {
    let mut fields = glint::field_catalog();
    if let Some(sources) = fields.as_object_mut() {
        if !allow_values {
            sources.remove(crate::projected_rows::SOURCE);
        }
        sources.retain(|name, _| !crate::evidence_source::advanced(name));
        for (source, cols) in sources {
            if let Some(cols) = cols.as_object_mut() {
                cols.retain(|k, v| {
                    v != "projection"
                        && (allow_values || source != "network.requests" || k != "code")
                });
            }
        }
    }
    json!({"schema":"traceglint.glint-catalog.v1","status":"ok","allowProjectedValues":allow_values,"viewImports":false,
    "sources":fields,"limits":{"lets":4,"assertions":4,"rowsPerBinding":32,"returnedRowsPerList":16,"columns":8,"textBytes":4096},
    "example":"let n = requests | where status >= 400 | count\nlet c = logs | where level == \"warning\" | count\nreturn {httpErrors:n.count,warnings:c.count}",
    "syntax":"let name = source | where field op literalOrEarlierRef | first field1,field2; or select fields | take N; or count/group/summarize. Use binding.field or binding[2].field, assert name: ref op literalOrRef, return {key: ref}. Opt-in 'allow projected values' only when granted. No capture/watch/project, view imports or arbitrary expressions. A disabled source is unknown, not empty."})
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn conjunction_program_is_existing_ir_with_no_budget_or_scope_expansion() {
        let template = r#"let successful = requests | where status >= 200 and status < 400 | count; let warns = logs | where level == "warning" | count; return {success:successful.count,warnings:warns.count}"#;
        let old = template.replace(" and status < 400", " | where status < 400");
        assert_eq!(
            compile(template).unwrap().describe(true),
            compile(&old).unwrap().describe(true)
        );
        let scope =
            ScopedSources::new(vec!["network.requests".into(), "console.events".into()]).unwrap();
        assert!(
            scope.catalog()["fieldNotes"]["network.requests"]["outcome"]
                .as_str()
                .unwrap()
                .contains("finished (even HTTP 503)")
        );
        let restricted = ScopedSources::new(vec!["console.events".into()]).unwrap();
        assert!(
            restricted.catalog()["fieldNotes"]
                .get("network.requests")
                .is_none()
        );
        for invalid in [
            template.replace(" and status < 400", " or status < 400"),
            template.replace("status < 400", "requestHeaders == \"secret\""),
            template.replace("status < 400", "status == \"bad\""),
            template.replace(" and status < 400", " and"),
            template.replace(
                "status >= 200 and status < 400",
                &["status >= 200"; 16].join(" and "),
            ),
        ] {
            assert!(compile(&invalid).is_err(), "{invalid}");
        }
    }
    #[test]
    fn malformed_quotes_and_bare_group_returns_have_actionable_diagnostics() {
        let valid = r#"let firstError = requests | where status >= 500 | sort seq asc | first seq,status; let matching = requests | where status == firstError.status | count; let total = requests | where status >= 500 | count; let warns = logs | where level == "warning" | count; return {firstStatus:firstError.status,firstSeq:firstError.seq,matching:matching.count,total:total.count,warnings:warns.count}"#;
        assert!(compile(valid).is_ok());
        // Exact malformed input from an observed Windows Agent query.
        let doubled = valid.replace("\"warning\"", "\"\"warning\"\"");
        let diag = compile(&doubled).unwrap_err().json();
        assert_eq!(diag["error"]["code"], "GLINT_SYNTAX");
        assert_eq!(
            diag["error"]["column"],
            json!(doubled.find("warning").unwrap() + 1)
        );
        // Genuine terminal/budget error remains a budget error, not a quote error.
        let missing = valid.replace(
            r#"logs | where level == "warning" | count"#,
            r#"logs | where level == "warning""#,
        );
        assert_eq!(
            compile(&missing).unwrap_err().json()["error"]["code"],
            "PROGRAM_BUDGET"
        );
        let bare = "let w = logs | group level; return {levels:w}";
        let diagnostic = compile(bare).unwrap_err().json();
        assert_eq!(diagnostic["error"]["code"], "GLINT_SYNTAX");
        assert!(
            diagnostic["error"]["next"]
                .as_str()
                .unwrap()
                .contains("rows(")
        );
        let grouped = compile("let w = logs | group level; return {levels:rows(w,8,bucket,count)}")
            .unwrap()
            .describe(true);
        assert_eq!(
            grouped["ir"]["return"]["levels"]["columns"],
            json!(["bucket", "count"])
        );
        assert_eq!(grouped["ir"]["return"]["levels"]["take"], 8);
    }
    #[test]
    fn explicit_units_and_observed_source_list_preserve_ir_and_bounds() {
        let legacy = "investigate within 20 observe both\nwatch network.requests within 5000 | min 1\nthen let n = network.requests | count\nlet c = console.events | count\nreturn {network:n.count,console:c.count}";
        let old = compile(legacy).unwrap().describe(true);
        for text in [
            legacy
                .replace("within 20", "within 20s")
                .replace("observe both", "observe network,console")
                .replace("within 5000", "within 5000ms"),
            legacy
                .replace("within 20", "within 20000ms")
                .replace("observe both", "observe console, network")
                .replace("within 5000", "within 5s"),
            legacy
                .replace("within 20", "within 20 s")
                .replace("within 5000", "within 5000 ms"),
        ] {
            assert_eq!(compile(&text).unwrap().describe(true), old);
        }
        for text in [
            "watch network.requests within 500ms | min 1",
            "watch network.requests within 500 | min 1",
        ] {
            assert_eq!(compile(text).unwrap().describe(true)["ttlMs"], 500);
        }
        let project = "project within 20 http \"/save\" {code:number}";
        let old = compile(project).unwrap().describe(true);
        for text in [
            project.replace("within 20", "within 20s"),
            project.replace("within 20", "within 20000ms"),
        ] {
            assert_eq!(compile(&text).unwrap().describe(true), old);
        }
        for text in [
            legacy.replace("within 20", "within 20m"),
            legacy.replace("within 20", "within 1.5s"),
            legacy.replace("within 20", "within 1500ms"),
            legacy.replace("within 20", "within 61000ms"),
            legacy.replace("within 20", "within 0s"),
            legacy.replace("within 5000", "within 99ms"),
            legacy.replace("within 5000", "within 16s"),
            legacy.replace("within 5000", "within 18446744073709551615s"),
            legacy.replace("within 20", "within 1s"),
            project.replace("within 20", "within 31000ms"),
        ] {
            let e = compile(&text).unwrap_err().json();
            assert_eq!(e["error"]["code"], "GLINT_DURATION", "{text}");
            assert!(e["error"]["line"].as_u64().unwrap() > 0);
            assert!(e["error"]["column"].as_u64().unwrap() > 0);
        }
        for name in [
            "workers",
            "network,network",
            "both,console",
            "network,console,workers",
        ] {
            let e = compile(&legacy.replace("observe both", &format!("observe {name}")))
                .unwrap_err()
                .json();
            assert_eq!(e["error"]["code"], "GLINT_SOURCE");
        }
    }
    #[test]
    fn ad_hoc_grants_do_not_include_control_or_legacy_values() {
        let a =
            compile("let x = network.requests | where code == 3 | count\nreturn x.count").unwrap();
        assert!(a.ad_hoc(false).is_err());
        assert!(a.ad_hoc(true).is_err());
        let a=compile("allow projected values\nlet x = network.requests | where code == 3 | count\nreturn x.count").unwrap();
        assert!(a.ad_hoc(false).is_err());
        assert!(a.ad_hoc(true).is_ok());
        assert!(
            compile("let v = view \"@fixture\"\nreturn v.integer")
                .unwrap()
                .ad_hoc(true)
                .is_err()
        );
        assert!(
            compile("watch network.requests within 3000 | min 1")
                .unwrap()
                .ad_hoc(true)
                .is_err()
        );
        assert!(
            ad_hoc_catalog(false)["sources"]["network.requests"]
                .get("code")
                .is_none()
        );
        assert!(
            ad_hoc_catalog(false)["sources"]
                .get("diagnostics.projected")
                .is_none()
        );
    }
    #[test]
    fn program_reference_and_ir_are_existing_shapes() {
        let c=compile("let first = network.requests | where status >= 500 | first status,method\nlet same = network.requests | where status == first.status | count\nassert one: same.count == 1\nreturn { status: first.status, same: same.count, rows: rows(first,1,status,method) }").unwrap();
        assert_eq!(
            c.describe(true)["ir"]["let"][0]["query"]["steps"][2],
            json!({"take":1})
        );
        assert_eq!(
            c.describe(true)["ir"]["let"][1]["query"]["steps"][0]["where"][2],
            json!({"from":"first","row":0,"field":"status"})
        );
        assert_eq!(c.request("run", "7").unwrap()[0], "program");
        assert!(c.request("watch", "7").is_err());
        let e = compile("let a = network.requests | count\nreturn a.missing").unwrap_err();
        assert_eq!(e.json()["error"]["line"], 2);
        assert!(
            compile("let x = network.requests | where status == y.status | count\nreturn x.count")
                .is_err()
        );
        assert!(
            compile("let x = network.requests | where status == \"500\" | count\nreturn x.count")
                .is_err()
        );
        assert!(compile("let x = diagnostics.projected | count\nreturn x.count").is_err());
        assert!(
            compile("let x = network.requests | select status | take 33\nreturn x.status").is_err()
        );
        let c =
            compile("allow projected values\nlet a = view \"@fixture\"\nreturn a.integer").unwrap();
        assert_eq!(
            c.describe(false)["semantic"],
            "view-types-deferred-to-runtime"
        );
    }
    #[test]
    fn watch_and_projection_reuse_existing_validators_and_enforce_form() {
        let w=compile("watch network.requests within 5000ms | where status >= 500 | min 1 | select method,status | retain 1").unwrap();
        assert_eq!(w.request("watch", "1").unwrap()[0], "watch-open");
        assert!(w.request("run", "1").is_err());
        assert!(compile("watch diagnostics.projected within 1000 | min 1").is_err());
        assert!(compile("watch network.requests within 1 | min 1").is_err());
        let p=compile("project within 20\nhttp \"/save\" {code: number, op: {id:text(24)}}\nconsole info prefix \"apply:\" max 1 json [1] {arg1: {state:text(12)}}\nstream \"/events\" received list(2,{id:number,ready:boolean})").unwrap();
        let a = p.request("project", "lease").unwrap();
        assert_eq!(a[2], "project-capture");
        assert_eq!(p.describe(false)["grants"], 3);
        assert!(p.request("run", "1").is_err());
        assert!(compile("project within 20 http \"/save\" {token:text(24)}").is_err());
        assert!(compile("project within 20 stream \"/events\" both {id:number}").is_err());
        assert!(
            compile("project within 20 http \"/save\" {code:number} http \"/other\" {code:number}")
                .is_err()
        );
        assert_eq!(
            compile("project within 20 http \"/save\" {code:number}")
                .unwrap()
                .request("project", "lease")
                .unwrap()[2],
            "response-project"
        );
    }
}
