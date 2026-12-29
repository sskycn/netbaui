//! Lower directives to ordinary layout/slot nodes and non-executable markers.
//! Read only original source. Entity decoding and parameter substitution happen later.
use super::{MAX_DEPTH, Op, Test, identifier, literal, marker, reserved};
use crate::{
    CompileResult,
    html::{Attributes, Location, Node, Origin},
    parser,
};
use saphyr_parser::{Event, Parser, ScalarStyle};
use serde_json::Value;
use std::rc::Rc;

#[derive(Default)]
pub(crate) struct Source {
    pub layout: Option<String>,
    pub render: Option<String>,
    pub model: Option<(String, Location)>,
    pub params: Attributes,
    pub(super) ops: Vec<Op>,
    pub(super) locations: Vec<Location>,
    pub(super) audit: Option<Vec<Vec<Location>>>,
}

fn at(origin: &Rc<Origin>, offset: usize) -> Location {
    Location {
        origin: origin.clone(),
        offset,
    }
}

// The event parser leaves scalar resolution to the caller. Treat numeric
// YAML core values as non-strings even when Rust's decimal parser does not.
fn typed_plain_value(text: &str) -> bool {
    matches!(
        text.to_ascii_lowercase().as_str(),
        "true" | "false" | "~" | "null" | ".inf" | "-.inf" | "+.inf" | ".nan"
    ) || (text.starts_with(|c: char| c.is_ascii_digit() || matches!(c, '+' | '-' | '.'))
        && text.parse::<f64>().is_ok())
        || text
            .strip_prefix("0x")
            .is_some_and(|s| !s.is_empty() && s.bytes().all(|b| b.is_ascii_hexdigit()))
        || text
            .strip_prefix("0o")
            .is_some_and(|s| !s.is_empty() && s.bytes().all(|b| matches!(b, b'0'..=b'7')))
}

impl Source {
    fn header(&mut self, origin: &Rc<Origin>, entry: bool) -> CompileResult<usize> {
        let src = &origin.input;
        let bom = usize::from(src.starts_with('\u{feff}')) * 3;
        let mut lines = src[bom..].split_inclusive('\n');
        let line = lines.next().unwrap_or_default();
        if line.trim_end_matches(['\r', '\n']) != "---" {
            return Ok(bom);
        }
        let first = at(origin, bom);
        if !entry {
            return Err(first.error("NB6001", "Front Matter is only allowed on pages"));
        }
        let begin = bom + line.len();
        let mut end = begin;
        let closing = lines
            .find(|line| {
                if line.trim_end_matches(['\r', '\n']) == "---" {
                    true
                } else {
                    end += line.len();
                    false
                }
            })
            .ok_or_else(|| first.error("NB6001", "Unclosed YAML Front Matter"))?;
        let yaml = &src[begin..end];
        let offsets: Vec<_> = std::iter::once(begin)
            .chain(yaml.match_indices('\n').map(|(i, _)| begin + i + 1))
            .collect();
        let location = |line: usize, col: usize| {
            let base = offsets.get(line.saturating_sub(1)).copied().unwrap_or(end);
            at(
                origin,
                base + src[base..end].char_indices().nth(col).map_or(0, |(i, _)| i),
            )
        };
        let mut opened = false;
        let mut closed = false;
        let mut key: Option<String> = None;
        for event in Parser::new_from_str(yaml) {
            let (event, span) = event.map_err(|e| {
                location(e.marker().line(), e.marker().col())
                    .error("NB6001", "Invalid YAML Front Matter")
            })?;
            let loc = location(span.start.line(), span.start.col());
            let invalid = || {
                loc.error(
                    "NB6001",
                    "Expected one Front Matter mapping of nonempty strings",
                )
            };
            match event {
                Event::StreamStart
                | Event::StreamEnd
                | Event::DocumentStart(_)
                | Event::DocumentEnd => (),
                Event::MappingStart(0, None) if !opened => opened = true,
                Event::MappingEnd if opened && !closed && key.is_none() => closed = true,
                Event::Scalar(text, style, 0, None) if opened && !closed => {
                    if let Some(name) = key.take() {
                        if text.trim().is_empty()
                            || (style == ScalarStyle::Plain && typed_plain_value(&text))
                        {
                            return Err(invalid());
                        }
                        match name.as_str() {
                            "layout" => self.layout = Some(text.into_owned()),
                            "render" if matches!(text.as_ref(), "ssg" | "ssr" | "csr") => {
                                self.render = Some(text.into_owned())
                            }
                            "render" => {
                                return Err(loc.error("NB6001", "Expected render ssg, ssr or csr"));
                            }
                            "model" => self.model = Some((text.into_owned(), loc)),
                            _ => self.params.push((name, text.into_owned())),
                        }
                    } else {
                        if !matches!(
                            text.as_ref(),
                            "layout"
                                | "title"
                                | "lang"
                                | "description"
                                | "section"
                                | "render"
                                | "model"
                        ) {
                            return Err(
                                loc.error("NB6001", format!("Unknown Front Matter key {text}"))
                            );
                        }
                        if text == "layout" && self.layout.is_some()
                            || text == "render" && self.render.is_some()
                            || text == "model" && self.model.is_some()
                            || self.params.iter().any(|(k, _)| k == text.as_ref())
                        {
                            return Err(
                                loc.error("NB6001", format!("Duplicate Front Matter key {text}"))
                            );
                        }
                        key = Some(text.into_owned());
                    }
                }
                _ => return Err(invalid()),
            }
        }
        if !closed {
            return Err(first.error("NB6001", "Expected a YAML mapping in Front Matter"));
        }
        if let Some((_, loc)) = &self.model
            && self.render.as_deref() != Some("ssg")
        {
            return Err(loc.error("NB6001", "A local model requires render: ssg"));
        }
        Ok(end + closing.len())
    }

