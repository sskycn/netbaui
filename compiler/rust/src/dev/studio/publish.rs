//! Offline publication uses the same renderer, source guards and staged
//! compiler checks as Studio. This command never executes project scripts.
use super::{
    Result, content, links, recovery,
    store::{Workspace, hash, target},
    work,
};
use netbaui_compiler::{BuildRequest, Project, ProjectOptions};
use serde_json::{Value, json};
use std::{collections::BTreeSet, fs, process::ExitCode};

fn pretty(v: &Value) -> Result<String> {
    serde_json::to_string_pretty(v)
        .map(|s| s + "\n")
        .map_err(|e| e.to_string())
}

fn read(ws: &Workspace, entry: &str) -> Result<String> {
    work::source(ws, entry)?.ok_or_else(|| format!("Missing source: {entry}"))
}

// A Studio delivery must not silently bypass a changed Markdown collection.
// The UI owns review. The CLI can apply the same refresh non-interactively.
pub(super) fn ensure_current(ws: &Workspace) -> Result<()> {
    let Some(text) = work::source(ws, "application.json")? else {
        return Ok(());
    };
    let app: Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    if app.get("generated").is_none() {
        return Ok(());
    }
    let raw = read(ws, "application.routes.json")?;
    let routes: Value = serde_json::from_str(&raw).map_err(|e| e.to_string())?;
    validate_routes(routes["routes"].as_array().ok_or("Invalid route list")?)?;
    if app["template"] == "inventory" || app.get("collection").is_none() {
        return Ok(());
    }
    let site = serde_json::from_value(app.clone()).map_err(|e| e.to_string())?;
    let (docs, _) = articles(ws)?;
    let files = content::render(&site, &docs)?;
    let old: BTreeSet<String> =
        serde_json::from_value(app["collection"].clone()).map_err(|e| e.to_string())?;
    if old != files.keys().cloned().collect() {
        return Err("内容集合已变化，请先生成并审阅或运行 publish".into());
    }
    for (entry, expected) in files {
        if work::source(ws, &entry)?.as_ref() != Some(&expected) {
            return Err(format!(
                "待发布内容或页面已变化 · {entry}，请先审阅或运行 publish"
            ));
        }
    }
    Ok(())
}
type Articles = (Vec<String>, Vec<(String, String)>);
fn articles(ws: &Workspace) -> Result<Articles> {
    let mut docs = vec![];
    let mut inputs = vec![];
    for (entry, dir) in work::walk(ws, "content", true)? {
        if !dir
            && entry.starts_with("content/")
            && entry.ends_with(".md")
            && !entry[8..].contains('/')
        {
            let text = read(ws, &entry)?;
            inputs.push((format!("{}/{entry}", ws.src), hash(&text)));
            docs.push(text);
        }
    }
    Ok((docs, inputs))
}

