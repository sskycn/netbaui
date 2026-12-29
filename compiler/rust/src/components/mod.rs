mod mapping;
mod references;
mod structured;

use crate::html::Node;
use crate::{CompileResult, CompiledHtml, ControlOptions, HtmlOptions};
use std::{
    collections::{HashMap, HashSet},
    mem,
};

struct Target {
    kind: String,
    placement: Option<String>,
}

struct Page<'a> {
    settings: &'a HtmlOptions,
    components: Option<&'a mut Vec<String>>,
    ids: HashSet<String>,
    serial: usize,
    short_ids: bool,
    targets: HashMap<String, Target>,
    exports: HashSet<String>,
    result: CompiledHtml,
}

pub fn expand(
    root: &mut Node,
    settings: &HtmlOptions,
    components: Option<&mut Vec<String>>,
) -> CompileResult<CompiledHtml> {
    expand_with_ids(root, settings, components, false)
}

pub fn expand_with_ids(
    root: &mut Node,
    settings: &HtmlOptions,
    components: Option<&mut Vec<String>>,
    short_ids: bool,
) -> CompileResult<CompiledHtml> {
    let mut page = Page {
        short_ids,
        settings,
        components,
        ids: HashSet::new(),
        serial: 0,
        targets: HashMap::new(),
        exports: HashSet::new(),
        result: CompiledHtml {
            html: String::new(),
            actions: vec![],
            options: vec![],
            warnings: vec![],
        },
    };
    // Reserve every author ID before assigning even the first generated ID.
    root.visit(&mut |n| {
        if let Some(id) = n.attr("id")
            && (id.is_empty()
                || id.contains(char::is_whitespace)
                || !page.ids.insert(id.to_owned()))
        {
            return Err(n.at.error(
                "NB3001",
                format!("Use a unique non-empty ID without whitespace: {id}"),
            ));
        }
        Ok(())
    })?;
    page.render(&mut root.children)?;
    page.resolve(root)?;
    Ok(page.result)
}

fn empty(n: &Node) -> CompileResult<()> {
    if n.children.iter().any(Node::meaningful) {
        return Err(n.at.error("NB1004", format!("Expected empty <{}>", n.tag)));
    }
    Ok(())
}

