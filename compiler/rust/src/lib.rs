//! Compile NetbaUI markup to native HTML without injecting assets or running scripts.
//!
//! ```
//! use netbaui_compiler::{compile_html, HtmlOptions};
//! let page = compile_html("<nb-button>Save</nb-button>", &HtmlOptions::default())?;
//! assert_eq!(page.html, r#"<button type="button" class="nb-button">Save</button>"#);
//! assert!(page.actions.is_empty());
//! # Ok::<(), netbaui_compiler::Diagnostic>(())
//! ```

#[cfg(feature = "project")]
pub mod dev_support;
#[cfg(feature = "project")]
pub mod diagnostic;
#[cfg(feature = "project")]
pub mod init;
#[cfg(feature = "project")]
pub mod media;
#[cfg(feature = "project")]
mod negotiation;
#[cfg(feature = "project")]
/// The manifest exposes the final output edges after rewriting and packing.
/// Navigation links do not transfer the destination's assets on this page.
pub fn page_outputs(page: &PageRecord) -> impl Iterator<Item = &str> {
    std::iter::once(page.html.as_str()).chain(page.assets.keys().map(String::as_str))
}

mod components;
mod compose;
mod html;
mod parser;
#[cfg(feature = "project")]
mod project;
#[cfg(feature = "project")]
pub use project::{
    BuildReport, BuildRequest, FileRecord, Manifest, PageRecord, Project, ProjectConfig,
    ProjectOptions, RenderPlan, SsrManifest, SsrTemplate, Totals, UI_VERSION, build_distribution,
    run_bridge, runtime_assets, valid_base,
};

use serde::{Serialize, Serializer};
use std::{fmt, path::PathBuf};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum HtmlMode {
    #[default]
    Readable,
    Compact,
    /// Shorten attributes and omit optional end tags without collapsing text nodes.
    Minimal,
}

/// Input paths, validation policy and per-page limits. The entry need not exist on disk.
#[derive(Debug, Clone, serde::Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct HtmlOptions {
    pub cwd: PathBuf,
    pub filename: PathBuf,
    pub strict: bool,
    pub manual: bool,
    pub html_mode: HtmlMode,
    pub depth: usize,
    pub max_bytes: usize,
}

impl Default for HtmlOptions {
    fn default() -> Self {
        Self {
            cwd: ".".into(),
            filename: "index.html".into(),
            strict: true,
            manual: false,
            html_mode: HtmlMode::Readable,
            depth: 32,
            max_bytes: 8 * 1024 * 1024,
        }
    }
}

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct Action {
    pub kind: String,
    pub id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub target: Option<String>,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct Column {
    pub field: String,
    pub title: String,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub sortable: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub searchable: bool,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(untagged)]
pub enum ControlOptions {
    Select {
        searchable: bool,
    },
    Table {
        #[serde(rename = "rowKey", skip_serializing_if = "Option::is_none")]
        row_key: Option<String>,
        #[serde(skip_serializing_if = "std::ops::Not::not")]
        pagination: bool,
        columns: Vec<Column>,
    },
}

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct CompiledHtml {
    pub html: String,
    pub actions: Vec<Action>,
    /// Ordered (export name, configuration) pairs. Serialized as a JSON object.
    #[serde(serialize_with = "serialize_options")]
    pub options: Vec<(String, ControlOptions)>,
    pub warnings: Vec<Diagnostic>,
}

fn serialize_options<S: Serializer>(
    items: &[(String, ControlOptions)],
    serializer: S,
) -> Result<S::Ok, S::Error> {
    serializer.collect_map(items.iter().map(|(key, value)| (key, value)))
}

/// One-based source position. Columns count UTF-16 code units, as in the JS API.
#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
pub struct Diagnostic {
    pub code: &'static str,
    pub severity: &'static str,
    pub file: String,
    pub line: usize,
    pub column: usize,
    /// Formatted diagnostic including a source excerpt and include chain when available.
    pub message: String,
}

impl fmt::Display for Diagnostic {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.message)
    }
}
impl std::error::Error for Diagnostic {}

// Keep error data off recursive traversal stacks.
type CompileResult<T> = Result<T, Box<Diagnostic>>;

/// Compile a document or fragment. Only local HTML directives can read files under cwd.
/// Project HTML is trusted source code. Native scripts and event handlers are preserved.
pub fn compile_html(source: &str, options: &HtmlOptions) -> Result<CompiledHtml, Diagnostic> {
    let mut root = compose::compose(source, options).map_err(|e| *e)?;
    let mut result = components::expand(&mut root, options, None).map_err(|e| *e)?;
    result.html = html::serialize(&root, options).map_err(|e| *e)?;
    Ok(result)
}
