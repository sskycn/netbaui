//! Match operations before merging project-owned presentation choices.
use super::{
    Result,
    generate::{Field, Operation, Page},
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::{BTreeMap, HashMap, HashSet};

type Defaults = BTreeMap<String, String>;

fn tuple(path: &[&str]) -> String {
    serde_json::to_string(path).unwrap()
}

impl Page {
    pub(super) fn capture_defaults(&mut self) {
        let mut values = Defaults::new();
        for (key, value) in [
            ("rows", &self.rows),
            ("total", &self.total),
            ("rowKey", &self.row_key),
            ("pageKey", &self.page_key),
            ("sizeKey", &self.size_key),
        ] {
            values.insert(tuple(&["", key]), value.clone());
        }
        for f in &self.columns {
            values.insert(tuple(&["", "column", &f.name]), f.label.clone());
        }
        for op in &self.operations {
            for (key, value) in [
                ("label", &op.label),
                ("kind", &op.kind),
                ("confirm", &op.confirm),
                ("result", &op.result),
            ] {
                values.insert(tuple(&[&op.id, key]), value.clone());
            }
            for f in &op.fields {
                values.insert(tuple(&[&op.id, &f.place, &f.name]), f.label.clone());
            }
        }
        self.originals = values;
    }

    pub(super) fn retain_selected(&mut self, ids: &[String]) {
        self.operations.retain(|op| ids.contains(&op.id));
        self.originals.retain(|key, _| {
            serde_json::from_str::<Vec<String>>(key)
                .ok()
                .and_then(|v| v.into_iter().next())
                .is_some_and(|id| id.is_empty() || ids.contains(&id))
        });
    }
}

// Match IDs for the entire document first. Otherwise a reused route can
// accidentally claim an operation whose stable ID moved to another path.
fn pairs(groups: &[Page], old: &Page) -> Result<Vec<Option<(usize, usize)>>> {
    let mut result = vec![None; old.operations.len()];
    let mut used = HashSet::new();
    for by_id in [true, false] {
        for (i, prev) in old.operations.iter().enumerate() {
            if result[i].is_some() {
                continue;
            }
            for (g, group) in groups.iter().enumerate() {
                for (o, op) in group.operations.iter().enumerate() {
                    if used.contains(&(g, o)) {
                        continue;
                    }
                    let matched = if by_id {
                        op.id == prev.id
                    } else {
                        op.method == prev.method && op.path == prev.path
                    };
                    if matched {
                        if result[i].replace((g, o)).is_some() {
                            return Err(format!("多个操作匹配 {}，请核对操作 ID", prev.id));
                        }
                        used.insert((g, o));
                    }
                }
            }
        }
    }
    Ok(result)
}

pub(super) fn resource_for(groups: &[Page], old: &Page) -> Result<usize> {
    let mut matches = pairs(groups, old)?.into_iter().flatten();
    let (index, _) = matches
        .next()
        .ok_or("原操作已移除或改名，未找到对应资源。请重新导入并核对页面标识。")?;
    if matches.any(|(g, _)| g != index) {
        return Err("原操作已拆分到不同资源。请逐项导入并核对映射。".into());
    }
    Ok(index)
}

#[derive(Serialize, Default)]
pub(super) struct Review {
    pub enabled: Vec<String>,
    pub changes: Vec<String>,
    pub missing: Vec<String>,
    pub confirmation: bool,
    #[serde(skip)]
    candidates: Vec<String>,
}

fn custom(old: &Page, value: &str, path: &[&str]) -> bool {
    old.originals
        .get(&tuple(path))
        .is_none_or(|default| default != value)
}

fn merge_fields(
    next: &mut [Field],
    previous: &[Field],
    old: &Page,
    name: &str,
    id: &str,
    changes: &mut Vec<String>,
) {
    let indexes: HashMap<_, _> = previous
        .iter()
        .enumerate()
        .map(|(i, f)| ((f.place.as_str(), f.name.as_str()), i))
        .collect();
    let index = |f: &Field| indexes.get(&(f.place.as_str(), f.name.as_str())).copied();
    next.sort_by_key(|f| index(f).unwrap_or(previous.len()));
    let mut seen = HashSet::new();
    let available = next
        .iter()
        .filter(|f| !f.write_only && f.kind != "password")
        .map(|f| (f.place.clone(), f.name.clone()))
        .collect::<HashSet<_>>();
    for f in next {
        let Some(i) = index(f) else {
            changes.push(format!(
                "{name} · 新增 {}{}",
                f.name,
                if f.required { "（必填）" } else { "" }
            ));
            continue;
        };
        seen.insert(i);
        let before = &previous[i];
        f.dictionary = None;
        f.depends_on = None;
        if let Some(id) = &before.dictionary {
            let compatible = old.dictionaries.iter().any(|d| &d.id == id && d.accepts(f));
            let parent_present = before
                .depends_on
                .as_ref()
                .is_none_or(|parent| available.contains(&(f.place.clone(), parent.clone())));
            if compatible && parent_present {
                f.dictionary.clone_from(&before.dictionary);
                f.depends_on.clone_from(&before.depends_on);
            } else {
                changes.push(format!(
                    "{name} · {} 类型或上级字段已变化，已解除字典绑定",
                    f.name
                ));
            }
        }
        // Keep explicit labels even if an intermediate schema adopts the same text.
        f.custom_label = before.custom_label;
        if before.custom_label
            || custom(
                old,
                &before.label,
                &[id, if id.is_empty() { "column" } else { &f.place }, &f.name],
            )
        {
            f.label = before.label.clone();
        }
        if f.label != before.label {
            changes.push(format!("{name} · {} 标题改为 {}", f.name, f.label));
        }
        if !f.required || f.place == "output" {
            f.visible = before.visible;
        } else if !before.visible {
            changes.push(format!("{name} · {} 已设为必填，恢复显示", f.name));
        }
        if id.is_empty() {
            f.width = before.width;
            f.align.clone_from(&before.align);
            f.format = None;
            if let Some(format) = &before.format {
                if f.supports_format(format) {
                    f.format = Some(format.clone());
                } else {
                    changes.push(format!("{name} · {} 类型变化，已恢复默认显示格式", f.name));
                }
            }
        } else if f.place != "output" {
            f.placeholder.clone_from(&before.placeholder);
            f.help.clone_from(&before.help);
        }
        if matches!(
            (before.kind.as_str(), f.kind.as_str()),
            ("textarea", "string") | ("string", "textarea")
        ) && f.options.is_empty()
        {
            f.kind = before.kind.clone();
        } else if before.kind == "textarea" && f.kind != "textarea" {
            changes.push(format!("{name} · {} 已恢复接口对应的控件", f.name));
        }
        let props = [
            ("kind", f.kind != before.kind),
            ("required", f.required != before.required),
            ("nullable", f.nullable != before.nullable),
            ("writeOnly", f.write_only != before.write_only),
            ("options", f.options != before.options),
            ("min", f.min != before.min),
            ("max", f.max != before.max),
            ("minLength", f.min_length != before.min_length),
            ("maxLength", f.max_length != before.max_length),
        ]
        .into_iter()
        .filter_map(|(key, changed)| changed.then_some(key))
        .collect::<Vec<_>>();
        if !props.is_empty() {
            changes.push(format!(
                "{name} · 类型或约束变化 {} ({})",
                f.name,
                props.join(", ")
            ));
        }
    }
    for (i, f) in previous.iter().enumerate() {
        if !seen.contains(&i) {
            changes.push(format!("{name} · 移除 {}", f.name));
        }
    }
}

fn merge_operation(op: &mut Operation, prev: &Operation, old: &Page, review: &mut Review) {
    let notes = &mut review.changes;
    if op.id != prev.id {
        notes.push(format!("操作 ID · {} → {}", prev.id, op.id));
    }
    if op.route() != prev.route() {
        notes.push(format!("请求变化 · {} → {}", prev.route(), op.route()));
    }
    let row = op.path.contains('{');
    if custom(old, &prev.kind, &[&prev.id, "kind"])
        && matches!(op.kind.as_str(), "create" | "edit" | "action")
        && (prev.kind == "action"
            || prev.kind == "create" && op.method == "POST" && !row
            || prev.kind == "edit" && matches!(op.method.as_str(), "PUT" | "PATCH") && row)
    {
        op.kind = prev.kind.clone();
    }
    if prev.method != op.method || prev.kind != op.kind || prev.path.contains('{') != row {
        review.confirmation = true;
        notes.push(format!(
            "方法、操作类型或位置变化，请重新勾选 · {} ({}) → {} ({})",
            prev.route(),
            prev.kind,
            op.route(),
            op.kind
        ));
        // A method change still requires approval. An edit form can keep its
        // presentation when switching between PATCH and PUT.
        if prev.kind != op.kind || prev.path.contains('{') != row {
            return;
        }
    } else {
        review.enabled.push(op.id.clone());
    }
    op.after = prev.after.clone();
    op.custom_label = prev.custom_label;
    op.hidden = prev.hidden;
    op.variant.clone_from(&prev.variant);
    op.submit_label.clone_from(&prev.submit_label);
    for (k, label, next, before) in [
        ("label", "按钮文字", &mut op.label, &prev.label),
        ("confirm", "确认提示", &mut op.confirm, &prev.confirm),
        ("result", "详情路径", &mut op.result, &prev.result),
    ] {
        if (k == "label" && prev.custom_label) || custom(old, before, &[&prev.id, k]) {
            *next = before.clone();
        }
        if next != before {
            notes.push(format!("{} · {label} → {next}", prev.label));
        }
    }
    merge_fields(
        &mut op.fields,
        &prev.fields,
        old,
        &prev.label,
        &prev.id,
        notes,
    );
}

pub(super) fn reconcile(page: &mut Page, old: &Page) -> Result<Review> {
    let mapping = pairs(std::slice::from_ref(page), old)?;
    let mut review = Review::default();
    page.slug = old.slug.clone();
    page.title = old.title.clone();
    page.theme = old.theme.clone();
    page.dictionaries.clone_from(&old.dictionaries);
    page.base = old.base.clone();
    let list = page.operations.iter().find(|op| op.kind == "list");
    for (key, label, next, prev) in [
        ("rows", "列表路径", &mut page.rows, &old.rows),
        ("total", "总数路径", &mut page.total, &old.total),
        ("rowKey", "行键", &mut page.row_key, &old.row_key),
        ("pageKey", "页码参数", &mut page.page_key, &old.page_key),
        ("sizeKey", "每页条数参数", &mut page.size_key, &old.size_key),
    ] {
        let keep = match key {
            "rowKey" => page.columns.iter().any(|f| f.name == *prev),
            "pageKey" | "sizeKey" => {
                prev.is_empty() || list.is_some_and(|op| op.fields.iter().any(|f| f.name == *prev))
            }
            _ => true,
        };
        if keep && custom(old, prev, &["", key]) && (!old.originals.is_empty() || key == "rowKey") {
            *next = prev.clone();
        }
        if next != prev {
            review.changes.push(format!("{label} · {prev} → {next}"));
        }
    }
    merge_fields(
        &mut page.columns,
        &old.columns,
        old,
        "列",
        "",
        &mut review.changes,
    );
    let mut ranks = HashMap::new();
    for (idx, op) in page.operations.iter_mut().enumerate() {
        if let Some(i) = mapping.iter().position(|v| *v == Some((0, idx))) {
            merge_operation(op, &old.operations[i], old, &mut review);
            ranks.insert(op.id.clone(), i);
        } else {
            review.candidates.push(op.route());
        }
    }
    // Keep toolbar and row button order independent of the document's path order.
    page.operations
        .sort_by_key(|op| ranks.get(&op.id).copied().unwrap_or(mapping.len()));
    for (prev, pair) in old.operations.iter().zip(mapping) {
        if pair.is_none() {
            review.changes.push(format!("移除操作 · {}", prev.route()));
            review.missing.push(prev.id.clone());
        }
    }
    Ok(review)
}

// No server-side draft cache. Only prior selections that need merging are sent.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Comparison {
    groups: Vec<Page>,
    previous: Vec<Page>,
}

pub(super) fn compare(body: &[u8]) -> Result<Value> {
    let Comparison { groups, previous } =
        serde_json::from_slice(body).map_err(|_| "无效的页面映射")?;
    let mut results = vec![];
    let endpoints = super::dictionary::endpoints(&groups);
    let mut budget = 16 * 1024 * 1024usize;
    for old in previous {
        let result = resource_for(&groups, &old)
            .and_then(|index| {
                let mut page = groups[index].clone();
                let mut review = reconcile(&mut page, &old)?;
                super::dictionary::refresh(&mut page, &endpoints, &mut review.changes)?;
                review.changes.extend(
                    review
                        .candidates
                        .drain(..)
                        .map(|route| format!("未选操作 · {route}")),
                );
                Ok(json!({"index":index,"page":page,"review":review}))
            })
            .unwrap_or_else(|error| json!({"error":error}));
        budget = budget
            .checked_sub(result.to_string().len())
            .ok_or("请分批同步页面")?;
        results.push(result);
    }
    Ok(Value::Array(results))
}
