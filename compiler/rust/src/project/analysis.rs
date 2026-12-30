//! Opt-in build diagnostics. Never include source strings or option values.
use super::{Files, Manifest};
use indexmap::IndexMap;
use serde::Serialize;
use std::{collections::BTreeMap, time::Instant};

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub(super) struct Analysis {
    pub stages_ms: IndexMap<&'static str, f64>,
    pub dependencies: BTreeMap<String, Vec<String>>,
    pub decisions: Vec<Decision>,
    pub cache: Cache,
    pub css: BTreeMap<String, Vec<String>>,
    pub script_input_bytes: usize,
    pub script_bytes_saved: i64,
    pub constants: usize,
    pub private_names: usize,
    pub encoding_bytes_saved: BTreeMap<&'static str, usize>,
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub(super) struct Cache {
    pub resource_requests: usize,
    pub resource_hits: usize,
    pub hit_rate: f64,
    pub restored_encodings: usize,
}

#[derive(Serialize)]
pub(super) struct Decision {
    subject: String,
    action: &'static str,
    reason: String,
}

impl Analysis {
    pub fn note(&mut self, subject: &str, action: &'static str, reason: impl Into<String>) {
        self.decisions.push(Decision {
            subject: subject.into(),
            action,
            reason: reason.into(),
        });
    }

    pub fn stage(&mut self, start: &mut Instant, name: &'static str) {
        let now = Instant::now();
        self.stages_ms
            .insert(name, (now - *start).as_secs_f64() * 1000.);
        *start = now;
    }

    pub fn scripts(&mut self, files: &Files) {
        for (path, file) in files {
            if let Some(script) = &file.module {
                self.script_input_bytes += file.data.len();
                self.dependencies
                    .insert(path.clone(), script.edges.values().cloned().collect());
                if script.preserve {
                    self.note(
                        path,
                        "retain",
                        "URL-sensitive module, eval or unresolved import",
                    );
                }
            }
        }
    }

    pub fn finish(mut self, manifest: &Manifest) -> serde_json::Value {
        self.cache.hit_rate =
            self.cache.resource_hits as f64 / self.cache.resource_requests.max(1) as f64;
        if self.script_input_bytes > 0 {
            self.script_bytes_saved = self.script_input_bytes as i64 - manifest.totals.js as i64;
        }
        let raw = &manifest.files;
        let sizes: std::collections::HashMap<_, _> =
            raw.iter().map(|f| (f.path.as_str(), f.bytes)).collect();
        for (codec, files) in [("brotli", &manifest.brotli), ("gzip", &manifest.gzip)] {
            let saved = files
                .iter()
                .filter_map(|f| sizes.get(f.path.rsplit_once('.')?.0)?.checked_sub(f.bytes))
                .sum();
            self.encoding_bytes_saved.insert(codec, saved);
        }
        for page in &manifest.pages {
            for name in page.assets.keys().filter(|name| name.ends_with(".css")) {
                self.css
                    .entry(name.clone())
                    .or_default()
                    .push(page.html.clone());
            }
        }
        serde_json::to_value(self).unwrap()
    }
}
