//! Verify positions against the final native DOM and resolve branch targets
//! once. Requests never parse markup or interpret source expressions.
use super::{MAX_DEPTH, MAX_HTML, Op, PREFIX, Test, identifier, literal, marker, reserved};
use crate::{
    CompileResult,
    html::{Location, Node},
};
use serde_json::Value;
use std::collections::HashMap;

struct Slot {
    start: usize,
    end: usize,
    op: Op,
    // Index of the next arm and of the matching closing brace.
    next: usize,
    stop: usize,
}

/// An immutable template validated against the HTML parser on release load.
pub struct RenderPlan {
    html: String,
    slots: Vec<Slot>,
}

struct Block {
    parent: usize,
    first: usize,
    arm: usize,
}

struct Check<'a> {
    attributes: HashMap<(usize, usize), std::ops::Range<usize>>,
    html: &'a str,
    ops: &'a [Op],
    locations: &'a [Location],
    slots: Vec<Slot>,
    seen: Vec<bool>,
    stack: Vec<Block>,
    ids: HashMap<&'a str, Option<usize>>,
    references: Vec<(&'a Node, &'a str, Option<usize>)>,
}

fn scalar(v: &Value) -> bool {
    v.is_boolean() || v.is_string() || v.is_number()
}

pub(super) fn prepare(
    root: &Node,
    html: &str,
    ops: &[Op],
    locations: &[Location],
    attributes: HashMap<(usize, usize), std::ops::Range<usize>>,
) -> CompileResult<RenderPlan> {
    let mut check = Check {
        attributes,
        html,
        ops,
        locations,
        slots: Vec::with_capacity(ops.len()),
        seen: vec![false; ops.len()],
        stack: vec![],
        ids: HashMap::new(),
        references: vec![],
    };
    check.walk(root, "", false)?;
    if let Some(i) = check.seen.iter().position(|v| !*v) {
        return Err(locations
            .get(i)
            .unwrap_or(&root.at)
            .error("NB6003", "Lost or misplaced SSR binding"));
    }
    if html.matches(PREFIX).count() != ops.len() {
        return Err(root.at.error("NB6003", "Unexpected SSR marker in HTML"));
    }
    for (node, id, region) in check.references {
        if check.ids.get(id).is_some_and(|scope| *scope != region) {
            return Err(node.at.error(
                "NB6003",
                format!("ID reference {id} crosses an SSR boundary"),
            ));
        }
    }
    Ok(RenderPlan {
        html: html.to_string(),
        slots: check.slots,
    })
}

impl<'a> Check<'a> {
    fn active(&self, name: &str) -> bool {
        self.stack
            .iter()
            .any(|b| matches!(&self.slots[b.arm].op, Op::Each { name: n, .. } if n == name))
    }

