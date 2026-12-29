//! Record only the byte ranges of native text nodes in the final HTML.
use super::{Files, Graph, PageRecord};
use crate::{
    CompileResult, Diagnostic,
    html::{self, Node, Origin},
    parser,
};
use indexmap::IndexMap;
use serde::{Deserialize, Serialize};
use std::rc::Rc;

#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SsrManifest {
    pub version: u8,
    pub base: String,
    pub pages: IndexMap<String, Vec<SsrField>>,
}

/// A half-open UTF-8 byte range in one uncompressed page.
#[derive(Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SsrField {
    pub field: String,
    pub start: usize,
    pub end: usize,
}

fn walk(
    node: &Node,
    parent: &str,
    inert: bool,
    visit: &mut impl FnMut(&str, &Node),
) -> CompileResult<()> {
    let inert = inert || node.foreign || node.inert() || html::raw_text(&node.tag);
    if let Some(field) = node.attr("data-nb-ssr") {
        let valid = !inert
            && (matches!(
                node.tag.as_str(),
                "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "p" | "span" | "dd" | "th" | "td"
            ) || (node.tag == "title" && parent == "head"));
        if !valid
            || !matches!(node.children.as_slice(), [text] if text.tag == "#text" && !text.text.trim().is_empty())
        {
            return Err(node.at.error("NB1004", format!(
                "data-nb-ssr={field:?} requires one nonempty text node in a supported native element"
            )));
        }
        if !field.split('.').all(|key| {
            !key.is_empty()
                && key
                    .chars()
                    .all(|c| c.is_alphanumeric() || matches!(c, '_' | '-'))
        }) {
            return Err(node
                .at
                .error("NB1002", format!("Invalid data-nb-ssr field {field:?}")));
        }
        visit(field, &node.children[0]);
    }
    for child in &node.children {
        walk(child, &node.tag, inert, visit)?;
    }
    Ok(())
}

pub(super) fn validate(root: &Node) -> CompileResult<Vec<String>> {
    let mut names = vec![];
    walk(root, "", false, &mut |field, _| {
        names.push(field.to_owned())
    })?;
    Ok(names)
}

/// Check the final page again on release load so a stale offset cannot turn
/// text into an attribute, a script or a different field.
pub fn ssr_fields(file: &str, html: &str) -> Result<Vec<SsrField>, Diagnostic> {
    let root = parser::parse(Rc::new(Origin {
        file: file.into(),
        input: Rc::from(html),
        chain: vec![],
    }))
    .map_err(|e| *e)?;
    let mut fields = vec![];
    walk(&root, "", false, &mut |field, text| {
        fields.push(SsrField {
            field: field.to_owned(),
            start: text.at.offset,
            end: text.text_end as usize,
        })
    })
    .map_err(|e| *e)?;
    let mut end = 0;
    for part in &fields {
        if part.start < end || part.start >= part.end || html.get(part.start..part.end).is_none() {
            return Err(*root.at.error(
                "NB1004",
                format!("Ambiguous data-nb-ssr range for {}", part.field),
            ));
        }
        end = part.end;
    }
    Ok(fields)
}

pub(super) fn index(
    base: &str,
    records: &[PageRecord],
    graph: &Graph,
    files: &Files,
) -> CompileResult<Option<SsrManifest>> {
    let mut pages = IndexMap::new();
    for page in records {
        let names = &graph.pages[&page.entry].ssr;
        if names.is_empty() {
            continue;
        }
        let html = std::str::from_utf8(&files[&page.html].data)
            .map_err(|_| html::Location::project().error("NB1004", "Expected UTF-8 HTML"))?;
        let fields = ssr_fields(&page.html, html)?;
        if !fields.iter().map(|f| &f.field).eq(names) {
            return Err(html::Location::project().error(
                "NB1004",
                format!("Ambiguous data-nb-ssr fields after packing {}", page.entry),
            ));
        }
        pages.insert(page.html.clone(), fields);
    }
    Ok((!pages.is_empty()).then(|| SsrManifest {
        version: 1,
        base: base.into(),
        pages,
    }))
}
