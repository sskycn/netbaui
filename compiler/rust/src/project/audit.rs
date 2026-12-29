//! Opt-in structural checks on expanded markup. Keep locations from source
//! nodes, including shared layouts. Dynamic browser behavior needs separate tests.
use crate::{CompileResult, Diagnostic, html::Node};

fn nonempty(node: &Node, key: &str) -> bool {
    node.attr(key).is_some_and(|value| !value.trim().is_empty())
}

fn named(node: &Node) -> bool {
    if node.inert() || node.has("hidden") || node.attr("aria-hidden") == Some("true") {
        return false;
    }
    match node.tag.as_str() {
        "#text" => !node.text.trim().is_empty(),
        "script" | "style" | "#comment" => false,
        _ => {
            ["aria-label", "aria-labelledby", "title"]
                .iter()
                .any(|key| nonempty(node, key))
                || (node.tag == "img" && nonempty(node, "alt"))
                || node.children.iter().any(named)
        }
    }
}

pub(super) fn page(root: &mut Node, warnings: &mut Vec<Diagnostic>) -> CompileResult<()> {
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
