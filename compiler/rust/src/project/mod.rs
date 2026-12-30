//! Optional file-based compiler. Plan all pages in memory before publishing any output.
mod analysis;
mod assets;
mod audit;
mod bridge;
pub use bridge::run_bridge;
mod chunks;
mod compression;
mod config;
mod constants;
mod controllers;
mod distribution;
mod verify;
pub use distribution::build_distribution;
mod graph;
mod restart;
use graph::Graph;
pub(crate) use restart::Inputs;
mod manifest;
pub use manifest::{FileRecord, Manifest, PageRecord, Totals};
mod markup;
mod output;
mod pack;
mod paths;
mod private_names;
pub(crate) mod ssr;
pub use ssr::{RenderPlan, SsrManifest, SsrTemplate};
mod styles;
mod transform;

use crate::{
    CompileResult, Diagnostic, components, compose,
    html::{self, Location},
};
use config::Config;
pub use config::{ProjectOptions, valid_base};
use indexmap::IndexMap;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::{
    collections::{BTreeSet, HashSet},
    fs,
    path::{Path, PathBuf},
    rc::Rc,
};

/// UI distribution expected by this compiler, independent of the Cargo package version.
pub const UI_VERSION: &str = env!("NETBA_UI_VERSION");

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum BuildRequest {
    Full,
    /// Plan and validate the complete output, including ownership, without writing.
    Check,
    /// All changes since the previous publication, relative to src. Include both sides of a rename.
    Changed(Vec<PathBuf>),
}

#[derive(Debug, Serialize)]
pub struct BuildReport {
    pub manifest: Manifest,
    pub rebuilt: Vec<String>,
    pub warnings: Vec<Diagnostic>,
}

pub(crate) fn digest(bytes: &[u8]) -> String {
    digest_hex(Sha256::digest(bytes).into())
}

fn digest_hex(bytes: [u8; 32]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut hash = String::with_capacity(64);
    for byte in bytes {
        hash.push(HEX[(byte >> 4) as usize] as char);
        hash.push(HEX[(byte & 15) as usize] as char);
    }
    hash
}

type Files = IndexMap<String, File>;

// Use at most one extra thread for independent work. Keep results in their
// original slots and run sequentially if the host cannot start a worker.
fn together<T: Send>(left: &mut [T], right: &mut [T], work: impl Fn(&mut T) + Sync) {
    let run = |items: &mut [T]| items.iter_mut().for_each(&work);
    if !left.is_empty()
        && !right.is_empty()
        && std::thread::available_parallelism().is_ok_and(|n| n.get() > 1)
    {
        let done = std::thread::scope(|scope| {
            let worker = std::thread::Builder::new()
                .stack_size(8 << 20)
                .spawn_scoped(scope, || run(right));
            if worker.is_ok() {
                run(left);
            }
            worker.is_ok()
        });
        if done {
            return;
        }
    }
    run(left);
    run(right);
}

#[derive(Clone)]
struct File {
    owner: String,
    data: Rc<[u8]>,
    hash: String,
    // Transformed UI modules have a different source digest from their output.
    ui_input: Option<String>,
    module: Option<Rc<transform::Script>>,
    private_sheet: Option<Rc<swc_css_ast::Stylesheet>>,
}
impl File {
    fn record(&self, path: &str) -> FileRecord {
        FileRecord {
            path: path.to_owned(),
            bytes: self.data.len(),
            hash: self.hash.clone(),
        }
    }

    fn new(owner: String, data: impl Into<Rc<[u8]>>) -> Self {
        let data = data.into();
        let hash = digest(&data);
        Self {
            owner,
            data,
            hash,
            ui_input: None,
            module: None,
            private_sheet: None,
        }
    }
}

fn unique(names: &mut Vec<String>) {
    names.sort_by(|a, b| paths::order(a, b));
    names.dedup();
}

