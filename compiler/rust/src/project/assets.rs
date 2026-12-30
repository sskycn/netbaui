mod bindings;
pub(super) mod inline;
use super::{Config, File, Files, PageRecord, output, paths, styles::Selection, transform};
use crate::{
    CompileResult, CompiledHtml,
    html::{Location, Node, Origin},
};
use bindings::{generated, initializer};
use indexmap::{IndexMap, IndexSet};
use inline::{inline, srcset};
use std::{collections::HashMap, fmt::Write, rc::Rc};

pub(super) fn attribute(
    tag: &str,
    key: &str,
    value: &mut String,
    rewrite: &mut impl FnMut(&str) -> CompileResult<String>,
) -> CompileResult<()> {
    match key {
        "srcset" => *value = srcset(value, rewrite)?,
        "imagesrcset" if tag == "link" => *value = srcset(value, rewrite)?,
        "data" if tag == "object" => *value = rewrite(value)?,
        "href" | "src" | "poster" | "xlink:href" => *value = rewrite(value)?,
        _ => (),
    }
    Ok(())
}

#[derive(Clone)]
struct Task {
    name: String,
    ui: bool,
    module: bool,
    why: String,
    at: Location,
}

#[derive(Default)]
struct Queue(IndexMap<String, Task>);

fn destination(name: &str, ui: bool, module: bool) -> String {
    if module
        && !ui
        && let Some(stem) = name
            .strip_suffix(".ts")
            .or_else(|| name.strip_suffix(".mts"))
    {
        return format!("{stem}.js");
    }
    if ui {
        format!("_netba/{name}")
    } else {
        name.to_owned()
    }
}

impl Queue {
    fn request(
        &mut self,
        name: &str,
        ui: bool,
        module: bool,
        why: &str,
        at: &Location,
    ) -> CompileResult<String> {
        if !ui && super::ssr::is_template(name) {
            return Err(at.error(
                "NB2001",
                "A .nbhtml source cannot be published as a resource",
            ));
        }
        let dest = destination(name, ui, module);
        if let Some(prev) = self.0.get(&dest) {
            if prev.ui != ui || prev.module != module || prev.name != name {
                return Err(at.error("NB5001", format!("Conflicting resource {dest}")));
            }
        } else {
            self.0.insert(
                dest.clone(),
                Task {
                    name: name.into(),
                    ui,
                    module,
                    why: why.into(),
                    at: at.clone(),
                },
            );
        }
        Ok(dest)
    }
}

struct Reference {
    name: String,
    module: bool,
    ui: bool,
    offset: usize,
}

// Cache transformed bytes and logical edges, never a caller's diagnostic chain.
pub(super) struct Resource {
    pub(super) source: Option<std::path::PathBuf>,
    file: File,
    text: Rc<str>,
    imports: Vec<Reference>,
    contextual: bool,
    observes_images: bool,
}

// Borrow the verified cache without cloning every key and Rc on each edit.
// Only reachable resources will be retained by the published graph.
pub(super) struct Resources<'a> {
    previous: Option<&'a HashMap<String, Rc<Resource>>>,
    fresh: HashMap<String, Rc<Resource>>,
    pub analysis: Option<&'a mut super::analysis::Analysis>,
    initial: Option<(std::time::SystemTime, &'a mut output::Verified)>,
}

impl<'a> Resources<'a> {
    pub(super) fn new(
        previous: Option<&'a HashMap<String, Rc<Resource>>>,
        initial: Option<&'a mut output::Verified>,
    ) -> Self {
        Self {
            previous,
            initial: initial.map(|map| (std::time::SystemTime::now(), map)),
            fresh: HashMap::new(),
            analysis: None,
        }
    }

    pub(super) fn get(&self, owner: &str) -> Option<&Rc<Resource>> {
        self.fresh.get(owner).or_else(|| self.previous?.get(owner))
    }
}

