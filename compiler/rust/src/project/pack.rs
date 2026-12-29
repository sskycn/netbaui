//! Final choices that depend on all surviving pages, including cached ones.
use super::{
    Config, File, Files, Graph, PageRecord, compression, controllers, markup, paths, styles,
};
use crate::{
    CompileResult, HtmlMode,
    html::{self, Location, Node},
};
use base64::prelude::*;
use std::{
    collections::{BTreeMap, BTreeSet, HashMap, HashSet},
    rc::Rc,
};

#[derive(Clone, Default, PartialEq)]
pub(super) struct Rewrites {
    urls: BTreeMap<String, String>,
    hints: Vec<String>,
}

pub(super) fn html_file(cfg: &Config, page: &PageRecord, root: &Node) -> CompileResult<File> {
    let mut opts = cfg.html(&page.entry);
    // A branch can change which sibling follows a tag. Keep explicit closing
    // tags and internal comment boundaries even under maximum compression.
    if super::ssr::is_template(&page.entry) && opts.html_mode == HtmlMode::Minimal {
        opts.html_mode = HtmlMode::Compact;
    }
    let mut text = if cfg.settings.max_compress
        && cfg.settings.minify
        && opts.html_mode == HtmlMode::Minimal
    {
        markup::production(root, &opts)?
    } else {
        html::serialize(root, &opts)?
    };
    // A hand-authored document may use its BOM as its only encoding
    // declaration. HTML parsing strips that marker before serialization.
    if !super::ssr::is_template(&page.entry)
        && root.at.origin.input.starts_with('\u{feff}')
        && !text.starts_with('\u{feff}')
    {
        text.insert(0, '\u{feff}');
    }
    Ok(File::new(format!("page:{}", page.entry), text.into_bytes()))
}

// Model one cold load per page plus a tour that pays once for every
// distinct asset. A shared sheet is the tie-breaker for a warm visitor.
fn sheets(
    cfg: &Config,
    pages: &mut [PageRecord],
    files: &mut Files,
    old: &Graph,
    next: &mut Graph,
    retain: bool,
) -> CompileResult<Option<(String, String)>> {
    if !cfg.auto_css || cfg.single.is_some() || pages.is_empty() {
        return Ok(None);
    }
    // The static sheet already used the combined class set in Project::run.
    if next.pages.values().all(|page| page.classes.is_some()) {
        return Ok(None);
    }
    let mut selection = styles::Selection::default();
    let mut classes = BTreeSet::new();
    let mut count = 0;
    for page in pages.iter() {
        let built = &next.pages[&page.entry];
        if let Some(names) = &built.classes {
            classes.extend(names.iter().cloned());
            selection.merge(built.assets.styles.unwrap());
            count += 1;
        }
    }
    if selection == styles::Selection::ALL {
        return Ok(None);
    }
    let path = selection.path(cfg);
    let full = files[&path].clone();
    let mut dynamic = controllers::extract(&full, old, next).unwrap_or_else(|| full.clone());
    // Controller analysis is the last consumer of the original script trees.
    // Release them before the first stylesheet compression trial.
    if !retain {
        for page in next.pages.values_mut().filter_map(Rc::get_mut) {
            page.assets.files.clear();
        }
    }
    let mut split = None;
    if count > 0 {
        let key = (selection, true, Some(classes));
        let small = selection.render(cfg, key.2.as_ref(), old.styles.get(&key))?;
        if cfg.settings.precompress {
            // Sheet selection cannot affect linked scripts. Use short scripts
            // now and pair the larger ones with final HTML in precompress.
            let scripts = files
                .iter()
                .filter(|(name, file)| {
                    name.ends_with(".js") && file.data.len() <= compression::SMALL
                })
                .map(|(_, file)| file);
            compression::batch(
                [&dynamic, &small].into_iter().chain(scripts),
                &old.compressed,
                &mut next.compressed,
            )?;
        }
        let cost = |file: &File, graph: &mut Graph| {
            compression::cost(
                file,
                &old.compressed,
                &mut graph.compressed,
                cfg.settings.precompress,
            )
        };
        let extra = (count + 1) * cost(&small, next)?;
        let interactive = cost(&dynamic, next)?;
        let mut separate = extra < count * interactive;
        if !separate
            && let Some(union) = controllers::union(&full, key.2.as_ref().unwrap(), old, next)
        {
            separate = extra + (pages.len() - count + 1) * interactive
                < (pages.len() + 1) * cost(&union, next)?;
            if !separate {
                dynamic = union;
            }
        } else if !separate {
            dynamic = full;
        }
        next.styles.insert(key, small.clone());
        if separate {
            let name = format!("_netba/{}.css", &small.hash[..12]);
            if files.insert(name.clone(), small).is_some() {
                return Err(Location::project().error("NB5001", format!("CSS collision {name}")));
            }
            split = Some((path.clone(), name));
        }
    }
    if dynamic.owner == "css:controllers" {
        files.insert(path.clone(), dynamic);
        for page in pages {
            if split.is_none() || next.pages[&page.entry].classes.is_none() {
                page.assets.insert(
                    path.clone(),
                    "CSS for markup and verified UI controllers".into(),
                );
            }
        }
    }
    Ok(split)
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
        ) && let Some(new) = changes.urls.get(value)
        {
            value.clone_from(new);
        }
    }
    for child in &mut root.children {
        update(child, changes);
    }
}

