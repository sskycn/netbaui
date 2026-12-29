//! Editor access to the default, project-local batch. Reads go through the
//! import worker. The build worker remains the only writer.
use super::super::{
    Result,
    contract::Contract,
    document, generate,
    store::{self, Plan, Workspace, hash},
    sync,
};
use super::{Batch, Digests, Origin, Report, Source, suggested};
use netbaui_compiler::ProjectOptions;
use serde::Deserialize;
use serde_json::{Value, json};
use std::path::{Component, Path};

const FILE: &str = "netbaui.openapi.json";
const STALE: &str = "项目或清单已变化，请重新载入后再查看变更";

fn check_source(root: &Path, source: &Source) -> Result<()> {
    if source
        .base
        .as_ref()
        .is_some_and(|s| !generate::valid_base(s))
    {
        return Err("请检查 API 基址".into());
    }
    let input = &source.input;
    if input.contains("://") || input.starts_with("http:") || input.starts_with("https:") {
        return document::validate_source(input);
    }
    // CLI users can point outside their checkout. The editor only reads
    // project-relative paths and checks every ancestor for links.
    let mut parts = vec![];
    for part in Path::new(input).components() {
        match part {
            Component::CurDir => (),
            Component::Normal(name) => parts.push(name.to_string_lossy()),
            _ => return Err("Studio 只读取项目目录内的相对路径".into()),
        }
    }
    if parts.is_empty() || parts[0].starts_with('.') {
        return Err("请填写项目中的接口文档路径".into());
    }
    store::target(root, &parts.join("/"))?;
    Ok(())
}

fn manifest(root: &Path) -> Result<Option<String>> {
    store::read(root, FILE)
}

fn decode(text: &str, root: &Path) -> Result<Value> {
    let text = text.trim_start_matches('\u{feff}');
    let batch: Batch = serde_json::from_str(text).map_err(|e| format!("{FILE} · {e}"))?;
    if batch.version != 1 {
        return Err("仅支持版本 1 的 netbaui.openapi.json".into());
    }
    for source in batch.sources {
        check_source(root, &source)?;
    }
    // Preserve omitted keys, explicit empty paths and the order of selectors.
    serde_json::from_str(text).map_err(|e| e.to_string())
}

pub(crate) fn load(ws: &Workspace) -> Result<Value> {
    let current = manifest(&ws.root)?;
    let batch = match current.as_deref() {
        Some(raw) => decode(raw, &ws.root)?,
        None => json!({"version":1,"menu":ws.layout.is_some(),"sources":[]}),
    };
    Ok(json!({"batch":batch, "manifestHash":current.as_deref().map(hash), "revision":ws.revision}))
}

// Discovery must also work with a partially edited selection. Return every
// resource so that a missing selector can be repaired without losing the rest.
pub(crate) fn discover(ws: &Workspace, body: &[u8]) -> Result<Value> {
    let source: Source = serde_json::from_slice(body).map_err(|e| format!("来源格式错误 · {e}"))?;
    check_source(&ws.root, &source)?;
    let origin = Origin::resolve(&source.input, &ws.root, &ws.root)?;
    let (doc, _, format) = source.parse(&origin)?;
    catalog(ws, &origin, &doc, &format)
}

