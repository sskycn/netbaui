//! Public build records and transfer analysis, independent of publication.
use super::{Files, SsrManifest, UI_VERSION};
use indexmap::IndexMap;
use serde::Serialize;
use std::{collections::HashMap, fmt::Write, path::Path};

// Manifest borrows the compiled version constant, never the input buffer.
type ManifestVersion = &'static str;
fn manifest_version<'de, D>(de: D) -> Result<&'static str, D::Error>
where
    D: serde::Deserializer<'de>,
{
    if <String as serde::Deserialize>::deserialize(de)? != UI_VERSION {
        return Err(serde::de::Error::custom("Incompatible manifest version"));
    }
    Ok(UI_VERSION)
}

#[derive(Debug, Serialize, serde::Deserialize)]
pub struct Manifest {
    #[serde(deserialize_with = "manifest_version")]
    pub version: ManifestVersion,
    pub pages: Vec<PageRecord>,
    pub files: Vec<FileRecord>,
    pub totals: Totals,
    /// Alternative encodings, excluded from the uncompressed file count and totals.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub brotli: Vec<FileRecord>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub gzip: Vec<FileRecord>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ssr: Option<SsrManifest>,
}

#[derive(Clone, Debug, Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PageRecord {
    pub entry: String,
    pub html: String,
    pub dependencies: Vec<String>,
    pub links: Vec<String>,
    pub components: Vec<String>,
    pub interactions: Vec<String>,
    pub assets: IndexMap<String, String>,
    pub script_free: bool,
    /// Explicit template mode. Unmarked .nbhtml pages retain the SSR default.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub render: Option<String>,
}

#[derive(Debug, Serialize, serde::Deserialize)]
pub struct FileRecord {
    pub path: String,
    pub bytes: usize,
    pub hash: String,
}

#[derive(Debug, Default, Serialize, serde::Deserialize)]
pub struct Totals {
    pub html: usize,
    pub css: usize,
    pub js: usize,
    pub other: usize,
}

impl Manifest {
    pub fn analyze(&self) -> String {
        let mut usage = HashMap::new();
        let mut count = 0;
        let mut no_js = vec![];
        for page in &self.pages {
            count += page.components.len();
            for name in page
                .components
                .iter()
                .collect::<std::collections::HashSet<_>>()
            {
                *usage.entry(name).or_insert(0) += 1;
            }
            if page.script_free {
                no_js.push(page.html.as_str());
            }
        }
        let shared = usage.values().filter(|&&n| n > 1).count();
        let Totals {
            html,
            css,
            js,
            other,
        } = self.totals;
        let mut text = format!(
            "{} pages, {count} components, {shared} shared component types\nhtml {html}, css {css}, js {js}, other {other}, total {} bytes\nNo JS: {}",
            self.pages.len(),
            html + css + js + other,
            no_js.join(", ")
        );
        let originals = std::cell::LazyCell::new(|| {
            let originals: HashMap<_, _> = self
                .files
                .iter()
                .map(|f| (f.path.as_str(), f.bytes))
                .collect();
            originals
        });
        for (label, variants) in [("Brotli", &self.brotli), ("Gzip", &self.gzip)] {
            if variants.is_empty() {
                continue;
            }
            let saved: usize = variants
                .iter()
                .filter_map(|f| {
                    originals
                        .get(f.path.rsplit_once('.')?.0)?
                        .checked_sub(f.bytes)
                })
                .sum();
            write!(
                text,
                "\n{label}: {} variants, {} bytes with identity fallback, {saved} bytes saved",
                variants.len(),
                html + css + js + other - saved
            )
            .unwrap();
        }
        for page in &self.pages {
            write!(text, "\n{} ← {}", page.html, page.dependencies.join(", ")).unwrap();
            for (name, why) in &page.assets {
                write!(text, "\n  {name} ← {why}").unwrap();
            }
        }
        text
    }
}

pub(super) fn records(files: &Files) -> (Vec<FileRecord>, Totals) {
    let mut totals = Totals::default();
    let records = files
        .iter()
        .map(|(path, file)| {
            let bytes = file.data.len();
            let ext = Path::new(path)
                .extension()
                .and_then(|s| s.to_str())
                .unwrap_or("");
            match ext {
                ext if ext.eq_ignore_ascii_case("html") || ext.eq_ignore_ascii_case("htm") => {
                    totals.html += bytes
                }
                ext if ext.eq_ignore_ascii_case("css") => totals.css += bytes,
                ext if ["js", "cjs", "mjs"]
                    .iter()
                    .any(|e| ext.eq_ignore_ascii_case(e)) =>
                {
                    totals.js += bytes
                }
                _ => totals.other += bytes,
            }
            file.record(path)
        })
        .collect();
    (records, totals)
}
