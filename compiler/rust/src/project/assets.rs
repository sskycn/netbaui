use super::{Config, File, Files, PageRecord, output, paths, styles::Selection, transform};
use crate::{
    Action, CompileResult, CompiledHtml,
    html::{Location, Node, Origin},
};
use indexmap::{IndexMap, IndexSet};
use std::{collections::HashMap, fmt::Write, rc::Rc};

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

// Use a counter only if it reproduces every ID exactly. Custom IDs, leading
// zeros and gaps must survive the same way as a single explicit lookup.
fn hosts(group: &[Action]) -> (String, String) {
    if group.len() == 1 {
        return (String::new(), serde_json::to_string(&group[0].id).unwrap());
    }
    if let Some(start) = group[0]
        .id
        .strip_prefix("nb-")
        .and_then(|s| s.parse::<u32>().ok())
        && let Ok(count) = u32::try_from(group.len())
        && let Some(end) = start.checked_add(count)
        && group
            .iter()
            .zip(start..end)
            .all(|(action, i)| action.id == format!("nb-{i}"))
    {
        return (
            format!("for (let i = {start}; i < {end}; i++) "),
            r#""nb-" + i"#.into(),
        );
    }
    let ids: Vec<_> = group.iter().map(|a| &a.id).collect();
    let ids = serde_json::to_string(&ids).unwrap();
    (format!("for (const id of {ids}) "), "id".to_owned())
}

