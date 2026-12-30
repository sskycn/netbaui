//! Source edges and caches of the last successfully published project.
//! Only the render step depends on an input used exclusively as an SSG model.
use super::{
    BuiltPage, File, assets, chunks, compression, controllers, output, pack, paths, ssr, styles,
};
use std::{
    collections::{BTreeSet, HashMap, HashSet},
    path::{Path, PathBuf},
    rc::Rc,
};

#[derive(PartialEq)]
enum Change {
    Model,
    Source,
}

#[derive(Default)]
pub(super) struct Graph {
    dirty: HashMap<String, Change>,
    pub(super) inputs: Option<super::restart::Inputs>,
    pub(super) private_roots: HashMap<String, crate::html::Node>,
    pub(super) pages: HashMap<String, Rc<BuiltPage>>,
    pub(super) users: HashMap<PathBuf, HashSet<String>>,
    pub(super) ui: HashMap<String, String>,
    pub(super) verified_ui: output::Verified,
    pub(super) still_images: HashMap<(String, &'static str), bool>,
    pub(super) resources: HashMap<String, Rc<assets::Resource>>,
    pub(super) styles: HashMap<(styles::Selection, bool, Option<BTreeSet<String>>), File>,
    pub(super) bundle: Option<Rc<chunks::Bundle>>,
    pub(super) controller_sheet: Option<Rc<controllers::Sheet>>,
    pub(super) compressed: compression::Cache,
    pub(super) rendered: HashMap<String, pack::Rendered>,
    pub(super) template_outputs: HashMap<String, ssr::Rendered>,
    pub(super) published: output::Publication,
}

impl Graph {
    pub(super) fn discard_pages(&mut self) {
        *self = Self {
            compressed: std::mem::take(&mut self.compressed),
            ..Self::default()
        };
    }

    pub(super) fn index_users(&mut self, previous: &mut Graph) {
        if self.pages.len() == previous.pages.len()
            && self.pages.iter().all(|(entry, page)| {
                previous.pages.get(entry).is_some_and(|old| {
                    Rc::ptr_eq(old, page) || old.record.dependencies == page.record.dependencies
                })
            })
        {
            self.users = std::mem::take(&mut previous.users);
            return;
        }
        for (entry, page) in &self.pages {
            for dep in &page.record.dependencies {
                // Directory removal or replacement invalidates its former descendants.
                for path in Path::new(dep)
                    .ancestors()
                    .filter(|p| !p.as_os_str().is_empty())
                {
                    self.users
                        .entry(path.into())
                        .or_default()
                        .insert(entry.clone());
                }
            }
        }
    }

    // Keep pending changes after a failed build. A source edit always takes
    // precedence over a model edit, including across consecutive attempts.
    pub(super) fn invalidate(&mut self, src: &Path, paths: &[PathBuf]) -> bool {
        let mut changed = HashSet::new();
        for path in paths {
            let resolved = paths::resolve(src, path);
            let Ok(relative) = resolved.strip_prefix(src) else {
                return false;
            };
            if relative.as_os_str().is_empty() {
                return false;
            }
            let Some(users) = self.users.get(relative) else {
                continue;
            };
            let mut source = false;
            for entry in users {
                let page = &self.pages[entry];
                if page.model_only
                    && page
                        .ssr
                        .as_ref()
                        .and_then(|s| s.model.as_ref())
                        .is_some_and(|(model, _)| relative == Path::new(model))
                {
                    self.dirty.entry(entry.clone()).or_insert(Change::Model);
                } else {
                    self.dirty.insert(entry.clone(), Change::Source);
                    source = true;
                }
                self.template_outputs.remove(entry);
            }
            if source {
                changed.insert(relative.to_path_buf());
            }
        }
        if !changed.is_empty() {
            self.resources.retain(|_, r| {
                r.source
                    .as_ref()
                    .is_none_or(|path| !path.ancestors().any(|parent| changed.contains(parent)))
            });
        }
        true
    }

    pub(super) fn changed(&self, entry: &str) -> bool {
        self.dirty.contains_key(entry)
    }

    pub(super) fn reusable(&self, entry: &str) -> Option<&Rc<BuiltPage>> {
        self.pages
            .get(entry)
            .filter(|_| self.dirty.get(entry) != Some(&Change::Source))
    }
}

// A page can reach the same URL from several producers. A CSS import,
// script URL, download or other fixed use wins over every editable image.
// Keep this next to the page, independent of which URL wins a packing trial.
#[derive(Default)]
pub(super) struct Usage {
    fixed: HashSet<String>,
    pub images: HashMap<String, usize>,
}

impl Usage {
    pub fn pin_images(&mut self) {
        self.fixed.extend(self.images.drain().map(|(path, _)| path));
    }

    pub fn fixed(&mut self, path: &str) {
        self.images.remove(path);
        self.fixed.insert(path.to_owned());
    }

    pub fn image(&mut self, path: &str) {
        if !self.fixed.contains(path) {
            *self.images.entry(path.to_owned()).or_default() += 1;
        }
    }
}

impl Graph {
    // Check the resolved graph after linking, rewrites and template emission.
    // This also runs for check-only builds, before staging or retiring files.
    pub(super) fn verify(
        &self,
        pages: &[super::PageRecord],
        files: &super::Files,
    ) -> crate::CompileResult<()> {
        for page in pages {
            let assets = &self.pages[&page.entry].assets;
            let missing = |path: &str| {
                crate::html::Location::project().error(
                    "NB5001",
                    format!("Incomplete build: {} references missing {path}", page.entry),
                )
            };
            if !files.contains_key(&page.html) {
                return Err(missing(&page.html));
            }
            for name in page.assets.keys() {
                if !files.contains_key(name) {
                    return Err(missing(name));
                }
            }
            for name in assets.usage.fixed.iter().chain(&assets.scripts) {
                if !page.assets.contains_key(name) {
                    return Err(missing(name));
                }
            }
            for link in &page.links {
                if !self.pages.contains_key(link) {
                    return Err(missing(link));
                }
            }
        }
        Ok(())
    }
}
