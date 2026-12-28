use super::Page;
use crate::{Action, CompileResult, html::Node};
use std::collections::{HashMap, HashSet};

fn simple(id: &str) -> bool {
    id.starts_with(|c: char| c.is_ascii_alphabetic() || c == '_')
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
}

fn validate<'a>(
    n: &'a Node,
    parents: &mut Vec<&'a str>,
    ids: &mut HashMap<String, String>,
) -> CompileResult<()> {
    if n.tag.starts_with('#') && !matches!(n.tag.as_str(), "#document" | "#fragment") {
        return Ok(());
    }
    let tag = n.tag.as_str();
    if let Some(id) = n.attr("id") {
        ids.insert(id.into(), tag.into());
    }
    if parents.last() == Some(&"select")
        && !matches!(tag, "option" | "optgroup" | "hr" | "template" | "script")
    {
        return Err(n.at.error("NB1004", "Use native options inside select"));
    }
    for &parent in parents.iter().rev() {
        if (parent == tag && matches!(tag, "form" | "button" | "a" | "label"))
            || (parent == "p"
                && matches!(
                    tag,
                    "div"
                        | "section"
                        | "header"
                        | "footer"
                        | "main"
                        | "aside"
                        | "nav"
                        | "form"
                        | "table"
                        | "details"
                        | "hr"
                ))
            || (matches!(parent, "button" | "a")
                && matches!(tag, "button" | "input" | "select" | "textarea" | "a"))
        {
            return Err(n
                .at
                .error("NB1004", format!("Invalid {tag} inside {parent}")));
        }
    }
    if !n.inert() {
        parents.push(tag);
        for child in &n.children {
            validate(child, parents, ids)?;
        }
        parents.pop();
    }
    Ok(())
}

impl Page<'_> {
    fn action(&mut self, n: &mut Node, kind: String) {
        let target = n
            .attr("data-nb-target")
            .filter(|_| n.attr("data-nb-toggle") == Some(&kind))
            .map(String::from);
        let id = self.id(n);
        self.result.actions.push(Action { kind, id, target });
    }

    pub(super) fn resolve(&mut self, root: &mut Node) -> CompileResult<()> {
        let mut ids = HashMap::new();
        validate(root, &mut vec![], &mut ids)?;
        // Forward references are resolved only after all elements have native tag names.
        root.visit(&mut |n| {
            let Some(id) = n.open.take() else {
                return Ok(());
            };
            let target = self.targets.get(&id);
            let kind = target.map(|t| t.kind.as_str()).or_else(|| {
                ids.get(&id)
                    .is_some_and(|s| s == "dialog")
                    .then_some("dialog")
            });
            let Some(kind) = kind.filter(|_| simple(&id)) else {
                return Err(n.at.error(
                    "NB3002",
                    format!("Provide a simple dialog, drawer, panel or collapse ID: {id}"),
                ));
            };
            if n.has("data-nb-toggle") || n.has("data-nb-target") {
                return Err(n.at.error("NB1002", "Use open or native toggle attributes"));
            }
            n.set("data-nb-toggle", kind);
            n.set("data-nb-target", format!("#{id}"));
            if n.attr("aria-controls").is_some_and(|s| s != id) {
                return Err(n.at.error("NB1002", "aria-controls must match open"));
            }
            n.set("aria-controls", id);
            if let Some(p) = target.and_then(|t| t.placement.as_ref()) {
                n.set("data-nb-placement", p);
            }
            Ok(())
        })?;
        let strict = self.settings.strict && root.tag == "#document";
        let mut owners = HashSet::new();
        root.visit(&mut |n| {
            if n.attrs.is_empty() {
                return Ok(());
            }
            for key in [
                "aria-controls",
                "aria-labelledby",
                "aria-describedby",
                "for",
            ] {
                if key == "for" && n.tag != "label" {
                    continue;
                }
                if let Some(value) = n.attr(key) {
                    for id in value
                        .split_whitespace()
                        .chain(value.trim().is_empty().then_some(""))
                    {
                        if !ids.contains_key(id) {
                            if strict {
                                return Err(n
                                    .at
                                    .error("NB3002", format!("Unresolved {key} reference {id}")));
                            }
                            self.result
                                .warnings
                                .push(n.at.warning("NB3002", &format!("External reference {id}")));
                        }
                    }
                }
            }
            let toggle = n.attr("data-nb-toggle").filter(|v| {
                matches!(
                    *v,
                    "dialog" | "drawer" | "collapse" | "dropdown" | "popover"
                )
            });
            if !self.settings.manual
                && let Some(kind) = toggle
            {
                let Some((id, tag)) = n
                    .attr("data-nb-target")
                    .and_then(|s| s.strip_prefix('#'))
                    .filter(|s| simple(s))
                    .and_then(|id| ids.get(id).map(|tag| (id, tag)))
                else {
                    return Err(n.at.error(
                        "NB3002",
                        "Use data-nb-target with a local #id or choose manual initialization",
                    ));
                };
                if matches!(kind, "dropdown" | "popover") {
                    if !owners.insert(id.to_owned()) {
                        return Err(n.at.error("NB3002", "Only one trigger may own a panel"));
                    }
                } else {
                    let expected = if kind == "collapse" {
                        "details"
                    } else {
                        "dialog"
                    };
                    if expected != tag {
                        return Err(n
                            .at
                            .error("NB3002", format!("Expected a {expected} target")));
                    }
                }
            }
            if let Some(kind) = toggle {
                self.action(n, kind.to_owned());
            }
            for (attr, kind) in [
                ("data-nb-tabs", "tabs"),
                ("data-nb-tooltip", "tooltip"),
                ("data-nb-accordion", "accordion"),
            ] {
                if n.has(attr) {
                    self.action(n, kind.into());
                }
            }
            if n.enhance {
                let kind = if n.tag == "nav" { "menu" } else { "app" };
                self.action(n, kind.into());
            }
            Ok(())
        })
    }
}
