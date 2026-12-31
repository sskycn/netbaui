//! Source tree and transactions for the workbench. No arbitrary filesystem API.
use super::{
    Preview, Result, canvas, media,
    store::{Plan, Workspace, hash, target},
};
use netbaui_compiler::{BuildRequest, Project, ProjectOptions};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{fs, path::PathBuf};

const LIMIT: usize = 4 * 1024 * 1024;
const CONFLICT: &str = "文件已在外部修改，请先比较并合并草稿";

pub(super) fn valid(entry: &str) -> bool {
    entry.len() <= 1024
        && !entry.contains(['\\', ':', '?', '#', '<', '>', '"', '|', '*'])
        && !entry.chars().any(char::is_control)
        && entry
            .split('/')
            .all(|p| !p.is_empty() && !p.starts_with('.') && !p.ends_with([' ', '.']))
}

pub(super) fn source_file(entry: &str) -> bool {
    // Do not expose arbitrary JSON (environment files, exports or secrets).
    if matches!(
        entry,
        "application.json"
            | "modules.json"
            | "application.routes.json"
            | "sitemap.xml"
            | "feed.xml"
    ) || (entry.starts_with("components/") && entry.ends_with(".html.bindings.json"))
        || (entry.starts_with("content/") && entry.ends_with(".md"))
        || (entry.starts_with("data/routes/") && entry.ends_with(".json"))
    {
        return valid(entry);
    }
    entry.rsplit_once('.').is_some_and(|(_, ext)| {
        matches!(
            ext.to_ascii_lowercase().as_str(),
            "html" | "htm" | "nbhtml" | "js" | "mjs" | "ts" | "mts" | "css"
        )
    })
}

fn path(ws: &Workspace, entry: &str) -> Result<PathBuf> {
    if !valid(entry) {
        return Err("请选择源码目录内的普通文件或目录".into());
    }
    let path = target(&ws.root, &format!("{}/{entry}", ws.src))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        if fs::metadata(&path).is_ok_and(|m| m.is_file() && m.nlink() > 1) {
            return Err("不能编辑硬链接".into());
        }
    }
    Ok(path)
}

pub(super) fn source(ws: &Workspace, entry: &str) -> Result<Option<String>> {
    path(ws, entry)?;
    if !source_file(entry) && media::mime(entry).is_none() {
        return Err("仅支持 HTML、CSS、JS、TS、Markdown、XML、JSON 源码".into());
    }
    ws.source(entry)
}

// A directory transfer must account for every child, including empty folders.
// The tree can omit inaccessible items, but a transfer must fail closed.
pub(super) fn walk(ws: &Workspace, root: &str, strict: bool) -> Result<Vec<(String, bool)>> {
    let mut items = Vec::new();
    let mut pending = vec![root.to_owned()];
    while let Some(entry) = pending.pop() {
        let dir = if entry.is_empty() {
            target(&ws.root, &ws.src)?
        } else {
            path(ws, &entry)?
        };
        for child in fs::read_dir(dir).map_err(|e| e.to_string())? {
            let child = child.map_err(|e| e.to_string())?;
            let kind = child.file_type().map_err(|e| e.to_string())?;
            let name = child.file_name();
            let name = name.to_string_lossy();
            let name = if entry.is_empty() {
                name.into_owned()
            } else {
                format!("{entry}/{name}")
            };
            if !valid(&name) || name.contains('\u{fffd}') || (!kind.is_dir() && !kind.is_file()) {
                if strict {
                    return Err("目录包含隐藏文件、链接或特殊路径".into());
                }
                continue;
            }
            if kind.is_dir() {
                pending.push(name.clone());
            }
            if items.len() >= 10000 {
                return Err("项目条目超过 10000".into());
            }
            items.push((name, kind.is_dir()));
        }
    }
    items.sort();
    Ok(items)
}

// Draft parsing does not need to reopen the project or read its metadata.
pub(super) fn scan(endpoint: &str, body: &[u8]) -> Result<Value> {
    let req: Value = serde_json::from_slice(body).map_err(|e| e.to_string())?;
    if endpoint == "/work/css" {
        return super::sheet::inspect(req["text"].as_str().ok_or("缺少样式")?);
    }
    if endpoint == "/work/fragment" {
        return super::source::fragment(req["text"].as_str().ok_or("缺少片段")?);
    }
    let entry = req["entry"].as_str().ok_or("请选择文件")?;
    let text = req["text"]
        .as_str()
        .filter(|s| s.len() <= LIMIT)
        .ok_or("页面超过 4 MiB")?;
    canvas::scan(text, entry.to_ascii_lowercase().ends_with(".nbhtml"))
}

