//! Match operations before merging project-owned presentation choices.
use super::{
    Result, dictionary,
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
        if !self.paging.is_empty() || !self.has_more.is_empty() {
            for (key, value) in [
                ("paging", &self.paging),
                ("hasMore", &self.has_more),
                ("nextCursor", &self.next_cursor),
                ("previousCursor", &self.previous_cursor),
            ] {
                values.insert(tuple(&["", key]), value.clone());
            }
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

    pub(super) fn retain_selected(&mut self, ids: &HashSet<String>) {
        let before = self.operations.len();
        self.operations.retain(|op| ids.contains(&op.id));
        if self.operations.len() == before {
            return;
        }
        self.originals.retain(|key, _| {
            serde_json::from_str::<Vec<String>>(key)
                .ok()
                .and_then(|v| v.into_iter().next())
                .is_some_and(|id| id.is_empty() || ids.contains(id.as_str()))
        });
    }
}

type Position = (usize, usize);

// IDs and selectors have different semantics. Sync reserves IDs across the
// entire document first. An explicit selector may match either spelling.
#[derive(Default)]
pub(super) struct Operations<'a> {
    ids: HashMap<&'a str, Vec<Position>>,
    routes: HashMap<(&'a str, &'a str), Vec<Position>>,
}

impl<'a> Operations<'a> {
    pub fn new(groups: &'a [Page]) -> Self {
        let mut index = Self::default();
        for (g, page) in groups.iter().enumerate() {
            for (i, op) in page.operations.iter().enumerate() {
                index.ids.entry(&op.id).or_default().push((g, i));
                index
                    .routes
                    .entry((&op.method, &op.path))
                    .or_default()
                    .push((g, i));
            }
        }
        index
    }

    pub fn select(&self, selector: &str) -> Result<Position> {
        let ids = self.ids.get(selector);
        let routes = selector
            .split_once(' ')
            .and_then(|key| self.routes.get(&key));
        let mut matches = ids.into_iter().chain(routes).flatten().copied();
        let first = matches.next().ok_or_else(|| {
            format!("Missing or unsupported operation {selector}. Check the ID or use METHOD /path")
        })?;
        if matches.any(|pos| pos != first) {
            return Err(format!("Ambiguous operation {selector}"));
        }
        Ok(first)
    }

    fn pairs(&self, old: &Page) -> Result<Vec<Option<Position>>> {
        let mut result = vec![None; old.operations.len()];
        let mut used = HashSet::with_capacity(result.len());
        for by_id in [true, false] {
            for (slot, prev) in result.iter_mut().zip(&old.operations) {
                if slot.is_some() {
                    continue;
                }
                let candidates = if by_id {
                    self.ids.get(prev.id.as_str())
                } else {
                    self.routes.get(&(prev.method.as_str(), prev.path.as_str()))
                };
                for &pos in candidates.into_iter().flatten() {
                    if used.insert(pos) && slot.replace(pos).is_some() {
                        return Err(format!("多个操作匹配 {}，请核对操作 ID", prev.id));
                    }
                }
            }
        }
        Ok(result)
    }

