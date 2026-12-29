//! Final choices that depend on all surviving pages, including cached ones.
use super::{Config, File, Files, Graph, PageRecord, compression, markup, paths, styles};
use crate::{
    CompileResult, HtmlMode,
    html::{self, Location, Node},
};
use base64::prelude::*;
use std::{
    collections::{BTreeMap, BTreeSet, HashMap, HashSet},
    rc::Rc,
};

pub(super) type Rewrites = BTreeMap<String, String>;

pub(super) fn html_file(cfg: &Config, page: &PageRecord, root: &Node) -> CompileResult<File> {
    let opts = cfg.html(&page.entry);
    let text = if cfg.settings.max_compress
        && cfg.settings.minify
        && opts.html_mode == HtmlMode::Minimal
    {
        markup::production(root, &opts)?
    } else {
        html::serialize(root, &opts)?
    };
    Ok(File::new(format!("page:{}", page.entry), text.into_bytes()))
}

// A dynamic page can force the union to include the entire library. Compare
// one cold visit per static page plus a warm tour (one extra cached sheet).
fn static_sheet(
    cfg: &Config,
    pages: &[PageRecord],
    files: &mut Files,
    old: &Graph,
    next: &mut Graph,
) -> CompileResult<Option<(String, String)>> {
    if !cfg.auto_css {
        return Ok(None);
    }
    let mut selection = styles::Selection::default();
    let mut classes = BTreeSet::new();
    let mut count = 0;
    for page in pages {
        let built = &next.pages[&page.entry];
        if let Some(names) = &built.classes {
            classes.extend(names.iter().cloned());
            selection.merge(built.assets.styles.unwrap());
            count += 1;
        }
    }
    if count == 0 || count == pages.len() {
        return Ok(None);
    }
    let shared = selection.path(cfg);
    let key = (selection, true, Some(classes));
    let sheet = selection.render(cfg, key.2.as_ref(), old.styles.get(&key))?;
    next.styles.insert(key, sheet.clone());
    let mut cost = |file| {
        compression::cost(
            file,
            &old.compressed,
            &mut next.compressed,
            cfg.settings.precompress,
        )
    };
    if (count + 1) * cost(&sheet)? >= count * cost(&files[&shared])? {
        return Ok(None);
    }
    let name = format!("_netba/{}.css", &sheet.hash[..12]);
    if files.insert(name.clone(), sheet).is_some() {
        return Err(Location::project().error("NB5001", format!("CSS collision {name}")));
    }
    Ok(Some((shared, name)))
}

fn mime(name: &str) -> Option<&'static str> {
    Some(match name.rsplit_once('.')?.1 {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "gif" => "image/gif",
        "svg" => "image/svg+xml",
        _ => return None,
    })
}

// Only regular eager images. A second reference from a download, responsive
// source, fragment or other attribute must keep its original URL.
fn images(root: &Node, urls: &mut HashSet<String>) -> bool {
    for (key, value) in &root.attrs {
        match key.as_str() {
            "src"
                if root.tag == "img"
                    && root.attrs.iter().all(|(key, _)| {
                        matches!(
                            key.as_str(),
                            "src"
                                | "class"
                                | "alt"
                                | "width"
                                | "height"
                                | "title"
                                | "id"
                                | "role"
                                | "aria-hidden"
                        )
                    })
                    && !value.contains(['#', '?']) =>
            {
                urls.insert(value.clone());
            }
            "src" | "srcset" | "poster" | "xlink:href" => return false,
            "href" if root.tag != "link" && !value.starts_with('#') => return false,
            _ => {}
        }
    }
    root.children.iter().all(|n| images(n, urls))
}

fn update(root: &mut Node, changes: &Rewrites) {
    for (key, value) in &mut root.attrs {
        if matches!(
            (root.tag.as_str(), key.as_str()),
            ("link", "href") | ("img", "src")
        ) && let Some(new) = changes.get(value)
        {
            value.clone_from(new);
        }
    }
    for child in &mut root.children {
        update(child, changes);
    }
}

fn render(cfg: &Config, page: &PageRecord, root: &Node, changes: &Rewrites) -> CompileResult<File> {
    if changes.is_empty() {
        return html_file(cfg, page, root);
    }
    let mut tree = root.clone();
    update(&mut tree, changes);
    html_file(cfg, page, &tree)
}

