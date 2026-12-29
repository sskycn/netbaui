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
    pub(super) pages: HashMap<String, Rc<BuiltPage>>,
    pub(super) users: HashMap<PathBuf, HashSet<String>>,
    pub(super) ui: HashMap<String, String>,
    pub(super) verified_ui: output::Verified,
    pub(super) resources: HashMap<String, Rc<assets::Resource>>,
    pub(super) styles: HashMap<(styles::Selection, bool, Option<BTreeSet<String>>), File>,
    pub(super) bundle: Option<Rc<chunks::Bundle>>,
    pub(super) controller_sheet: Option<controllers::Sheet>,
    pub(super) compressed: compression::Cache,
    pub(super) rendered: HashMap<String, (pack::Rewrites, File)>,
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
