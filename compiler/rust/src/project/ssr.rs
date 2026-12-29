//! Build-only template syntax and the portable, verified release format.
mod plan;
mod syntax;

pub use plan::RenderPlan;
pub(crate) use syntax::Source;

use super::{File, Files, Graph, PageRecord, digest};
use crate::{
    CompileResult,
    html::{self, Location, Node, Origin},
    parser,
};
use indexmap::IndexMap;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::rc::Rc;

const MAX_DEPTH: usize = 32;
const MAX_HTML: usize = 8 * 1024 * 1024;
const PREFIX: &str = "__nb_ssr_";

#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SsrManifest {
    pub version: u8,
    pub base: String,
    pub templates: IndexMap<String, SsrTemplate>,
}

/// All arms are serialized once, alongside typed operations. Only the preview
/// is a public HTML file. Offsets and control flow are derived on release load.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SsrTemplate {
    html: String,
    ops: Vec<Op>,
    hash: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields, tag = "op")]
enum Op {
    Text {
        path: Vec<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        fallback: Option<Value>,
    },
    If {
        path: Vec<String>,
        test: Test,
    },
    ElseIf {
        path: Vec<String>,
        test: Test,
    },
    Else,
    Each {
        name: String,
        path: Vec<String>,
    },
    Empty,
    End,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
enum Test {
    True,
    False,
    Equal(Value),
    NotEqual(Value),
}

fn marker(index: usize, op: &Op) -> String {
    let key = format!("{PREFIX}{index}__");
    if matches!(op, Op::Text { .. }) {
        key
    } else {
        format!("<!--{key}-->")
    }
}

impl SsrTemplate {
    fn checksum(&self) -> String {
        digest(&serde_json::to_vec(&(&self.html, &self.ops)).expect("serializable SSR plan"))
    }

    /// Validate every branch and reproduce the preview before accepting a release.
    pub fn verify(&self, file: &str, preview: &[u8]) -> Result<RenderPlan, String> {
        if self.hash != self.checksum() {
            return Err(format!("Stale SSR template for {file}"));
        }
        let plan = self.plan(file, &[]).map_err(|e| e.to_string())?;
        if plan.preview().as_deref() != Some(preview) {
            return Err(format!("Stale SSR preview for {file}"));
        }
        Ok(plan)
    }

    fn plan(&self, file: &str, locations: &[Location]) -> CompileResult<RenderPlan> {
        let root = parser::parse(Rc::new(Origin {
            file: file.into(),
            input: Rc::from(&self.html[..]),
            chain: vec![],
        }))?;
        plan::prepare(&root, &self.html, &self.ops, locations)
    }
}

// Build positions from the final packed bytes, after shared CSS and asset
// rewrites. Keep the marked file in the graph, publish only its preview.
pub(super) fn index(
    base: &str,
    max: usize,
    records: &[PageRecord],
    graph: &Graph,
    files: &mut Files,
) -> CompileResult<Option<SsrManifest>> {
    let mut templates = IndexMap::new();
    for page in records {
        let Some(source) = &graph.pages[&page.entry].ssr else {
            continue;
        };
        let file = &mut files[&page.html];
        let html = std::str::from_utf8(&file.data)
            .map_err(|_| Location::project().error("NB6003", "Expected UTF-8 in SSR template"))?;
        let mut template = SsrTemplate {
            html: html.to_owned(),
            ops: source.ops.clone(),
            hash: String::new(),
        };
        let preview = template
            .plan(&page.entry, &source.locations)?
            .preview()
            .filter(|bytes| bytes.len() <= max)
            .ok_or_else(|| {
                Location::project().error(
                    "NB2004",
                    format!("SSR preview exceeds byte limit for {}", page.entry),
                )
            })?;
        template.hash = template.checksum();
        *file = File::new(file.owner.clone(), preview);
        templates.insert(page.html.clone(), template);
    }
    Ok((!templates.is_empty()).then(|| SsrManifest {
        version: 2,
        base: base.into(),
        templates,
    }))
}

pub(crate) fn is_template(name: &str) -> bool {
    name.rsplit_once('.')
        .is_some_and(|(_, ext)| ext.eq_ignore_ascii_case("nbhtml"))
}

fn identifier(name: &str) -> bool {
    name.starts_with(|c: char| c.is_ascii_alphabetic() || c == '_')
        && name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_')
}

fn reserved(name: &str) -> bool {
    matches!(
        name,
        "Model"
            | "Page"
            | "if"
            | "else"
            | "foreach"
            | "empty"
            | "section"
            | "RenderBody"
            | "RenderSection"
            | "var"
            | "in"
    )
}

fn literal(tag: &str) -> bool {
    html::raw_text(tag)
        || matches!(
            tag,
            "pre" | "code" | "template" | "textarea" | "svg" | "math"
        )
}

impl Source {
    // Some enhancements only have a generated ID after component expansion.
    // Check them here, while their original locations are still available.
    pub(super) fn check_components(
        &self,
        root: &mut Node,
        compiled: &crate::CompiledHtml,
    ) -> CompileResult<()> {
        let mut depth = 0;
        let actions: std::collections::HashSet<_> =
            compiled.actions.iter().map(|a| a.id.as_str()).collect();
        root.visit(&mut |n| {
            if n.tag == "#comment"
                && let Some(key) = n.text.strip_prefix(PREFIX)
            {
                let op = key
                    .strip_suffix("__")
                    .and_then(|s| s.parse::<usize>().ok())
                    .and_then(|i| self.ops.get(i))
                    .ok_or_else(|| n.at.error("NB6003", "Invalid SSR boundary"))?;
                match op {
                    Op::Each { .. } | Op::If { .. } => depth += 1,
                    Op::End => depth -= 1,
                    _ => (),
                }
            }
            if depth > 0
                && (n.enhance
                    || n.tag == "script"
                    || n.attr("id").is_some_and(|id| actions.contains(id)))
            {
                return Err(n.at.error(
                    "NB6003",
                    "Scripts and interaction bindings cannot be inside SSR blocks",
                ));
            }
            Ok(())
        })
    }
}