fn load(
    cfg: &Config,
    task: &Task,
    dest: &str,
    owner: &str,
    options: Option<&str>,
    private: bool,
    initial: Option<&mut (std::time::SystemTime, &mut output::Verified)>,
) -> CompileResult<Resource> {
    let root = if task.ui { &cfg.dist } else { &cfg.src };
    let (bytes, info) = paths::read_input(root, &task.name, &task.at)?;
    let input = (!task.ui).then(|| task.name.clone().into());
    let mut imports = vec![];
    let mut contextual = false;
    let mut edges = IndexMap::new();
    if !task.module && (task.ui || !task.name.ends_with(".css")) {
        return Ok(Resource {
            source: input,
            file: File::new(owner.into(), bytes),
            text: "".into(),
            imports,
            contextual,
            observes_images: false,
        });
    }
    let text: Rc<str> = std::str::from_utf8(&bytes)
        .map_err(|_| {
            task.at
                .error("NB2005", format!("Expected UTF-8 in {}", task.name))
        })?
        .into();
    let mut chain = task.at.origin.chain.clone();
    chain.push(task.name.clone());
    let source = Location {
        origin: Rc::new(Origin {
            file: task.name.clone(),
            input: text.clone(),
            chain,
        }),
        offset: 0,
    };
    let mut link = |raw: &str, offset: usize, module: bool| -> CompileResult<String> {
        if paths::external(raw) {
            return Ok(raw.to_owned());
        }
        let at = Location {
            offset,
            origin: source.origin.clone(),
        };
        let (path, tail) = paths::split_url(raw);
        if module && path == "@netba/options" {
            contextual = true;
            let config = options.ok_or_else(|| at.error("NB3002", "No options on this page"))?;
            let url = paths::module_path(dest, config) + tail;
            edges.insert(url.clone(), config.to_owned());
            return Ok(url);
        }
        let package = path.strip_prefix("@netba/ui/").filter(|_| module);
        let name = if let Some(pkg) = package {
            cfg.library(pkg, &at)?
        } else {
            if module && !path.starts_with('.') {
                return Err(at.error("NB2003", "Use a relative ES module or @netba/ui entry"));
            }
            paths::dependency(&task.name, path, &at)?
        };
        let ui = task.ui || package.is_some();
        let target = destination(&name, ui, module);
        let url = if module {
            paths::module_path(dest, &target) + tail
        } else if dest == task.name && target == name {
            raw.to_owned()
        } else {
            paths::url(dest, &target, "") + tail
        };
        edges.insert(url.clone(), target);
        imports.push(Reference {
            name,
            module,
            ui,
            offset,
        });
        Ok(url)
    };
    let mut observes_images = false;
    let mut file = if task.module {
        transform::javascript(
            &source,
            owner.into(),
            cfg.settings.minify,
            cfg.settings.js_mode == "shared",
            &mut link,
        )?
    } else {
        let (css, observes, sheet) = transform::css_tree(
            &source,
            cfg.settings.minify,
            Some(&mut |raw, at| link(raw, at, false)),
            None,
        )?;
        observes_images = observes;
        let mut file = File::new(owner.into(), css);
        if private {
            file.private_sheet = Some(Rc::new(sheet));
        }
        file
    };
    if let Some(script) = file.module.as_mut() {
        Rc::get_mut(script).unwrap().edges = edges;
    }
    if task.ui {
        let hash = super::digest(&bytes);
        if let Some((start, verified)) = initial
            && let Some(stamp) = output::initial_ui(&info, &hash, *start)
        {
            verified.insert(task.name.clone(), stamp);
        }
        file.ui_input = Some(hash);
    }
    Ok(Resource {
        source: input,
        file,
        text,
        imports,
        contextual,
        observes_images,
    })
}

pub(super) fn head(root: &mut Node) -> Option<&mut Node> {
    root.children
        .iter_mut()
        .find(|n| n.tag == "html")?
        .children
        .iter_mut()
        .find(|n| n.tag == "head")
}

fn inject(root: &mut Node, nodes: Vec<Node>) {
    if let Some(head) = head(root) {
        let i = head
            .children
            .iter()
            .position(|n| matches!(n.tag.as_str(), "link" | "style" | "script"))
            .unwrap_or(head.children.len());
        head.children.splice(i..i, nodes);
    } else {
        root.children.splice(0..0, nodes);
    }
}

pub(super) struct Generated {
    pub files: Files,
    pub originals: Files,
    pub styles: Option<Selection>,
    pub scripts: IndexSet<String>,
    pub preserve_modules: bool,
    pub usage: super::graph::Usage,
    pub hints: bool,
}

