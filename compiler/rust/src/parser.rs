//! SWC adapter. Keep original tokens alongside the recovered HTML tree.
use crate::CompileResult;
use crate::html::{Location, Node, Origin, void};
use std::{
    collections::{HashMap, HashSet},
    rc::Rc,
};
use swc_atoms::Atom;
use swc_common::{BytePos, DUMMY_SP, Span, input::StringInput};
use swc_html_ast::{Child, DocumentMode, Element, Namespace, Token, TokenAndSpan};
use swc_html_parser::{
    error::{Error, ErrorKind},
    lexer::{Lexer, State},
    parser::{Parser, ParserConfig, input::ParserInput},
};

fn start(span: Span) -> usize {
    span.lo.0.saturating_sub(1) as usize
}
fn end(span: Span) -> usize {
    span.hi.0.saturating_sub(1) as usize
}

const MISPLACED: &str = "Use a native table cell or option in this context";

fn restricted_parent(tag: &str) -> bool {
    matches!(
        tag,
        "table" | "thead" | "tbody" | "tfoot" | "tr" | "colgroup" | "select" | "option"
    )
}

#[derive(Default)]
struct Tags {
    document: bool,
    restricted_start: bool,
    lexer_error: Option<Error>,
    wrappers: HashSet<Atom>,
    starts: Vec<(usize, Atom)>,
    ends: HashMap<usize, Atom>,
    invalid: Option<(usize, String)>,
    // Bound SWC's recursive tree conversion even before checking the actual tree depth.
    stack: Vec<Atom>,
    too_deep: Option<usize>,
}

struct Recorder<'a, I> {
    inner: I,
    tags: &'a mut Tags,
}

impl<I: ParserInput> Iterator for Recorder<'_, I> {
    type Item = TokenAndSpan;
    fn next(&mut self) -> Option<Self::Item> {
        let tags = &mut *self.tags;
        if tags.too_deep.is_some() {
            return None;
        }
        let item = self.inner.next()?;
        let offset = start(item.span);
        match &item.token {
            Token::Doctype { .. } => tags.document = true,
            Token::StartTag {
                tag_name: name,
                is_self_closing,
                ..
            } => {
                let tag = name.as_ref();
                if matches!(tag, "html" | "head" | "body") {
                    tags.document = true;
                    if !tags.wrappers.insert(name.clone()) {
                        tags.invalid.get_or_insert_with(|| {
                            let message = if tag == "head" {
                                "Invalid HTML: misplaced-start-tag-for-head-element".into()
                            } else {
                                format!("Duplicate {name}")
                            };
                            (offset, message)
                        });
                    }
                }
                if tag.starts_with("nb-") || tag == "form" {
                    tags.starts.push((offset, name.clone()));
                    // A direct placement error precedes self-closing syntax, even if
                    // recovery subsequently moves or discards the child.
                    if tags.restricted_start && tag.starts_with("nb-") {
                        tags.invalid
                            .get_or_insert_with(|| (offset, MISPLACED.into()));
                    } else if *is_self_closing && tag.starts_with("nb-") {
                        tags.invalid.get_or_insert_with(|| {
                            (offset, format!("Use an explicit closing tag </{name}>"))
                        });
                    }
                }
                tags.restricted_start = restricted_parent(tag);
                if !*is_self_closing
                    && !void(tag)
                    && !matches!(
                        tag,
                        "p" | "li"
                            | "dd"
                            | "dt"
                            | "option"
                            | "optgroup"
                            | "td"
                            | "th"
                            | "tr"
                            | "thead"
                            | "tfoot"
                            | "tbody"
                            | "colgroup"
                            | "rt"
                            | "rp"
                    )
                {
                    if tags.stack.len() >= 200 {
                        tags.too_deep = Some(offset);
                        return None;
                    }
                    tags.stack.push(name.clone());
                }
            }
            Token::EndTag { tag_name: name, .. } => {
                tags.restricted_start = false;
                if name.starts_with("nb-") {
                    tags.ends.insert(end(item.span), name.clone());
                }
                if let Some(i) = tags.stack.iter().rposition(|s| s == name) {
                    tags.stack.truncate(i);
                }
            }
            _ => {}
        }
        Some(item)
    }
}
impl<I: ParserInput> ParserInput for Recorder<'_, I> {
    fn start_pos(&mut self) -> BytePos {
        self.inner.start_pos()
    }
    fn last_pos(&mut self) -> BytePos {
        self.inner.last_pos()
    }
    fn take_errors(&mut self) -> Vec<Error> {
        let errors = self.inner.take_errors();
        if self.tags.lexer_error.is_none() {
            self.tags.lexer_error = errors.first().cloned();
        }
        errors
    }
    fn set_last_start_tag_name(&mut self, t: &Atom) {
        self.inner.set_last_start_tag_name(t)
    }
    fn set_input_state(&mut self, s: State) {
        self.inner.set_input_state(s)
    }
    fn set_adjusted_current_node_to_html_namespace(&mut self, v: bool) {
        self.inner.set_adjusted_current_node_to_html_namespace(v)
    }
}

