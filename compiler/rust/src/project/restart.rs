//! Persistent metadata for one-shot builds. The manifest provides page
//! edges and the journal provides source fingerprints and linked module edges.
//! Never cache source text, models, diagnostic excerpts or executable bytes.
use super::{BuildReport, Config, Files, Manifest, chunks, digest, paths};
use crate::html::Location;
use indexmap::IndexMap;
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, path::PathBuf};

#[derive(Default, Serialize, Deserialize)]
pub(crate) struct Inputs {
    pub source: BTreeMap<String, String>,
    pub ui: BTreeMap<String, String>,
    #[serde(skip)]
    inconsistent: bool,
}

impl Inputs {
    pub fn record(&mut self, name: &str, hash: String) {
        if let Some(old) = self.source.get(name) {
            self.inconsistent |= old != &hash;
        } else {
            self.source.insert(name.into(), hash);
        }
    }
}

#[derive(Serialize, Deserialize)]
pub(super) struct Record {
    version: u8,
    signature: String,
    inputs: Inputs,
    pub bundle: Option<chunks::Linked>,
    // A default build has no public manifest. Keep its non-SSR page and
    // file metadata private so a cache hit can return the same report.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    index: Option<serde_json::Value>,
}

fn signature(
    cfg: &Config,
    inputs: &Inputs,
    bundle: &Option<chunks::Linked>,
    outputs: &IndexMap<String, String>,
    index: &Option<serde_json::Value>,
) -> String {
    let exports: BTreeMap<_, _> = cfg.exports.iter().collect();
    digest(
        &serde_json::to_vec(&(
            env!("NETBA_GRAPH"),
            &cfg.settings,
            cfg.auto_css,
            exports,
            inputs,
            bundle,
            index,
            outputs.iter().collect::<BTreeMap<_, _>>(),
        ))
        .unwrap(),
    )
}

pub(super) fn save(
    cfg: &Config,
    inputs: Inputs,
    bundle: Option<chunks::Linked>,
    files: &Files,
    manifest: &Manifest,
) -> Option<serde_json::Value> {
    // A contextual import or changing source may be absent from the reusable
    // input map. Never treat an incomplete graph as a clean publication.
    if inputs.inconsistent
        || manifest
            .pages
            .iter()
            .flat_map(|p| &p.dependencies)
            .any(|key| !inputs.source.contains_key(key))
    {
        return None;
    }
    let outputs = files
        .iter()
        .map(|(key, f)| (key.clone(), f.hash.clone()))
        .collect();
    let index = if cfg.settings.manifest {
        None
    } else {
        if manifest.ssr.is_some() {
            return None;
        }
        Some(serde_json::to_value(manifest).ok()?)
    };
    let signature = signature(cfg, &inputs, &bundle, &outputs, &index);
    serde_json::to_value(Record {
        version: 1,
        signature,
        inputs,
        bundle,
        index,
    })
    .ok()
}

pub(super) struct Saved {
    root: PathBuf,
    pub graph: Record,
    files: IndexMap<String, String>,
}

impl Saved {
    pub fn open(
        cfg: &Config,
        value: serde_json::Value,
        files: IndexMap<String, String>,
    ) -> Option<Self> {
        let graph: Record = serde_json::from_value(value).ok()?;
        if graph.version != 1
            || graph.signature != signature(cfg, &graph.inputs, &graph.bundle, &files, &graph.index)
        {
            return None;
        }
        Some(Self {
            root: cfg.out.clone(),
            graph,
            files,
        })
    }

    pub fn read(&self, name: &str) -> Option<Vec<u8>> {
        let hash = self.files.get(name)?;
        let bytes = paths::read(&self.root, name, &Location::project()).ok()?;
        (digest(&bytes) == *hash).then_some(bytes)
    }

    pub fn unchanged(
        &self,
        cfg: &Config,
        entries: &IndexMap<String, String>,
    ) -> Option<BuildReport> {
        let manifest: Manifest = if cfg.settings.manifest {
            serde_json::from_slice(&self.read("netbaui-manifest.json")?).ok()?
        } else {
            Manifest::deserialize(self.graph.index.as_ref()?).ok()?
        };
        if !manifest
            .pages
            .iter()
            .map(|p| (&p.entry, &p.html))
            .eq(entries)
        {
            return None;
        }
        let mut buffer = vec![0; paths::VERIFY_BUFFER];
        let mut verify = |root: &std::path::Path, name: &str, hash: &str| {
            let (path, _) = paths::regular(root, name, &Location::project()).ok()?;
            (paths::file_digest(&path, &mut buffer).ok()? == hash).then_some(())
        };
        let inputs = &self.graph.inputs;
        for (root, names) in [(&cfg.src, &inputs.source), (&cfg.dist, &inputs.ui)] {
            for (name, hash) in names {
                verify(root, name, hash)?;
            }
        }
        for (name, hash) in &self.files {
            if !cfg.settings.manifest || name != "netbaui-manifest.json" {
                verify(&self.root, name, hash)?;
            }
        }
        Some(BuildReport {
            manifest,
            rebuilt: Vec::new(),
            warnings: Vec::new(),
        })
    }
}