pub(super) fn generate(
    cfg: &Config,
    entries: &IndexMap<String, String>,
    cache: &mut Resources<'_>,
    mut inputs: Option<&mut super::restart::Inputs>,
    root: &mut Node,
    compiled: &CompiledHtml,
    page: &mut PageRecord,
) -> CompileResult<Generated> {
    let mut files = Files::new();
    let mut integrity = IndexSet::new();
    let mut originals = Files::new();
    let mut scripts = IndexSet::new();
    let mut entry_urls = HashMap::new();
    let mut preserve_modules = false;
    let mut pending = Queue::default();
    let mut usage = super::graph::Usage::default();
    let mut injected = vec![];
    let out = &page.html;
    let s = &cfg.settings;
    let stem = out.rsplit_once('.').unwrap().0;
    let options = format!("{stem}.options.js");
    let has_options = !compiled.options.is_empty();
    if has_options {
        let mut code = String::new();
        for (symbol, value) in &compiled.options {
            writeln!(
                code,
                "export const {symbol} = {};",
                serde_json::to_string_pretty(value).unwrap()
            )
            .unwrap();
        }
        files.insert(
            options.clone(),
            generated(code, format!("{out}:options"), &root.at, cfg)?,
        );
        page.assets
            .insert(options.clone(), "application-owned static options".into());
    }
    if !s.manual && !compiled.actions.is_empty() {
        // Initializers are compiler-owned. The same binding plan has identical
        // imports relative to _netba on every page. Public entries keep their URLs.
        let shared = s.max_compress && s.js_mode == "shared" && cfg.single.is_none();
        let mut file = if shared {
            "_netba/init.js".into()
        } else {
            format!("{stem}.init.js")
        };
        let code = initializer(cfg, compiled, &mut pending, &root.at, &file)?;
        let owner = if shared {
            let key = super::digest(code.as_bytes());
            file = format!("_netba/{}.js", &key[..12]);
            format!("init:{key}")
        } else {
            format!("{out}:init")
        };
        scripts.insert(file.clone());
        let mut init = generated(code, owner, &root.at, cfg)?;
        if let Some(script) = init.module.as_mut() {
            let script = Rc::get_mut(script).unwrap();
            for item in &script.tree.body {
                if let Some(raw) = item
                    .as_module_decl()
                    .and_then(super::chunks::source)
                    .and_then(|s| s.value.as_str())
                {
                    script
                        .edges
                        .insert(raw.into(), paths::dependency(&file, raw, &root.at)?);
                }
            }
        }
        files.insert(file.clone(), init);
        page.assets
            .insert(file.clone(), "interaction bindings".into());
        injected.push(root.element(
            "script",
            &[
                ("type", "module"),
                ("src", &paths::url(out, &file, &s.base)),
            ],
            vec![],
        ));
        page.script_free = false;
    }
    for name in &s.modules {
        scripts.insert(pending.request(
            &cfg.library(name, &root.at)?,
            true,
            true,
            "explicit module",
            &root.at,
        )?);
    }
    for name in &s.extra {
        let module = [".js", ".cjs", ".mjs", ".ts", ".mts"]
            .iter()
            .any(|ext| name.ends_with(ext));
        let dest = pending.request(name, false, module, "explicit asset", &root.at)?;
        if module {
            scripts.insert(dest);
        } else {
            usage.fixed(&dest);
        }
    }
    let selection = Selection::collect(cfg, root, compiled)?;
    // URL variants are distinct browser modules even when they share one
    // output path. Inlining a dependency into both would run it twice.
    let mut entry = |dest: &str, tail: &str| {
        let first = entry_urls
            .entry(dest.to_owned())
            .or_insert_with(|| tail.to_owned());
        preserve_modules |= first != tail;
        scripts.insert(dest.to_owned());
    };
    // Only a complete HTML document with ordinary local module entries
    // provides a reliable preload root. Never speculate about import maps,
    // author preloads, credentials, inline code or non-rendered templates.
    // Shared component initializers already coalesce imports across pages.
    // Repeating their preload list on each page hurts warm navigation.
    let mut hints = s.max_compress
        && s.minify
        && s.js_mode == "shared"
        && s.modules.is_empty()
        && s.extra.is_empty()
        && !has_options
        && compiled.actions.is_empty()
        && cfg.single.is_none()
        && !super::ssr::is_template(&page.entry)
        && head(root).is_some();
    let mut protected = false;
    root.visit(&mut |n| {
        protected |= super::markup::protected(n);
        Ok(())
    })?;
    root.visit(&mut |node| {
        if node.tag == "base" {
            return Err(node
                .at
                .error("NB1004", "Configure base instead of an HTML base element"));
        }
        if node.tag == "script" {
            page.script_free = false;
        }
        let is_module = node.tag == "script"
            && node
                .attr("type")
                .is_some_and(|v| v.eq_ignore_ascii_case("module"));
        let preload = node.tag == "link"
            && node.attr("rel").is_some_and(|rel| {
                rel.split_ascii_whitespace()
                    .any(|token| token.eq_ignore_ascii_case("modulepreload"))
            });
        if hints {
            hints = !preload
                && !(node.tag == "link"
                    && node
                        .attr("as")
                        .is_some_and(|a| a.eq_ignore_ascii_case("script")))
                && !matches!(node.tag.as_str(), "template" | "noscript")
                && (node.tag != "script"
                    || is_module
                        && !node.foreign
                        && node
                            .attrs
                            .iter()
                            .all(|(name, _)| matches!(name.as_str(), "type" | "src"))
                        && node.attr("src").is_some_and(|url| {
                            !url.is_empty()
                                && !paths::external(url)
                                && !url.contains(['?', '#', '{'])
                        }));
        }
        let exact = node.has("integrity");
        if !protected && !node.foreign {
            let mut resolve = |raw: &str, module: bool| {
                if raw.is_empty() || paths::external(raw) {
                    return Ok(raw.to_owned());
                }
                let (path, tail) = paths::split_url(raw);
                let package = path.strip_prefix("@netba/ui/").filter(|_| module);
                let dest = if module && path == "@netba/options" {
                    if !has_options {
                        return Err(node.at.error("NB3002", "No options on this page"));
                    }
                    options.clone()
                } else {
                    let name = if let Some(pkg) = package {
                        cfg.library(pkg, &node.at)?
                    } else if module && !path.starts_with('.') {
                        return Ok(raw.to_owned());
                    } else {
                        paths::dependency(&node.at.origin.file, path, &node.at)?
                    };
                    pending.request(
                        &name,
                        package.is_some(),
                        module,
                        "inline reference",
                        &node.at,
                    )?
                };
                if module {
                    entry(&dest, tail);
                } else {
                    usage.fixed(&dest);
                }
                Ok(if module && s.base.is_empty() {
                    paths::module_path(out, &dest)
                } else {
                    paths::url(out, &dest, &s.base)
                } + tail)
            };
            if (is_module && !node.has("src")
                || node.tag == "style"
                    && node
                        .attr("type")
                        .is_none_or(|v| v.eq_ignore_ascii_case("text/css")))
                && let [child] = node.children.as_mut_slice()
                && child.tag == "#text"
            {
                inline(
                    &mut child.text,
                    is_module,
                    false,
                    &node.at,
                    &mut |raw, _, script| resolve(raw, script),
                )?;
            }
            for (key, value) in &mut node.attrs {
                if key == "style" {
                    inline(value, false, true, &node.at, &mut |raw, _, _| {
                        resolve(raw, false)
                    })?;
                }
            }
        }
        let eager = node.tag == "img"
            && node.attrs.iter().all(|(name, _)| {
                matches!(
                    name.as_str(),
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
            });
        for (key, value) in &mut node.attrs {
            let module = is_module && key == "src" || preload && key == "href";
            let mut rewrite = |raw: &str| -> CompileResult<String> {
                if raw.is_empty() || paths::external(raw) || raw.contains("{{") {
                    return Ok(raw.into());
                }
                let (path, tail) = paths::split_url(raw);
                let name = paths::dependency(&node.at.origin.file, path, &node.at)?;
                if let Some(dest) = entries.get(&name) {
                    page.links.push(name);
                    return Ok(paths::url(out, dest, &s.base) + tail);
                }
                if let Some(stem) = name.strip_suffix(".html") {
                    let template = format!("{stem}.nbhtml");
                    if let Some(dest) = entries.get(&template) {
                        page.links.push(template);
                        return Ok(paths::url(out, dest, &s.base) + tail);
                    }
                }
                if paths::is_html(path) {
                    return Err(node
                        .at
                        .error("NB2001", format!("Unknown entry page {name}")));
                }
                if node.tag == "a"
                    && (std::path::Path::new(&name).extension().is_none() || path.ends_with('/'))
                {
                    return Ok(raw.into());
                }
                let why = format!("{} in {}", node.tag, node.at.origin.file);
                let dest = pending.request(&name, false, module, &why, &node.at)?;
                if exact && (module || name.ends_with(".css")) {
                    integrity.insert(dest.clone());
                }
                if module {
                    entry(&dest, tail);
                } else if eager && key == "src" && tail.is_empty() {
                    usage.image(&dest);
                } else {
                    usage.fixed(&dest);
                }
                Ok(paths::url(out, &dest, &s.base) + tail)
            };
            attribute(&node.tag, key, value, &mut rewrite)?;
        }
        Ok(())
    })?;
    let style = if let Some(used) = selection {
        let used = used.with_groups(cfg);
        let path = used.path(cfg);
        page.assets.insert(path.clone(), used.reason());
        path
    } else {
        pending.request(
            super::styles::full_name(cfg),
            true,
            false,
            "full CSS for scoped, native and dynamically rendered classes",
            &root.at,
        )?
    };
    injected.insert(
        0,
        root.element(
            "link",
            &[
                ("rel", "stylesheet"),
                ("href", &paths::url(out, &style, &s.base)),
            ],
            vec![],
        ),
    );
    inject(root, injected);

    let private = cfg.settings.max_compress && super::private_names::prefix(root).is_some();
    // Breadth-first discovery preserves the first reason and terminates on module cycles.
    let mut index = 0;
    while let Some((dest, task)) = pending.0.get_index(index) {
        index += 1;
        let dest = dest.clone();
        let task = task.clone();
        if !task.ui {
            page.dependencies.push(task.name.clone());
        }
        let owner = format!(
            "{}:{}:{}",
            if task.ui { "ui" } else { "src" },
            task.name,
            if task.module { "module" } else { "file" }
        );
        let cached = cache.get(&owner).cloned();
        if let Some(stats) = cache.analysis.as_mut() {
            stats.cache.resource_requests += 1;
            stats.cache.resource_hits += usize::from(cached.is_some());
        }
        let resource = if let Some(cached) = cached {
            cached
        } else {
            let res = Rc::new(load(
                cfg,
                &task,
                &dest,
                &owner,
                has_options.then_some(options.as_str()),
                private,
                cache.initial.as_mut(),
            )?);
            // Record the exact input even for page-specific @netba/options
            // imports. Only the transformed module is unsafe to share.
            if !task.ui
                && let Some(inputs) = inputs.as_deref_mut()
            {
                let hash = if task.module || task.name.ends_with(".css") {
                    super::digest(res.text.as_bytes())
                } else {
                    res.file.hash.clone()
                };
                inputs.record(&task.name, hash);
            }
            if !res.contextual {
                cache.fresh.insert(owner, res.clone());
            }
            res
        };
        if let Some(stats) = cache.analysis.as_mut()
            && dest.ends_with(".css")
        {
            stats.dependencies.entry(dest.clone()).or_insert_with(|| {
                resource
                    .imports
                    .iter()
                    .map(|r| destination(&r.name, r.ui, r.module))
                    .collect()
            });
        }
        if resource.observes_images {
            usage.pin_images();
        }
        if integrity.contains(&dest) {
            // Keep the same bytes for every consumer of a URL with subresource
            // integrity. Rewriting a TS or package import would invalidate it.
            if task.name != dest
                || resource.contextual
                || (task.module
                    && resource
                        .imports
                        .iter()
                        .any(|r| r.ui || destination(&r.name, false, r.module) != r.name))
            {
                return Err(task
                    .at
                    .error("NB2005", "Integrity requires browser-ready assets"));
            }
            originals.insert(
                dest.clone(),
                File::new(resource.file.owner.clone(), resource.text.as_bytes()),
            );
        }
        if !resource.imports.is_empty() {
            let mut chain = task.at.origin.chain.clone();
            chain.push(task.name.clone());
            let origin = Rc::new(Origin {
                file: task.name,
                input: resource.text.clone(),
                chain,
            });
            for dep in &resource.imports {
                let at = Location {
                    offset: dep.offset,
                    origin: origin.clone(),
                };
                let imported = pending.request(
                    &dep.name,
                    dep.ui,
                    dep.module,
                    &format!("imported by {dest}"),
                    &at,
                )?;
                if !dep.module {
                    usage.fixed(&imported);
                } else if entry_urls
                    .get(&imported)
                    .is_some_and(|tail| !tail.is_empty())
                {
                    preserve_modules = true;
                }
            }
        }
        if files.insert(dest.clone(), resource.file.clone()).is_some() {
            return Err(task.at.error("NB5001", format!("Conflicting asset {dest}")));
        }
        page.assets.insert(dest, task.why);
    }
    if has_options {
        scripts.insert(options);
    }
    Ok(Generated {
        files,
        originals,
        usage,
        styles: selection,
        hints: hints && !protected && !scripts.is_empty() && !preserve_modules,
        scripts,
        preserve_modules,
    })
}