// The release verifier uses SWC's exact attribute spans. Ordinary parses
// neither retain offsets nor allocate a side table for every element.
type AttributeVisitor<'a> = &'a mut dyn FnMut(usize, usize, &str, std::ops::Range<usize>);
struct Tree<'a> {
    attribute: Option<AttributeVisitor<'a>>,
    origin: Rc<Origin>,
    tags: Tags,
    seen: HashSet<usize>,
}

impl Tree<'_> {
    fn at(&self, offset: usize) -> Location {
        Location {
            origin: self.origin.clone(),
            offset,
        }
    }

    fn convert(
        &mut self,
        nodes: Vec<Child>,
        parent: &str,
        depth: usize,
        inert: bool,
        literal: bool,
    ) -> CompileResult<Vec<Node>> {
        let mut children = Vec::with_capacity(nodes.len());
        for child in nodes {
            let (span, tag) = match &child {
                Child::Text(t) => (t.span, "#text"),
                Child::DocumentType(d) => (d.span, "#doctype"),
                Child::Comment(c) => (c.span, "#comment"),
                Child::Element(e) => (e.span, e.tag_name.as_ref()),
            };
            let at = self.at(start(span));
            if depth > 200 {
                return Err(at.error("NB2004", "HTML nesting exceeds 200 levels"));
            }
            let mut n = Node::new(at, tag);
            match child {
                Child::Text(t) => {
                    n.text = t.data.to_string();
                    #[cfg(feature = "project")]
                    {
                        n.text_end = end(span) as u32;
                    }
                }
                Child::DocumentType(d) => n.text = d.name.unwrap_or_default().to_string(),
                Child::Comment(c) => n.text = c.data.to_string(),
                Child::Element(e) => {
                    let component = n.tag.starts_with("nb-");
                    if component || n.tag == "form" {
                        self.seen.insert(start(span));
                    }
                    if component && restricted_parent(parent) {
                        return Err(n.at.error("NB1004", MISPLACED));
                    }
                    n.foreign = e.namespace != Namespace::HTML;
                    n.attrs = e
                        .attributes
                        .into_iter()
                        .enumerate()
                        .map(|(index, a)| {
                            if let Some(visit) = &mut self.attribute
                                && let Some(value) = &a.value
                            {
                                visit(start(span), index, value, start(a.span)..end(a.span));
                            }
                            let name = match a.prefix {
                                Some(prefix) => format!("{prefix}:{}", a.name),
                                None => a.name.to_string(),
                            };
                            (name, a.value.unwrap_or_default().to_string())
                        })
                        .collect();
                    let is_template = e.content.is_some();
                    let items = e.content.map_or(e.children, |t| t.children);
                    n.children = self.convert(
                        items,
                        &n.tag,
                        depth + 1 + usize::from(is_template),
                        inert || is_template,
                        literal || matches!(n.tag.as_str(), "code" | "pre"),
                    )?;
                    // Recovered ancestors can share a child's end offset. Consume each token once.
                    if component {
                        if inert
                            || n.foreign
                            || self.tags.ends.remove(&end(span)).as_ref() != Some(&e.tag_name)
                        {
                            return Err(n.at.error("NB1004","Close components explicitly in HTML. Escape examples in templates or SVG."));
                        }
                        if literal {
                            let text = self
                                .origin
                                .input
                                .get(start(span)..end(span))
                                .ok_or_else(|| n.at.error("NB1004", "Invalid source range"))?;
                            n = n.text(text);
                        }
                    }
                }
            }
            children.push(n);
        }
        Ok(children)
    }
}