fn catalog(ws: &Workspace, origin: &Origin, doc: &Contract, format: &str) -> Result<Value> {
    let mut warnings = doc.warnings.clone();
    // Carry the project's actual defaults into automatic discovery. A new
    // operation on an existing page must stay opt-in.
    let mut automatic = Vec::new();
    for old in ws.saved().filter(|p| origin.matches(p)) {
        match sync::resource_for(&doc.groups, old) {
            Ok(i) => {
                let mut page = doc.groups[i].clone();
                let review = sync::reconcile(&mut page, old)?;
                if review.confirmation || !review.missing.is_empty() {
                    warnings.extend(review.changes);
                }
                automatic.push(json!({"group":i,"slug":page.slug,"title":page.title,
                    "operations":review.enabled}));
            }
            Err(err) => warnings.push(format!("{} · {err}", old.slug)),
        }
    }
    let groups = doc
        .groups
        .iter()
        .map(|page| {
            let ids = suggested(page);
            let operations = page
                .operations
                .iter()
                .map(|op| {
                    json!({
                        "id":op.id,"method":op.method,"path":op.path,"label":op.label,
                        "kind":op.kind,"selected":ids.contains(&op.id)
                    })
                })
                .collect::<Vec<_>>();
            json!({"slug":page.slug,"title":page.title,"operations":operations,
            "rowKey":page.row_key,"rows":page.rows,"total":page.total,
            "pageKey":page.page_key,"sizeKey":page.size_key})
        })
        .collect::<Vec<_>>();
    Ok(json!({"groups":groups,"saved":automatic,"warnings":warnings,"format":format}))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Draft {
    revision: String,
    manifest_hash: Option<String>,
    batch: Value,
    #[serde(default)]
    config_only: bool,
}

pub(crate) struct Guard {
    manifest_hash: Option<String>,
    digests: Digests,
    pub confirmation: bool,
    pub config_only: bool,
}

impl Guard {
    pub fn check(&self, root: &Path) -> Result<()> {
        if manifest(root)?.as_deref().map(hash) != self.manifest_hash {
            return Err(STALE.into());
        }
        Ok(())
    }

    pub fn verify(&self, ws: &Workspace, confirmed: bool) -> Result<()> {
        if self.confirmation && !confirmed {
            return Err("请确认操作行为变化后再同步".into());
        }
        self.check(&ws.root)?;
        for (name, digest) in &self.digests {
            let source = Source {
                input: name.clone(),
                base: None,
                pages: None,
            };
            check_source(&ws.root, &source)?;
            let origin = Origin::resolve(name, &ws.root, &ws.root)?;
            if origin.id() != name || origin.load()?["digest"] != *digest {
                return Err(format!("{name} · 文档已变化，请重新查看变更"));
            }
        }
        Ok(())
    }
}

pub(crate) fn review(
    ws: Workspace,
    options: &ProjectOptions,
    body: &[u8],
) -> Result<(Plan, Guard, Value)> {
    let draft: Draft = serde_json::from_slice(body).map_err(|e| format!("清单格式错误 · {e}"))?;
    let current = manifest(&ws.root)?;
    if draft.revision != ws.revision || current.as_deref().map(hash) != draft.manifest_hash {
        return Err(STALE.into());
    }
    let previous = current
        .as_deref()
        .map(|text| decode(text, &ws.root))
        .transpose()?;
    let batch: Batch =
        serde_json::from_value(draft.batch.clone()).map_err(|e| format!("清单格式错误 · {e}"))?;
    for source in &batch.sources {
        check_source(&ws.root, source)?;
    }
    let mut report = Report::default();
    let mut catalogs = vec![];
    let (pages, digests) = batch.collect(
        &ws.root,
        &ws.root,
        Some(&ws),
        &mut report,
        |origin, doc, format| {
            catalogs.push(catalog(&ws, origin, doc, format)?);
            Ok(())
        },
    )?;
    let links = batch.links(&pages);
    let mut plan = if draft.config_only {
        ws.empty_plan()?
    } else {
        ws.batch(pages, links, options)?
    };
    if previous.as_ref() != Some(&draft.batch) {
        let text = serde_json::to_string_pretty(&draft.batch).map_err(|e| e.to_string())? + "\n";
        plan.record(FILE.into(), current, text, "settings")?;
    }
    let guard = Guard {
        manifest_hash: draft.manifest_hash,
        digests,
        confirmation: report.requires_confirmation && !draft.config_only,
        config_only: draft.config_only,
    };
    let mut summary = plan.describe();
    summary["catalogs"] = Value::Array(catalogs);
    summary["pages"] = Value::Array(report.pages);
    summary["diagnostics"] = json!(report.diagnostics);
    summary["requiresConfirmation"] = json!(guard.confirmation);
    summary["configOnly"] = json!(guard.config_only);
    Ok((plan, guard, summary))
}
