use super::{Config, File, Files, Module, PageRecord, paths, styles::Selection, transform};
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

fn destination(name: &str, ui: bool) -> String {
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
        let dest = destination(name, ui);
        if let Some(prev) = self.0.get(&dest) {
            if prev.ui != ui || prev.module != module {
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

fn generated(source: String, owner: String, at: &Location, minify: bool) -> CompileResult<File> {
    let bytes = if minify {
        transform::javascript(
            &Location {
                offset: 0,
                origin: Rc::new(Origin {
                    file: owner.clone(),
                    input: source.into(),
                    chain: at.origin.chain.clone(),
                }),
            },
            true,
            &mut |raw, _| Ok(raw.into()),
        )?
    } else {
        source.into_bytes()
    };
    let mut file = File::new(owner, bytes);
    file.module = Some(Module::Bundle);
    Ok(file)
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
    file: File,
    text: Rc<str>,
    imports: Vec<Reference>,
    contextual: bool,
}

fn load(
    cfg: &Config,
    task: &Task,
    dest: &str,
    owner: &str,
    options: Option<&str>,
) -> CompileResult<Resource> {
    let root = if task.ui { &cfg.dist } else { &cfg.src };
    let bytes = paths::read(root, &task.name, &task.at)?;
    let mut imports = vec![];
    let mut contextual = false;
    if !task.module && (task.ui || !task.name.ends_with(".css")) {
        return Ok(Resource {
            file: File::new(owner.into(), bytes),
            text: "".into(),
            imports,
            contextual,
        });
    }
    let text: Rc<str> = String::from_utf8_lossy(&bytes).as_ref().into();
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
    let mut preserve = false;
    let mut link = |raw: &str, offset: usize| -> CompileResult<String> {
        if paths::external(raw) {
            return Ok(raw.to_owned());
        }
        let at = Location {
            offset,
            origin: source.origin.clone(),
        };
        let (path, tail) = paths::split_url(raw);
        preserve |= task.module && !tail.is_empty();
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
        let url = paths::module_path(dest, &destination(&name, ui)) + tail;
        imports.push(Reference { name, ui, offset });
        Ok(url)
    };
    let output = if task.module {
        transform::javascript(&source, cfg.settings.minify, &mut link)?
    } else {
        transform::css(&source, cfg.settings.minify, Some(&mut link))?
    };
    let mut file = File::new(owner.into(), output);
    if task.module {
        file.module = Some(if preserve {
            Module::Preserve
        } else {
            Module::Bundle
        });
    }
    if task.ui {
        file.ui_input = Some(super::digest(&bytes));
    }
    Ok(Resource {
        file,
        text,
        imports,
        contextual,
    })
}

fn inject(root: &mut Node, nodes: Vec<Node>) {
    if let Some(head) = root
        .children
        .iter_mut()
        .find(|n| n.tag == "html")
        .and_then(|html| html.children.iter_mut().find(|n| n.tag == "head"))
    {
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
    pub styles: Option<Selection>,
    pub scripts: IndexSet<String>,
}

pub(super) fn generate(
    cfg: &Config,
    entries: &IndexMap<String, String>,
    cache: &mut HashMap<String, Rc<Resource>>,
    root: &mut Node,
    compiled: &CompiledHtml,
    page: &mut PageRecord,
) -> CompileResult<Generated> {
    let mut files = Files::new();
    let mut scripts = IndexSet::new();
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
            generated(code, format!("{out}:options"), &root.at, s.minify)?,
        );
        page.assets
            .insert(options.clone(), "application-owned static options".into());
    }
    if !s.manual && !compiled.actions.is_empty() {
        let file = format!("{stem}.init.js");
        scripts.insert(file.clone());
        let code = initializer(cfg, compiled, &mut pending, &root.at, &file)?;
        files.insert(
            file.clone(),
            generated(code, format!("{out}:init"), &root.at, s.minify)?,
        );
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
        let module = [".js", ".cjs", ".mjs"]
            .iter()
            .any(|ext| name.ends_with(ext));
        let dest = pending.request(name, false, module, "explicit asset", &root.at)?;
        if module {
            scripts.insert(dest);
        }
    }
    let selection = Selection::collect(cfg, root, compiled)?;
    root.visit(&mut |node| {
        if node.tag == "base" {
            return Err(node
                .at
                .error("NB1004", "Configure base instead of an HTML base element"));
        }
        if node.tag == "script" {
            page.script_free = false;
        }
        let is_module = node.tag == "script" && node.attr("type") == Some("module");
        for (key, value) in &mut node.attrs {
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
                let dest = pending.request(&name, false, is_module, &why, &node.at)?;
                if is_module {
                    scripts.insert(dest.clone());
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
        let path = used.path(cfg);
        page.assets.insert(path.clone(), used.reason());
        path
    } else {
        pending.request(
            if s.minify {
                "netbaui.min.css"
            } else {
                "netbaui.css"
            },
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
            )?);
            if !res.contextual {
                cache.insert(owner, res.clone());
            }
            res
        };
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
                pending.request(
                    &dep.name,
                    dep.ui,
                    task.module,
                    &format!("imported by {dest}"),
                    &at,
                )?;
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
        styles: selection,
        scripts,
    })
}