fn initializer(
    cfg: &Config,
    page: &CompiledHtml,
    queue: &mut Queue,
    at: &Location,
    file: &str,
) -> CompileResult<String> {
    let mut imports = IndexMap::new();
    let mut calls = vec![];
    let mut scan = false;
    let mut import =
        |module: &str, symbol: &str, imports: &mut IndexMap<String, String>| -> CompileResult<()> {
            let dest = queue.request(module, true, true, "native interaction", at)?;
            let path = paths::module_path(file, &dest);
            imports.insert(
                module.into(),
                format!(r#"import {{ {symbol} }} from "{path}";"#),
            );
            Ok(())
        };
    let toggle = |kind: &str| matches!(kind, "dialog" | "drawer" | "collapse");
    // Only combine adjacent identical operations. Each lookup must still run
    // after the previous initializer, which may have changed the DOM.
    let groups = || {
        page.actions
            .chunk_by(|a, b| cfg.settings.minify && a.kind == b.kind && a.target == b.target)
    };
    let repeated = groups()
        .filter(|group| toggle(&group[0].kind))
        .nth(1)
        .is_some();
    let lookup =
        if cfg.settings.minify && cfg.settings.asset_mode == "auto" && groups().nth(1).is_some() {
            calls.push("const byId = id => document.getElementById(id);".into());
            "byId"
        } else {
            "document.getElementById"
        };
    const LISTENER: &str = ".addEventListener(\"click\", event => {\n  if (event.defaultPrevented || event.currentTarget.matches(\":disabled,[aria-disabled=true]\")) return;\n  event.preventDefault();\n  ";
    for group in groups() {
        let action = &group[0];
        let kind = action.kind.as_str();
        if cfg.settings.asset_mode == "full" && !matches!(kind, "app" | "menu") {
            scan = true;
            continue;
        }
        let (prefix, id) = hosts(group);
        let host = format!("{lookup}({id})");
        if matches!(kind, "app" | "menu") {
            let (module, factory) = if kind == "app" {
                ("components/app-layout.js", "createAppLayout")
            } else {
                ("components/menu.js", "createMenu")
            };
            import(module, factory, &mut imports)?;
            calls.push(format!("{prefix}{factory}({host});"));
        } else {
            import(&format!("components/{kind}.js"), kind, &mut imports)?;
            if toggle(kind) {
                let target = serde_json::to_string(&action.target).unwrap();
                if repeated {
                    imports.entry("bind".to_owned()).or_insert_with(||format!("function bind(host, component, target) {{\n  host{LISTENER}component.init(target).toggle(event.currentTarget, \"trigger\");\n  }});\n}}"));
                    calls.push(format!("{prefix}bind({host}, {kind}, {target});"));
                } else {
                    calls.push(format!("{prefix}{host}{LISTENER}{kind}.init({target}).toggle(event.currentTarget, \"trigger\");\n}});"));
                }
            } else {
                calls.push(format!("{prefix}{kind}.init({host});"));
            }
        }
    }
    if scan {
        import("declarative.js", "init", &mut imports)?;
        calls.insert(0, "init(document);".into());
    }
    Ok(format!(
        "{}\n\n{}\n",
        imports.into_values().collect::<Vec<_>>().join("\n"),
        calls.join("\n")
    ))
}

fn generated(source: String, owner: String, at: &Location, cfg: &Config) -> CompileResult<File> {
    let loc = Location {
        offset: 0,
        origin: Rc::new(Origin {
            file: owner.clone(),
            input: source.into(),
            chain: at.origin.chain.clone(),
        }),
    };
    transform::javascript(
        &loc,
        owner,
        cfg.settings.minify,
        cfg.settings.js_mode == "shared",
        &mut |s, _| Ok(s.into()),
    )
}

fn srcset(
    value: &str,
    mut rewrite: impl FnMut(&str) -> CompileResult<String>,
) -> CompileResult<String> {
    // A comma in a data URI is part of the URL. Descriptors end at the next comma.
    let mut list = vec![];
    let mut rest = value.trim();
    while !rest.is_empty() {
        let (token, tail) = rest.split_at(rest.find(char::is_whitespace).unwrap_or(rest.len()));
        if let Some(raw) = token.strip_suffix(',') {
            list.push(rewrite(raw)?);
            rest = tail.trim_start();
        } else {
            let (descriptor, next) = tail.split_once(',').unwrap_or((tail, ""));
            list.push(rewrite(token)? + descriptor);
            rest = next.trim_start();
        }
    }
    Ok(list.join(", "))
}

struct Reference {
    name: String,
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
}

// Borrow the verified cache without cloning every key and Rc on each edit.
// Only reachable resources will be retained by the published graph.
pub(super) struct Resources<'a> {
    previous: Option<&'a HashMap<String, Rc<Resource>>>,
    fresh: HashMap<String, Rc<Resource>>,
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
        }
    }

    // Only hashes of the original inputs leave this build. Capture them
    // from the exact reads used for transformation, never a later stat.
    pub(super) fn fingerprint(&self, inputs: &mut super::restart::Inputs) {
        for resource in self.fresh.values() {
            if let Some(name) = &resource.source {
                let hash = if resource.file.owner.ends_with(":module")
                    || name.extension().is_some_and(|s| s == "css")
                {
                    super::digest(resource.text.as_bytes())
                } else {
                    resource.file.hash.clone()
                };
                inputs.record(name.to_str().unwrap(), hash);
            }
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
    initial: Option<&mut (std::time::SystemTime, &mut output::Verified)>,
) -> CompileResult<Resource> {
    let root = if task.ui { &cfg.dist } else { &cfg.src };
    let (bytes, info) = paths::read_input(root, &task.name, &task.at)?;
    let input = (!task.ui).then(|| task.name.clone().into());
    let mut imports = vec![];
    let mut contextual = false;
    if !task.module && (task.ui || !task.name.ends_with(".css")) {
        return Ok(Resource {
            source: input,
            file: File::new(owner.into(), bytes),
            text: "".into(),
            imports,
            contextual,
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
    let mut link = |raw: &str, offset: usize| -> CompileResult<String> {
        if paths::external(raw) {
            return Ok(raw.to_owned());
        }
        let at = Location {
            offset,
            origin: source.origin.clone(),
        };
        let (path, tail) = paths::split_url(raw);
        if task.module && path == "@netba/options" {
            contextual = true;
            let config = options.ok_or_else(|| at.error("NB3002", "No options on this page"))?;
            return Ok(paths::module_path(dest, config) + tail);
        }
        let package = path.strip_prefix("@netba/ui/").filter(|_| task.module);
        let name = if let Some(pkg) = package {
            cfg.library(pkg, &at)?
        } else {
            if task.module && !path.starts_with('.') {
                return Err(at.error("NB2003", "Use a relative ES module or @netba/ui entry"));
            }
            paths::dependency(&task.name, path, &at)?
        };
        let ui = task.ui || package.is_some();
        let target = destination(&name, ui, task.module);
        let url = if task.module {
            paths::module_path(dest, &target) + tail
        } else if dest == task.name && target == name {
            raw.to_owned()
        } else {
            paths::url(dest, &target, "") + tail
        };
        imports.push(Reference { name, ui, offset });
        Ok(url)
    };
    let mut file = if task.module {
        transform::javascript(
            &source,
            owner.into(),
            cfg.settings.minify,
            cfg.settings.js_mode == "shared",
            &mut link,
        )?
    } else {
        File::new(
            owner.into(),
            transform::css(&source, cfg.settings.minify, Some(&mut link), None)?,
        )
    };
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
    pub hints: bool,
}

// Resolve inline URLs at the layout or fragment where they were authored.
// Keep unrelated text verbatim until the HTML optimization pass.
fn inline(
    text: &mut String,
    module: bool,
    attribute: bool,
    at: &Location,
    link: &mut transform::Link<'_>,
) -> CompileResult<()> {
    if text.contains("{{") || text.contains("{%") {
        return Ok(());
    }
    if module {
        if !text.contains("import") && !text.contains("export") {
            return Ok(());
        }
    } else if !text.as_bytes().contains(&b'\\')
        && !text.to_ascii_lowercase().contains("url(")
        && !text.contains('@')
        && !text.to_ascii_lowercase().contains("image-set(")
    {
        return Ok(());
    }
    let css;
    let input = if attribute {
        css = format!("a{{{text}}}");
        &css
    } else {
        &*text
    };
    let source = transform::location(&at.origin.file, input);
    let mut changed = false;
    let mut rewrite = |url: &str, offset| {
        let replacement = link(url, offset)?;
        changed |= replacement != url;
        Ok(replacement)
    };
    let code = if module {
        let result = transform::javascript(&source, "inline".into(), false, false, &mut rewrite)?;
        if !changed {
            return Ok(());
        }
        std::str::from_utf8(&result.data).unwrap().to_owned()
    } else {
        let mut sheet = transform::stylesheet(&source, Some(&mut rewrite), None)?;
        if !changed {
            return Ok(());
        }
        transform::print_css(&mut sheet, false)
    };
    if attribute {
        let Some((_, block)) = code.split_once('{') else {
            return Ok(());
        };
        *text = block
            .trim_end()
            .strip_suffix('}')
            .unwrap_or(block)
            .trim()
            .to_owned();
    } else {
        if code
            .to_ascii_lowercase()
            .contains(if module { "</script" } else { "</style" })
        {
            return Err(at.error("NB2005", "Use an external asset for this inline reference"));
        }
        *text = code;
    }
    Ok(())
}

pub(super) fn generate(
    cfg: &Config,
    entries: &IndexMap<String, String>,
    cache: &mut Resources<'_>,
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
        files.insert(file.clone(), generated(code, owner, &root.at, cfg)?);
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
                    &mut |raw, _| resolve(raw, is_module),
                )?;
            }
            for (key, value) in &mut node.attrs {
                if key == "style" {
                    inline(value, false, true, &node.at, &mut |raw, _| {
                        resolve(raw, false)
                    })?;
                }
            }
        }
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
                }
                Ok(paths::url(out, &dest, &s.base) + tail)
            };
            match key.as_str() {
                "srcset" => *value = srcset(value, rewrite)?,
                "href" | "src" | "poster" | "xlink:href" => *value = rewrite(value)?,
                _ => (),
            }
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
        let resource = if let Some(cached) = cache.get(&owner) {
            cached.clone()
        } else {
            let res = Rc::new(load(
                cfg,
                &task,
                &dest,
                &owner,
                has_options.then_some(options.as_str()),
                cache.initial.as_mut(),
            )?);
            if !res.contextual {
                cache.fresh.insert(owner, res.clone());
            }
            res
        };
        if integrity.contains(&dest) {
            // Keep the same bytes for every consumer of a URL with subresource
            // integrity. Rewriting a TS or package import would invalidate it.
            if task.name != dest
                || resource.contextual
                || (task.module
                    && resource
                        .imports
                        .iter()
                        .any(|r| r.ui || destination(&r.name, false, true) != r.name))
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
                    task.module,
                    &format!("imported by {dest}"),
                    &at,
                )?;
                if task.module
                    && entry_urls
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
        styles: selection,
        hints: hints && !protected && !scripts.is_empty() && !preserve_modules,
        scripts,
        preserve_modules,
    })
}