impl Page<'_> {
    fn id(&mut self, n: &mut Node) -> String {
        if let Some(id) = n.attr("id") {
            return id.into();
        }
        loop {
            self.serial += 1;
            // Allocate before constructing labels, ARIA references and bindings so
            // every consumer receives the same collision-checked name.
            let id = if self.short_ids {
                let i = self.serial - 1;
                let c = (b'a' + (i % 26) as u8) as char;
                if i < 26 {
                    c.to_string()
                } else {
                    format!("{c}{}", i / 26)
                }
            } else {
                format!("nb-{}", self.serial)
            };
            if self.ids.insert(id.clone()) {
                n.set("id", &id);
                return id;
            }
        }
    }

    fn configuration(&mut self, control: &mut Node, options: ControlOptions) -> CompileResult<()> {
        let id = self.id(control);
        // The JS identifier replacement operates on UTF-16 code units.
        let mut symbol = String::new();
        if id.as_bytes().first().is_some_and(u8::is_ascii_digit) {
            symbol.push('_');
        }
        for unit in id.encode_utf16() {
            let c = char::from_u32(unit.into()).unwrap_or('_');
            symbol.push(if c.is_ascii_alphanumeric() || c == '$' {
                c
            } else {
                '_'
            });
        }
        symbol.push_str("Options");
        if !self.exports.insert(symbol.clone()) {
            return Err(control
                .at
                .error("NB3001", format!("Configuration export collision {symbol}")));
        }
        self.result.options.push((symbol, options));
        Ok(())
    }

    fn render(&mut self, nodes: &mut [Node]) -> CompileResult<()> {
        for n in nodes {
            if n.inert() {
                continue;
            }
            if n.tag.starts_with("nb-") {
                self.component(n)?;
            } else if !n.children.is_empty() {
                self.render(&mut n.children)?;
            }
        }
        Ok(())
    }

    fn component(&mut self, n: &mut Node) -> CompileResult<()> {
        let name = n.tag[3..].to_string();
        let name = name.as_str();
        if matches!(name, "slot" | "column" | "tab") {
            return Err(n.at.error("NB1004", format!("Misplaced {}", n.tag)));
        }
        let Some(mut out) = mapping::native(n, name)? else {
            if self.settings.strict {
                return Err(n.at.error("NB1001", format!("Unknown component {}", n.tag)));
            }
            self.result
                .warnings
                .push(n.at.warning("NB1001", &format!("Preserved unknown {}", n.tag)));
            return self.render(&mut n.children);
        };
        if let Some(names) = &mut self.components {
            names.push(n.tag.clone());
        }
        match name {
            "card" | "dialog" | "drawer" | "page-header" => self.regions(n, &mut out, name)?,
            "table" => self.table(n, &mut out)?,
            "tabs" => self.tabs(n, &mut out)?,
            "divider" => empty(n)?,
            _ if mapping::field(name) => out = self.field(n, out, name)?,
            _ => self.body(n, &mut out, name)?,
        }
        self.register_target(n, &mut out, name)?;
        *n = out;
        Ok(())
    }

    fn body(&mut self, n: &mut Node, out: &mut Node, name: &str) -> CompileResult<()> {
        if name == "collapse" {
            let title = n.required("title")?;
            out.children
                .push(n.element("summary", &[], vec![n.text(title)]));
        }
        self.render(&mut n.children)?;
        out.children.append(&mut n.children);
        match name {
            "button" if n.has("open") => {
                let id = n.required("open")?;
                out.open = Some(id.strip_prefix('#').unwrap_or(id).into());
            }
            "accordion" => {
                let mut sections = out
                    .children
                    .iter()
                    .filter(|c| c.visible_content())
                    .peekable();
                if sections.peek().is_none() || sections.any(|c| c.tag != "details") {
                    return Err(n
                        .at
                        .error("NB1004", "Accordion expects details or nb-collapse"));
                }
            }
            _ => {}
        }

        Ok(())
    }

    fn register_target(&mut self, n: &Node, out: &mut Node, name: &str) -> CompileResult<()> {
        if matches!(name, "dialog" | "drawer" | "dropdown" | "popover")
            || (name == "collapse" && n.has("id"))
        {
            let id = self.id(out);
            let placement = if matches!(name, "dropdown" | "popover") {
                mapping::placement(n)?.map(String::from)
            } else {
                None
            };
            self.targets.insert(
                id,
                Target {
                    kind: name.into(),
                    placement,
                },
            );
        }
        Ok(())
    }

    fn field(&mut self, n: &mut Node, mut control: Node, name: &str) -> CompileResult<Node> {
        if control.tag == "input" {
            empty(n)?;
        } else {
            if control.tag == "textarea" && n.children.iter().any(|c| c.tag != "#text") {
                return Err(n.at.error("NB1004", "Use escaped text inside nb-textarea"));
            }
            self.render(&mut n.children)?;
            control.children = mem::take(&mut n.children);
        }
        if n.has("searchable") {
            self.configuration(&mut control, ControlOptions::Select { searchable: true })?;
        }
        let label = n.value("label").map(|text| (text, self.id(&mut control)));
        let mut messages = Vec::new();
        for key in ["help", "error"] {
            let Some(text) = n.value(key) else { continue };
            let mut msg = n.element(
                "span",
                &[("class", &format!("nb-{key}"))],
                vec![n.text(text)],
            );
            let id = self.id(&mut msg);
            let described = control.attr("aria-describedby").unwrap_or_default();
            control.set(
                "aria-describedby",
                mapping::words(&format!("{described} {id}")),
            );
            if key == "error" {
                if n.attr("aria-invalid").is_some_and(|v| v != "true") {
                    return Err(n.at.error("NB1002", "error requires aria-invalid=true"));
                }
                control.set("aria-invalid", "true");
            }
            messages.push(msg);
        }
        let mut nodes = Vec::new();
        if let Some((text, id)) = label {
            let mut label = n.element("label", &[("class", "nb-label"), ("for", &id)], vec![]);
            if matches!(name, "checkbox" | "radio" | "switch") {
                label.children = vec![control, n.text(format!(" {text}"))];
                nodes.push(label);
            } else {
                label.children.push(n.text(text));
                nodes.extend([label, control]);
            }
        } else {
            nodes.push(control);
        }
        nodes.extend(messages);
        if nodes.len() == 1 {
            Ok(nodes.pop().unwrap())
        } else {
            Ok(n.element("div", &[("class", "nb-field")], nodes))
        }
    }
}
