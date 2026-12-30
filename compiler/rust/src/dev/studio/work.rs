//! Source tree and transactions for the workbench. No arbitrary filesystem API.
use super::{
    Result, canvas,
    store::{Plan, Workspace, hash, target},
};
use netbaui_compiler::ProjectOptions;
use serde::Deserialize;
use serde_json::{Value, json};
use std::{fs, path::PathBuf};

const LIMIT: usize = 4 * 1024 * 1024;
const CONFLICT: &str = "文件已在外部修改，请先比较并合并草稿";

fn valid(entry: &str) -> bool {
    entry.len() <= 1024
        && !entry.contains(['\\', ':', '?', '#', '<', '>', '"', '|', '*'])
        && !entry.chars().any(char::is_control)
        && entry
            .split('/')
            .all(|p| !p.is_empty() && !p.starts_with('.') && !p.ends_with([' ', '.']))
}

fn source_file(entry: &str) -> bool {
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

fn source(ws: &Workspace, entry: &str) -> Result<Option<String>> {
    path(ws, entry)?;
    if !source_file(entry) {
        return Err("仅支持 HTML、CSS、JS、TS 源码".into());
    }
    ws.source(entry)
}

// A directory transfer must account for every child, including empty folders.
// The tree can omit inaccessible items, but a transfer must fail closed.
fn walk(ws: &Workspace, root: &str, strict: bool) -> Result<Vec<(String, bool)>> {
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

pub(super) fn inspect(ws: &Workspace, endpoint: &str, body: &[u8]) -> Result<Value> {
    let req: Value = serde_json::from_slice(body).map_err(|e| e.to_string())?;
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
            files.push(json!({"entry":entry,"dir":dir,"editable":source_file(&entry),"managed":ws.managed(&entry),"digest":digest}));
        }
        return Ok(
            json!({"files":files,"pages":ws.pages,"revision":ws.revision,"key":hash(&ws.root.to_string_lossy())}),
        );
    }
    let entry = req["entry"].as_str().ok_or("请选择文件")?;
    if endpoint == "/work/scan" {
        let text = req["text"]
            .as_str()
            .filter(|s| s.len() <= LIMIT)
            .ok_or("页面超过 4 MiB")?;
        return canvas::scan(text, entry.to_ascii_lowercase().ends_with(".nbhtml"));
    }
    if let Some((_, ext)) = entry.rsplit_once('.')
        && matches!(ext, "png" | "jpg" | "jpeg" | "webp" | "gif" | "avif")
    {
        use base64::{Engine, engine::general_purpose::STANDARD};
        let path = path(ws, entry)?;
        if fs::metadata(&path).is_ok_and(|m| m.is_file() && m.len() <= LIMIT as u64) {
            let bytes = fs::read(path).map_err(|e| e.to_string())?;
            let mime = if ext == "jpg" { "jpeg" } else { ext };
            return Ok(
                json!({"image":format!("data:image/{mime};base64,{}",STANDARD.encode(bytes))}),
            );
        }
    }
    let text = source(ws, entry)?.ok_or("文件不存在")?;
    Ok(json!({"digest":hash(&text),"text":text,"managed":ws.managed(entry)}))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Request {
    revision: String,
    #[serde(default)]
    edits: Vec<Edit>,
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
#[serde(tag = "kind", rename_all = "lowercase", deny_unknown_fields)]
enum Operation {
    Mkdir { to: String },
    Copy { from: String, to: String },
    Move { from: String, to: String },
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
            if !source_file(&name) || ws.managed(&entry) {
                return Err("不能转移托管文件或非源码文件".into());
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

pub(super) fn review(ws: &Workspace, options: &ProjectOptions, body: &[u8]) -> Result<Plan> {
    let req: Request = serde_json::from_slice(body).map_err(|e| e.to_string())?;
    if req.revision != ws.revision {
        return Err("项目配置已变化，请刷新后重新审阅".into());
    }
    let mut plan = ws.empty_plan()?;
    if let Some(op) = req.operation {
        if !req.edits.is_empty() {
            return Err("请先保存已修改的文件".into());
        }
        match op {
            Operation::Mkdir { to } => plan.folders.push((vacant(ws, &to)?, true)),
            Operation::Move { from, to } => transfer(ws, &mut plan, &from, &to, true)?,
            Operation::Copy { from, to } => transfer(ws, &mut plan, &from, &to, false)?,
        }
    }
    for Edit {
        entry,
        digest,
        text,
    } in req.edits
    {
        if ws.managed(&entry) || text.contains('\0') {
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
    if !plan.changes.is_empty() {
        ws.check_staged(&plan, options)?;
    }
    Ok(plan)
}
