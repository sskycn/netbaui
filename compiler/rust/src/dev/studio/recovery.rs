//! Local draft log. Immutable payloads are published by a single manifest
//! switch under an OS lock. The previous manifest remains independently usable.
use super::{
    Result,
    store::{Workspace, hash, target},
    work,
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{collections::HashSet, fs, io::Write, path::Path};
use tempfile::NamedTempFile;

const CAP: usize = 64 * 1024 * 1024;
const BAD: &str = "草稿索引或文件已损坏，请保留原文件并检查浏览器草稿";
#[derive(Serialize, Deserialize, Clone)]
struct Version {
    entry: String,
    session: String,
    version: u64,
    time: u64,
    key: String,
    bytes: usize,
    active: bool,
    digest: Option<String>,
}
#[derive(Default, Serialize, Deserialize, Clone)]
struct Index {
    revision: u64,
    records: Vec<Version>,
}
#[derive(Deserialize)]
struct Update {
    entry: String,
    parent: Option<u64>,
    text: Option<String>,
    base: Option<String>,
    digest: Option<String>,
    time: u64,
}
#[derive(Deserialize)]
struct Request {
    version: Option<u64>,
    key: Option<String>,
    session: Option<String>,
    #[serde(default)]
    changes: Vec<Update>,
    prune: Option<String>,
    stamp: Option<String>,
}
fn failure(e: impl std::fmt::Display) -> String {
    format!("本地草稿不可用 · {e}")
}
fn publish(dir: &Path, file: &str, bytes: &[u8]) -> Result<()> {
    let path = target(dir, file)?;
    let mut tmp = NamedTempFile::new_in(dir).map_err(failure)?;
    tmp.write_all(bytes).map_err(failure)?;
    tmp.as_file().sync_all().map_err(failure)?;
    tmp.persist(path).map_err(failure)?;
    Ok(())
}
fn blob(dir: &Path, v: &Version) -> Result<Value> {
    if v.key.len() != 64
        || !v.key.bytes().all(|b| b.is_ascii_hexdigit())
        || v.bytes > 16 * 1024 * 1024
    {
        return Err(BAD.into());
    }
    let path = target(dir, &format!("{}.draft", v.key))?;
    if path.metadata().map_err(failure)?.len() != v.bytes as u64 {
        return Err(BAD.into());
    }
    let s = fs::read_to_string(path).map_err(failure)?;
    if hash(&s) != v.key {
        return Err(BAD.into());
    }
    serde_json::from_str(&s).map_err(failure)
}
fn load(dir: &Path, name: &str) -> Result<Index> {
    let p = target(dir, name)?;
    if p.metadata().map_err(failure)?.len() > 4 * 1024 * 1024 {
        return Err(BAD.into());
    }
    let index: Index = serde_json::from_slice(&fs::read(p).map_err(failure)?).map_err(failure)?;
    let mut ids = HashSet::new();
    if index.records.len() > 2048
        || index.revision > 9_007_199_254_740_991
        || index.records.iter().any(|v| {
            !work::valid(&v.entry)
                || !work::source_file(&v.entry)
                || v.version >= index.revision
                || !ids.insert(v.version)
                || v.bytes > 16 * 1024 * 1024
                || v.key.len() != 64
                || !v.key.bytes().all(|c| c.is_ascii_hexdigit())
                || v.session.len() != 32
                || !v.session.bytes().all(|c| c.is_ascii_hexdigit())
        })
    {
        return Err(BAD.into());
    }
    Ok(index)
}
fn trim(index: &mut Index) -> Result<()> {
    let mut bytes = 0;
    let mut counts = std::collections::HashMap::new();
    // Active branches always take priority over inactive history.
    index
        .records
        .sort_by_key(|v| (!v.active, std::cmp::Reverse(v.version)));
    index.records.retain(|v| {
        let count = counts.entry(v.entry.clone()).or_insert(0);
        if !v.active && (*count >= 12 || bytes + v.bytes > CAP) {
            return false;
        }
        bytes += v.bytes;
        *count += 1;
        true
    });
    if index.records.get(2048).is_some_and(|v| v.active)
        || bytes > CAP
        || counts.values().any(|n| *n > 12)
    {
        return Err("项目草稿容量已满，请先保存或处理其他窗口的草稿".into());
    }
    index.records.truncate(2048);
    Ok(())
}
fn stamp(index: &Index) -> Result<String> {
    Ok(hash(&serde_json::to_string(index).map_err(failure)?))
}
fn summary(index: &Index, recovered: bool) -> Result<Value> {
    let used: usize = index.records.iter().map(|v| v.bytes).sum();
    Ok(
        json!({"revision":index.revision,"records":index.records,"recovered":recovered,
        "stamp":stamp(index)?,"used":used,"capacity":CAP,"limit":2048}),
    )
}
fn locked(ws: &Workspace) -> Result<(fs::File, std::path::PathBuf, Index, bool)> {
    let folder = format!(".netbaui/drafts/{}", hash(&ws.src));
    let dir = target(&ws.root, &folder)?;
    if !dir.try_exists().map_err(failure)? {
        fs::create_dir_all(&dir).map_err(failure)?;
        let ignore = target(&ws.root, ".netbaui/drafts/.gitignore")?;
        if let Ok(mut file) = fs::File::create_new(ignore) {
            file.write_all(b"*\n").map_err(failure)?;
        }
    }
    let dir = target(&ws.root, &folder)?;
    let guard = fs::File::options()
        .create(true)
        .truncate(false)
        .read(true)
        .write(true)
        .open(target(&dir, "lock")?)
        .map_err(failure)?;
    guard.lock().map_err(failure)?;
    let mut recovered = false;
    let index = if !target(&dir, "index.json")?.try_exists().map_err(failure)?
        && !target(&dir, "previous.json")?
            .try_exists()
            .map_err(failure)?
    {
        Index::default()
    } else {
        load(&dir, "index.json").or_else(|_| {
            recovered = true;
            load(&dir, "previous.json")
        })?
    };
    Ok((guard, dir, index, recovered))
}
pub(super) fn ensure_clean(ws: &Workspace, entries: &[String]) -> Result<()> {
    let (_guard, _, index, recovered) = locked(ws)?;
    if recovered
        || index
            .records
            .iter()
            .any(|v| v.active && entries.contains(&v.entry))
    {
        return Err("存在活动草稿或恢复中的索引，已阻止清理".into());
    }
    Ok(())
}
pub(super) fn current_stamp(ws: &Workspace) -> Result<String> {
    let (_lock, _, index, _) = locked(ws)?;
    stamp(&index)
}
// Hold this guard across publication so a second dev process cannot change
// the draft heads between validation and the final file transaction.
pub(super) fn verify(ws: &Workspace, expected: &str) -> Result<fs::File> {
    let (guard, _, index, _) = locked(ws)?;
    if stamp(&index)? != expected {
        return Err("草稿版本已变化，请刷新后重新审阅".into());
    }
    Ok(guard)
}
pub(super) fn handle(ws: &Workspace, body: &[u8]) -> Result<Value> {
    let req: Request = serde_json::from_slice(body).map_err(failure)?;
    if req.changes.is_empty()
        && req.version.is_none()
        && req.prune.is_none()
        && !target(&ws.root, &format!(".netbaui/drafts/{}", hash(&ws.src)))?
            .try_exists()
            .map_err(failure)?
    {
        return summary(&Index::default(), false);
    }
    let (_guard, dir, mut index, recovered) = locked(ws)?;
    if let Some(id) = req.version {
        let v = index
            .records
            .iter()
            .find(|v| v.version == id && req.key.as_ref().is_none_or(|key| key == &v.key))
            .ok_or("版本已清理")?;
        return blob(&dir, v);
    }
    if !req.changes.is_empty() || req.prune.is_some() {
        let writer = req
            .session
            .filter(|s| s.len() == 32 && s.bytes().all(|c| c.is_ascii_hexdigit()))
            .ok_or("无效的编辑会话")?;
        let previous = index.clone();
        if let Some(entry) = req.prune {
            if !req.changes.is_empty() || req.stamp != Some(stamp(&index)?) {
                return Err("清理前请重新查看草稿版本".into());
            }
            index.records.retain(|v| v.active || v.entry != entry);
        }
        let mut incoming = vec![];
        let mut seen = HashSet::new();
        for x in req.changes {
            if !work::valid(&x.entry)
                || !work::source_file(&x.entry)
                || !seen.insert(x.entry.clone())
                || seen.len() > 64
            {
                return Err("无效的草稿文件".into());
            }
            // Only retire a head the caller actually observed. A stale writer
            // creates a second head, preserving both edits across processes.
            for v in &mut index.records {
                if v.entry == x.entry && (Some(v.version) == x.parent || v.session == writer) {
                    v.active = false;
                }
            }
            let Some(text) = x.text else { continue };
            let base = x.base.ok_or("缺少草稿基线")?;
            if text.len() > 4 * 1024 * 1024
                || base.len() > 4 * 1024 * 1024
                || x.digest.as_ref().is_some_and(|d| *d != hash(&base))
            {
                return Err("草稿过大或基线不匹配".into());
            }
            let raw = json!({"text":text,"base":base,"digest":x.digest}).to_string();
            let key = hash(&raw);
            index.revision += 1;
            index.records.push(Version {
                entry: x.entry,
                session: writer.clone(),
                version: index.revision,
                time: x.time,
                key: key.clone(),
                bytes: raw.len(),
                active: true,
                digest: x.digest,
            });
            incoming.push((key, raw));
        }
        index.revision += 1;
        trim(&mut index)?;
        let data = serde_json::to_vec(&index).map_err(failure)?;
        if data.len() > 4 * 1024 * 1024 {
            return Err("草稿索引过大".into());
        }
        for (key, raw) in incoming {
            publish(&dir, &format!("{key}.draft"), raw.as_bytes())?;
        }
        publish(
            &dir,
            "previous.json",
            &serde_json::to_vec(&previous).map_err(failure)?,
        )?;
        publish(&dir, "index.json", &data)?;
        let keep: HashSet<_> = previous
            .records
            .iter()
            .chain(&index.records)
            .map(|r| r.key.as_str())
            .collect();
        if let Ok(files) = fs::read_dir(&dir) {
            for item in files.flatten() {
                let name = item.file_name();
                if let Some(key) = name.to_str().and_then(|s| s.strip_suffix(".draft"))
                    && key.len() == 64
                    && key.bytes().all(|b| b.is_ascii_hexdigit())
                    && !keep.contains(key)
                    && item.file_type().is_ok_and(|t| t.is_file())
                {
                    let _ = fs::remove_file(item.path());
                }
            }
        }
    }
    summary(&index, recovered)
}
