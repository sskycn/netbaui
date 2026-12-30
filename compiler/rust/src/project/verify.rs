//! Optional read-only verification. Never trust the restart journal or use
//! filenames from a published manifest as filesystem paths.
use super::{Config, Files, Manifest, assets, paths, transform};
use crate::{CompileResult, html::Location, parser};
use std::{
    collections::{HashMap, HashSet},
    path::Path,
};

fn references(name: &str, bytes: &[u8], base: &str) -> CompileResult<HashSet<String>> {
    let mut edges = HashSet::new();
    let ext = name.rsplit('.').next().unwrap_or("").to_ascii_lowercase();
    if !matches!(ext.as_str(), "htm" | "html" | "css" | "js" | "mjs" | "cjs") {
        return Ok(edges);
    }
    let input = std::str::from_utf8(bytes)
        .map_err(|_| Location::project().error("NB5001", format!("Invalid text output {name}")))?;
    let at = transform::location(name, input);
    let mut record = |url: &str| -> CompileResult<String> {
        let (raw, _) = paths::split_url(url.trim());
        if !raw.is_empty() && !raw.contains("{{") && !raw.contains("{%") && !raw.starts_with("//") {
            if !base.is_empty() && raw.starts_with(base) {
                edges.insert(paths::dependency("", &raw[base.len()..], &at)?);
            } else if !paths::external(raw) {
                edges.insert(paths::dependency(name, raw, &at)?);
            }
        }
        Ok(url.to_owned())
    };
    match ext.as_str() {
        "css" => {
            transform::stylesheet(&at, Some(&mut |s, _| record(s)), None)?;
        }
        "js" | "mjs" | "cjs" => {
            transform::inspect_script(&at, &mut |s, _, _| record(s))?;
        }
        _ => parser::parse(at.origin.clone())?.visit(&mut |node| {
            let module = node.tag == "script"
                && !node.has("src")
                && node.attr("type").is_none_or(|v| {
                    ["module", "text/javascript", "application/javascript", ""]
                        .iter()
                        .any(|ty| v.eq_ignore_ascii_case(ty))
                });
            if (module
                || node.tag == "style"
                    && node
                        .attr("type")
                        .is_none_or(|v| v.eq_ignore_ascii_case("text/css")))
                && let [child] = node.children.as_mut_slice()
                && child.tag == "#text"
            {
                if module {
                    transform::inspect_script(
                        &transform::location(name, &child.text),
                        &mut |s, _, _| record(s),
                    )?;
                } else {
                    assets::inline::inline(
                        &mut child.text,
                        false,
                        false,
                        &node.at,
                        &mut |s, _, _| record(s),
                    )?;
                }
            }
            for (key, value) in &mut node.attrs {
                if key == "style" {
                    assets::inline::inline(value, false, true, &node.at, &mut |s, _, _| record(s))?;
                } else if !(node.tag == "a"
                    && key == "href"
                    && Path::new(paths::split_url(value).0).extension().is_none())
                {
                    assets::attribute(&node.tag, key, value, &mut record)?;
                }
            }
            Ok(())
        })?,
    }
    Ok(edges)
}

pub(super) fn published(cfg: &Config, files: &Files, manifest: &Manifest) -> CompileResult<()> {
    let at = Location::project();
    let mut scratch = vec![0; paths::VERIFY_BUFFER];
    // Compare byte-for-byte first. Parse those same bytes without loading
    // another full copy of the publication, including large binary downloads.
    for (name, file) in files {
        let (path, _) = paths::regular(&cfg.out, name, &at)?;
        if !paths::matches_bytes(&path, &file.data, &mut scratch).unwrap_or(false) {
            return Err(at.error(
                "NB5001",
                format!("Published output differs from clean build: {name}"),
            ));
        }
    }
    for (variants, suffix) in [(&manifest.brotli, ".br"), (&manifest.gzip, ".gz")] {
        for record in variants {
            let name = &record.path;
            if !name
                .strip_suffix(suffix)
                .and_then(|path| files.get(path))
                .is_some_and(|file| {
                    netbaui_encoding::matches_variant(
                        &file.data,
                        &files[name].data,
                        suffix == ".br",
                    )
                })
            {
                return Err(at.error("NB5001", format!("Invalid encoding {name}")));
            }
        }
    }
    let docs: HashMap<_, _> = manifest.pages.iter().map(|p| (&p.html, &p.entry)).collect();
    let mut graph = HashMap::new();
    for record in &manifest.files {
        let name = &record.path;
        graph.insert(
            name,
            references(name, &files[name].data, &cfg.settings.base)?,
        );
    }
    for (name, edges) in &graph {
        for dep in edges {
            if !graph.contains_key(dep) {
                return Err(at.error("NB5001", format!("{name} references missing output {dep}")));
            }
        }
    }
    for page in &manifest.pages {
        for name in std::iter::once(&page.html).chain(page.assets.keys()) {
            for dep in &graph[name] {
                if !page.assets.contains_key(dep)
                    && !docs
                        .get(dep)
                        .is_some_and(|entry| page.links.contains(entry))
                {
                    return Err(at.error(
                        "NB5001",
                        format!("{}: {name} references unlisted output {dep}", page.html),
                    ));
                }
            }
        }
    }
    Ok(())
}
