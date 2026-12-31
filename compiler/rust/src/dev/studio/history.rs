//! A bounded, project-local undo journal. Write before the first source change.
//! Interrupted plans remain reviewable even if only a prefix reached disk.
use super::{
    Result,
    store::{Plan, Workspace, hash, target},
    work,
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    fs,
    io::Write,
    path::PathBuf,
    time::{SystemTime, UNIX_EPOCH},
};

const DIR: &str = ".netbaui/history";
const MAX: u64 = 64 * 1024 * 1024;
#[derive(Serialize, Deserialize)]
struct File {
    entry: String,
    before: Option<String>,
    after: Option<String>,
}
#[derive(Serialize, Deserialize)]
struct Record {
    files: Vec<File>,
    folders: Vec<(String, bool)>,
    version: Option<String>,
}
fn location(ws: &Workspace, id: &str) -> Result<PathBuf> {
    let bare = id.strip_suffix(".pending").unwrap_or(id);
    let (time, nonce) = bare.split_once('-').ok_or("无效历史编号")?;
    if time.parse::<u128>().is_err()
        || nonce.len() != 48
        || !nonce.bytes().all(|b| b.is_ascii_hexdigit())
    {
        return Err("无效历史编号".into());
    }
    target(&ws.root, &format!("{DIR}/{id}.json"))
}
fn records(ws: &Workspace) -> Result<Vec<String>> {
    let dir = target(&ws.root, DIR)?;
    if !dir.exists() {
        return Ok(vec![]);
    }
    let mut names = Vec::new();
    for file in fs::read_dir(dir).map_err(|e| e.to_string())?.flatten() {
        if let Some(id) = file
            .file_name()
            .to_str()
            .and_then(|v| v.strip_suffix(".json"))
            && location(ws, id).is_ok()
        {
            names.push(id.to_owned());
        }
    }
    names.sort_unstable_by(|a, b| b.cmp(a));
    Ok(names)
}
fn read(ws: &Workspace, id: &str) -> Result<Record> {
    let file = location(ws, id)?;
    if fs::metadata(&file).map_err(|e| e.to_string())?.len() > MAX {
        return Err("历史记录过大".into());
    }
    serde_json::from_slice(&fs::read(file).map_err(|e| e.to_string())?).map_err(|e| e.to_string())
}
pub(super) fn inspect(ws: &Workspace, body: &[u8]) -> Result<Value> {
    let req: Value = serde_json::from_slice(body).map_err(|e| e.to_string())?;
    let mut list = vec![];
    for id in records(ws)? {
        if let Some(key) = req["id"].as_str()
            && key != id
        {
            continue;
        }
        let record = read(ws, &id)?;
        if let Some(entry) = req["entry"].as_str() {
            if !(entry.starts_with("components/") || entry.starts_with("layouts/"))
                || !work::valid(entry)
                || !entry.ends_with(".html")
            {
                return Err("请选择组件".into());
            }
            let Some(f) = record
                .files
                .iter()
                .find(|f| f.entry == entry && f.before.is_some())
            else {
                continue;
            };
            if req["id"].is_string() {
                return Ok(json!({"text":f.before,"digest":f.after}));
            }
        }
        list.push(json!({"id":id,"version":record.version,"files":record.files.iter().map(|f|&f.entry).collect::<Vec<_>>(),"interrupted":id.ends_with(".pending")}));
    }
    Ok(json!(list))
}

pub(super) fn prepare(ws: &Workspace, plan: &Plan) -> Result<Option<PathBuf>> {
    if plan.draft_stamp.is_none() {
        return Ok(None);
    }
    let prefix = format!("{}/", ws.src);
    let mut files = vec![];
    for c in &plan.changes {
        let entry = c.file.strip_prefix(&prefix).ok_or("无效的工程路径")?;
        files.push(File {
            entry: entry.to_owned(),
            before: c.before.clone(),
            after: (c.kind != "remove").then(|| hash(&c.after)),
        });
    }
    let record = Record {
        files,
        folders: plan.folders.clone(),
        version: plan.version.clone(),
    };
    let bytes = serde_json::to_vec(&record).map_err(|e| e.to_string())?;
    if bytes.len() as u64 > MAX {
        return Err("历史记录超过 64 MiB，请分批保存".into());
    }
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_millis();
    let path = location(ws, &format!("{now}-{}.pending", plan.id))?;
    let dir = path.parent().unwrap();
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let mut tmp = tempfile::NamedTempFile::new_in(dir).map_err(|e| e.to_string())?;
    tmp.write_all(&bytes)
        .and_then(|_| tmp.as_file().sync_all())
        .map_err(|e| e.to_string())?;
    tmp.persist_noclobber(&path).map_err(|e| e.to_string())?;
    Ok(Some(path))
}
pub(super) fn finish(ws: &Workspace, path: PathBuf, success: bool) {
    if !success {
        let _ = fs::remove_file(path);
        return;
    }
    let completed = path.with_extension("").with_extension("json");
    if fs::rename(&path, completed).is_err() {
        return;
    }
    let mut size = 0;
    if let Ok(names) = records(ws) {
        for (i, id) in names
            .iter()
            .filter(|n| !n.ends_with(".pending"))
            .enumerate()
        {
            if let Ok(file) = location(ws, id)
                && let Ok(meta) = fs::metadata(&file)
            {
                size += meta.len();
                if i >= 40 || size > MAX {
                    let _ = fs::remove_file(file);
                }
            }
        }
    }
}
pub(super) fn restore(ws: &Workspace, plan: &mut Plan, id: &str) -> Result<()> {
    let record = read(ws, id)?;
    let prefix = format!("{}/", ws.src);
    for (folder, created) in record.folders {
        let entry = folder.strip_prefix(&prefix).ok_or("目录无效")?;
        if !work::valid(entry) || ws.managed(entry) {
            return Err("无法恢复托管目录".into());
        }
        if target(&ws.root, &folder)?.is_dir() == created {
            plan.folders.push((folder, !created));
        }
    }
    for f in record.files {
        if ws.managed(&f.entry) {
            return Err("无法恢复托管文件".into());
        }
        let current = work::source(ws, &f.entry)?;
        if current == f.before {
            continue;
        }
        if current.as_deref().map(hash) != f.after {
            return Err(format!("保留后续修改 · {}", f.entry));
        }
        let kind = if f.before.is_none() {
            "remove"
        } else if current.is_none() {
            "create"
        } else {
            "patch"
        };
        plan.record(
            format!("{prefix}{}", f.entry),
            current,
            f.before.unwrap_or_default(),
            kind,
        )?;
    }
    Ok(())
}