fn parse_mode(
    origin: Rc<Origin>,
    document: bool,
    attribute: Option<AttributeVisitor<'_>>,
) -> CompileResult<Node> {
    let mut tree = Tree {
        attribute,
        origin: origin.clone(),
        tags: Tags::default(),
        seen: HashSet::new(),
    };
    let len = u32::try_from(origin.input.len())
        .ok()
        .and_then(|n| n.checked_add(1))
        .ok_or_else(|| tree.at(0).error("NB2004", "Source exceeds byte limit"))?;
    let input = StringInput::new(&origin.input, BytePos(1), BytePos(len));
    let mut parser = Parser::new(
        Recorder {
            inner: Lexer::new(input),
            tags: &mut tree.tags,
        },
        ParserConfig {
            scripting_enabled: true,
            ..Default::default()
        },
    );
    let result = if document {
        parser.parse_document().map(|doc| doc.children)
    } else {
        let ctx = Element {
            tag_name: "template".into(),
            namespace: Namespace::HTML,
            span: DUMMY_SP,
            attributes: vec![],
            children: vec![],
            content: None,
            is_self_closing: false,
        };
        parser
            .parse_document_fragment(ctx, DocumentMode::NoQuirks, None)
            .map(|doc| doc.children)
    };
    let errors = parser.take_errors();
    drop(parser);
    if let Some(pos) = tree.tags.too_deep {
        return Err(tree
            .at(pos)
            .error("NB2004", "HTML nesting exceeds 200 levels"));
    }
    if !document && tree.tags.document {
        return parse_mode(origin, true, tree.attribute);
    }
    if let Some((pos, msg)) = tree.tags.invalid.take() {
        return Err(tree.at(pos).error("NB1004", msg));
    }
    let nodes = result.map_err(|e| tree.at(0).error("NB1004", e.message()))?;
    // Report tokenizer errors while accepting native tree repairs.
    // SWC exposes additional tree diagnostics, including optional closing tags.
    if let Some(error) = tree.tags.lexer_error.take() {
        let reason = error.message().to_ascii_lowercase().replace(' ', "-");
        let (span, kind) = *error.into_inner();
        let offset = if kind == ErrorKind::DuplicateAttribute {
            end(span)
        } else {
            start(span)
        };
        return Err(tree
            .at(offset)
            .error("NB1004", format!("Invalid HTML: {reason}")));
    }
    for error in errors {
        let (span, kind) = *error.into_inner();
        let reason = match kind {
            ErrorKind::StartTagInTable(name) | ErrorKind::StartTagInTableBody(name)
                if name.starts_with("nb-") =>
            {
                return Err(tree.at(start(span)).error("NB1004", MISPLACED));
            }
            ErrorKind::NonVoidHtmlElementStartTagWithTrailingSolidus => {
                "non-void-html-element-start-tag-with-trailing-solidus"
            }
            ErrorKind::StrayDoctype => "misplaced-doctype",
            ErrorKind::NonConformingDoctype => "non-conforming-doctype",
            ErrorKind::EofInText => "eof-in-element-that-can-contain-only-text",
            _ => continue,
        };
        return Err(tree
            .at(start(span))
            .error("NB1004", format!("Invalid HTML: {reason}")));
    }
    let mut root = Node::new(tree.at(0), if document { "#document" } else { "#fragment" });
    root.children = tree.convert(nodes, "", 1, false, false)?;
    for (pos, tag) in &tree.tags.starts {
        if !tree.seen.contains(pos) {
            return Err(tree
                .at(*pos)
                .error("NB1004", format!("Misplaced or nested <{tag}>")));
        }
    }
    Ok(root)
}

pub fn parse(origin: Rc<Origin>) -> CompileResult<Node> {
    parse_with_attributes(origin, None)
}

pub(crate) fn parse_with_attributes(
    origin: Rc<Origin>,
    attribute: Option<AttributeVisitor<'_>>,
) -> CompileResult<Node> {
    let first = origin
        .input
        .trim_start()
        .split(['>', ' ', '\t', '\n', '\r', '\x0c'])
        .next()
        .unwrap_or_default();
    let document = matches!(
        first.to_ascii_lowercase().as_str(),
        "<!doctype" | "<html" | "<head" | "<body"
    );
    parse_mode(origin, document, attribute)
}
