//! Review a bounded set of generated files before publishing on the dev thread.
pub(crate) mod upgrade;

use super::{
    Result,
    generate::{self, Document, Draft, Page, Theme},
    nonce,
};
use netbaui_compiler::{BuildRequest, Project, ProjectOptions};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeMap, HashMap, HashSet},
    fs,
    io::{ErrorKind, Write},
    path::{Component, Path, PathBuf},
};
use tempfile::{NamedTempFile, tempdir};

const META: &str = ".netbaui/studio.json";
const STALE: &str = "项目文件已变化，请重新查看差异";
const LIMIT: u64 = 4 * 1024 * 1024;

pub(super) fn hash(text: &str) -> String {
    use std::fmt::Write as _;
    let mut hash = String::with_capacity(64);
    for byte in Sha256::digest(text.as_bytes()) {
        write!(hash, "{byte:02x}").unwrap();
    }
    hash
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct State {
    version: u8,
    theme: Option<Theme>,
    pages: BTreeMap<String, Page>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    documents: BTreeMap<String, Document>,
    hashes: BTreeMap<String, String>,
}

pub struct Workspace {
    pub(super) root: PathBuf,
    pub src: String,
    pub pages: String,
    pub layouts: String,
    pub assets: String,
    pub layout: Option<String>,
    state: State,
    pub(super) revision: String,
    url: String,
}

// All targets are relative names chosen by the generator. Check ancestors even
// for a missing leaf, including on the second pass immediately before writing.
pub(super) fn target(root: &Path, file: &str) -> Result<PathBuf> {
    let mut path = root.to_owned();
    for part in Path::new(file).components() {
        let Component::Normal(name) = part else {
            return Err(format!("非法路径 {file}"));
        };
        path.push(name);
        match fs::symlink_metadata(&path) {
            Ok(m) if m.is_symlink() || fs::canonicalize(&path).ok().as_ref() != Some(&path) => {
                return Err(format!("拒绝链接路径 {file}"));
            }
            Err(e) if e.kind() != ErrorKind::NotFound => return Err(e.to_string()),
            _ => {}
        }
    }
    Ok(path)
}
pub(super) fn read(root: &Path, file: &str) -> Result<Option<String>> {
    let path = target(root, file)?;
    match fs::metadata(&path) {
        Ok(meta) if meta.is_file() && meta.len() <= LIMIT && super::media::mime(file).is_some() => {
            fs::read(path)
                .map(|bytes| Some(super::media::encode(&bytes)))
                .map_err(|e| e.to_string())
        }
        Ok(meta) if meta.is_file() && meta.len() <= LIMIT => fs::read_to_string(path)
            .map(Some)
            .map_err(|e| e.to_string()),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        _ => Err(format!(
            "无法编辑 {file}，目标必须是小于 4 MiB 的普通文本文件"
        )),
    }
}
impl Workspace {
    pub(super) fn managed(&self, entry: &str) -> bool {
        self.state
            .hashes
            .keys()
            .any(|key| key.eq_ignore_ascii_case(entry))
            || self
                .state
                .documents
                .keys()
                .any(|slug| entry.eq_ignore_ascii_case(&format!("{}/{slug}.html", self.pages)))
    }

    pub(super) fn handwritten(&self, entry: &str) -> Result<String> {
        let relative = entry
            .strip_prefix(&self.pages)
            .and_then(|p| p.strip_prefix('/'))
            .ok_or("请选择页面目录中的源码")?;
        if relative.contains(['\\', ':', '\0'])
            || relative.split('/').any(|s| matches!(s, "" | "." | ".."))
            || !matches!(
                relative
                    .rsplit_once('.')
                    .map(|(_, s)| s.to_ascii_lowercase())
                    .as_deref(),
                Some("html" | "htm" | "nbhtml")
            )
        {
            return Err("请选择 HTML 或 nbhtml 页面".into());
        }
        if self.managed(entry) {
            return Err("请在对应的托管编辑器中修改页面".into());
        }
        let path = target(&self.root, &format!("{}/{entry}", self.src))?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::MetadataExt;
            if fs::metadata(&path).is_ok_and(|m| m.nlink() > 1) {
                return Err("不支持编辑硬链接页面".into());
            }
        }
        self.source(entry)?.ok_or("找不到页面".into())
    }

    pub fn previous(&self, slug: &str) -> Option<&Page> {
        self.state.pages.get(slug)
    }
    pub fn project_theme(&self) -> Option<&Theme> {
        self.state.theme.as_ref()
    }
    pub fn open(options: &ProjectOptions) -> Result<Self> {
        let project = Project::open(options.clone()).map_err(|e| e.to_string())?;
        Self::from_project(&project)
    }

    pub(super) fn from_project(project: &Project) -> Result<Self> {
        let config = project.config();
        let root = fs::canonicalize(config.file.parent().ok_or("缺少项目根目录")?)
            .map_err(|e| e.to_string())?;
        let src = config
            .src
            .strip_prefix(&root)
            .map_err(|_| "Studio 只允许修改项目目录内的源码")?
            .to_string_lossy()
            .replace('\\', "/");
        let meta = root.join(".netbaui");
        if src.is_empty()
            || config.src.starts_with(&meta)
            || meta.starts_with(config.src)
            || config.out_dir.starts_with(&meta)
            || meta.starts_with(config.out_dir)
        {
            return Err("请将源码、发布目录和 .netbaui 放在互不重叠的目录中".into());
        }
        let (raw, [pages, layouts, assets]) = project.editor_settings();
        let dir = |name: &str, configured: &str| -> Result<String> {
            let mut parts = Vec::new();
            for part in Path::new(configured).components() {
                match part {
                    Component::Normal(v) => parts.push(v.to_string_lossy()),
                    Component::CurDir => (),
                    _ => return Err(format!("Studio 需要相对目录 {name}")),
                }
            }
            if parts.is_empty()
                || configured.contains(['"', '\'', '<', '>', '#', '?', '{', '}', ':', '\n', '\r'])
            {
                return Err(format!("无法安全引用目录 {name}"));
            }
            Ok(parts.join("/"))
        };
        let pages = dir("pages", pages)?;
        let layouts = dir("layouts", layouts)?;
        let assets = dir("assets", assets)?;
        let mut layout = None;
        for filename in ["shell.html", "admin.html"] {
            let file = format!("{layouts}/{filename}");
            if let Some(text) = read(&root, &format!("{src}/{file}"))?
                && text.contains("<nb-app")
                && text.contains("{{nb:section}}")
                && text.contains("<nb-slot>")
            {
                layout = Some(file);
                break;
            }
        }
        let meta = read(&root, META)?;
        let state = match &meta {
            Some(text) => {
                serde_json::from_str::<State>(text).map_err(|e| format!("{META} · {e}"))?
            }
            None => State {
                version: 1,
                theme: None,
                pages: BTreeMap::new(),
                documents: BTreeMap::new(),
                hashes: BTreeMap::new(),
            },
        };
        if state.version != 1 {
            return Err("不支持的 Studio 配置版本".into());
        }
        let revision = hash(&format!("{raw}\0{src}\0{meta:?}"));
        let host = match config.host {
            "0.0.0.0" | "::" => "127.0.0.1",
            other => other,
        };
        let host = if host.contains(':') {
            format!("[{host}]")
        } else {
            host.to_owned()
        };
        let url = format!(
            "http://{host}:{}{}/",
            config.port,
            config.base.trim_end_matches('/')
        );
        Ok(Self {
            root,
            src,
            pages,
            layouts,
            assets,
            layout,
            state,
            revision,
            url,
        })
    }
    pub fn describe(&self, diagnostic: Option<&str>) -> Value {
        json!({"name":self.root.file_name().unwrap_or_default().to_string_lossy(),"url":self.url,
            "layout":self.layout,"theme":self.state.theme,"pages":self.state.pages,
            "documents":self.state.documents,"palette":generate::PALETTE,
            "revision":self.revision,"error":diagnostic})
    }
    pub fn source(&self, file: &str) -> Result<Option<String>> {
        read(&self.root, &format!("{}/{file}", self.src))
    }

    pub(super) fn saved(&self) -> impl Iterator<Item = &Page> {
        self.state.pages.values()
    }

    pub fn plan(self, draft: Draft, options: &ProjectOptions) -> Result<Plan> {
        if draft.revision != self.revision {
            return Err(STALE.into());
        }
        if let Some(document) = draft.document {
            if draft.page.is_some()
                || draft.theme.is_some()
                || !draft.linked.is_empty()
                || draft.menu
                || draft.attach
            {
                return Err("请单独审阅静态页面".into());
            }
            let mut ws = self;
            let mut plan = ws.empty_plan()?;
            let html = document.html()?;
            let slug = &document.slug;
            let name = format!("{}/{slug}.html", ws.pages);
            if ws.previous(slug).is_some()
                || ws
                    .source(&format!("{}/{slug}/index.html", ws.pages))?
                    .is_some()
                || (!ws.state.documents.contains_key(slug) && ws.source(&name)?.is_some())
            {
                return Err("该页面已存在，请更换页面标识".into());
            }
            plan.managed(&mut ws, &name, html)?;
            ws.state.documents.insert(slug.clone(), document);
            return ws.finish(plan, options);
        }
        if draft.theme.is_none() && draft.page.is_none() {
            return Err("请选择主题或页面".into());
        }
        for linked in &draft.linked {
            let page = draft.page.as_ref().ok_or("同步关联页面需要当前页面")?;
            let previous = self.previous(&linked.slug).ok_or("关联页面不存在")?;
            if page.source_url.is_none()
                || linked.source_url != page.source_url
                || previous.source_url != page.source_url
                || linked.digest != page.digest
            {
                return Err("只能同步同一文档下的已生成页面".into());
            }
        }
        let links = draft
            .page
            .iter()
            .filter(|_| draft.menu)
            .map(|p| (p.slug.clone(), p.title.clone()))
            .collect();
        let pages = draft.page.into_iter().chain(draft.linked).collect();
        self.stage(pages, links, draft.theme, draft.attach, options)
    }

    pub(super) fn empty_plan(&self) -> Result<Plan> {
        Ok(Plan {
            id: nonce()?,
            revision: self.revision.clone(),
            changes: Vec::new(),
            folders: vec![],
            copies: vec![],
            draft_stamp: None,
            version: None,
            preserved: Vec::new(),
            notes: Vec::new(),
        })
    }

    pub(super) fn batch(
        self,
        pages: Vec<Page>,
        links: Vec<(String, String)>,
        options: &ProjectOptions,
    ) -> Result<Plan> {
        self.stage(pages, links, None, false, options)
    }

    fn stage(
        mut self,
        pages: Vec<Page>,
        links: Vec<(String, String)>,
        theme: Option<Theme>,
        attach: bool,
        options: &ProjectOptions,
    ) -> Result<Plan> {
        let mut plan = self.empty_plan()?;
        if let Some(theme) = theme {
            generate::theme(&mut self, &mut plan, &theme, attach)?;
            self.state.theme = Some(theme);
        }
        let mut slugs = HashSet::new();
        for page in &pages {
            if !slugs.insert(&page.slug) {
                return Err(format!("重复的页面标识 · {}", page.slug));
            }
            generate::page(&mut self, &mut plan, page, attach)
                .map_err(|e| format!("{} · {e}", page.slug))?;
        }
        if !links.is_empty() {
            generate::menu(&self, &mut plan, &links)?;
        }
        for page in pages {
            self.state.pages.insert(page.slug.clone(), page);
        }
        self.finish(plan, options)
    }

    fn finish(self, mut plan: Plan, options: &ProjectOptions) -> Result<Plan> {
        let meta = serde_json::to_string_pretty(&self.state).map_err(|e| e.to_string())? + "\n";
        if meta.len() > LIMIT as usize {
            return Err("Studio 配置过大".into());
        }
        plan.record(META.to_string(), read(&self.root, META)?, meta, "settings")?;
        if !plan.changes.is_empty() && !plan.conflicts() {
            self.check_staged(&plan, options)?;
        }
        Ok(plan)
    }

    // Compile a complete, isolated source tree. Validation must never write
    // into the live preview or use an unreviewed file from the output cache.
    pub(super) fn check_staged(&self, plan: &Plan, options: &ProjectOptions) -> Result<()> {
        let (_stage, candidate) = self.staged(plan, options)?;
        Project::open(candidate)
            .and_then(|p| p.build_once(BuildRequest::Check))
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub(super) fn staged(
        &self,
        plan: &Plan,
        options: &ProjectOptions,
    ) -> Result<(tempfile::TempDir, ProjectOptions)> {
        let stage = tempdir().map_err(|e| e.to_string())?;
        let stage_root = fs::canonicalize(stage.path()).map_err(|e| e.to_string())?;
        let src = stage_root.join("src");
        let mut replacements = HashMap::new();
        for change in &plan.changes {
            if change.file != META {
                let relative = Path::new(&change.file)
                    .strip_prefix(&self.src)
                    .map_err(|_| STALE)?;
                replacements.insert(src.join(relative), change.output());
            }
        }
        copy_sources(
            &self.root.join(&self.src),
            &src,
            &mut (128 * 1024 * 1024),
            &replacements,
        )
        .map_err(|e| format!("暂存失败 · {e}"))?;
        for (path, text) in replacements {
            let Some(text) = text else { continue };
            let bytes = super::media::bytes(&path.to_string_lossy(), text)?;
            fs::create_dir_all(path.parent().unwrap())
                .and_then(|()| fs::write(path, bytes))
                .map_err(|e| e.to_string())?;
        }
        let mut candidate = options.clone();
        candidate.overrides.insert("src".into(), json!(src));
        candidate
            .overrides
            .insert("outDir".into(), json!(stage_root.join("dist")));
        Ok((stage, candidate))
    }
}

fn copy_sources(
    from: &Path,
    to: &Path,
    budget: &mut u64,
    replacements: &HashMap<PathBuf, Option<&str>>,
) -> std::io::Result<()> {
    fs::create_dir(to)?;
    for item in fs::read_dir(from)? {
        let item = item?;
        let dest = to.join(item.file_name());
        let kind = item.file_type()?;
        if kind.is_dir() {
            copy_sources(&item.path(), &dest, budget, replacements)?;
        } else if kind.is_file() {
            *budget = budget
                .checked_sub(item.metadata()?.len())
                .ok_or_else(|| std::io::Error::other("源码超过 128 MiB"))?;
            // Count and inspect all inputs, including files replaced in the draft.
            if !replacements.contains_key(&dest) {
                fs::copy(item.path(), dest)?;
            }
        } else {
            return Err(std::io::Error::other(format!(
                "不支持符号链接或特殊文件 {}",
                item.path().display()
            )));
        }
    }
    Ok(())
}

#[derive(Serialize)]
pub(super) struct Change {
    pub(super) file: String,
    pub(super) before: Option<String>,
    pub(super) after: String,
    pub(super) kind: &'static str,
}
impl Change {
    fn output(&self) -> Option<&str> {
        (self.kind != "remove").then_some(self.after.as_str())
    }
}

#[derive(Serialize)]
pub struct Plan {
    pub id: String,
    #[serde(skip)]
    pub(super) revision: String,
    pub(super) changes: Vec<Change>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub(super) folders: Vec<(String, bool)>,
    #[serde(skip)]
    pub(super) copies: Vec<(String, String)>,
    #[serde(skip)]
    pub(super) draft_stamp: Option<String>,
    #[serde(skip)]
    pub(super) version: Option<String>,
    preserved: Vec<String>,
    pub notes: Vec<String>,
}

impl Plan {
    pub(super) fn record(
        &mut self,
        file: String,
        before: Option<String>,
        after: String,
        kind: &'static str,
    ) -> Result<()> {
        if kind != "remove" && before.as_ref() == Some(&after) {
            return Ok(());
        }
        if after.len()
            > if super::media::mime(&file).is_some() {
                6 * 1024 * 1024
            } else {
                LIMIT as usize
            }
            || self
                .changes
                .iter()
                .any(|c| c.file.eq_ignore_ascii_case(&file))
        {
            return Err(format!("文件过大或重复 {file}"));
        }
        self.changes.push(Change {
            file,
            before,
            after,
            kind,
        });
        Ok(())
    }
    pub fn managed(&mut self, ws: &mut Workspace, name: &str, text: String) -> Result<()> {
        // Several pages can propose the same shared helper in one review.
        let file = format!("{}/{name}", ws.src);
        if self
            .changes
            .iter()
            .any(|c| c.file == file && c.after == text)
        {
            return Ok(());
        }
        let before = ws.source(name)?;
        let kind = if let Some(original) = &before {
            if original != &text && ws.state.hashes.get(name) != Some(&hash(original)) {
                "conflict"
            } else {
                "update"
            }
        } else {
            "create"
        };
        ws.state.hashes.insert(name.to_owned(), hash(&text));
        self.record(file, before, text, kind)
    }
    pub fn once(&mut self, ws: &Workspace, name: &str, text: String) -> Result<()> {
        let file = format!("{}/{name}", ws.src);
        if self.preserved.contains(&file)
            || self
                .changes
                .iter()
                .any(|c| c.file == file && c.kind == "starter" && c.after == text)
        {
            return Ok(());
        }
        if ws.source(name)?.is_some() {
            self.preserved.push(file);
            Ok(())
        } else {
            self.record(file, None, text, "starter")
        }
    }
    pub fn patch(
        &mut self,
        ws: &Workspace,
        name: &str,
        before: String,
        after: String,
    ) -> Result<()> {
        self.record(format!("{}/{name}", ws.src), Some(before), after, "patch")
    }
    pub(super) fn conflicts(&self) -> bool {
        self.changes.iter().any(|c| c.kind == "conflict")
    }
    pub fn describe(&self) -> Value {
        json!(self)
    }
    pub(super) fn files(&self) -> Vec<Value> {
        let mut ordered = self.changes.iter().collect::<Vec<_>>();
        ordered.sort_by_key(|c| &c.file);
        ordered.into_iter().map(|change| json!({
            "file":change.file,"kind":change.kind,
            "beforeHash":change.before.as_deref().map(hash),"afterHash":change.output().map(hash)
        })).collect()
    }

    pub fn apply(self, ws: &Workspace, build: impl FnOnce() -> Result<()>) -> Result<()> {
        if ws.revision != self.revision
            || self.conflicts()
            || (self.changes.is_empty() && self.folders.is_empty())
        {
            return Err(STALE.into());
        }
        for change in &self.changes {
            if read(&ws.root, &change.file)? != change.before {
                return Err(STALE.into());
            }
        }
        for (source, digest) in &self.copies {
            if hash(&read(&ws.root, source)?.ok_or(STALE)?) != *digest {
                return Err(STALE.into());
            }
        }
        let history = super::history::prepare(ws, &self)?;
        let mut removed = vec![];
        let mut completed = 0;
        let mut dirs = Vec::new();
        let result = (|| {
            for (name, create) in &self.folders {
                if *create {
                    let dir = target(&ws.root, name)?;
                    fs::create_dir(&dir).map_err(|e| e.to_string())?;
                    dirs.push(dir);
                }
            }
            for change in &self.changes {
                let path = target(&ws.root, &change.file)?;
                let mut parent = path.parent().unwrap();
                let mut create = Vec::new();
                while !parent.exists() {
                    create.push(parent.to_owned());
                    parent = parent.parent().unwrap();
                }
                for dir in create.into_iter().rev() {
                    fs::create_dir(&dir).map_err(|e| e.to_string())?;
                    dirs.push(dir);
                }
                replace(
                    &ws.root,
                    &change.file,
                    change.before.as_deref(),
                    change.output(),
                )?;
                completed += 1;
            }
            // Only empty directories can be removed. Concurrent additions
            // abort the move and are never recursively deleted.
            for (name, create) in self.folders.iter().rev() {
                if !create {
                    let dir = target(&ws.root, name)?;
                    fs::remove_dir(&dir).map_err(|e| e.to_string())?;
                    removed.push(name);
                }
            }
            build()
        })();
        if result.is_err() {
            let mut conflicts = Vec::new();
            for name in removed.into_iter().rev() {
                if target(&ws.root, name)
                    .and_then(|dir| fs::create_dir(dir).map_err(|e| e.to_string()))
                    .is_err()
                {
                    conflicts.push(name.clone());
                }
            }
            for change in self.changes[..completed].iter().rev() {
                let rollback = replace(
                    &ws.root,
                    &change.file,
                    change.output(),
                    change.before.as_deref(),
                );
                if rollback.is_err() {
                    conflicts.push(change.file.clone());
                }
            }
            for dir in dirs.iter().rev() {
                let _ = fs::remove_dir(dir);
            }
            if !conflicts.is_empty() {
                return Err(format!("回滚发生冲突，请检查 {}", conflicts.join(", ")));
            }
        }
        if let Some(path) = history {
            super::history::finish(ws, path, result.is_ok());
        }
        result
    }
}
pub(super) fn check(options: ProjectOptions) -> Result<()> {
    Project::open(options)
        .and_then(|project| project.build_once(BuildRequest::Check))
        .map(|_| ())
        .map_err(|e| e.to_string())
}

fn replace(root: &Path, file: &str, before: Option<&str>, after: Option<&str>) -> Result<()> {
    let path = target(root, file)?;
    let Some(after) = after else {
        if before.is_none() || read(root, file)?.as_deref() != before {
            return Err(STALE.into());
        }
        return fs::remove_file(path).map_err(|e| e.to_string());
    };
    let mut stage = NamedTempFile::new_in(path.parent().unwrap()).map_err(|e| e.to_string())?;
    stage
        .write_all(&super::media::bytes(file, after)?)
        .map_err(|e| e.to_string())?;
    if read(root, file)?.as_deref() != before {
        return Err(STALE.into());
    }
    if before.is_some() {
        stage
            .as_file()
            .set_permissions(
                fs::metadata(&path)
                    .map_err(|e| e.to_string())?
                    .permissions(),
            )
            .map_err(|e| e.to_string())?;
        stage.persist(path)
    } else {
        stage.persist_noclobber(path)
    }
    .map_err(|e| e.to_string())?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn failed_publication_restores_owned_files_and_keeps_concurrent_edits() {
        let dir = tempdir().unwrap();
        let root = fs::canonicalize(dir.path()).unwrap();
        fs::write(root.join("before"), "original").unwrap();
        fs::write(root.join("added"), "generated").unwrap();
        let ws = Workspace {
            root: root.clone(),
            revision: "v1".into(),
            src: "src".into(),
            pages: "pages".into(),
            layouts: "layouts".into(),
            assets: "assets".into(),
            layout: None,
            state: State {
                version: 1,
                theme: None,
                pages: BTreeMap::new(),
                documents: BTreeMap::new(),
                hashes: BTreeMap::new(),
            },
            url: String::new(),
        };
        let mut plan = Plan {
            id: "plan".into(),
            revision: ws.revision.clone(),
            changes: Vec::new(),
            folders: vec![],
            copies: vec![],
            draft_stamp: None,
            version: None,
            preserved: Vec::new(),
            notes: Vec::new(),
        };
        for file in [
            "before",
            "nested/new",
            "concurrent",
            META,
            "netbaui.openapi.json",
        ] {
            plan.record(
                file.into(),
                read(&root, file).unwrap(),
                "staged".into(),
                "create",
            )
            .unwrap();
        }
        plan.record(
            "added".into(),
            Some("generated".into()),
            String::new(),
            "remove",
        )
        .unwrap();
        let error = plan
            .apply(&ws, || {
                assert!(!root.join("added").exists());
                assert_eq!(read(&root, "before").unwrap().as_deref(), Some("staged"));
                fs::write(root.join("concurrent"), "manual").unwrap();
                Err("failed".into())
            })
            .unwrap_err();
        assert!(error.contains("concurrent"));
        assert_eq!(read(&root, "added").unwrap().as_deref(), Some("generated"));
        assert_eq!(
            read(&root, "concurrent").unwrap().as_deref(),
            Some("manual")
        );
        assert_eq!(read(&root, "before").unwrap().as_deref(), Some("original"));
        assert!(!root.join("nested").exists());
        assert!(!root.join(".netbaui").exists());
        assert!(!root.join("netbaui.openapi.json").exists());
    }

    #[cfg(unix)]
    #[test]
    fn reject_symlinks_including_missing_leaves() {
        let dir = tempdir().unwrap();
        let root = fs::canonicalize(dir.path()).unwrap();
        std::os::unix::fs::symlink(&root, root.join("linked")).unwrap();
        assert!(target(&root, "linked/new.css").is_err());
        assert!(target(&root, "../new.css").is_err());
    }
}