    fn mark(
        &mut self,
        n: &Node,
        parent: &Node,
        start: usize,
        control: bool,
        allowed: bool,
    ) -> CompileResult<()> {
        let invalid = || n.at.error("NB6003", "Invalid or misplaced SSR marker");
        let prefix = start + if control { 4 } else { 0 } + PREFIX.len();
        let index = self
            .html
            .get(prefix..)
            .and_then(|s| s.split_once("__"))
            .and_then(|(i, _)| i.parse::<usize>().ok())
            .ok_or_else(invalid)?;
        let op = self.ops.get(index).ok_or_else(invalid)?;
        let loc = self.locations.get(index).unwrap_or(&n.at);
        if !allowed {
            return Err(loc.error(
                "NB6003",
                if control {
                    "SSR blocks require a body element or explicit table section".into()
                } else {
                    format!("Unsupported SSR text in <{}>. Use a span", parent.tag)
                },
            ));
        }
        let token = marker(index, op);
        let end = start + token.len();
        if !self.html[start..].starts_with(&token)
            || control == matches!(op, Op::Text { .. })
            || (n.tag == "#text" && end > n.text_end as usize)
            || std::mem::replace(&mut self.seen[index], true)
            || self.slots.last().is_some_and(|prev| prev.end > start)
        {
            return Err(invalid());
        }
        let bad = || loc.error("NB6003", "Invalid SSR branch, scope or block boundary");
        let path = match op {
            Op::If { path, test } | Op::ElseIf { path, test } => {
                if let Test::Equal(v) | Test::NotEqual(v) = test
                    && !v.is_null()
                    && !scalar(v)
                {
                    return Err(bad());
                }
                Some(path)
            }
            Op::Each { path, name } => {
                if !identifier(name) || reserved(name) || self.active(name) {
                    return Err(loc.error(
                        "NB6003",
                        format!("Invalid or shadowed loop variable {name}"),
                    ));
                }
                Some(path)
            }
            Op::Text {
                path,
                fallback,
                attribute,
            } => {
                if attribute.is_some() == (n.tag == "#text") {
                    return Err(invalid());
                }
                if fallback.as_ref().is_some_and(|v| !scalar(v)) {
                    return Err(bad());
                }
                Some(path)
            }
            _ => None,
        };
        if let Some(path) = path
            && (path.is_empty()
                || !path.iter().all(|k| identifier(k))
                || path[0] != "Model" && !self.active(&path[0]))
        {
            return Err(loc.error(
                "NB6003",
                format!("Unknown or out-of-scope SSR path {}", path.join(".")),
            ));
        }
        let i = self.slots.len();
        let owner = parent.at.offset;
        match op {
            Op::Text { .. } => (),
            Op::If { .. } | Op::Each { .. } => {
                if self.stack.len() >= MAX_DEPTH {
                    return Err(bad());
                }
                self.stack.push(Block {
                    parent: owner,
                    first: i,
                    arm: i,
                });
            }
            Op::ElseIf { .. } | Op::Else | Op::Empty => {
                let block = self
                    .stack
                    .last_mut()
                    .filter(|b| b.parent == owner)
                    .ok_or_else(bad)?;
                if !matches!(
                    (&self.slots[block.arm].op, op),
                    (
                        Op::If { .. } | Op::ElseIf { .. },
                        Op::ElseIf { .. } | Op::Else
                    ) | (Op::Each { .. }, Op::Empty)
                ) {
                    return Err(bad());
                }
                self.slots[block.arm].next = i;
                block.arm = i;
            }
            Op::End => {
                let block = self
                    .stack
                    .pop()
                    .filter(|b| b.parent == owner)
                    .ok_or_else(bad)?;
                self.slots[block.arm].next = i;
                self.slots[block.first].stop = i;
            }
        }
        self.slots.push(Slot {
            start,
            end,
            op: op.clone(),
            next: 0,
            stop: 0,
        });
        Ok(())
    }