pub(super) fn finish(
    cfg: &Config,
    pages: &mut [PageRecord],
    files: &mut Files,
    old: &Graph,
    next: &mut Graph,
) -> CompileResult<()> {
    if !next.pages.values().any(|page| page.pending.is_some()) {
        return Ok(());
    }
    let sheet = static_sheet(cfg, pages, files, old, next)?;
    let mut images_by_hash = HashMap::<_, Vec<String>>::new();
    let mut occurrences = HashMap::<&str, usize>::new();
    for page in pages.iter() {
        for name in page.assets.keys() {
            if let Some(kind) = mime(name) {
                let count = occurrences.entry(name).or_default();
                *count += 1;
                if *count > 1 {
                    continue;
                }
                let file = &files[name];
                // SVG may contain relative URLs. Keep its directory and never
                // replace it with a data URL. Animated images retain identity.
                let animated = match kind {
                    "image/gif" => true,
                    "image/png" => file.data.windows(4).any(|b| b == b"acTL"),
                    "image/webp" => file.data.windows(4).any(|b| b == b"ANIM"),
                    "image/avif" => file.data.windows(4).any(|b| b == b"avis"),
                    _ => false,
                };
                if animated {
                    continue;
                }
                let dir = if kind == "image/svg+xml" {
                    name.rsplit_once('/').map(|p| p.0.to_owned())
                } else {
                    None
                };
                images_by_hash
                    .entry((file.hash.clone(), kind, dir))
                    .or_default()
                    .push(name.clone());
            }
        }
    }
    let mut choices = HashMap::new();
    for ((_, kind, _), mut names) in images_by_hash {
        let shared = names.len() > 1 || occurrences[names[0].as_str()] > 1;
        names.sort_by(|a, b| a.len().cmp(&b.len()).then(a.cmp(b)));
        for name in &names {
            let data = &files[name].data;
            if shared && name != &names[0] {
                choices.insert(name.clone(), names[0].clone());
            } else if !shared
                && cfg.settings.inline_assets
                && kind != "image/svg+xml"
                && data.len() <= 4096
            {
                choices.insert(
                    name.clone(),
                    format!("data:{kind};base64,{}", BASE64_STANDARD.encode(data)),
                );
            }
        }
    }
    let mut obsolete = HashSet::new();
    for page in pages.iter_mut() {
        let built = &next.pages[&page.entry];
        let Some(root) = &built.pending else { continue };
        let url = |name: &str| paths::url(&page.html, name, &cfg.settings.base);
        let mut changes = Rewrites::new();
        if let Some((from, to)) = &sheet {
            changes.insert(url(from), url(to));
            let why = page.assets.shift_remove(from).unwrap();
            page.assets.insert(to.clone(), why);
        }
        let mut inline = vec![];
        let mut urls = HashSet::new();
        if !choices.is_empty() && images(root, &mut urls) {
            for name in built.record.assets.keys() {
                if let Some(to) = choices.get(name)
                    && urls.contains(&url(name))
                {
                    if to.starts_with("data:") {
                        inline.push((name, to));
                    } else {
                        changes.insert(url(name), url(to));
                        obsolete.insert(name.clone());
                        let reason = page.assets.shift_remove(name).unwrap();
                        page.assets.entry(to.clone()).or_insert(reason);
                    }
                }
            }
        }
        let cached = old
            .pages
            .get(&page.entry)
            .filter(|p| Rc::ptr_eq(p, built))
            .and_then(|_| old.rendered.get(&page.entry))
            .filter(|(plan, _)| *plan == changes);
        let mut output = match cached {
            Some((_, file)) => file.clone(),
            None => render(cfg, page, root, &changes)?,
        };
        // Test one batch against the actual compressed HTML. A small request
        // allowance per encoding accounts for an additional HTTP exchange.
        if !inline.is_empty() {
            let mut trial = changes.clone();
            let mut saved = 0;
            for (name, data) in &inline {
                trial.insert(url(name), (*data).clone());
                saved += 2 * (files[*name].data.len() + 96);
            }
            let mut cost = |file| {
                compression::cost(
                    file,
                    &old.compressed,
                    &mut next.compressed,
                    cfg.settings.precompress,
                )
            };
            if let Ok(candidate) = render(cfg, page, root, &trial)
                && cost(&candidate)? <= cost(&output)? + saved
            {
                output = candidate;
                changes = trial;
                for (name, _) in inline {
                    obsolete.insert(name.clone());
                    page.assets.shift_remove(name);
                }
            }
        }
        page.assets.sort_by(|a, _, b, _| paths::order(a, b));
        next.rendered
            .insert(page.entry.clone(), (changes, output.clone()));
        if files.insert(page.html.clone(), output).is_some() {
            return Err(root
                .at
                .error("NB5001", format!("Asset collides with page {}", page.html)));
        }
    }
    for page in pages {
        for name in page.assets.keys() {
            obsolete.remove(name);
        }
    }
    for name in obsolete {
        files.swap_remove(&name);
    }
    Ok(())
}
