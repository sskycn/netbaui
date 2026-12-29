//! Opt-in structural checks on expanded markup. Keep locations from source
//! nodes, including shared layouts. Dynamic browser behavior needs separate tests.
use crate::{CompileResult, Diagnostic, html::Node};
use std::collections::HashSet;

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
    let mut labels = Labels::default();
    labels.collect(root, false);
    for field in labels.fields {
        if !field
            .attr("id")
            .is_some_and(|id| labels.targets.contains(id))
        {
            warnings.push(field.at.warning(
                "NB7006",
                "Associate a label or accessible name with this form control",
            ));
        }
    }
    let mut document = None;
    let mut title = false;
    let mut viewport = false;
    root.visit(&mut |node| {
        if node.foreign || node.inert() {
            return Ok(());
        }
        let mut warn = |code, detail| warnings.push(node.at.warning(code, detail));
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
            warnings.push(at.warning("NB7002", "Provide a nonempty page title"));
        }
        if !viewport {
            warnings.push(at.warning("NB7003", "Set a viewport for mobile browsers"));
        }
    }
    Ok(())
}