fn render(cfg: &Config, page: &PageRecord, root: &Node, changes: &Rewrites) -> CompileResult<File> {
    if !changes.hints.is_empty() {
        let mut tree = root.clone();
        let Some(head) = super::assets::head(&mut tree) else {
            return html_file(cfg, page, root);
        };
        for path in &changes.hints {
            head.children.push(root.element(
                "link",
                &[("rel", "modulepreload"), ("href", path)],
                vec![],
            ));
        }
        // A hint must not turn a page near its HTML byte limit into an error.
        return html_file(cfg, page, &tree).or_else(|_| html_file(cfg, page, root));
    }
    if changes.urls.is_empty() {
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
    retain: bool,
) -> CompileResult<()> {
    let sheet = sheets(cfg, pages, files, old, next, retain)?;
    if !next.pages.values().any(|p| p.pending.is_some()) {
        return Ok(());
    }
    let mut images_by_hash = HashMap::<_, Vec<String>>::new();
    let mut occurrences = HashMap::<&str, usize>::new();
    let can_pack_images =
        cfg.settings.styles.is_empty() && next.pages.values().any(|p| p.classes.is_some());
    for page in pages.iter().filter(|_| can_pack_images) {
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
        let mut changes = Rewrites::default();
        if built.assets.hints {
            if let Some(bundle) = &next.bundle {
                changes.hints = bundle
                    .hints(&built.assets.scripts)
                    .into_iter()
                    .map(url)
                    .collect();
            }
        } else if let Some((from, to)) = &sheet {
            changes.urls.insert(url(from), url(to));
            page.assets.shift_remove(from);
            page.assets
                .insert(to.clone(), built.assets.styles.unwrap().reason());
        }
        let mut inline = vec![];
        let mut urls = HashSet::new();
        if built.classes.is_some() && !choices.is_empty() && images(root, &mut urls) {
            for name in built.record.assets.keys() {
                if let Some(to) = choices.get(name)
                    && urls.contains(&url(name))
                {
                    if to.starts_with("data:") {
                        inline.push((name, to));
                    } else {
                        changes.urls.insert(url(name), url(to));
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
                trial.urls.insert(url(name), (*data).clone());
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
        if !built.assets.hints {
            page.assets.sort_by(|a, _, b, _| paths::order(a, b));
        }
        if retain {
            next.rendered
                .insert(page.entry.clone(), (changes, output.clone()));
        }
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