    pub fn parse(&mut self, origin: Rc<Origin>, entry: bool) -> CompileResult<Node> {
        let start = self.header(&origin, entry)?;
        if origin.input.contains(super::PREFIX) {
            return Err(at(&origin, start).error("NB6002", "Reserved SSR marker in source"));
        }
        let mut scan = Scanner {
            source: self,
            origin: &origin,
            entry,
            blocks: vec![],
            bodies: 0,
            out: String::new(),
            copied: start,
            offsets: vec![(0, start)],
        };
        scan.scan(start)?;
        let input = Rc::from(std::mem::take(&mut scan.out));
        let transformed = Rc::new(Origin {
            file: origin.file.clone(),
            input,
            chain: origin.chain.clone(),
        });
        let mut root = parser::parse(transformed.clone()).map_err(|e| {
            let offset = transformed
                .input
                .split_inclusive('\n')
                .take(e.line - 1)
                .map(str::len)
                .sum::<usize>();
            let mut col = 1;
            let mut pos = offset;
            for c in transformed.input[offset..].chars() {
                if col >= e.column {
                    break;
                }
                col += c.len_utf16();
                pos += c.len_utf8();
            }
            let detail = e
                .message
                .lines()
                .next()
                .unwrap_or_default()
                .split_once(e.code)
                .map_or("Invalid HTML", |(_, s)| s.trim());
            scan.original(pos).error(e.code, detail)
        })?;
        let fragment = entry && scan.source.layout.is_some();
        if fragment != (root.tag == "#fragment") {
            return Err(at(&origin, start).error(
                "NB6002",
                if fragment {
                    "Supply a fragment when using a layout"
                } else {
                    "Expected a full HTML document in .nbhtml"
                },
            ));
        }
        fn restore(n: &mut Node, scan: &Scanner<'_>, top: bool) -> CompileResult<()> {
            n.at = scan.original(n.at.offset);
            if n.tag == "nb-slot"
                && scan.entry
                && !top
                && scan.origin.input[n.at.offset..]
                    .trim_start()
                    .starts_with("@section")
            {
                return Err(n
                    .at
                    .error("NB6002", "@section must be a top-level page block"));
            }
            // Catch boundaries before projecting slots or expanding components.
            // A block may surround a whole component, never half a slot.
            let mut blocks = 0;
            for child in &mut n.children {
                restore(child, scan, n.tag == "#fragment")?;
                if child.tag == "#comment"
                    && let Some(id) = child
                        .text
                        .strip_prefix(super::PREFIX)
                        .and_then(|s| s.strip_suffix("__"))
                        .and_then(|s| s.parse::<usize>().ok())
                {
                    match scan.source.ops.get(id) {
                        Some(Op::If { .. } | Op::Each { .. }) => blocks += 1,
                        Some(Op::End | Op::Else | Op::ElseIf { .. } | Op::Empty) if blocks == 0 => {
                            return Err(child
                                .at
                                .error("NB6002", "SSR block crosses HTML elements"));
                        }
                        Some(Op::End) => blocks -= 1,
                        _ => (),
                    }
                }
                if blocks > 0 && child.tag == "nb-slot" {
                    return Err(child.at.error("NB6002", "SSR block crosses a slot"));
                }
            }
            if !scan.entry {
                for pair in n.children.windows(2) {
                    let (outlet, adjacent) = if pair[0].tag == "nb-slot" {
                        (&pair[0], &pair[1])
                    } else {
                        (&pair[1], &pair[0])
                    };
                    if outlet.tag == "nb-slot" && adjacent.tag == "#text" && adjacent.meaningful() {
                        return Err(outlet
                            .at
                            .error("NB6002", "Layout outlets require whole child positions"));
                    }
                }
            }
            if blocks != 0 {
                return Err(n.at.error("NB6002", "Unclosed block in element"));
            }
            Ok(())
        }
        restore(&mut root, &scan, false)?;
        Ok(root)
    }
}

