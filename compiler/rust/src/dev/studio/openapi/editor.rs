//! Editor access to the default, project-local batch. Reads go through the
//! import worker. The build worker remains the only writer.
use super::super::{
    Result,
    contract::Contract,
    dictionary, document,
    generate::{self, Page},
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

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Designer {
    source: Source,
    design: Option<Page>,
}

// Resolve just the page being edited. Other sources can be incomplete and
// must not be contacted when opening this preview.
pub(crate) fn design(ws: &Workspace, body: &[u8]) -> Result<Value> {
    let Designer { source, design } =
        serde_json::from_slice(body).map_err(|e| format!("页面配置错误 · {e}"))?;
    if source.pages.as_ref().map(Vec::len) != Some(1) {
        return Err("请选择一个页面".into());
    }
    check_source(&ws.root, &source)?;
    let origin = Origin::resolve(&source.input, &ws.root, &ws.root)?;
    let (doc, _, _) = source.parse(&origin)?;
    let mut report = Report::default();
    let mut page =
        super::select_pages(&source, &origin, &doc.groups, Some(ws), &mut report, |_| {
            true
        })?
        .pop()
        .ok_or("请选择页面操作")?;
    let endpoints = dictionary::endpoints(&doc.groups);
    if let Some(edited) = design {
        apply_design(&mut page, edited, &mut report)?;
    }
    let mut changes = vec![];
    if let Err(problem) = dictionary::refresh(&mut page, &endpoints, &mut changes) {
        report.warn(problem);
    }
    Ok(json!({"page":page,"notes":report.diagnostics,"endpoints":endpoints}))
}

// Selection, bindings, constraints and request definitions come from this
// review's contract. Never replace the generated page with a browser draft.
fn apply_design(page: &mut Page, mut edited: Page, report: &mut Report) -> Result<()> {
    edited.validate()?;
    if edited.source != page.source || edited.source_url != page.source_url {
        return Err(format!("{} · 接口来源已改变，请重新设计页面", page.slug));
    }
    if edited.digest == page.digest {
        // Restoring a label to its original value is also an explicit edit.
        edited.originals.clear();
    }
    let mut merged = page.clone();
    let review = sync::reconcile(&mut merged, &edited)?;
    if review.confirmation {
        return Err(format!(
            "{} · 操作行为已变化，请重新核对页面设计",
            page.slug
        ));
    }
    if review.enabled.is_empty() {
        return Err(format!(
            "{} · 原操作已移除，请放弃草稿后重新设计",
            page.slug
        ));
    }
    if edited.digest != page.digest {
        for note in review.changes {
            report.warn(format!("{} · {note}", page.slug));
        }
    }
    page.columns = merged.columns;
    page.operations = merged.operations;
    page.dictionaries = merged.dictionaries;
    page.validate().map_err(|e| format!("{} · {e}", page.slug))
}

fn catalog(ws: &Workspace, origin: &Origin, doc: &Contract, format: &str) -> Result<Value> {
    let mut warnings = doc.warnings.clone();
    // Carry the project's actual defaults into automatic discovery. A new
    // operation on an existing page must stay opt-in.
    let mut automatic = Vec::new();
    let index = sync::Operations::new(&doc.groups);
    for old in ws.saved().filter(|p| origin.matches(p)) {
        match index.resource_for(old) {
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
            "paging":page.paging,"hasMore":page.has_more,"nextCursor":page.next_cursor,"previousCursor":page.previous_cursor,"pageKey":page.page_key,"sizeKey":page.size_key})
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
    designs: Vec<Page>,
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
    let mut endpoints = std::collections::HashMap::new();
    let (mut pages, digests) = batch.collect(
        &ws.root,
        &ws.root,
        Some(&ws),
        &mut report,
        &draft.designs,
        |origin, doc, format| {
            catalogs.push(catalog(&ws, origin, doc, format)?);
            if !draft.designs.is_empty() {
                endpoints.insert(origin.id().to_owned(), dictionary::endpoints(&doc.groups));
            }
            Ok(())
        },
    )?;
    let mut designed = std::collections::HashSet::new();
    for design in draft.designs {
        if draft.config_only || !designed.insert(design.slug.clone()) {
            return Err("不能在仅保存清单时提交页面设计，或重复提交同一页面".into());
        }
        let page = pages
            .iter_mut()
            .find(|p| p.slug == design.slug)
            .ok_or_else(|| format!("{} · 未找到设计对应的页面", design.slug))?;
        let catalog = endpoints
            .get(page.source_url.as_ref().unwrap_or(&page.source))
            .ok_or("没有找到页面来源")?;
        apply_design(page, design, &mut report)?;
        let mut changes = vec![];
        dictionary::refresh(page, catalog, &mut changes)?;
        for change in changes {
            report.warn(change);
        }
        if let Some(summary) = report
            .pages
            .iter_mut()
            .find(|item| item["selected"] == true && item["slug"] == page.slug)
        {
            let ids = page.operations.iter().map(|op| op.id.clone()).collect();
            let changes = summary["changes"].take();
            *summary = super::page_summary(page, &ids, &[]);
            summary["changes"] = changes;
            let columns = page.columns.iter().filter(|f| f.visible).count();
            let buttons = page
                .operations
                .iter()
                .filter(|op| op.kind != "list" && !op.hidden)
                .count();
            let dictionaries = page.dictionaries.len();
            summary["changes"]
                .as_array_mut()
                .unwrap()
                .push(json!(format!(
                    "页面设计 · {columns} 个显示列 · {buttons} 个操作按钮 · {dictionaries} 个字典"
                )));
        }
    }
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
