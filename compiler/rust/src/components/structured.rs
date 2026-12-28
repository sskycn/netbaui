use super::{Page, empty, mapping::flag};
use crate::{
    Column, CompileResult, ControlOptions,
    compose::Slots,
    html::{Node, contains},
};
use std::{collections::HashSet, mem};

fn entries(n: &mut Node, tag: &str, allowed: &str) -> CompileResult<Vec<Node>> {
    let mut list = mem::take(&mut n.children);
    list.retain(Node::meaningful);
    if list.is_empty() {
        return Err(n.at.error("NB1003", format!("Provide at least one {tag}")));
    }
    for child in &list {
        if child.tag != tag {
            return Err(child
                .at
                .error("NB1004", format!("Expected {tag} in {}", n.tag)));
        }
        child.only(allowed)?;
    }
    Ok(list)
}

impl Page<'_> {
    fn region(&mut self, slots: &mut Slots, key: &str) -> CompileResult<Vec<Node>> {
        let mut children = slots.take(key).unwrap_or_default();
        self.render(&mut children)?;
        if !children.iter().any(Node::visible_content) {
            children.retain(|c| c.tag == "#comment");
        }
        Ok(children)
    }

    pub(super) fn regions(
        &mut self,
        n: &mut Node,
        out: &mut Node,
        name: &str,
    ) -> CompileResult<()> {
        let modal = out.tag == "dialog";
        let drawer = name == "drawer";
        let page = name == "page-header";
        let tail = if page { "actions" } else { "footer" };
        let mut slots = Slots::collect(n)?;
        for (key, _) in &slots.content {
            if !key.is_empty() && key != "header" && key != tail {
                return Err(n.at.error("NB4002", format!("Unsupported slot {key}")));
            }
        }
        let title = if let Some(text) = n.value("title") {
            if slots.take("header").is_some() {
                return Err(n.at.error("NB4002", "Use title or header slot"));
            }
            vec![n.text(text)]
        } else {
            self.region(&mut slots, "header")?
        };
        self.heading(n, out, name, title);
        let body = self.region(&mut slots, "")?;
        if (name == "card" || drawer) && body.iter().any(Node::visible_content) {
            out.children
                .push(n.element("div", &[("class", &format!("nb-{name}-body"))], body));
        } else {
            out.children.extend(body);
        }
        let end = self.region(&mut slots, tail)?;
        Self::footer(n, out, name, end);
        if modal {
            Self::modal_attributes(n, out, drawer)?;
        }
        Ok(())
    }

    fn heading(&mut self, n: &Node, out: &mut Node, name: &str, title: Vec<Node>) {
        let modal = out.tag == "dialog";
        if title.iter().any(Node::visible_content) {
            let (tag, class) = match name {
                "drawer" => ("h2", "nb-heading nb-drawer-header"),
                "dialog" => ("h2", "nb-heading"),
                "page-header" => ("h1", "nb-heading"),
                _ => ("header", "nb-card-header"),
            };
            let mut heading = n.element(tag, &[("class", class)], title);
            if modal && n.value("aria-labelledby").is_none() && n.value("aria-label").is_none() {
                out.set("aria-labelledby", self.id(&mut heading));
            }
            out.children.push(heading);
        } else {
            out.children
                .extend(title.into_iter().filter(|c| c.tag == "#comment"));
        }
    }

    fn footer(n: &Node, out: &mut Node, name: &str, end: Vec<Node>) {
        if end.iter().any(Node::visible_content) {
            let (tag, class) = match name {
                "page-header" => ("div", "nb-actions"),
                "dialog" => ("footer", "nb-flex"),
                "drawer" => ("footer", "nb-drawer-footer"),
                _ => ("footer", "nb-card-footer"),
            };
            out.children.push(n.element(tag, &[("class", class)], end));
        } else {
            out.children.extend(end);
        }
    }

    fn modal_attributes(n: &Node, out: &mut Node, drawer: bool) -> CompileResult<()> {
        if out.value("aria-label").is_none() && out.value("aria-labelledby").is_none() {
            return Err(n
                .at
                .error("NB1003", "Provide title or an accessible dialog name"));
        }
        if drawer && let Some(p) = n.value("placement") {
            if !contains("start end top bottom", p) {
                return Err(n
                    .at
                    .error("NB1002", "Use placement from start end top bottom"));
            }
            out.set("data-nb-placement", p);
        }
        if n.has("backdrop") {
            out.set("data-nb-backdrop", "true");
        }
        Ok(())
    }

    pub(super) fn tabs(&mut self, n: &mut Node, out: &mut Node) -> CompileResult<()> {
        let tabs = entries(n, "nb-tab", "id title disabled selected")?;
        // Match the source diagnostic order: selection, active tab, then each panel.
        let mut selected = vec![];
        for (i, tab) in tabs.iter().enumerate() {
            if flag(tab, "selected")? {
                selected.push(i);
            }
        }
        let mut current = selected.first().copied();
        if current.is_none() {
            for (i, tab) in tabs.iter().enumerate() {
                if !flag(tab, "disabled")? {
                    current = Some(i);
                    break;
                }
            }
        }
        let invalid = || n.at.error("NB1004", "Choose one enabled tab");
        let current = current.ok_or_else(invalid)?;
        if selected.len() > 1 || flag(&tabs[current], "disabled")? {
            return Err(invalid());
        }
        let mut buttons = vec![];
        let mut panels = vec![];
        for (i, mut tab) in tabs.into_iter().enumerate() {
            self.render(&mut tab.children)?;
            let mut panel = tab.element("div", &[], vec![]);
            panel.children = mem::take(&mut tab.children);
            if let Some(id) = tab.attr("id") {
                panel.set("id", id);
            }
            panel.set("role", "tabpanel");
            let id = self.id(&mut panel);
            let active = if i == current { "true" } else { "false" };
            let disabled = flag(&tab, "disabled")?;
            let mut button = tab.element(
                "button",
                &[
                    ("type", "button"),
                    ("data-nb-tab", &id),
                    ("role", "tab"),
                    ("aria-controls", &id),
                    ("aria-selected", active),
                ],
                vec![tab.text(tab.required("title")?)],
            );
            if disabled {
                button.set("disabled", "");
            }
            panel.set("aria-labelledby", self.id(&mut button));
            if i != current {
                panel.set("hidden", "");
            }
            buttons.push(button);
            panels.push(panel);
        }
        out.children.push(n.element(
            "div",
            &[
                ("data-nb-tablist", ""),
                ("role", "tablist"),
                ("aria-label", n.attr("label").unwrap_or("Tabs")),
            ],
            buttons,
        ));
        out.children.extend(panels);
        Ok(())
    }

    pub(super) fn table(&mut self, n: &mut Node, out: &mut Node) -> CompileResult<()> {
        let mut keys = HashSet::new();
        let mut columns = Vec::new();
        let mut heads = Vec::new();
        for col in entries(n, "nb-column", "field title sortable searchable")? {
            empty(&col)?;
            let field = col.required("field")?;
            if !keys.insert(field.to_owned()) {
                return Err(col.at.error("NB1004", format!("Duplicate column {field}")));
            }
            let title = col.attr("title").unwrap_or(field);
            columns.push(Column {
                field: field.into(),
                title: title.into(),
                sortable: flag(&col, "sortable")?,
                searchable: flag(&col, "searchable")?,
            });
            heads.push(n.element("th", &[("scope", "col")], vec![n.text(title)]));
        }
        let row_key = if n.has("row-key") {
            Some(n.required("row-key")?.into())
        } else {
            None
        };
        self.configuration(
            out,
            ControlOptions::Table {
                row_key,
                pagination: n.has("pagination"),
                columns,
            },
        )?;
        if let Some(caption) = n.value("caption") {
            out.children
                .push(n.element("caption", &[], vec![n.text(caption)]));
        }
        let row = n.element("tr", &[], heads);
        out.children.push(n.element("thead", &[], vec![row]));
        out.children.push(n.element("tbody", &[], vec![]));
        Ok(())
    }
}