    fn walk(&mut self, n: &'a Node, parent: &str, opaque: bool) -> CompileResult<()> {
        let tag = n.tag.as_str();
        let opaque = opaque || literal(tag) || n.foreign;
        let region = self.stack.last().map(|b| b.arm);
        if n.has("data-nb-ssr") {
            return Err(n
                .at
                .error("NB6003", "Use @Model in .nbhtml instead of data-nb-ssr"));
        }
        if region.is_some()
            && (tag == "script"
                || n.attrs.iter().any(|(key, _)| {
                    key.starts_with("on")
                        || matches!(
                            key.as_str(),
                            "data-nb-toggle"
                                | "data-nb-tabs"
                                | "data-nb-accordion"
                                | "data-nb-tooltip"
                                | "data-nb-close"
                        )
                }))
        {
            return Err(n.at.error(
                "NB6003",
                "Scripts and interactive initializers cannot be inside SSR blocks",
            ));
        }
        if let Some(id) = n.attr("id") {
            if self
                .stack
                .iter()
                .any(|b| matches!(self.slots[b.arm].op, Op::Each { .. }))
            {
                return Err(n.at.error("NB6003", "IDs cannot repeat in @foreach"));
            }
            if self.ids.insert(id, region).is_some() {
                return Err(n.at.error("NB6003", "Duplicate id in SSR template"));
            }
        }
        for (index, (key, value)) in n.attrs.iter().enumerate() {
            if let Some(span) = self.attributes.remove(&(n.at.offset, index)) {
                let bad = || n.at.error("NB6003", "Invalid SSR attribute binding");
                let raw = self.html.get(span.clone()).ok_or_else(bad)?;
                let field = raw
                    .strip_prefix(key)
                    .and_then(|s| s.strip_prefix('='))
                    .ok_or_else(bad)?;
                // Compact packing may omit quotes. Replace the complete field,
                // including any original quotes, with a quoted, escaped value.
                let quoted = field.starts_with('"');
                if opaque
                    || !super::label_attribute(tag, key)
                    || !value.starts_with(PREFIX)
                    || if quoted {
                        field.strip_prefix('"').and_then(|s| s.strip_suffix('"')) != Some(value)
                    } else {
                        field != value
                    }
                {
                    return Err(bad());
                }
                let start = span.start + key.len() + 1;
                self.mark(n, n, start + usize::from(quoted), false, true)?;
                let slot = self.slots.last_mut().ok_or_else(bad)?;
                if !matches!(&slot.op,Op::Text {attribute:Some(attr),..} if attr==key)
                    || slot.end != span.end - usize::from(quoted)
                {
                    return Err(bad());
                }
                slot.start = start;
                slot.end = span.end;
            }
            match key.as_str() {
                "for"
                | "list"
                | "form"
                | "headers"
                | "aria-labelledby"
                | "aria-describedby"
                | "aria-controls"
                | "aria-owns"
                | "aria-activedescendant"
                | "aria-details"
                | "aria-errormessage"
                | "aria-flowto"
                | "popovertarget" => {
                    self.references
                        .extend(value.split_ascii_whitespace().map(|id| (n, id, region)));
                }
                "href" | "data-nb-target" if value.starts_with('#') => {
                    self.references.push((n, &value[1..], region))
                }
                _ => (),
            }
        }
        let depth = self.stack.len();
        for child in &n.children {
            match child.tag.as_str() {
                "#comment" if child.text.starts_with(PREFIX) => {
                    let allowed = !opaque
                        && !matches!(
                            tag,
                            "#document" | "html" | "head" | "title" | "table" | "select" | "option"
                        );
                    self.mark(child, n, child.at.offset, true, allowed)?;
                }
                "#text" => {
                    let start = child.at.offset;
                    let raw = self
                        .html
                        .get(start..child.text_end as usize)
                        .unwrap_or_default();
                    for (pos, _) in raw.match_indices(PREFIX) {
                        let allowed = !opaque
                            && (matches!(
                                tag,
                                "h1" | "h2"
                                    | "h3"
                                    | "h4"
                                    | "h5"
                                    | "h6"
                                    | "p"
                                    | "span"
                                    | "dd"
                                    | "th"
                                    | "td"
                                    | "li"
                            ) || tag == "title" && parent == "head");
                        self.mark(child, n, start + pos, false, allowed)?;
                    }
                    if self.stack.len() > depth && !child.text.trim().is_empty() {
                        return Err(child
                            .at
                            .error("NB6003", "SSR arms require complete sibling elements"));
                    }
                }
                _ => self.walk(child, tag, opaque)?,
            }
        }
        if self.stack.len() != depth {
            return Err(n.at.error("NB6003", "SSR block crosses HTML elements"));
        }
        Ok(())
    }
}

const MAX_ITERATIONS: usize = 10_000;
struct Render<'a, F> {
    entered: F,
    plan: &'a RenderPlan,
    model: Option<&'a Value>,
    locals: Vec<(&'a str, &'a Value)>,
    iterations: usize,
    out: Vec<u8>,
}

impl RenderPlan {
    pub(super) fn preview(&self) -> Option<Vec<u8>> {
        self.run(None, |_| {})
    }

    /// Render a single JSON object. Invalid data and exhausted limits fail
    /// before the server sends headers, with no partial document returned.
    pub fn render(&self, model: &Value) -> Option<Vec<u8>> {
        model.as_object()?;
        self.run(Some(model), |_| {})
    }

    // Reuse the renderer's actual branch and iteration choices. Only the
    // test command needs the mapping from executed slots to element groups.
    pub(super) fn trace(&self, model: &Value, groups: &mut Vec<usize>) -> Option<Vec<u8>> {
        let mut index = vec![0];
        for slot in &self.slots {
            let boundary = !matches!(slot.op, Op::Text { .. });
            index.push(index.last()? + usize::from(boundary));
        }
        self.run(Some(model), |slot| groups.push(index[slot]))
    }

    fn run(&self, model: Option<&Value>, entered: impl FnMut(usize)) -> Option<Vec<u8>> {
        let mut render = Render {
            entered,
            plan: self,
            model,
            locals: vec![],
            iterations: 0,
            out: Vec::with_capacity(self.html.len().min(MAX_HTML)),
        };
        render.segment(0, self.slots.len())?;
        Some(render.out)
    }
}

