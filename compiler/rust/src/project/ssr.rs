//! Build-only template syntax and the portable, verified release format.
mod plan;
mod syntax;

pub use plan::RenderPlan;
pub(crate) use syntax::Source;

use super::{Config, File, Files, Graph, PageRecord, digest, paths};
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
        #[serde(skip_serializing_if = "Option::is_none")]
        attribute: Option<String>,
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
        prepare(file, &self.html, &self.ops, locations)
    }
}

fn prepare(
    file: &str,
    html: &str,
    ops: &[Op],
    locations: &[Location],
) -> CompileResult<RenderPlan> {
    let mut attributes = std::collections::HashMap::new();
    let root = parser::parse_with_attributes(
        Rc::new(Origin {
            file: file.into(),
            input: Rc::from(html),
            chain: vec![],
        }),
        Some(&mut |element, index, value, span| {
            if value.contains(PREFIX) {
                attributes.insert((element, index), span);
            }
        }),
    )?;
    plan::prepare(&root, html, ops, locations, attributes)
}

// The same packed bytes may have different model values or typed operations.
// Reuse only an unchanged source graph node with the same final packed hash.
#[derive(Clone)]
pub(super) struct Rendered {
    packed: String,
    output: File,
    checksum: Option<String>,
}

pub(super) fn index(
    cfg: &Config,
    records: &[PageRecord],
    previous: &Graph,
    graph: &mut Graph,
    files: &mut Files,
    retain: bool,
    warnings: &mut Vec<crate::Diagnostic>,
) -> CompileResult<Option<SsrManifest>> {
    let mut templates = IndexMap::new();
    // Consecutive consumers of one model share a single bounded read and
    // parse. Never keep input data in the published graph or across edits.
    let mut last_model = None;
    // Keep at most one document budget of output bytes across this generation.
    let mut budget = if retain { cfg.settings.max_bytes } else { 0 };
    for page in records {
        let built = &graph.pages[&page.entry];
        let Some(source) = &built.ssr else {
            continue;
        };
        let file = &mut files[&page.html];
        if let Some(cached) = previous.template_outputs.get(&page.entry)
            && previous
                .pages
                .get(&page.entry)
                .is_some_and(|old| Rc::ptr_eq(old, built))
            && cached.packed == file.hash
        {
            if let Some(hash) = &cached.checksum {
                let mut template = source.template(file)?;
                template.hash.clone_from(hash);
                templates.insert(page.html.clone(), template);
            }
            *file = cached.output.clone();
            if retain && file.data.len() <= budget {
                budget -= file.data.len();
                graph
                    .template_outputs
                    .insert(page.entry.clone(), cached.clone());
            }
            continue;
        }
        let plan = prepare(
            &page.entry,
            packed_html(file)?,
            &source.ops,
            &source.locations,
        )?;
        let packed = retain.then(|| file.hash.clone());
        let checksum = if source.is_ssg() {
            let key = source.model.as_ref().map(|(name, _)| name.as_str());
            if !matches!(last_model, Some((name, _)) if key == name) {
                drop(last_model.take());
                last_model = Some((key, source.read_model(cfg, graph.inputs.as_mut())?));
            }
            let (_, model) = last_model.as_ref().unwrap();
            let mut trace = Vec::new();
            let rendered = if source.audit.is_some() {
                plan.trace(model, &mut trace)
            } else {
                plan.render(model)
            };
            let output = rendered.ok_or_else(|| {
                source
                    .model
                    .as_ref()
                    .map(|(_, loc)| loc)
                    .or_else(|| source.locations.first())
                    .unwrap_or(&Location::project())
                    .error(
                        "NB6004",
                        format!(
                            "Cannot render {}. Check model fields, types and iteration limits",
                            page.entry
                        ),
                    )
            })?;
            if output.len() > cfg.settings.max_bytes {
                return Err(Location::project().error(
                    "NB2004",
                    format!("SSG output exceeds byte limit for {}", page.entry),
                ));
            }
            if let Some(groups) = &source.audit {
                let origins = trace
                    .iter()
                    .filter_map(|&group| groups.get(group))
                    .flatten();
                super::audit::rendered(&page.entry, &output, origins, warnings)?;
            }
            *file = File::new(file.owner.clone(), output);
            None
        } else {
            let preview = plan
                .preview()
                .filter(|bytes| bytes.len() <= cfg.settings.max_bytes)
                .ok_or_else(|| {
                    Location::project().error(
                        "NB2004",
                        format!("SSR preview exceeds byte limit for {}", page.entry),
                    )
                })?;
            let mut template = source.template(file)?;
            template.hash = template.checksum();
            *file = File::new(file.owner.clone(), preview);
            let checksum = retain.then(|| template.hash.clone());
            templates.insert(page.html.clone(), template);
            checksum
        };
        if let Some(packed) = packed
            && file.data.len() <= budget
        {
            budget -= file.data.len();
            graph.template_outputs.insert(
                page.entry.clone(),
                Rendered {
                    packed,
                    output: file.clone(),
                    checksum,
                },
            );
        }
    }
    Ok((!templates.is_empty()).then(|| SsrManifest {
        version: 2,
        base: cfg.settings.base.clone(),
        templates,
    }))
}