pub(super) fn inspect(ws: &Workspace, endpoint: &str, body: &[u8]) -> Result<Value> {
    let req: Value = serde_json::from_slice(body).map_err(|e| e.to_string())?;
    if endpoint == "/work/search" {
        let needle = req["text"]
            .as_str()
            .filter(|s| !s.is_empty() && s.len() <= 4096)
            .ok_or("请输入搜索内容")?;
        let mut matches = vec![];
        let mut budget = 128 * 1024 * 1024usize;
        for (entry, dir) in walk(ws, "", false)? {
            if dir || !source_file(&entry) {
                continue;
            }
            let Some(text) = source(ws, &entry)? else {
                continue;
            };
            budget = budget.checked_sub(text.len()).ok_or("源码超过 128 MiB")?;
            if let Some(i) = text.find(needle) {
                matches.push(json!({
                    "entry": entry, "count": text.matches(needle).count(),
                    "line": 1 + text[..i].matches('\n').count(),
                    "digest":hash(&text), "managed":ws.managed(&entry)
                }));
            }
        }
        return Ok(json!(matches));
    }
    if endpoint == "/work/tree" {
        let mut files = vec![];
        let watch = req["watch"]
            .as_array()
            .map(Vec::as_slice)
            .unwrap_or_default();
        if watch.len() > 64 {
            return Err("请先关闭部分标签页".into());
        }
        for (entry, dir) in walk(ws, "", false)? {
            let digest = if !dir && watch.iter().any(|v| v == &entry) {
                source(ws, &entry).ok().flatten().map(|s| hash(&s))
            } else {
                None
            };
            let mime = if dir { None } else { media::mime(&entry) };
            let size = mime
                .and_then(|_| ws.root.join(&ws.src).join(&entry).metadata().ok())
                .map(|m| m.len());
            files.push(json!({
                "entry":entry, "dir":dir, "editable":!dir && source_file(&entry),
                "mime":mime, "size":size, "managed":ws.managed(&entry), "digest":digest
            }));
        }
        return Ok(
            json!({"files":files,"pages":ws.pages,"layouts":ws.layouts,"assets":ws.assets,"revision":ws.revision,"key":hash(&ws.root.to_string_lossy())}),
        );
    }
    let entry = req["entry"].as_str().ok_or("请选择文件")?;
    if let Some(mime) = media::mime(entry) {
        let data = source(ws, entry)?.ok_or("找不到资源")?;
        return Ok(json!({"image":format!("data:{mime};base64,{data}"),"digest":hash(&data)}));
    }
    let text = source(ws, entry)?.ok_or("文件不存在")?;
    Ok(
        json!({"digest":hash(&text),"text":text,"starter":text==crate::init::INDEX,"managed":ws.managed(entry)}),
    )
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Request {
    revision: String,
    #[serde(rename = "draftStamp")]
    draft_stamp: Option<String>,
    #[serde(default)]
    edits: Vec<Edit>,
    #[serde(default)]
    retire: Vec<String>,
    version: Option<String>,
    operation: Option<Operation>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Edit {
    entry: String,
    digest: Option<String>,
    text: String,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Upload {
    to: String,
    digest: Option<String>,
    data: String,
}
#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase", deny_unknown_fields)]
enum Operation {
    Restore {
        id: String,
    },
    Assets {
        items: Vec<Upload>,
    },
    Asset {
        to: String,
        digest: Option<String>,
        data: String,
    },
    Remove {
        entry: String,
        digest: String,
    },
    Mkdir {
        to: String,
    },
    Copy {
        from: String,
        to: String,
    },
    Move {
        from: String,
        to: String,
    },
}

fn vacant(ws: &Workspace, to: &str) -> Result<String> {
    if path(ws, to)?.try_exists().map_err(|e| e.to_string())? || ws.managed(to) {
        return Err(format!("目标已存在或由项目工具管理 · {to}"));
    }
    Ok(format!("{}/{to}", ws.src))
}

fn transfer(ws: &Workspace, plan: &mut Plan, from: &str, to: &str, moving: bool) -> Result<()> {
    let src = path(ws, from)?;
    let dest = vacant(ws, to)?;
    if src.is_dir() && (to.to_lowercase() + "/").starts_with(&(from.to_lowercase() + "/")) {
        return Err("不能移入自身".into());
    }
    let mut items = vec![(from.to_string(), src.is_dir())];
    if src.is_dir() {
        if !ws.root.join(dest).parent().is_some_and(|p| p.is_dir()) {
            return Err("请选择已有父目录".into());
        }
        items.extend(walk(ws, from, true)?);
    }
    let ownership = if moving {
        generated(ws)?
    } else {
        Default::default()
    };
    let mut budget = 16 * 1024 * 1024usize;
    for (entry, dir) in items {
        let name = format!("{to}{}", &entry[from.len()..]);
        let file = vacant(ws, &name)?;
        let old = format!("{}/{entry}", ws.src);
        if dir {
            plan.folders.push((file, true));
            if moving {
                plan.folders.push((old, false));
            }
        } else {
            if (!source_file(&name) && media::mime(&name).is_none())
                || media::mime(&entry) != media::mime(&name)
                || ws.managed(&entry)
            {
                return Err("不能转移托管文件或非源码文件".into());
            }
            if ownership.contains_key(&entry)
                || matches!(entry.as_str(), "application.json" | "modules.json")
            {
                return Err(format!("请通过应用管理调整生成文件 · {entry}"));
            }
            let text = source(ws, &entry)?.ok_or(CONFLICT)?;
            budget = budget
                .checked_sub(text.len())
                .ok_or("单次转移不能超过 16 MiB")?;
            plan.record(file, None, text.clone(), "create")?;
            if moving {
                plan.record(old, Some(text), String::new(), "remove")?;
            } else {
                plan.copies.push((old, hash(&text)));
            }
        }
    }
    Ok(())
}

// Keep the optional ownership manifest in the same reviewed, reversible
// transaction. Never turn an edited file into an upgradeable generated file.
fn track_module(ws: &Workspace, plan: &mut Plan, from: &str, to: Option<&str>) -> Result<()> {
    if from.starts_with("components/")
        && from.ends_with(".html")
        && source(ws, &format!("{from}.bindings.json"))?.is_some()
    {
        return Err("业务组件包含绑定文件，请移动整个组件目录".into());
    }
    let Some(before) = source(ws, "modules.json")? else {
        return Ok(());
    };
    let mut model: Value = serde_json::from_str(&before).map_err(|e| e.to_string())?;
    if model["version"] != 1 {
        return Err("无法更新模块版本".into());
    }
    let canonical = serde_json::to_string_pretty(&model).map_err(|e| e.to_string())? + "\n";
    let folder = format!("{from}/");
    let mut changed = false;
    for item in model["modules"].as_array_mut().ok_or("缺少模块表")? {
        let mut edits = Vec::new();
        let files = item["files"].as_array_mut().ok_or("缺少模块文件表")?;
        for entry in files.iter_mut() {
            let old = entry.as_str().ok_or("无效的模块文件")?;
            if old == from || old.starts_with(&folder) {
                let dest = to.ok_or("请先在业务模块中解除归属")?;
                let path = format!("{dest}{}", &old[from.len()..]);
                edits.push((old.to_string(), path.clone()));
                *entry = json!(path);
            }
        }
        if !edits.is_empty() {
            files.sort_by(|a, b| a.as_str().cmp(&b.as_str()));
            if files.windows(2).any(|pair| pair[0] == pair[1]) {
                return Err("模块文件路径冲突".into());
            }
        }
        for (old, new) in edits {
            if item["entry"] == old {
                if !new.starts_with(&format!("{}/", ws.pages)) {
                    return Err("模块入口应保留在页面目录".into());
                }
                item["entry"] = json!(new);
            }
            if let Some(generated) = item.get_mut("generated").and_then(Value::as_object_mut) {
                generated.remove(&old);
            }
            changed = true;
        }
    }
    if changed {
        if before != canonical {
            return Err("保留手写模块配置，请先在业务模块中调整文件归属".into());
        }
        let after = serde_json::to_string_pretty(&model).map_err(|e| e.to_string())? + "\n";
        plan.patch(ws, "modules.json", before, after)?;
    }
    Ok(())
}

pub(super) fn review(
    ws: &Workspace,
    options: &ProjectOptions,
    body: &[u8],
    index: &mut super::links::Index,
) -> Result<Plan> {
    let plan = candidate(ws, body, Some(index))?;
    if !plan.changes.is_empty() {
        ws.check_staged(&plan, options)?;
    }
    Ok(plan)
}

fn upload(ws: &Workspace, plan: &mut Plan, Upload { to, digest, data }: Upload) -> Result<()> {
    if media::mime(&to).is_none() || ws.managed(&to) {
        return Err("请选择受支持的资源".into());
    }
    media::validate(&to, &data)?;
    let before = source(ws, &to)?;
    if before.as_deref().map(hash) != digest {
        return Err(format!("{CONFLICT} · {to}"));
    }
    plan.record(format!("{}/{to}", ws.src), before, data, "asset")
}

fn generated(ws: &Workspace) -> Result<serde_json::Map<String, Value>> {
    let Some(text) = source(ws, "application.json")? else {
        return Ok(Default::default());
    };
    let mut app: Value = serde_json::from_str(&text).map_err(|e| e.to_string())?;
    Ok(app
        .get_mut("generated")
        .and_then(Value::as_object_mut)
        .map(std::mem::take)
        .unwrap_or_default())
}

// Check incoming references in the proposed tree, including simultaneous
// removals. The staging build and final digest check still run afterwards.
fn check_removals(
    ws: &Workspace,
    index: &mut super::links::Index,
    entries: &[String],
    edits: &[Edit],
) -> Result<()> {
    super::recovery::ensure_clean(ws, entries)?;
    let changes = edits
        .iter()
        .map(|e| (e.entry.clone(), e.text.clone()))
        .collect();
    let uses = index.analyze_with(ws, &changes)?;
    for entry in entries {
        if let Some(owner) = uses
            .get(entry)
            .and_then(|owners| owners.iter().find(|v| !entries.contains(v)))
        {
            return Err(format!("{entry} 仍由 {owner} 引用"));
        }
    }
    Ok(())
}

fn candidate(ws: &Workspace, body: &[u8], index: Option<&mut super::links::Index>) -> Result<Plan> {
    let req: Request = serde_json::from_slice(body).map_err(|e| e.to_string())?;
    if req.revision != ws.revision {
        return Err("项目配置已变化，请刷新后重新审阅".into());
    }
    let mut plan = ws.empty_plan()?;
    if index.is_some() {
        if let Some(stamp) = &req.draft_stamp {
            drop(super::recovery::verify(ws, stamp)?);
        }
        plan.draft_stamp = Some(match req.draft_stamp {
            Some(stamp) => stamp,
            None => super::recovery::current_stamp(ws)?,
        });
    }
    if let Some(v) = req.version {
        if v.len() > 24 || !v.bytes().all(|b| b.is_ascii_digit() || b == b'.') {
            return Err("组件版本无效".into());
        }
        plan.version = Some(v);
    }
    let mut index = index;
    if let Some(op) = req.operation {
        if !req.edits.is_empty() || !req.retire.is_empty() {
            return Err("请先保存已修改的文件".into());
        }
        match op {
            Operation::Restore { id } => {
                super::history::restore(ws, &mut plan, &id)?;
                let mut removed = vec![];
                let mut edits = vec![];
                let mut all = vec![];
                for c in &plan.changes {
                    let entry = c.file[ws.src.len() + 1..].to_owned();
                    all.push(entry.clone());
                    if c.kind == "remove" {
                        removed.push(entry);
                    } else if source_file(&entry) {
                        edits.push(Edit {
                            entry,
                            text: c.after.clone(),
                            digest: None,
                        });
                    }
                }
                super::recovery::ensure_clean(ws, &all)?;
                if !removed.is_empty() {
                    check_removals(
                        ws,
                        index.as_deref_mut().ok_or("请通过历史面板恢复")?,
                        &removed,
                        &edits,
                    )?;
                }
            }
            Operation::Asset { to, digest, data } => {
                upload(ws, &mut plan, Upload { to, digest, data })?
            }
            Operation::Assets { items } => {
                if items.is_empty() || items.len() > 32 {
                    return Err("每批限 1 至 32 个文件".into());
                }
                let mut names = std::collections::HashSet::new();
                for item in items {
                    if !names.insert(item.to.to_lowercase()) {
                        return Err("批次中的文件重名".into());
                    }
                    upload(ws, &mut plan, item)?;
                }
            }
            Operation::Remove { entry, digest } => {
                super::publish::track_page(ws, &mut plan, &entry, None)?;
                track_module(ws, &mut plan, &entry, None)?;
                let text = if entry.starts_with("components/")
                    && entry.ends_with(".html")
                    && !ws.managed(&entry)
                {
                    source(ws, &entry)?.ok_or("找不到组件")?
                } else {
                    ws.handwritten(&entry)?
                };
                if hash(&text) != digest || entry == format!("{}/index.html", ws.pages) {
                    return Err("首页或已变更文件不能移除".into());
                }
                if generated(ws)?.contains_key(&entry) {
                    return Err("请从应用路由或内容集合移除生成页面".into());
                }
                check_removals(
                    ws,
                    index.as_deref_mut().ok_or("预览不能移除文件")?,
                    std::slice::from_ref(&entry),
                    &[],
                )?;
                plan.record(
                    format!("{}/{entry}", ws.src),
                    Some(text),
                    String::new(),
                    "remove",
                )?;
            }
            Operation::Mkdir { to } => plan.folders.push((vacant(ws, &to)?, true)),
            Operation::Move { from, to } => {
                transfer(ws, &mut plan, &from, &to, true)?;
                index
                    .as_deref_mut()
                    .ok_or("预览不支持移动")?
                    .transfer(ws, &from, &to, &mut plan, true)?;
                super::publish::track_page(ws, &mut plan, &from, Some(&to))?;
                track_module(ws, &mut plan, &from, Some(&to))?;
            }
            Operation::Copy { from, to } => {
                transfer(ws, &mut plan, &from, &to, false)?;
                index
                    .as_deref_mut()
                    .ok_or("预览不支持复制")?
                    .transfer(ws, &from, &to, &mut plan, false)?;
            }
        }
    }
    if !req.retire.is_empty() {
        let ownership = generated(ws)?;
        let config = req
            .edits
            .iter()
            .find(|v| v.entry == "application.json")
            .ok_or("清理需要新应用清单")?;
        let next: Value = serde_json::from_str(&config.text).map_err(|e| e.to_string())?;
        let kept = next["generated"].as_object().ok_or("应用清单缺失")?;
        let retired = &req.retire;
        check_removals(ws, index.ok_or("预览不能清理文件")?, retired, &req.edits)?;
        for entry in retired {
            let text = source(ws, entry)?.ok_or(CONFLICT)?;
            if kept.contains_key(entry)
                || ws.managed(entry)
                || !source_file(entry)
                || entry == "application.json"
                || entry.starts_with("content/")
                || ownership.get(entry).and_then(Value::as_str) != Some(hash(&text).as_str())
            {
                return Err(format!("不能移除手改或非生成文件 · {entry}"));
            }
            plan.record(
                format!("{}/{entry}", ws.src),
                Some(text),
                String::new(),
                "remove",
            )?;
        }
    }
    for Edit {
        entry,
        digest,
        text,
    } in req.edits
    {
        if !source_file(&entry) || ws.managed(&entry) || text.contains('\0') {
            return Err("不能修改托管文件或写入无效字符".into());
        }
        let before = source(ws, &entry)?;
        if before.as_deref().map(hash) != digest {
            return Err(format!("{CONFLICT} · {entry}"));
        }
        if let Some(before) = before {
            if !before.trim().is_empty() && text.trim().is_empty() {
                return Err(format!("不能清空整个文件 · {entry}"));
            }
            plan.patch(ws, &entry, before, text)?;
        } else {
            plan.record(vacant(ws, &entry)?, None, text, "create")?;
        }
    }
    Ok(plan)
}
pub(super) fn preview(
    ws: &Workspace,
    options: &ProjectOptions,
    body: &[u8],
    slot: &mut Option<(Preview, tempfile::TempDir)>,
) -> Result<Value> {
    let plan = candidate(ws, body, None)?;
    let (dir, mut options) = ws.staged(&plan, options)?;
    options.overrides.insert("host".into(), json!("127.0.0.1"));
    let mut project = Project::open(options).map_err(|e| e.to_string())?;
    let report = project
        .build(BuildRequest::Full)
        .map_err(|e| e.to_string())?;
    let mut cfg = project.config();
    cfg.port = 0;
    let server = Preview::start(&cfg, false)?;
    server.published(&cfg, &report.manifest);
    let url = format!(
        "http://127.0.0.1:{}{}/",
        server.port(),
        cfg.base.trim_end_matches('/')
    );
    *slot = Some((server, dir));
    Ok(json!({"url":url,"pages":report.manifest.pages,"warnings":report.warnings}))
}

pub(super) fn gallery(ws: &Workspace, index: &mut super::links::Index) -> Result<Value> {
    let uses = index.analyze(ws)?;
    let mut hashes = std::collections::HashMap::new();
    let mut left = 128 * 1024 * 1024usize;
    for (entry, dir) in walk(ws, "", false)? {
        if dir || media::mime(&entry).is_none() {
            continue;
        }
        if let Ok(Some(data)) = source(ws, &entry) {
            let Some(next) = left.checked_sub(data.len()) else {
                break;
            };
            left = next;
            hashes.insert(entry, hash(&data));
        }
    }
    Ok(json!({"uses":uses,"hashes":hashes}))
}

// Both passes operate on the exact same snapshot, including unsaved tabs.
// Nothing here may update the dev graph, served preview or last review.
pub(super) fn diagnose(ws: &Workspace, options: &ProjectOptions, body: &[u8]) -> Result<Value> {
    let plan = candidate(ws, body, None)?;
    let (_stage, options) = ws.staged(&plan, options)?;
    let report = match Project::production(options.clone()).and_then(Project::test) {
        Ok(v) => v,
        Err(e) => return Ok(json!({"error":e})),
    };
    match Project::production(options).and_then(Project::build_analyzed) {
        Ok((build, analysis)) => Ok(
            json!({"warnings":report.warnings,"totals":build.manifest.totals,
            "files":build.manifest.files,"pages":build.manifest.pages,"decisions":analysis["decisions"]}),
        ),
        Err(e) => Ok(json!({"error":e,"warnings":report.warnings})),
    }
}

/// Use the publisher's ownership checks and verify against a fresh full build.
/// Never use the live preview's output directory or its temporary base URL.
pub(super) fn deliver(ws: &Workspace, options: &ProjectOptions, body: &[u8]) -> Result<Value> {
    let req: Value = serde_json::from_slice(body).map_err(|e| e.to_string())?;
    if req["revision"] != ws.revision {
        return Err(CONFLICT.into());
    }
    let start = std::time::Instant::now();
    super::publish::ensure_current(ws)?;
    let server = req["server"] == true;
    let folder = if server {
        "release-server"
    } else {
        "release-site"
    };
    let preview = Project::open(options.clone()).map_err(|e| e.to_string())?;
    let mut options = options.clone();
    options.output = None;
    let flags = &mut options.overrides;
    flags.remove("base");
    flags.insert("outDir".into(), json!(folder));
    flags.insert("manifest".into(), json!(server));
    flags.insert("maxCompress".into(), json!(req["maximum"] == true));
    let (_, mut settings) = options.read_settings().map_err(|e| e.to_string())?;
    if server
        && settings
            .get("base")
            .and_then(Value::as_str)
            .is_none_or(str::is_empty)
    {
        options.overrides.insert("base".into(), json!("/"));
    }
    let mut extra = settings
        .get("extra")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    for (name, enabled) in [
        ("feed.xml", req["feeds"] == true),
        ("sitemap.xml", req["feeds"] == true),
        ("application.routes.json", server && req["routes"] == true),
    ] {
        if enabled && !extra.iter().any(|v| v == name) {
            source(ws, name)?.ok_or_else(|| format!("缺少 {name}"))?;
            extra.push(json!(name));
        }
    }
    options.overrides.insert("extra".into(), json!(extra));
    let run = || Project::production(options.clone());
    let project = run().map_err(|e| e.to_string())?;
    if project.config().out_dir == preview.config().out_dir {
        return Err("导出与预览目录冲突".into());
    }
    let (build, analysis) = project.build_analyzed().map_err(|e| e.to_string())?;
    run().and_then(Project::verify).map_err(|e| e.to_string())?;
    // Preserve the release options separately from the preview project and its listener.
    settings.extend(options.overrides);
    settings.remove("host");
    settings.remove("port");
    Ok(
        json!({"buildConfig":settings,"folder":folder,"ms":start.elapsed().as_millis(),"analysis":analysis,
        "warnings":build.warnings,"totals":build.manifest.totals,"pages":build.manifest.pages,"files":build.manifest.files}),
    )
}