pub(crate) fn run(
    options: ProjectOptions,
    write: bool,
    structured: bool,
    deep: bool,
) -> Result<ExitCode> {
    let write = write || deep;
    let ws = Workspace::open(&options)?;
    if deep && work::source(&ws, "application.json")?.is_none() {
        if work::source(&ws, "application.routes.json")?.is_some() {
            return Err("Found routes without application.json".into());
        }
        let report = Project::production(options.clone())
            .and_then(|p| p.build_once(BuildRequest::Full))
            .map_err(|e| e.to_string())?;
        Project::production(options)
            .and_then(Project::verify)
            .map_err(|e| e.to_string())?;
        if structured {
            println!(
                "{}",
                json!({"changes":[],"write":true,"rebuilt":report.rebuilt,"verified":true})
            );
        } else {
            println!(
                "Deep check passed, {} page(s) rebuilt",
                report.rebuilt.len()
            );
        }
        return Ok(ExitCode::SUCCESS);
    }
    let config = read(&ws, "application.json")?;
    let mut app: Value = serde_json::from_str(&config).map_err(|e| e.to_string())?;
    let site = serde_json::from_value(app.clone()).map_err(|e| e.to_string())?;
    let inventory = deep && app["template"] == "inventory";
    let old: BTreeSet<String> = if inventory {
        BTreeSet::new()
    } else {
        serde_json::from_value(app["collection"].clone())
            .map_err(|_| "Regenerate the collection in Studio once to establish ownership")?
    };
    let (docs, mut inputs) = if inventory {
        Default::default()
    } else {
        articles(&ws)?
    };
    let mut files = if inventory {
        Default::default()
    } else {
        content::render(&site, &docs)?
    };
    let mut retire = Vec::new();
    for entry in old.iter().filter(|k| !files.contains_key(*k)) {
        if !entry.starts_with("pages/") || !entry.ends_with(".html") {
            return Err(format!("Unexpected collection entry {entry}"));
        }
        if work::source(&ws, entry)?.is_some() {
            retire.push(entry.clone());
        }
        app["generated"]
            .as_object_mut()
            .ok_or("Missing ownership")?
            .remove(entry);
    }
    if !inventory {
        app["collection"] = json!(files.keys().collect::<Vec<_>>());
    }
    let manifest = "application.routes.json";
    let mut routes: Value =
        serde_json::from_str(&read(&ws, manifest)?).map_err(|e| e.to_string())?;
    let entries = routes["routes"]
        .as_array_mut()
        .ok_or("Invalid route list")?;
    entries.retain(|r| !old.contains(&format!("pages/{}", r["file"].as_str().unwrap_or_default())));
    let mut reserved = BTreeSet::new();
    for r in entries.iter() {
        let path = r["path"].as_str().ok_or("Invalid route")?;
        reserved.insert(path.trim_end_matches('/').to_lowercase());
        reserved.insert(
            format!("/{}", r["file"].as_str().ok_or("Invalid route output")?).to_lowercase(),
        );
    }
    for file in files.keys().filter_map(|k| k.strip_prefix("pages/")) {
        let path = format!("/{file}");
        if reserved.contains(&path) || reserved.contains(path.trim_end_matches(".html")) {
            return Err(format!("Conflicting route {path}"));
        }
        entries.push(json!({"path":path,"file":file,"mode":"static"}));
    }
    if !entries.iter().any(|v| v["file"] == app["entry"]) {
        return Err("Missing application entry".into());
    }
    entries.sort_by_key(|r| {
        if r.get("name").is_some() {
            None
        } else {
            r["file"].as_str().map(str::to_owned)
        }
    });
    if deep {
        validate_routes(entries)?;
        let mut available: BTreeSet<_> = work::walk(&ws, &ws.pages, false)?
            .into_iter()
            .filter(|(_, dir)| !dir)
            .map(|(p, _)| p)
            .filter(|k| !retire.contains(k))
            .collect();
        available.extend(files.keys().cloned());
        for r in entries.iter() {
            let file = r["file"].as_str().ok_or("Missing file")?;
            let path = format!("{}/{file}", ws.pages);
            if !available.contains(&path) && !available.contains(&path.replace(".html", ".nbhtml"))
            {
                return Err(format!("Missing route source: {file}"));
            }
        }
    }
    if !inventory {
        files.insert("sitemap.xml".into(), sitemap(&app, entries)?);
    }
    files.insert(manifest.into(), pretty(&routes)?);
    let mut edits = Vec::new();
    for (entry, text) in files {
        let before = work::source(&ws, &entry)?;
        let digest = before.as_deref().map(hash);
        if digest.is_some() && app["generated"][&entry].as_str() != digest.as_deref() {
            return Err(format!("Preserved edited or unowned file: {entry}"));
        }
        if before.as_deref() != Some(&text) {
            app["generated"][&entry] = json!(hash(&text));
            edits.push(json!({"entry":entry,"digest":digest,"text":text}));
        } else {
            inputs.push((format!("{}/{entry}", ws.src), hash(&text)));
        }
    }
    let updated = if inventory {
        config.clone()
    } else {
        pretty(&app)?
    };
    if updated != config {
        edits.push(json!({"entry":"application.json","digest":hash(&config),"text":updated}));
    }
    let stamp = recovery::current_stamp(&ws)?;
    let paths = edits
        .iter()
        .filter_map(|e| e["entry"].as_str().map(str::to_owned))
        .collect::<Vec<_>>();
    recovery::ensure_clean(&ws, &paths)?;
    let req = json!({"revision":ws.revision,"edits":edits,"retire":retire,"draftStamp":stamp});
    let mut plan = work::review(
        &ws,
        &options,
        &serde_json::to_vec(&req).map_err(|e| e.to_string())?,
        &mut links::Index::default(),
    )?;
    plan.copies.extend(inputs);
    let changes = plan.files();
    let mut rebuilt = Vec::new();
    if write {
        let lock_path = target(&ws.root, ".netbaui/drafts/write.lock")?;
        fs::create_dir_all(lock_path.parent().unwrap()).map_err(|e| e.to_string())?;
        let lock = fs::File::options()
            .create(true)
            .truncate(false)
            .write(true)
            .open(lock_path)
            .map_err(|e| e.to_string())?;
        lock.lock().map_err(|e| e.to_string())?;
        let _guard = recovery::verify(&ws, &stamp)?;
        let mut publish = || {
            rebuilt = Project::production(options.clone())
                .and_then(|p| p.build_once(BuildRequest::Full))
                .map_err(|e| e.to_string())?
                .rebuilt;
            if deep {
                Project::production(options.clone())
                    .and_then(Project::verify)
                    .map_err(|e| e.to_string())?;
            }
            Ok(())
        };
        if changes.is_empty() {
            publish()?;
        } else {
            plan.apply(&Workspace::open(&options)?, publish)?;
        }
    }
    if structured {
        println!(
            "{}",
            json!({"changes":changes,"write":write,"rebuilt":rebuilt,"verified":deep})
        );
    } else {
        if deep {
            println!("Deep check passed");
        }
        for item in &changes {
            println!("{} {}", item["kind"], item["file"]);
        }
        println!(
            "{} change(s), {} page(s) rebuilt",
            changes.len(),
            rebuilt.len()
        );
    }
    Ok(ExitCode::SUCCESS)
}