struct Scanner<'a> {
    source: &'a mut Source,
    origin: &'a Rc<Origin>,
    entry: bool,
    // True for a section (lowered to an actual slot), false for control flow.
    blocks: Vec<bool>,
    bodies: usize,
    out: String,
    copied: usize,
    offsets: Vec<(usize, usize)>,
}

fn word(s: &str) -> &str {
    let end = s
        .find(|c: char| !c.is_ascii_alphanumeric() && c != '_')
        .unwrap_or(s.len());
    &s[..end]
}

fn path(s: &str) -> Option<Vec<String>> {
    s.split('.')
        .map(|key| identifier(key).then(|| key.to_string()))
        .collect()
}

fn scalar(s: &str, nullable: bool) -> Option<Value> {
    let v: Value = serde_json::from_str(s).ok()?;
    (v.is_string() || v.is_number() || v.is_boolean() || nullable && v.is_null()).then_some(v)
}

fn condition(s: &str) -> Option<(Vec<String>, Test)> {
    let s = s.trim();
    if let Some(rest) = s.strip_prefix('!') {
        return Some((path(rest.trim_start())?, Test::False));
    }
    let i = s.find(['=', '!']).unwrap_or(s.len());
    let (left, right) = s.split_at(i);
    let test = if right.is_empty() {
        Test::True
    } else if let Some(v) = right.strip_prefix("==") {
        Test::Equal(scalar(v, true)?)
    } else {
        Test::NotEqual(scalar(right.strip_prefix("!=")?, true)?)
    };
    Some((path(left.trim_end())?, test))
}

// Find a closing parenthesis outside a JSON string, including escaped quotes.
fn expression(s: &str) -> Option<(&str, usize)> {
    let mut quoted = false;
    let mut chars = s.char_indices();
    while let Some((i, c)) = chars.next() {
        match c {
            '\\' if quoted => {
                chars.next()?;
            }
            '"' => quoted = !quoted,
            ')' if !quoted => return Some((&s[..i], i + 1)),
            '\n' | '\r' => return None,
            _ => (),
        }
    }
    None
}