    pub fn resource_for(&self, old: &Page) -> Result<usize> {
        let mut matches = self.pairs(old)?.into_iter().flatten();
        let (index, _) = matches
            .next()
            .ok_or("原操作已移除或改名，未找到对应资源。请重新导入并核对页面标识。")?;
        if matches.any(|(g, _)| g != index) {
            return Err("原操作已拆分到不同资源。请逐项导入并核对映射。".into());
        }
        Ok(index)
    }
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

// Work in the previous field order so that a removed ancestor can invalidate
// its descendants even when the document lists the children first.
fn binding_compatibility(
    next: &[Field],
    previous: &[Field],
    old: &Page,
    index: &HashMap<(&str, &str), usize>,
) -> Vec<bool> {
    if !previous.iter().any(|f| f.dictionary.is_some()) {
        return Vec::new();
    }
    let sources: HashMap<_, _> = old.dictionaries.iter().map(|d| (&d.id, d)).collect();
    let mut compatible_parent = vec![false; previous.len()];
    let mut valid = vec![false; previous.len()];
    let mut children = vec![Vec::new(); previous.len()];
    for field in next {
        let Some(&i) = index.get(&(field.place.as_str(), field.name.as_str())) else {
            continue;
        };
        let before = &previous[i];
        compatible_parent[i] = dictionary::kind(before) == dictionary::kind(field);
        valid[i] = !field.write_only
            && field.kind != "password"
            && before.dictionary.as_ref().is_none_or(|id| {
                sources.get(id).is_some_and(|d| {
                    d.accepts(field) && d.dependent() == before.depends_on.is_some()
                })
            });
        if let Some(parent) = &before.depends_on {
            if let Some(&p) = index.get(&(before.place.as_str(), parent.as_str())) {
                children[p].push(i);
            } else {
                valid[i] = false;
            }
        }
    }
    let mut invalid: Vec<_> = (0..valid.len())
        .filter(|&i| !valid[i] || !compatible_parent[i])
        .collect();
    while let Some(parent) = invalid.pop() {
        for &child in &children[parent] {
            if std::mem::replace(&mut valid[child], false) {
                invalid.push(child);
            }
        }
    }
    valid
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
    let mut seen = vec![false; previous.len()];
    let valid = binding_compatibility(next, previous, old, &indexes);
    for f in next {
        let Some(i) = index(f) else {
            changes.push(format!(
                "{name} · 新增 {}{}",
                f.name,
                if f.required { "（必填）" } else { "" }
            ));
            continue;
        };
        seen[i] = true;
        let before = &previous[i];
        f.dictionary = None;
        f.depends_on = None;
        if before.dictionary.is_some() {
            if valid[i] {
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
        if !seen[i] {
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
    op.success_event.clone_from(&prev.success_event);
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
    let mapping = Operations::new(std::slice::from_ref(page)).pairs(old)?;
    let mut review = Review::default();
    page.slug = old.slug.clone();
    page.title = old.title.clone();
    page.theme = old.theme.clone();
    page.interactions.clone_from(&old.interactions);
    page.dictionaries.clone_from(&old.dictionaries);
    page.base = old.base.clone();
    let list = page.operations.iter().find(|op| op.kind == "list");
    for (key, label, next, prev) in [
        ("rows", "列表路径", &mut page.rows, &old.rows),
        ("total", "总数路径", &mut page.total, &old.total),
        ("rowKey", "行键", &mut page.row_key, &old.row_key),
        ("pageKey", "页码参数", &mut page.page_key, &old.page_key),
        ("sizeKey", "每页条数参数", &mut page.size_key, &old.size_key),
        ("paging", "分页模式", &mut page.paging, &old.paging),
        ("hasMore", "后续分页标识", &mut page.has_more, &old.has_more),
        (
            "nextCursor",
            "下一页游标",
            &mut page.next_cursor,
            &old.next_cursor,
        ),
        (
            "previousCursor",
            "上一页游标",
            &mut page.previous_cursor,
            &old.previous_cursor,
        ),
    ] {
        let keep = match key {
            "paging" | "hasMore" | "nextCursor" | "previousCursor" => {
                !prev.is_empty() || old.originals.contains_key(&tuple(&["", key]))
            }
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
    let mut previous = vec![None; page.operations.len()];
    for (i, pair) in mapping.iter().enumerate() {
        if let Some((_, index)) = pair {
            previous[*index] = Some(i);
        }
    }
    let mut ranks = HashMap::with_capacity(mapping.len());
    for (idx, op) in page.operations.iter_mut().enumerate() {
        if let Some(i) = previous[idx] {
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
    let index = Operations::new(&groups);
    let mut results = Vec::with_capacity(previous.len());
    let endpoints = std::cell::LazyCell::new(|| super::dictionary::endpoints(&groups));
    let mut budget = 16 * 1024 * 1024usize;
    for old in previous {
        let result = index
            .resource_for(&old)
            .and_then(|index| {
                let mut page = groups[index].clone();
                let mut review = reconcile(&mut page, &old)?;
                if !page.dictionaries.is_empty() {
                    super::dictionary::refresh(&mut page, &endpoints, &mut review.changes)?;
                }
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