struct BuiltPage {
    record: PageRecord,
    model_only: bool,
    ssr: Option<ssr::Source>,
    pending: Option<html::Node>,
    private_prefix: Option<String>,
    assets: assets::Generated,
    classes: Option<BTreeSet<String>>,
    controller_classes: Option<BTreeSet<String>>,
    warnings: Vec<Diagnostic>,
}

/// Resolved paths and preview settings for tools observing a project.
/// The config file path is available even when using implicit defaults.
#[derive(Debug)]
pub struct ProjectConfig<'a> {
    pub file: &'a Path,
    pub src: &'a Path,
    pub out_dir: &'a Path,
    pub base: &'a str,
    pub host: &'a str,
    pub port: u16,
}

/// One independently configured project. Only successful publications replace its graph.
pub struct Project {
    options: ProjectOptions,
    config: Config,
    graph: Graph,
    full: bool,
    production: bool,
    audit: bool,
    analysis: Option<analysis::Analysis>,
}

impl Project {
    /// The latest valid configuration. A valid configuration may still have build errors.
    pub fn config(&self) -> ProjectConfig<'_> {
        let cfg = &self.config;
        ProjectConfig {
            file: &cfg.file,
            src: &cfg.src,
            out_dir: &cfg.out,
            base: &cfg.settings.base,
            host: &cfg.settings.host,
            port: cfg.settings.port,
        }
    }

    /// Literal URL byte offsets for Studio. Use the same resolver and
    /// visitors as project linking, but never emit or execute user code.
    #[doc(hidden)]
    pub fn editor_links(entry: &str, text: &str) -> Result<Vec<(usize, String)>, Diagnostic> {
        let at = transform::location(entry, text);
        let mut links = vec![];
        if entry.ends_with(".css") {
            transform::stylesheet(
                &at,
                Some(&mut |value, offset| {
                    links.push((offset, value.to_owned()));
                    Ok(value.to_owned())
                }),
                None,
            )
            .map_err(|e| *e)?;
        } else {
            transform::inspect_script(&at, &mut |value, offset, module| {
                if !module || value.starts_with(['.', '/']) {
                    links.push((offset, value.to_owned()));
                }
                Ok(value.to_owned())
            })
            .map_err(|e| *e)?;
        }
        Ok(links)
    }

    /// Source and resolved directory settings from one read for Studio revisions.
    #[doc(hidden)]
    pub fn editor_settings(&self) -> (&str, [&str; 3]) {
        let s = &self.config.settings;
        (&self.config.source, [&s.pages, &s.layouts, &s.assets])
    }

    /// UI distribution used to resolve the project's browser assets.
    pub fn ui_dist(&self) -> &Path {
        &self.config.dist
    }

    pub fn open(options: ProjectOptions) -> Result<Self, Diagnostic> {
        Self::configured(options, false)
    }

    /// Use the native build preset unless the caller selected a different preset.
    pub fn production(options: ProjectOptions) -> Result<Self, Diagnostic> {
        Self::configured(options, true)
    }

    fn configured(options: ProjectOptions, production: bool) -> Result<Self, Diagnostic> {
        Config::load(options.clone(), production)
            .map(|config| Self {
                config,
                options,
                graph: Graph::default(),
                full: true,
                production,
                audit: false,
                analysis: None,
            })
            .map_err(|e| *e)
    }

    pub fn build(&mut self, request: BuildRequest) -> Result<BuildReport, Diagnostic> {
        self.update(request, true)
    }

    /// Run the read-only project check with additional static page diagnostics.
    /// NB7xxx warnings are gate failures in the native test command.
    pub fn test(mut self) -> Result<BuildReport, Diagnostic> {
        self.audit = true;
        self.build_once(BuildRequest::Check)
    }

    /// Compare a fresh plan with the published project without writing files.
    pub fn verify(mut self) -> Result<BuildReport, Diagnostic> {
        self.full = true;
        self.run(true, false, true).map_err(|e| *e)
    }

    /// Publish with an explanation of this build. Replay planning to retain
    /// exact decisions even when a previous publication lacks diagnostics.
    pub fn build_analyzed(mut self) -> Result<(BuildReport, serde_json::Value), Diagnostic> {
        self.analysis = Some(Default::default());
        let report = self.update(BuildRequest::Full, false)?;
        let analysis = self.analysis.take().unwrap().finish(&report.manifest);
        Ok((report, analysis))
    }

    /// Finish a project without keeping an incremental graph for another build.
    pub fn build_once(mut self, request: BuildRequest) -> Result<BuildReport, Diagnostic> {
        self.update(request, false)
    }

    fn update(&mut self, request: BuildRequest, retain: bool) -> Result<BuildReport, Diagnostic> {
        // Record changes before reading config so a failed build cannot lose edits.
        if let BuildRequest::Changed(paths) = &request {
            if !self.full && !self.graph.invalidate(&self.config.src, paths) {
                self.full = true;
            }
        } else {
            self.full = true;
        }
        let config = Config::load(self.options.clone(), self.production).map_err(|e| *e)?;
        if self.config != config {
            self.full = true;
            self.config = config;
        }
        if !self.full
            && !output::verify_ui(&self.config, &self.graph.ui, &mut self.graph.verified_ui)
        {
            // A removed input may no longer be reachable after this edit.
            self.full = true;
        }
        let check = request == BuildRequest::Check;
        self.run(check, retain && !check, false).map_err(|e| *e)
    }

    fn entries(&self) -> CompileResult<IndexMap<String, String>> {
        let cfg = &self.config;
        if let Some((entry, dest)) = &cfg.single {
            return Ok(IndexMap::from([(entry.clone(), dest.clone())]));
        }
        if !cfg.pages.is_dir() || fs::canonicalize(&cfg.pages).ok().as_ref() != Some(&cfg.pages) {
            return Err(Location::project().error("NB5002", "Expected a pages directory under src"));
        }
        let error = |e: std::io::Error| Location::project().error("NB2001", e.to_string());
        let mut dirs = vec![cfg.pages.clone()];
        let mut entries = IndexMap::with_capacity(self.graph.pages.len());
        while let Some(dir) = dirs.pop() {
            // Resolve common prefixes once per directory. Still enumerate every
            // child on edits to detect additions, removals and replaced entries.
            let prefix = |root: &Path| -> CompileResult<String> {
                let mut name = paths::logical(dir.strip_prefix(root).unwrap())?;
                if !name.is_empty() {
                    name.push('/');
                }
                Ok(name)
            };
            let mut prefixes = None;
            for child in fs::read_dir(&dir).map_err(error)? {
                let child = child.map_err(error)?;
                let kind = child.file_type().map_err(error)?;
                if kind.is_dir() {
                    dirs.push(child.path());
                } else if kind.is_file() {
                    if prefixes.is_none() {
                        prefixes = Some((prefix(&cfg.pages)?, prefix(&cfg.src)?));
                    }
                    let (from_pages, from_src) = prefixes.as_ref().unwrap();
                    let name = child.file_name().into_string().map_err(|_| {
                        Location::project().error("NB2003", "Expected a UTF-8 path")
                    })?;
                    let dest = if ssr::is_template(&name) {
                        format!("{from_pages}{}.html", name.rsplit_once('.').unwrap().0)
                    } else if paths::is_html(&name) {
                        format!("{from_pages}{name}")
                    } else {
                        continue;
                    };
                    entries.insert(format!("{from_src}{name}"), dest);
                }
            }
        }
        entries.sort_by(|_, a, _, b| paths::order(a, b));
        for pair in entries.values().zip(entries.values().skip(1)) {
            if pair.0 == pair.1 {
                return Err(
                    Location::project().error("NB5001", format!("Two pages target {}", pair.0))
                );
            }
        }
        Ok(entries)
    }

    fn compile_page(
        &self,
        entries: &IndexMap<String, String>,
        entry: &str,
        dest: &str,
        templates: &mut compose::Templates,
        resources: &mut assets::Resources<'_>,
    ) -> CompileResult<BuiltPage> {
        let cfg = &self.config;
        let settings = cfg.html(entry);
        let mut deps = HashSet::new();
        let mut root = templates.compose(None, &settings, Some(&mut deps))?;
        let mut source = templates.template.take();
        if let Some(template) = &mut source {
            template.configure(cfg, entry, &mut root)?;
        }
        let mut names = vec![];
        let eligible = cfg.settings.max_compress
            && cfg.settings.minify
            && cfg.settings.modules.is_empty()
            && cfg.settings.extra.is_empty()
            && !cfg.settings.manual;
        // Explicit style groups cover dynamic classes. Only the automatic
        // split may isolate a verified script-free document from those users.
        let static_page =
            eligible && (cfg.settings.styles.is_empty() || cfg.auto_css) && styles::closed(&root);
        let bounded = eligible
            && cfg.settings.styles.is_empty()
            && cfg.auto_css
            && cfg.single.is_none()
            && cfg.settings.js_mode == "shared"
            && (static_page || styles::bounded(&root, true));
        let short_ids = static_page
            && cfg.settings.styles.is_empty()
            && markup::closed(&root)
            && entries.len() == 1
            && settings.html_mode == crate::HtmlMode::Minimal;
        let mut compiled =
            components::expand_with_ids(&mut root, &settings, Some(&mut names), short_ids)?;
        if let Some(input) = &source {
            input.check_components(&mut root, &compiled)?;
        }
        // SSR has no request model at build time. Check all possible arms.
        // CSR and plain HTML expose only their static markup to the compiler.
        let audit_ssg = self.audit && source.as_ref().is_some_and(ssr::Source::is_ssg);
        if self.audit && !audit_ssg {
            audit::page(&mut root, &mut compiled.warnings)?;
        }
        let closed = static_page
            && cfg.single.is_none()
            && compiled.actions.is_empty()
            && compiled.options.is_empty()
            && cfg.settings.css_mode != "full";
        let class_set = if closed || bounded {
            let mut names = BTreeSet::new();
            root.visit(&mut |n| {
                if let Some(c) = n.attr("class") {
                    names.extend(c.split_ascii_whitespace().map(str::to_owned));
                }
                Ok(())
            })?;
            Some(names)
        } else {
            None
        };
        let (classes, controller_classes) = if closed {
            (class_set, None)
        } else {
            (None, class_set)
        };
        let mut page = PageRecord {
            entry: entry.to_owned(),
            html: dest.to_owned(),
            components: names,
            dependencies: deps.into_iter().collect(),
            links: vec![],
            interactions: compiled.actions.iter().map(|a| a.kind.clone()).collect(),
            assets: IndexMap::new(),
            script_free: true,
            render: source.as_ref().and_then(|s| s.render.clone()),
        };
        let mut generated = assets::generate(
            cfg,
            entries,
            resources,
            templates.inputs.as_mut(),
            &mut root,
            &compiled,
            &mut page,
        )?;
        let private_prefix = (bounded
            && source.is_none()
            && compiled.actions.is_empty()
            && compiled.options.is_empty())
        .then(|| private_names::prefix(&root))
        .flatten();
        if audit_ssg && let Some(input) = &mut source {
            input.map_elements(&mut root)?;
        }
        // Only retain expanded trees for pages with a pending site-wide
        // packing decision. Other pages can be serialized immediately.
        let pending = if classes.is_some() || generated.hints || private_prefix.is_some() {
            Some(root)
        } else {
            let file = pack::html_file(cfg, &page, &root)?;
            if generated.files.insert(dest.to_owned(), file).is_some() {
                return Err(root
                    .at
                    .error("NB5001", format!("Asset collides with page {dest}")));
            }
            None
        };

        // An explicitly linked JSON file can also be a packed asset.
        // In that case changing the model must recompile the page as well.
        let mut model_only = false;
        if let Some((name, _)) = source.as_ref().and_then(|s| s.model.as_ref()) {
            model_only = !page.dependencies.contains(name);
            page.dependencies.push(name.clone());
        }
        unique(&mut page.dependencies);
        unique(&mut page.links);
        unique(&mut page.interactions);
        page.assets.sort_by(|a, _, b, _| paths::order(a, b));
        Ok(BuiltPage {
            record: page,
            model_only,
            ssr: source.filter(|s| s.render.as_deref() != Some("csr")),
            pending,
            private_prefix,
            assets: generated,
            classes,
            controller_classes,
            warnings: compiled.warnings,
        })
    }

    fn run(&mut self, check: bool, retain: bool, deep: bool) -> CompileResult<BuildReport> {
        let cfg = &self.config;
        let mut clock = std::time::Instant::now();
        let mut analysis = self.analysis.take();
        let entries = self.entries()?;
        // Audits need the expanded tree and source locations. Watchers own
        // their richer in-memory graph and must subscribe before compiling.
        let persistent = !deep && !retain && !self.audit && cfg.single.is_none();
        let disk = (persistent && analysis.is_none())
            .then(|| output::saved(cfg))
            .flatten();
        if let Some(report) = disk.as_ref().and_then(|s| s.unchanged(cfg, &entries)) {
            return Ok(report);
        }
        let mut files = Files::with_capacity(entries.len());
        let mut templates = compose::Templates::new(cfg.src.clone());
        // Incremental builds have verified every retained UI input against disk.
        // Source edits evict their own cache records. Page-specific option
        // imports are always resolved in the context of the current entry.
        let mut next = Graph::default();
        if persistent && !check {
            templates.inputs = Some(Default::default());
        }
        let mut resources = assets::Resources::new(
            (!self.full).then_some(&self.graph.resources),
            (self.full && retain).then_some(&mut next.verified_ui),
        );
        resources.analysis = analysis.as_mut();
        let mut warnings = vec![];
        let mut pages = Vec::with_capacity(entries.len());
        let mut scripts = vec![];
        let mut rebuilt = vec![];
        next.pages.reserve(entries.len());
        let mut sheets = IndexMap::<String, (styles::Selection, Option<BTreeSet<String>>)>::new();
        for (entry, dest) in &entries {
            // Navigation links affect validation after a removal, not after a body edit.
            let old = self.graph.reusable(entry).filter(|p| {
                !self.full
                    && (!cfg.settings.max_compress
                        || (self.graph.pages.len() == 1) == (entries.len() == 1))
                    && p.record.links.iter().all(|link| entries.contains_key(link))
            });
            if old.is_none() || self.graph.changed(entry) {
                rebuilt.push(entry.clone());
            }
            let built = if let Some(old) = old {
                old.clone()
            } else {
                Rc::new(self.compile_page(&entries, entry, dest, &mut templates, &mut resources)?)
            };
            for (name, file) in &built.assets.files {
                if let Some(prev) = files.get(name) {
                    if prev.owner != file.owner
                        || (!Rc::ptr_eq(&prev.data, &file.data) && prev.data != file.data)
                    {
                        return Err(Location::project().error(
                            "NB5001",
                            format!("Two outputs target {name} ({}, {})", prev.owner, file.owner),
                        ));
                    }
                } else {
                    if (retain || templates.inputs.is_some()) && file.owner.starts_with("ui:") {
                        let key = name.strip_prefix("_netba/").unwrap();
                        let hash = file.ui_input.as_ref().unwrap_or(&file.hash);
                        next.ui.insert(key.to_owned(), hash.clone());
                    }
                    if retain && let Some(resource) = resources.get(&file.owner) {
                        next.resources.insert(file.owner.clone(), resource.clone());
                    }
                    files.insert(name.clone(), file.clone());
                }
            }
            if let Some(selection) = built.assets.styles {
                let selection = selection.with_groups(cfg);
                let (all, classes) = sheets
                    .entry(selection.path(cfg))
                    .or_insert_with(|| (styles::Selection::default(), Some(BTreeSet::new())));
                all.merge(selection);
                match (classes.as_mut(), &built.classes) {
                    (Some(all), Some(names)) => {
                        for name in names {
                            if !all.contains(name) {
                                all.insert(name.clone());
                            }
                        }
                    }
                    _ => *classes = None,
                }
            }
            pages.push(built.record.clone());
            if cfg.settings.js_mode == "shared" {
                scripts.push(built.assets.scripts.clone());
            }
            warnings.extend(built.warnings.iter().cloned());
            next.pages.insert(entry.clone(), built);
        }
        next.inputs = templates.inputs.take();
        drop(templates);
        drop(resources);
        if let Some(a) = &mut analysis {
            for page in &pages {
                a.dependencies
                    .insert(page.entry.clone(), page.dependencies.clone());
            }
            a.stage(&mut clock, "pages");
        }
        // Combine surviving pages too. Removing a page may shrink a shared sheet.
        for (path, (selection, classes)) in sheets {
            // An explicit group belongs to the shared sheet even on a static-only site.
            let classes = classes.filter(|_| cfg.settings.styles.is_empty());
            let key = (selection, cfg.settings.minify, classes);
            let previous = self
                .graph
                .styles
                .get(&key)
                .filter(|_| !self.full || selection != styles::Selection::ALL);
            let sheet = selection.render(cfg, key.2.as_ref(), previous)?;
            if (retain || next.inputs.is_some()) && selection == styles::Selection::ALL {
                next.ui
                    .insert(styles::full_name(cfg).into(), sheet.hash.clone());
            }
            if files.insert(path.clone(), sheet.clone()).is_some() {
                return Err(
                    Location::project().error("NB5001", format!("Asset collides with CSS {path}"))
                );
            }
            if retain {
                next.styles.insert(key, sheet);
            }
        }
        // Keep the parsed edges of protected modules until linking is done.
        // The original bytes override every consumer of the same final URL.
        let mut boundaries = BTreeSet::new();
        for page in next.pages.values() {
            if page.assets.preserve_modules {
                boundaries.extend(page.assets.scripts.iter().cloned());
            }
            for path in page.assets.originals.keys() {
                if files[path].module.is_some() {
                    boundaries.insert(path.clone());
                }
            }
        }
        private_names::optimize(
            &mut next,
            &pages,
            &cfg.settings.base,
            &mut files,
            analysis.as_mut(),
        );
        if let Some(a) = &mut analysis {
            a.scripts(&files);
            a.stage(&mut clock, "styles");
            if cfg.settings.js_mode != "shared" || !cfg.settings.minify {
                a.note("modules", "retain", "shared minification disabled");
            }
        }
        if !scripts.is_empty() {
            next.bundle = chunks::split(
                &mut files,
                &mut pages,
                &scripts,
                boundaries,
                cfg.settings.minify,
                self.graph.bundle.as_ref(),
                disk.as_ref(),
                retain,
                analysis.as_mut(),
            )?;
            // URL-sensitive graphs remain modular and skip the chunk hook.
            if next.bundle.is_none() && cfg.settings.minify {
                for file in files.values_mut().filter(|f| f.module.is_some()) {
                    let bytes = transform::emit(file.module.as_ref().unwrap().tree.clone(), true)?;
                    file.hash = digest(&bytes);
                    file.data = bytes.into();
                }
            }
        }
        for page in next.pages.values() {
            files.extend(page.assets.originals.clone());
        }
        if let Some(a) = &mut analysis {
            if next.bundle.is_none() && scripts.iter().any(|s| !s.is_empty()) {
                a.note("modules", "retain", "browser module boundaries required");
            }
            a.stage(&mut clock, "link");
        }
        if !deep && self.full && cfg.single.is_none() && cfg.settings.precompress {
            next.compressed.published = output::Encoded::open(cfg);
        }
        pack::finish(
            cfg,
            &mut pages,
            &mut files,
            &self.graph,
            &mut next,
            retain,
            analysis.as_mut(),
        )?;
        if let Some(a) = &mut analysis {
            for (name, file) in &files {
                if name.ends_with(".css") {
                    let reason = if file.owner.starts_with("css:") {
                        pages
                            .iter()
                            .filter_map(|p| p.assets.get(name))
                            .map(String::as_str)
                            .collect::<BTreeSet<_>>()
                            .into_iter()
                            .collect::<Vec<_>>()
                            .join(" / ")
                    } else {
                        "author stylesheet".into()
                    };
                    a.note(name, "css", reason);
                }
            }
            a.stage(&mut clock, "packing");
        }
        let ssr = ssr::index(
            cfg,
            &pages,
            &self.graph,
            &mut next,
            &mut files,
            retain,
            &mut warnings,
        )?;
        next.verify(&pages, &files)?;
        let restart = next
            .inputs
            .take()
            .filter(|_| warnings.is_empty())
            .map(|mut inputs| {
                inputs.ui = std::mem::take(&mut next.ui).into_iter().collect();
                (inputs, next.bundle.as_deref().map(chunks::Linked::save))
            });
        // A one-shot CLI build only needs the planned bytes and any encodings
        // already tried by the packer. Free the trees before peak encoder use.
        if !retain {
            next.discard_pages();
            for file in files.values_mut() {
                file.module = None;
            }
        }
        files.sort_by(|a, _, b, _| paths::order(a, b));
        let (records, totals) = manifest::records(&files);
        if let Some(a) = &mut analysis {
            a.stage(&mut clock, "renderAndVerify");
        }
        let [brotli, gzip] = if cfg.settings.precompress {
            compression::precompress(&mut files, &self.graph.compressed, &mut next.compressed)?
        } else {
            [vec![], vec![]]
        };
        if let Some(a) = &mut analysis {
            a.cache.restored_encodings = next.compressed.restored;
            a.stage(&mut clock, "encode");
        }
        let manifest = Manifest {
            version: UI_VERSION,
            pages,
            files: records,
            totals,
            brotli,
            gzip,
            ssr,
        };
        let managed = if deep { output::managed(cfg)? } else { None };
        if cfg.settings.manifest
            || managed.as_ref().is_some_and(|m| {
                m.contains_key("netbaui-manifest.json")
                    && !files.contains_key("netbaui-manifest.json")
            })
        {
            let data = if cfg.settings.max_compress {
                serde_json::to_vec(&manifest).unwrap()
            } else {
                let mut data = serde_json::to_vec_pretty(&manifest).unwrap();
                data.push(b'\n');
                data
            };
            if files
                .insert(
                    "netbaui-manifest.json".into(),
                    File::new("manifest".into(), data),
                )
                .is_some()
            {
                return Err(Location::project().error("NB5001", "Reserved manifest path"));
            }
        }
        let empty = output::Publication::default();
        let last = if self.full {
            &empty
        } else {
            &self.graph.published
        };
        let saved = restart
            .and_then(|(inputs, bundle)| restart::save(cfg, inputs, bundle, &files, &manifest));
        if deep {
            verify::published(cfg, &files, &manifest)?;
            if let Some(managed) = managed
                && (managed.len() != files.len()
                    || files
                        .iter()
                        .any(|(name, file)| managed.get(name) != Some(&file.hash)))
            {
                return Err(Location::project()
                    .error("NB5001", "Managed output list differs from clean build"));
            }
        } else {
            next.published = output::publish(cfg, &files, check, retain.then_some(last), saved)?;
        }
        if retain {
            if !self.full {
                next.verified_ui = std::mem::take(&mut self.graph.verified_ui);
                next.verified_ui
                    .retain(|name, _| next.ui.contains_key(name));
            }
            if !self.full && cfg.settings.precompress {
                next.compressed.remember(&mut self.graph.compressed);
            }
            next.index_users(&mut self.graph);
            self.graph = next;
            self.full = false;
        }
        if let Some(a) = &mut analysis {
            a.stage(&mut clock, "publish");
        }
        self.analysis = analysis;
        Ok(BuildReport {
            manifest,
            rebuilt,
            warnings,
        })
    }
}