fn packed_html(file: &File) -> CompileResult<&str> {
    std::str::from_utf8(&file.data)
        .map_err(|_| Location::project().error("NB6003", "Expected UTF-8 in SSR template"))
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

fn label_attribute(tag: &str, key: &str) -> bool {
    !literal(tag)
        && !tag.contains('-')
        && !matches!(tag, "link" | "base" | "meta" | "head" | "html" | "title")
        && (matches!(key, "title" | "aria-label") || tag == "img" && key == "alt")
}

fn literal(tag: &str) -> bool {
    html::raw_text(tag)
        || matches!(
            tag,
            "pre" | "code" | "template" | "textarea" | "svg" | "math"
        )
}

impl Source {
    pub(super) fn is_ssg(&self) -> bool {
        self.render.as_deref() == Some("ssg")
    }

    // Template packing keeps explicit tags and control comments. Escaped
    // substitutions cannot add elements. Record locations in document order
    // between control markers, after generated styles/scripts are inserted.
    pub(super) fn map_elements(&mut self, root: &mut Node) -> CompileResult<()> {
        let mut groups = vec![vec![]];
        root.visit(&mut |node| {
            if node.tag == "#comment" && node.text.starts_with(PREFIX) {
                groups.push(vec![]);
            } else if !node.tag.starts_with('#') {
                groups.last_mut().unwrap().push(node.at.clone());
            }
            Ok(())
        })?;
        self.audit = Some(groups);
        Ok(())
    }

    fn template(&self, file: &File) -> CompileResult<SsrTemplate> {
        let html = packed_html(file)?;
        Ok(SsrTemplate {
            html: html.to_owned(),
            ops: self.ops.clone(),
            hash: String::new(),
        })
    }

    pub(super) fn configure(
        &mut self,
        cfg: &Config,
        entry: &str,
        root: &mut Node,
    ) -> CompileResult<()> {
        match self.render.as_deref() {
            Some("ssg") => {
                if let Some((name, loc)) = &mut self.model {
                    if !name.ends_with(".json")
                        || paths::external(name)
                        || name.contains(['\\', '?', '#'])
                    {
                        return Err(
                            loc.error("NB6001", "Expected a relative .json model inside src")
                        );
                    }
                    *name = paths::dependency(entry, name, loc)?;
                }
            }
            Some("csr") => {
                if let Some(loc) = self.locations.first() {
                    return Err(loc.error(
                        "NB6002",
                        "Read client data in a module. CSR shells accept only static Page values",
                    ));
                }
                let mut module = false;
                root.visit(&mut |node| {
                    module |= node.tag == "script"
                        && node
                            .attr("type")
                            .is_some_and(|t| t.eq_ignore_ascii_case("module"))
                        && node.attr("src").is_some_and(|s| !s.trim().is_empty());
                    Ok(())
                })?;
                if !module {
                    return Err(root
                        .at
                        .error("NB6001", "CSR requires a script with type=module and src"));
                }
            }
            _ if !cfg.settings.manifest || cfg.settings.base.is_empty() => {
                return Err(root.at.error(
                    "NB5002",
                    format!("{entry} requires --manifest and an explicit base such as /"),
                ));
            }
            _ => (),
        }
        Ok(())
    }

    fn read_model(
        &self,
        cfg: &Config,
        inputs: Option<&mut super::restart::Inputs>,
    ) -> CompileResult<Value> {
        let Some((name, at)) = &self.model else {
            return Ok(Value::Object(Default::default()));
        };
        let bytes = paths::read_bounded(&cfg.src, name, at, cfg.settings.max_bytes)?;
        if let Some(inputs) = inputs {
            inputs.record(name, digest(&bytes));
        }
        let value: Value = serde_json::from_slice(&bytes)
            .map_err(|e| at.error("NB6004", format!("Invalid model {name}: {e}")))?;
        if !value.is_object() {
            return Err(at.error("NB6004", format!("Expected a JSON object in {name}")));
        }
        Ok(value)
    }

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
