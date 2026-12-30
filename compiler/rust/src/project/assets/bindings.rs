//! Generate native controller calls and their module imports.
use super::{Config, File, Queue, paths, transform};
use crate::{
    Action, CompileResult, CompiledHtml,
    html::{Location, Origin},
};
use indexmap::IndexMap;
use std::rc::Rc;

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

pub(super) fn initializer(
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

pub(super) fn generated(
    source: String,
    owner: String,
    at: &Location,
    cfg: &Config,
) -> CompileResult<File> {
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
        &mut |s, _, _| Ok(s.into()),
    )
}
