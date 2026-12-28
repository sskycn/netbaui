use crate::{CompileResult, Diagnostic, HtmlMode, HtmlOptions};
use std::rc::Rc;

pub struct Origin {
    pub file: String,
    pub input: Rc<str>,
    pub chain: Vec<String>,
}

#[derive(Clone)]
pub struct Location {
    pub origin: Rc<Origin>,
    pub offset: usize,
}

impl Location {
    pub fn project() -> Self {
        Self {
            origin: Rc::new(Origin {
                file: "project".into(),
                input: "".into(),
                chain: vec![],
            }),
            offset: 0,
        }
    }

    pub fn error(&self, code: &'static str, detail: impl AsRef<str>) -> Box<Diagnostic> {
        Box::new(self.diagnostic(code, "error", detail.as_ref()))
    }

    pub fn warning(&self, code: &'static str, detail: &str) -> Diagnostic {
        self.diagnostic(code, "warning", detail)
    }

    fn diagnostic(&self, code: &'static str, severity: &'static str, detail: &str) -> Diagnostic {
        let Origin { file, input, chain } = self.origin.as_ref();
        let prefix = input.get(..self.offset).unwrap_or_default();
        let line = 1 + prefix.bytes().filter(|b| *b == b'\n').count();
        let column = 1 + prefix
            .rsplit('\n')
            .next()
            .unwrap_or_default()
            .encode_utf16()
            .count();
        let excerpt: Vec<u16> = input
            .lines()
            .nth(line - 1)
            .unwrap_or_default()
            .trim()
            .encode_utf16()
            .take(200)
            .collect();
        let mut message = format!("{file}:{line}:{column} {severity} {code} {detail}");
        if !excerpt.is_empty() {
            message.push_str("\n  ");
            message.push_str(&String::from_utf16_lossy(&excerpt));
        }
        if chain.len() > 1 {
            message.push_str("\n  via ");
            message.push_str(&chain.join(" → "));
        }
        Diagnostic {
            code,
            severity,
            file: file.clone(),
            line,
            column,
            message,
        }
    }
}

// Preserve insertion order for both author attributes and generated associations.
pub type Attributes = Vec<(String, String)>;

#[derive(Clone)]
pub struct Node {
    pub at: Location,
    pub tag: String,
    pub attrs: Attributes,
    pub children: Vec<Node>,
    pub text: String,
    pub foreign: bool,
    pub open: Option<String>,
    pub enhance: bool,
}

impl Node {
    pub fn new(at: Location, tag: &str) -> Self {
        Self {
            at,
            tag: tag.into(),
            attrs: vec![],
            children: vec![],
            text: String::new(),
            foreign: false,
            open: None,
            enhance: false,
        }
    }

    pub fn element(&self, tag: &str, attrs: &[(&str, &str)], children: Vec<Node>) -> Self {
        let mut node = Self::new(self.at.clone(), tag);
        for &(key, value) in attrs {
            node.set(key, value);
        }
        node.children = children;
        node
    }

    pub fn text(&self, value: impl Into<String>) -> Self {
        let mut node = Self::new(self.at.clone(), "#text");
        node.text = value.into();
        node
    }

    pub fn attr(&self, key: &str) -> Option<&str> {
        self.attrs
            .iter()
            .find(|(k, _)| k == key)
            .map(|(_, v)| v.as_str())
    }

    pub fn has(&self, key: &str) -> bool {
        self.attr(key).is_some()
    }

    pub fn value(&self, key: &str) -> Option<&str> {
        self.attr(key).filter(|s| !s.is_empty())
    }

    pub fn set(&mut self, key: &str, value: impl Into<String>) {
        if let Some((_, old)) = self.attrs.iter_mut().find(|(k, _)| k == key) {
            *old = value.into();
        } else {
            self.attrs.push((key.into(), value.into()));
        }
    }

    pub fn required(&self, key: &str) -> CompileResult<&str> {
        self.attr(key)
            .filter(|v| !v.trim().is_empty())
            .ok_or_else(|| {
                self.at
                    .error("NB1003", format!("Provide {key} on <{}>", self.tag))
            })
    }

    pub fn only(&self, allowed: &str) -> CompileResult<()> {
        for (key, _) in &self.attrs {
            if !contains(allowed, key) {
                return Err(self
                    .at
                    .error("NB1002", format!("Unsupported {key} on <{}>", self.tag)));
            }
        }
        Ok(())
    }