fn sitemap(app: &Value, entries: &[Value]) -> Result<String> {
    let mut xml = String::from("<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">\n");
    for r in entries {
        let path = r["path"].as_str().ok_or("Invalid route")?;
        if path.contains(':')
            || r["redirect"].as_str().is_some_and(|s| !s.is_empty())
            || matches!(r["file"].as_str(), Some("404.html" | "error.html"))
        {
            continue;
        }
        let loc = format!(
            "{}{path}",
            app["origin"].as_str().ok_or("Missing site origin")?
        );
        xml.push_str(&format!(
            "<url><loc>{}</loc></url>\n",
            super::generate::escape(&loc)
        ));
    }
    Ok(xml + "</urlset>\n")
}

// Follow handwritten pages registered as ordinary static routes. Generated,
// redirected and manually reformatted mappings require explicit review.
pub(super) fn track_page(
    ws: &Workspace,
    plan: &mut super::store::Plan,
    from: &str,
    to: Option<&str>,
) -> Result<()> {
    let prefix = format!("{}/", ws.pages);
    let Some(old) = from.strip_prefix(&prefix) else {
        return Ok(());
    };
    let Some(config) = work::source(ws, "application.json")? else {
        return Ok(());
    };
    let mut app: Value = serde_json::from_str(&config).map_err(|e| e.to_string())?;
    let manifest = "application.routes.json";
    if app["generated"].get(manifest).is_none() {
        return Ok(());
    }
    let raw = read(ws, manifest)?;
    let mut routes: Value = serde_json::from_str(&raw).map_err(|e| e.to_string())?;
    let entries = routes["routes"].as_array_mut().ok_or("Invalid routes")?;
    let mut affected = false;
    let mut next = vec![];
    for mut r in std::mem::take(entries) {
        let file = r["file"].as_str().ok_or("Invalid file")?;
        let key = old.replace(".nbhtml", ".html");
        if file != key && !file.starts_with(&(key.clone() + "/")) {
            next.push(r);
            continue;
        }
        if r["mode"] != "static"
            || r["path"] != format!("/{file}")
            || r.get("name").is_some()
            || app["entry"] == file
            || app["roles"].get(file).is_some()
        {
            return Err(format!("请在应用中调整路由或权限 · {file}"));
        }
        affected = true;
        if let Some(dest) = to {
            let target = dest
                .strip_prefix(&prefix)
                .ok_or("注册页面不能移出页面目录")?;
            let name = format!(
                "{}{}",
                target.replace(".nbhtml", ".html"),
                &file[key.len()..]
            );
            if !name.ends_with(".html") {
                return Err("请保留页面扩展名".into());
            }
            r["path"] = json!(format!("/{name}"));
            r["file"] = json!(name);
            next.push(r);
        }
    }
    if !affected {
        return Ok(());
    }
    if pretty(&app)? != config {
        return Err("保留手写应用配置，请在应用中更新页面".into());
    }
    next.sort_by_key(|r| {
        r.get("name")
            .is_none()
            .then(|| r["file"].as_str().unwrap_or_default().to_owned())
    });
    validate_routes(&next)?;
    let mut edits = vec![];
    if app["template"] != "inventory" {
        edits.push(("sitemap.xml", sitemap(&app, &next)?));
    }
    *entries = next;
    edits.push((manifest, pretty(&routes)?));
    for (file, text) in edits {
        let before = read(ws, file)?;
        if app["generated"][file] != hash(&before) {
            return Err(format!("保留手写修改 · {file}"));
        }
        app["generated"][file] = json!(hash(&text));
        plan.patch(ws, file, before, text)?;
    }
    plan.patch(ws, "application.json", config, pretty(&app)?)
}

// Apply the same aliases as the authoring preview, including directory indexes.
// Only patterns need pairwise comparison. A large static collection stays O(n log n).
fn validate_routes(entries: &[Value]) -> Result<()> {
    use std::collections::BTreeMap;
    let mut paths = BTreeMap::<String, usize>::new();
    let mut patterns = Vec::new();
    let mut outputs = BTreeSet::new();
    for (owner, r) in entries.iter().enumerate() {
        let file = r["file"]
            .as_str()
            .ok_or("Invalid route output")?
            .to_lowercase();
        let path = r["path"].as_str().ok_or("Invalid route")?;
        if !work::valid(&file)
            || !outputs.insert(file.clone())
            || !path.starts_with('/')
            || path.contains(['?', '#', '\\'])
            || path.contains("//")
            || path.split('/').any(|v| v == "." || v == "..")
        {
            return Err(format!(
                "Invalid or duplicate route output: {path} → {file}"
            ));
        }
        let mut aliases = vec![path.to_lowercase(), format!("/{file}")];
        if r.get("name").is_none() {
            aliases.push(format!(
                "/{}",
                file.strip_suffix("index.html")
                    .filter(|s| s.is_empty() || s.ends_with('/'))
                    .unwrap_or_else(|| file.trim_end_matches(".html"))
            ));
        }
        for alias in aliases {
            let key = alias.trim_end_matches('/').to_owned();
            if paths
                .insert(key.clone(), owner)
                .is_some_and(|other| other != owner)
            {
                return Err(format!("Conflicting route {alias}"));
            }
            if key.contains(':') {
                patterns.push((owner, key));
            }
        }
    }
    for (owner, pattern) in patterns {
        for (path, other) in &paths {
            if owner != *other
                && path.split('/').count() == pattern.split('/').count()
                && path
                    .split('/')
                    .zip(pattern.split('/'))
                    .all(|(a, b)| a == b || a.starts_with(':') || b.starts_with(':'))
            {
                return Err(format!("Conflicting routes {pattern} and {path}"));
            }
        }
    }
    Ok(())
}

#[test]
fn aliases_and_patterns_are_exclusive_across_owners() {
    for path in ["/posts/:id", "/posts/one", "/posts/one.html", "/POSTS/ONE/"] {
        assert!(
            validate_routes(&[
                json!({"file":"posts/one.html","path":"/posts/one.html"}),
                json!({"file":"second.html","path":path})
            ])
            .is_err()
        );
    }
}
