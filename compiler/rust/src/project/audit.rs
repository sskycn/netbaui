//! Opt-in structural checks on expanded markup. Keep locations from source
//! nodes, including shared layouts. Dynamic browser behavior needs separate tests.
use crate::{
    CompileResult, Diagnostic,
    html::{Location, Node, Origin},
    parser,
};
use std::collections::HashSet;
use std::rc::Rc;

pub(super) fn rendered<'a>(
    file: &str,
    bytes: &[u8],
    mut origins: impl Iterator<Item = &'a Location>,
    warnings: &mut Vec<Diagnostic>,
) -> CompileResult<()> {
    let mut root = parser::parse(Rc::new(Origin {
        file: file.into(),
        input: std::str::from_utf8(bytes).expect("rendered UTF-8").into(),
        chain: vec![],
    }))?;
    root.visit(&mut |node| {
        if !node.tag.starts_with('#') {
            node.at = origins
                .next()
                .ok_or_else(|| node.at.error("NB6003", "Missing rendered element location"))?
                .clone();
        }
        Ok(())
    })?;
    if origins.next().is_some() {
        return Err(root
            .at
            .error("NB6003", "Unmatched rendered element location"));
    }
    // One defect in a repeated template should have one source diagnostic.
    let mut seen = HashSet::new();
    check(&mut root, |at, code, detail| {
        if seen.insert((code, Rc::as_ptr(&at.origin), at.offset)) {
            warnings.push(at.warning(code, detail));
        }
    })
}

fn nonempty(node: &Node, key: &str) -> bool {
    node.attr(key).is_some_and(|value| !value.trim().is_empty())
}

fn explicit_name(node: &Node) -> bool {
    ["aria-label", "aria-labelledby", "title"]
        .iter()
        .any(|key| nonempty(node, key))
}

fn named(node: &Node) -> bool {
    if node.inert() || node.has("hidden") || node.attr("aria-hidden") == Some("true") {
        return false;
    }
    match node.tag.as_str() {
        "#text" => !node.text.trim().is_empty(),
        "script" | "style" | "#comment" | "input" | "select" | "textarea" => false,
        _ => {
            explicit_name(node)
                || (node.tag == "img" && nonempty(node, "alt"))
                || node.children.iter().any(named)
        }
    }
}

// A label can follow its control, even in another component. Option text,
// placeholder text and a textarea's initial value do not label a field.
#[derive(Default)]
struct Labels<'a> {
    targets: HashSet<&'a str>,
    fields: Vec<&'a Node>,
    unnamed: Vec<&'a Node>,
}

impl<'a> Labels<'a> {
    fn collect(&mut self, node: &'a Node, mut wrapped: bool) {
        if node.foreign
            || node.inert()
            || node.has("hidden")
            || node.attr("aria-hidden") == Some("true")
        {
            return;
        }
        match node.tag.as_str() {
            "iframe"
                if !explicit_name(node)
                    && !matches!(node.attr("role"), Some("none" | "presentation")) =>
            {
                self.unnamed.push(node)
            }
            "details" => {
                if let Some(summary) = node.children.iter().find(|n| n.tag == "summary")
                    && !summary.has("hidden")
                    && summary.attr("aria-hidden") != Some("true")
                    && !named(summary)
                {
                    self.unnamed.push(summary);
                }
            }
            "label" if node.children.iter().any(named) => {
                if let Some(target) = node.attr("for") {
                    if !target.is_empty() {
                        self.targets.insert(target);
                    }
                } else {
                    wrapped = true;
                }
            }
            "input" | "select" | "textarea" if !wrapped && !explicit_name(node) => {
                if node.tag == "input" {
                    let kind = node.attr("type").unwrap_or_default().to_ascii_lowercase();
                    if matches!(kind.as_str(), "hidden" | "submit" | "reset")
                        || kind == "button" && nonempty(node, "value")
                        || kind == "image" && nonempty(node, "alt")
                    {
                        return;
                    }
                }
                self.fields.push(node);
            }
            _ => {}
        }
        for child in &node.children {
            self.collect(child, wrapped);
        }
    }
}

pub(super) fn page(root: &mut Node, warnings: &mut Vec<Diagnostic>) -> CompileResult<()> {
    check(root, |at, code, detail| {
        warnings.push(at.warning(code, detail))
    })
}

fn check(
    root: &mut Node,
    mut report: impl FnMut(&Location, &'static str, &str),
) -> CompileResult<()> {
    let mut labels = Labels::default();
    labels.collect(root, false);
    for field in labels.fields {
        if !field
            .attr("id")
            .is_some_and(|id| labels.targets.contains(id))
        {
            report(
                &field.at,
                "NB7006",
                "Associate a label or accessible name with this form control",
            );
        }
    }
    for node in labels.unnamed {
        if node.tag == "iframe" {
            report(
                &node.at,
                "NB7009",
                "Give the embedded frame a title or accessible name",
            );
        } else {
            report(
                &node.at,
                "NB7010",
                "Provide summary text or an accessible name for this disclosure",
            );
        }
    }
    let mut document = None;
    let mut title = false;
    let mut viewport = false;
    root.visit(&mut |node| {
        if node.foreign || node.inert() {
            return Ok(());
        }
        let mut warn = |code, detail| report(&node.at, code, detail);
        match node.tag.as_str() {
            "html" => {
                document = Some(node.at.clone());
                if !nonempty(node, "lang") {
                    warn("NB7001", "Set the document language with html lang");
                }
            }
            "title" => title |= node.children.iter().any(named),
            "meta"
                if node
                    .attr("name")
                    .is_some_and(|name| name.eq_ignore_ascii_case("viewport")) =>
            {
                viewport |= nonempty(node, "content");
            }
            "img"
                if !node.has("alt")
                    && !matches!(node.attr("role"), Some("none" | "presentation")) =>
            {
                warn(
                    "NB7004",
                    "Supply image alt text or an empty alt for decoration",
                );
            }
            "button"
                if !node.has("hidden")
                    && node.attr("aria-hidden") != Some("true")
                    && !named(node) =>
            {
                warn("NB7005", "Provide button text or an accessible name");
            }
            "a" if node.has("href")
                && !node.has("hidden")
                && node.attr("aria-hidden") != Some("true")
                && !named(node) =>
            {
                warn("NB7007", "Provide link text or an accessible name");
            }
            "marquee" | "font" | "center" | "blink" | "frameset" => {
                warn(
                    "NB7101",
                    "Replace obsolete markup with standard HTML and CSS",
                );
            }
            _ => {}
        }
        Ok(())
    })?;
    if let Some(at) = document {
        if !title {
            report(&at, "NB7002", "Provide a nonempty page title");
        }
        if !viewport {
            report(&at, "NB7003", "Set a viewport for mobile browsers");
        }
    }
    Ok(())
}