fn parens(s: &str) -> Option<&str> {
    s.trim().strip_prefix('(')?.strip_suffix(')').map(str::trim)
}

fn binding(s: &str, i: usize) -> bool {
    let after = &s[i + 1..];
    after.starts_with(['(', '{'])
        || (after.starts_with(|c: char| c.is_ascii_alphabetic() || c == '_')
            && (i == 0 || !matches!(s.as_bytes()[i-1],b'a'..=b'z'|b'A'..=b'Z'|b'0'..=b'9'|b'_')))
}

impl Scanner<'_> {
    fn original(&self, offset: usize) -> Location {
        let i = self.offsets.partition_point(|(out, _)| *out <= offset);
        let (out, start) = self.offsets[i - 1];
        let pos = (start + offset - out).min(self.origin.input.len());
        at(self.origin, self.origin.input.floor_char_boundary(pos))
    }

    fn replace(&mut self, start: usize, end: usize, text: &str) {
        self.out.push_str(&self.origin.input[self.copied..start]);
        self.offsets.push((self.out.len(), start));
        self.out.push_str(text);
        self.offsets.push((self.out.len(), end));
        self.copied = end;
    }

    fn emit(&mut self, start: usize, end: usize, loc: Location, op: Op) {
        self.replace(start, end, &marker(self.source.ops.len(), &op));
        self.source.ops.push(op);
        self.source.locations.push(loc);
    }

    fn block(&mut self, start: usize, end: usize, line: &str) -> CompileResult<()> {
        let loc = at(
            self.origin,
            start + self.origin.input[start..end].find(['@', '}']).unwrap(),
        );
        let invalid = || loc.error("NB6002", "Invalid SSR block header or closing brace");
        if line == "}" {
            if self.blocks.pop().ok_or_else(invalid)? {
                self.replace(start, end, "</nb-slot>");
            } else {
                self.emit(start, end, loc, Op::End);
            }
            return Ok(());
        }
        let header = line.strip_suffix('{').ok_or_else(invalid)?.trim_end();
        let op = if let Some(rest) = header.strip_prefix('}') {
            if self.blocks.last() != Some(&false) {
                return Err(invalid());
            }
            match rest.trim_start() {
                "else" => Op::Else,
                "@empty" => Op::Empty,
                tail => {
                    let expr = tail
                        .strip_prefix("else")
                        .filter(|s| s.starts_with(char::is_whitespace))
                        .and_then(|s| s.trim_start().strip_prefix("if"))
                        .and_then(parens)
                        .ok_or_else(invalid)?;
                    let (path, test) = condition(expr).ok_or_else(invalid)?;
                    Op::ElseIf { path, test }
                }
            }
        } else if let Some(rest) = header.strip_prefix("@section") {
            let name = rest.trim();
            if !self.entry
                || self.source.layout.is_none()
                || !self.blocks.is_empty()
                || !identifier(name)
            {
                return Err(loc.error(
                    "NB6002",
                    "@section requires a name and a top-level page with a layout",
                ));
            }
            self.blocks.push(true);
            self.replace(start, end, &format!(r#"<nb-slot name="{name}">"#));
            return Ok(());
        } else {
            if self.blocks.iter().filter(|s| !**s).count() >= MAX_DEPTH {
                return Err(loc.error("NB2004", "SSR blocks exceed 32 levels"));
            }
            self.blocks.push(false);
            if let Some(expr) = header.strip_prefix("@if").and_then(parens) {
                let (path, test) = condition(expr).ok_or_else(invalid)?;
                Op::If { path, test }
            } else {
                let args = header
                    .strip_prefix("@foreach")
                    .and_then(parens)
                    .ok_or_else(invalid)?;
                let parts: Vec<_> = args.split_whitespace().collect();
                let ["var", name, "in", key] = parts.as_slice() else {
                    return Err(invalid());
                };
                if !identifier(name) || reserved(name) {
                    return Err(invalid());
                }
                Op::Each {
                    name: name.to_string(),
                    path: path(key).ok_or_else(invalid)?,
                }
            }
        };
        self.emit(start, end, loc, op);
        Ok(())
    }

    fn output(&mut self, i: usize, attribute: Option<String>) -> CompileResult<usize> {
        let src = &self.origin.input;
        let rest = &src[i + 1..];
        let loc = at(self.origin, i);
        let invalid = || {
            loc.error(
                "NB6002",
                "Invalid SSR expression. Use @Model.name or @(Model.name ?? \"fallback\")",
            )
        };
        let name = word(rest);
        if matches!(name, "RenderBody" | "RenderSection") {
            if attribute.is_some() {
                return Err(invalid());
            }
            if self.entry || !self.blocks.is_empty() {
                return Err(loc.error(
                    "NB6002",
                    "Layout outlets must be outside page and control blocks",
                ));
            }
            let (arg, n) = expression(rest[name.len()..].strip_prefix('(').ok_or_else(invalid)?)
                .ok_or_else(invalid)?;
            let end = i + 2 + name.len() + n;
            let tag = if name == "RenderBody" {
                self.bodies += 1;
                if !arg.trim().is_empty() || self.bodies > 1 {
                    return Err(loc.error("NB6002", "Expected one @RenderBody()"));
                }
                "<nb-slot></nb-slot>".to_string()
            } else {
                let section = serde_json::from_str::<String>(arg)
                    .ok()
                    .filter(|s| identifier(s))
                    .ok_or_else(invalid)?;
                format!(r#"<nb-slot name="{section}"></nb-slot>"#)
            };
            self.replace(i, end, &tag);
            return Ok(end);
        }
        let (key, fallback, end) = if let Some(expr) = rest.strip_prefix('(') {
            let (expr, n) = expression(expr).ok_or_else(invalid)?;
            let (key, value) = match expr.split_once("??") {
                Some((key, v)) => (key.trim(), Some(scalar(v, false).ok_or_else(invalid)?)),
                None => (expr.trim(), None),
            };
            (key, value, i + 2 + n)
        } else {
            let mut len = name.len();
            while let Some(next) = rest[len..].strip_prefix('.') {
                let part = word(next);
                if !identifier(part) {
                    break;
                }
                len += 1 + part.len()
            }
            if rest[len..].starts_with(['(', '[']) {
                return Err(invalid());
            }
            (&rest[..len], None, i + 1 + len)
        };
        let path = path(key).ok_or_else(invalid)?;
        if path[0] == "Page" {
            if attribute.is_some() {
                return Err(invalid());
            }
            if path.len() != 2
                || fallback.is_some()
                || !self.source.params.iter().any(|(k, _)| k == &path[1])
            {
                return Err(loc.error(
                    "NB6002",
                    "Supply the requested @Page parameter in Front Matter",
                ));
            }
            self.replace(i, end, &format!("{{{{nb:{}}}}}", path[1]));
        } else {
            self.emit(
                i,
                end,
                loc,
                Op::Text {
                    path,
                    fallback,
                    attribute,
                },
            );
        }
        Ok(end)
    }

    fn scan(&mut self, mut i: usize) -> CompileResult<()> {
        let src = &self.origin.input;
        let bytes = src.as_bytes();
        let mut opaque: Vec<String> = Vec::new();
        while i < src.len() {
            if opaque.is_empty()
                && (i == 0 || bytes[i - 1] == b'\n' || i == self.copied && self.out.is_empty())
            {
                let end = src[i..].find('\n').map_or(src.len(), |n| i + n + 1);
                let line = src[i..end].trim();
                if line.starts_with('}')
                    || line
                        .strip_prefix('@')
                        .is_some_and(|s| matches!(word(s), "if" | "foreach" | "section"))
                {
                    self.block(i, end, line)?;
                    i = end;
                    continue;
                }
            }
            if let Some(tag) = opaque.last()
                && (crate::html::raw_text(tag) || tag == "textarea")
                && !(bytes[i] == b'<'
                    && src[i..]
                        .get(2..2 + tag.len())
                        .is_some_and(|s| s.eq_ignore_ascii_case(tag))
                    && bytes.get(i + 1) == Some(&b'/')
                    && bytes
                        .get(i + 2 + tag.len())
                        .is_some_and(|b| b.is_ascii_whitespace() || matches!(b, b'>' | b'/')))
            {
                i += 1;
                continue;
            }
            if bytes[i] == b'<' {
                if src[i..].starts_with("<!--") {
                    i = src[i + 4..]
                        .find("-->")
                        .map_or(src.len(), |len| i + 4 + len + 3);
                    continue;
                }
                let closing = bytes.get(i + 1) == Some(&b'/');
                let from = i + 1 + usize::from(closing);
                if bytes
                    .get(from)
                    .is_some_and(|b| b.is_ascii_alphabetic() || matches!(b, b'!' | b'?' | b'@'))
                {
                    let mut j = from;
                    let mut quote = None;
                    while j < src.len() {
                        let b = bytes[j];
                        if quote == Some(b) {
                            quote = None
                        } else if quote.is_none() {
                            if b == b'>' {
                                break;
                            }
                            if matches!(b, b'"' | b'\'') {
                                quote = Some(b)
                            }
                        }
                        if opaque.is_empty() && b == b'@' && binding(src, j) {
                            let invalid = || {
                                at(self.origin,j).error("NB6002",
                                "Use a whole quoted title, aria-label or img alt binding on a native element")
                            };
                            let delimiter = quote
                                .filter(|q| !closing && j > from && bytes[j - 1] == *q)
                                .ok_or_else(invalid)?;
                            let head = &src[from..j - 1];
                            let tag = head.split_ascii_whitespace().next().ok_or_else(invalid)?;
                            let key = head
                                .trim_end()
                                .strip_suffix('=')
                                .and_then(|s| s.split_ascii_whitespace().next_back())
                                .ok_or_else(invalid)?;
                            if !super::label_attribute(
                                &tag.to_ascii_lowercase(),
                                &key.to_ascii_lowercase(),
                            ) {
                                return Err(invalid());
                            }
                            let end = self.output(j, Some(key.to_ascii_lowercase()))?;
                            if bytes.get(end) != Some(&delimiter)
                                || bytes[j..end].contains(&delimiter)
                            {
                                return Err(invalid());
                            }
                            j = end;
                            continue;
                        }
                        j += 1;
                    }
                    let tag = src[from..j]
                        .split(|c: char| c.is_whitespace() || c == '/')
                        .next()
                        .unwrap()
                        .to_ascii_lowercase();
                    if closing {
                        if opaque.last() == Some(&tag) {
                            opaque.pop();
                        }
                    } else if literal(&tag)
                        && !(matches!(tag.as_str(), "svg" | "math") && src[i..j].ends_with('/'))
                    {
                        opaque.push(tag);
                    }
                    i = (j + 1).min(src.len());
                    continue;
                }
            }
            if opaque.is_empty() && bytes[i] == b'@' {
                if bytes.get(i + 1) == Some(&b'@') {
                    self.replace(i, i + 2, "@");
                    i += 2;
                    continue;
                }
                if bytes.get(i + 1) == Some(&b'*') {
                    let end = src[i + 2..].find("*@").ok_or_else(|| {
                        at(self.origin, i).error("NB6002", "Unclosed template comment")
                    })? + i
                        + 4;
                    self.replace(i, end, "");
                    i = end;
                    continue;
                }
                if binding(src, i) {
                    i = self.output(i, None)?;
                    continue;
                }
            }
            i += 1;
        }
        if !self.blocks.is_empty() {
            return Err(at(self.origin, src.len()).error("NB6002", "Unclosed SSR block"));
        }
        if !self.entry && self.bodies != 1 {
            return Err(at(self.origin, 0).error("NB6002", "Layout requires one @RenderBody()"));
        }
        self.out.push_str(&src[self.copied..]);
        Ok(())
    }
}