    pub fn meaningful(&self) -> bool {
        self.tag != "#text" || !self.text.trim().is_empty()
    }
    pub fn visible_content(&self) -> bool {
        self.meaningful() && self.tag != "#comment"
    }
    pub fn inert(&self) -> bool {
        !self.foreign && self.tag == "template"
    }

    pub fn visit(
        &mut self,
        f: &mut impl FnMut(&mut Node) -> CompileResult<()>,
    ) -> CompileResult<()> {
        f(self)?;
        if !self.inert() {
            for child in &mut self.children {
                child.visit(f)?;
            }
        }
        Ok(())
    }
}

pub fn contains(list: &str, word: &str) -> bool {
    list.split_ascii_whitespace().any(|s| s == word)
}

pub fn raw_text(tag: &str) -> bool {
    matches!(
        tag,
        "style" | "script" | "xmp" | "iframe" | "noembed" | "noframes" | "plaintext" | "noscript"
    )
}

pub fn void(tag: &str) -> bool {
    contains(
        "area base basefont bgsound br col embed frame hr img input keygen link meta param source track wbr",
        tag,
    )
}

fn escape(output: &mut String, value: &str, attr: bool) {
    for c in value.chars() {
        match c {
            '&' => output.push_str("&amp;"),
            '\u{a0}' => output.push_str("&nbsp;"),
            '"' if attr => output.push_str("&quot;"),
            '<' if !attr => output.push_str("&lt;"),
            '>' if !attr => output.push_str("&gt;"),
            _ => output.push(c),
        }
    }
}

struct Writer {
    out: String,
    saved: usize,
    max: usize,
}

impl Writer {
    fn node(&mut self, n: &Node, raw: bool, compact: bool, inert: bool) -> CompileResult<()> {
        let tag = n.tag.as_str();
        match tag {
            "#text" if raw => self.out.push_str(&n.text),
            "#text" => escape(&mut self.out, &n.text, false),
            "#comment" => {
                self.out.push_str("<!--");
                self.out.push_str(&n.text);
                self.out.push_str("-->");
            }
            "#doctype" => {
                self.out.push_str("<!DOCTYPE ");
                self.out.push_str(&n.text);
                self.out.push('>');
            }
            "#document" | "#fragment" => {
                for child in &n.children {
                    self.node(child, false, compact, false)?;
                }
            }
            _ => {
                self.out.push('<');
                self.out.push_str(tag);
                for (key, value) in &n.attrs {
                    self.out.push(' ');
                    self.out.push_str(key);
                    if compact
                        && !inert
                        && !n.foreign
                        && key
                            .bytes()
                            .all(|b| b.is_ascii_alphanumeric() || b"_:-".contains(&b))
                        && value
                            .bytes()
                            .all(|b| b.is_ascii_alphanumeric() || b"_.:#/-".contains(&b))
                    {
                        if value.is_empty() {
                            self.saved += 3;
                        } else {
                            self.saved += 2;
                            self.out.push('=');
                            self.out.push_str(value);
                        }
                    } else {
                        self.out.push_str("=\"");
                        escape(&mut self.out, value, true);
                        self.out.push('"');
                    }
                }
                self.out.push('>');
                if n.foreign || !void(tag) {
                    if !inert
                        && matches!(tag, "pre" | "textarea" | "listing")
                        && n.children
                            .first()
                            .is_some_and(|c| c.tag == "#text" && c.text.starts_with('\n'))
                    {
                        self.out.push('\n');
                    }
                    let raw = !n.foreign && raw_text(tag);
                    for child in &n.children {
                        self.node(child, raw, compact, inert || n.inert())?;
                    }
                    self.out.push_str("</");
                    self.out.push_str(tag);
                    self.out.push('>');
                }
            }
        }
        // The byte limit applies before compacting attributes.
        if self.out.len() + self.saved > self.max {
            return Err(n.at.error("NB2004", "Generated HTML exceeds byte limit"));
        }
        Ok(())
    }
}

pub fn serialize(root: &Node, options: &HtmlOptions) -> CompileResult<String> {
    let mut writer = Writer {
        out: String::new(),
        saved: 0,
        max: options.max_bytes,
    };
    writer
        .node(root, false, options.html_mode == HtmlMode::Compact, false)
        .map_err(|_| root.at.error("NB2004", "Generated HTML exceeds byte limit"))?;
    Ok(writer.out)
}
