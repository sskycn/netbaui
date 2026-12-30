//! Final choices that depend on all surviving pages, including cached ones.
use super::{
    Config, File, Files, Graph, PageRecord, compression, controllers, markup, paths, styles,
};
use crate::{
    CompileResult, HtmlMode,
    html::{self, Location, Node},
};
use std::{
    collections::{BTreeMap, BTreeSet, HashSet},
    rc::Rc,
};

#[derive(Clone, Default, PartialEq)]
struct Rewrites {
    candidates: BTreeMap<String, String>,
    urls: BTreeMap<String, String>,
    hints: Vec<String>,
}

pub(super) struct Rendered {
    plan: Rewrites,
    output: File,
    inline: Vec<String>,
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

// The wire cost combines two equally weighted negotiated responses.
// Estimate one extra HTTP exchange per representation.
const EXCHANGE: usize = 2 * 96;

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
    let mut dynamic =
        controllers::extract(&full, old, next, retain).unwrap_or_else(|| full.clone());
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
        // Separate sheets cost an additional cache miss on the tour.
        let extra = (count + 1) * cost(&small, next)? + EXCHANGE;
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

mod images;

fn update<'a>(root: &mut Node, changes: &'a Rewrites, applied: &mut HashSet<&'a str>) {
    for (key, value) in &mut root.attrs {
        if matches!(
            (root.tag.as_str(), key.as_str()),
            ("link", "href") | ("img", "src")
        ) && let Some((old, new)) = changes.urls.get_key_value(value)
        {
            applied.insert(old);
            value.clone_from(new);
        }
    }
    for child in &mut root.children {
        update(child, changes, applied);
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
    let mut applied = HashSet::with_capacity(changes.urls.len());
    update(&mut tree, changes, &mut applied);
    if let Some(missing) = changes
        .urls
        .keys()
        .find(|name| !applied.contains(name.as_str()))
    {
        return Err(root.at.error(
            "NB5001",
            format!("Missing rewrite target {missing} in {}", page.html),
        ));
    }
    html_file(cfg, page, &tree)
}

pub(super) fn finish(
    cfg: &Config,
    pages: &mut [PageRecord],
    files: &mut Files,
    old: &Graph,
    next: &mut Graph,
    retain: bool,
    mut analysis: Option<&mut super::analysis::Analysis>,
) -> CompileResult<()> {
    let sheet = sheets(cfg, pages, files, old, next, retain)?;
    if !next.pages.values().any(|p| p.pending.is_some()) {
        return Ok(());
    }
    let choices = images::choices(cfg, pages, files, old, next);
    let mut obsolete = HashSet::new();
    for page in pages.iter_mut() {
        let built = &next.pages[&page.entry];
        let Some(root) = next
            .private_roots
            .get(&page.entry)
            .or(built.pending.as_ref())
        else {
            continue;
        };
        let url = |name: &str| paths::url(&page.html, name, &cfg.settings.base);
        let mut changes = Rewrites::default();
        if built.assets.hints {
            if let Some(bundle) = &next.bundle {
                let mut hints = bundle.hints(&built.assets.scripts);
                if hints.len() > 1 {
                    // Prefer expensive blocking downloads on the cold path.
                    // The same wire pairs are reused for publication.
                    let mut ranked = Vec::with_capacity(hints.len());
                    for path in hints {
                        let bytes = compression::cost(
                            &files[path],
                            &old.compressed,
                            &mut next.compressed,
                            cfg.settings.precompress,
                        )?;
                        ranked.push((path, std::cmp::Reverse(bytes + EXCHANGE)));
                    }
                    ranked.sort_by_key(|(_, score)| *score);
                    hints = ranked.into_iter().map(|(path, _)| path).collect();
                }
                changes.hints = hints.into_iter().take(4).map(url).collect();
            }
        } else if let Some((from, to)) = &sheet {
            changes.urls.insert(url(from), url(to));
            page.assets.shift_remove(from);
            page.assets
                .insert(to.clone(), built.assets.styles.unwrap().reason());
        }
        if built.classes.is_some() && !choices.is_empty() {
            for name in built
                .record
                .assets
                .keys()
                .filter(|n| built.assets.usage.images.contains_key(*n))
            {
                match choices.get(name) {
                    None => continue,
                    Some(images::Choice::Inline) => {
                        changes
                            .candidates
                            .insert(name.clone(), files[name].hash.clone());
                    }
                    Some(images::Choice::Alias(to)) => {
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
            .filter(|p| built.private_prefix.is_none() && Rc::ptr_eq(p, built))
            .and_then(|_| old.rendered.get(&page.entry))
            .filter(|cache| cache.plan == changes);
        // Remember both accepted and rejected trials. An unrelated edit can
        // introduce a second consumer without changing this page's source.
        let (mut output, mut inline) = match cached {
            Some(cache) => (cache.output.clone(), cache.inline.clone()),
            None => (render(cfg, page, root, &changes)?, Vec::new()),
        };
        if cached.is_none() && !changes.candidates.is_empty() {
            let mut trial = changes.clone();
            let mut saved = 0;
            for name in changes.candidates.keys() {
                trial
                    .urls
                    .insert(url(name), images::data_url(name, &files[name].data));
                // Include the extra HTTP exchange for both encodings.
                saved += 2 * files[name].data.len() + EXCHANGE;
            }
            let mut cost = |file: &File| {
                compression::cost(
                    file,
                    &old.compressed,
                    &mut next.compressed,
                    cfg.settings.precompress,
                )
            };
            if let Ok(candidate) = render(cfg, page, root, &trial)
                // Two first visits and one repeat. An external image stays
                // cached on the repeat, while the document is transferred again.
                && 3 * cost(&candidate)? <= 3 * cost(&output)? + 2 * saved
            {
                output = candidate;
                inline.extend(changes.candidates.keys().cloned());
            } else if changes.candidates.len() > 1 {
                // A large image can outweigh several profitable small ones.
                // Bound extra document encodes, keeping the best accepted
                // changes as the baseline for subsequent trials.
                let mut candidates: Vec<_> = changes.candidates.keys().collect();
                candidates.sort_by_key(|name| files[*name].data.len());
                let mut accepted = changes.clone();
                for name in candidates.into_iter().take(4) {
                    let image = &files[name].data;
                    let mut trial = accepted.clone();
                    trial.urls.insert(url(name), images::data_url(name, image));
                    if let Ok(candidate) = render(cfg, page, root, &trial)
                        && 3 * cost(&candidate)?
                            < 3 * cost(&output)? + 2 * (2 * image.len() + EXCHANGE)
                    {
                        inline.push(name.clone());
                        output = candidate;
                        accepted = trial;
                    }
                }
            }
        }
        if let Some(a) = analysis.as_mut() {
            for name in changes.candidates.keys() {
                if inline.contains(name) {
                    a.note(name, "inline", &page.html);
                } else {
                    a.note(
                        name,
                        "retain",
                        "no accepted inline trial after repeat visit cost",
                    );
                }
            }
            for path in &changes.hints {
                a.note(&page.html, "preload", path);
            }
        }
        for name in &inline {
            obsolete.insert(name.clone());
            page.assets.shift_remove(name);
        }
        if !built.assets.hints {
            page.assets.sort_by(|a, _, b, _| paths::order(a, b));
        }
        if retain {
            next.rendered.insert(
                page.entry.clone(),
                Rendered {
                    plan: changes,
                    output: output.clone(),
                    inline,
                },
            );
        }
        if files.insert(page.html.clone(), output).is_some() {
            return Err(root
                .at
                .error("NB5001", format!("Asset collides with page {}", page.html)));
        }
    }
    next.private_roots.clear();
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