impl<'a, F: FnMut(usize)> Render<'a, F> {
    fn get(&self, path: &[String]) -> Option<&'a Value> {
        let mut v = if path[0] == "Model" {
            self.model?
        } else {
            self.locals
                .iter()
                .rev()
                .find(|(name, _)| *name == path[0])?
                .1
        };
        for key in &path[1..] {
            if v.is_null() {
                break;
            }
            v = v.as_object()?.get(key).unwrap_or(&Value::Null);
        }
        Some(v)
    }

    fn matches(&self, path: &[String], test: &Test) -> Option<bool> {
        let value = self.get(path)?;
        match test {
            Test::True => value.as_bool(),
            Test::False => value.as_bool().map(|v| !v),
            Test::Equal(to) | Test::NotEqual(to) => {
                let same = if to.is_null() {
                    value.is_null()
                } else if let Some(n) = to.as_number() {
                    let v = value.as_number()?;
                    if n.is_f64() || v.is_f64() {
                        n.as_f64()? == v.as_f64()?
                    } else {
                        n == v
                    }
                } else if to.is_string() && value.is_string()
                    || to.is_boolean() && value.is_boolean()
                {
                    value == to
                } else {
                    return None;
                };
                Some(same == matches!(test, Test::Equal(_)))
            }
        }
    }

    fn append(&mut self, bytes: &[u8]) -> Option<()> {
        if bytes.len() > MAX_HTML - self.out.len() {
            return None;
        }
        self.out.extend_from_slice(bytes);
        Some(())
    }

    fn text(&mut self, value: &Value, attribute: bool) -> Option<()> {
        match value {
            Value::Bool(_) | Value::Number(_) => self.append(value.to_string().as_bytes()),
            Value::String(s) => {
                let bytes = s.as_bytes();
                let mut start = 0;
                for (i, b) in bytes.iter().enumerate() {
                    let entity = match b {
                        b'"' if attribute => "&quot;",
                        b'\'' if attribute => "&#39;",
                        b'\r' if attribute => "&#13;",
                        b'&' => "&amp;",
                        b'<' => "&lt;",
                        b'>' => "&gt;",
                        _ => continue,
                    };
                    self.append(&bytes[start..i])?;
                    self.append(entity.as_bytes())?;
                    start = i + 1;
                }
                self.append(&bytes[start..])
            }
            _ => None,
        }
    }

    fn segment(&mut self, mut i: usize, until: usize) -> Option<()> {
        (self.entered)(i);
        let slots = &self.plan.slots;
        let bytes = self.plan.html.as_bytes();
        let mut cursor = if i == 0 { 0 } else { slots[i - 1].end };
        while i < until {
            let slot = &slots[i];
            self.append(&bytes[cursor..slot.start])?;
            match &slot.op {
                Op::Text {
                    path,
                    fallback,
                    attribute,
                } => {
                    let quoted = attribute.is_some();
                    if quoted {
                        self.append(b"\"")?;
                    }
                    if self.model.is_some() {
                        let value = self.get(path)?;
                        self.text(
                            if value.is_null() {
                                fallback.as_ref()?
                            } else {
                                value
                            },
                            quoted,
                        )?;
                    } else if let Some(v) = fallback {
                        self.text(v, quoted)?
                    }
                    if quoted {
                        self.append(b"\"")?;
                    }
                }
                Op::If { .. } => {
                    let mut arm = i;
                    while self.model.is_some() && arm < slot.stop {
                        let branch = &slots[arm];
                        let take = match &branch.op {
                            Op::If { path, test } | Op::ElseIf { path, test } => {
                                self.matches(path, test)?
                            }
                            Op::Else => true,
                            _ => return None,
                        };
                        if take {
                            self.segment(arm + 1, branch.next)?;
                            break;
                        }
                        arm = branch.next;
                    }
                    i = slot.stop;
                }
                Op::Each { name, path } => {
                    if self.model.is_some() {
                        let items = self.get(path)?.as_array()?;
                        self.iterations += items.len();
                        if self.iterations > MAX_ITERATIONS {
                            return None;
                        }
                        if items.is_empty() && slot.next != slot.stop {
                            self.segment(slot.next + 1, slot.stop)?;
                        }
                        for item in items {
                            self.locals.push((name, item));
                            self.segment(i + 1, slot.next)?;
                            self.locals.pop();
                        }
                    }
                    i = slot.stop;
                }
                _ => return None,
            }
            if matches!(slots[i].op, Op::End) {
                (self.entered)(i + 1);
            }
            cursor = slots[i].end;
            i += 1;
        }
        self.append(&bytes[cursor..slots.get(until).map_or(bytes.len(), |s| s.start)])
    }
}
