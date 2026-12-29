//! Page-local option sources. Field bindings never carry request code or secrets.
use super::{
    Result,
    generate::{Field, Operation, Page, key, lookup, valid_route, valid_text},
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Dictionary {
    pub id: String,
    name: String,
    kind: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    items: Vec<Item>,
    #[serde(skip_serializing_if = "Option::is_none")]
    remote: Option<Remote>,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Item {
    value: Value,
    label: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    parent: Option<String>,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Remote {
    // Only an explicitly selected list follows a document operation ID.
    #[serde(skip_serializing_if = "Option::is_none")]
    operation: Option<String>,
    path: String,
    rows: String,
    value_key: String,
    label_key: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    parameter: Option<String>,
}

pub(super) fn kind(field: &Field) -> &str {
    match field.kind.as_str() {
        "integer" | "number" | "boolean" => &field.kind,
        _ => "string",
    }
}

impl Dictionary {
    pub(super) fn dependent(&self) -> bool {
        self.remote.as_ref().map_or_else(
            || self.items.iter().any(|item| item.parent.is_some()),
            |r| r.parameter.is_some() || r.path.contains('{'),
        )
    }

    pub(super) fn accepts(&self, field: &Field) -> bool {
        !field.write_only
            && field.kind != "password"
            && (kind(field) == self.kind || (kind(field) == "number" && self.kind == "integer"))
    }

    fn valid(&self) -> bool {
        if !key(&self.id)
            || !valid_text(Some(&self.name), 80)
            || !matches!(
                self.kind.as_str(),
                "string" | "integer" | "number" | "boolean"
            )
        {
            return false;
        }
        if let Some(r) = &self.remote {
            return self.items.is_empty()
                && valid_route(&r.path)
                && r.path.len() <= 2048
                && valid_text(r.operation.as_deref(), 256)
                && lookup(&r.rows)
                && !r.value_key.is_empty()
                && lookup(&r.value_key)
                && !r.label_key.is_empty()
                && lookup(&r.label_key)
                && r.parameter
                    .as_ref()
                    .is_none_or(|param| key(param) && !r.path.contains('{'))
                && (r.operation.is_none() || !r.path.contains('{'));
        }
        let mut seen = HashSet::new();
        let dependent = self.dependent();
        (1..=500).contains(&self.items.len())
            && self.items.iter().all(|item| {
                let valid = match self.kind.as_str() {
                    "string" => item
                        .value
                        .as_str()
                        .is_some_and(|s| !s.is_empty() && valid_text(Some(s), 256)),
                    "boolean" => item.value.is_boolean(),
                    "integer" => item
                        .value
                        .as_i64()
                        .is_some_and(|n| n.unsigned_abs() <= 9_007_199_254_740_991),
                    _ => item.value.is_number(),
                };
                let code = if let Some(n) = item.value.as_f64() {
                    if n == 0.0 {
                        "0".to_owned()
                    } else {
                        n.to_string()
                    }
                } else {
                    item.value.to_string()
                };
                valid
                    && valid_text(Some(&item.label), 160)
                    && dependent == item.parent.is_some()
                    && valid_text(item.parent.as_deref(), 256)
                    && seen.insert((&item.parent, code))
            })
    }
}

impl Page {
    pub(super) fn used_dictionaries(&self) -> Vec<&Dictionary> {
        let mut used = HashSet::new();
        if self.operations.iter().any(|o| o.kind == "list") {
            used.extend(
                self.columns
                    .iter()
                    .filter(|f| f.visible)
                    .filter_map(|f| f.dictionary.as_ref()),
            );
        }
        used.extend(
            self.operations
                .iter()
                .filter(|o| !o.hidden)
                .flat_map(|o| o.fields.iter())
                .filter(|f| f.visible)
                .filter_map(|f| f.dictionary.as_ref()),
        );
        self.dictionaries
            .iter()
            .filter(|d| used.contains(&d.id))
            .collect()
    }

    pub(super) fn validate_dictionaries(&self) -> Result<()> {
        let mut sources = HashMap::new();
        let mut names = HashSet::new();
        for d in &self.dictionaries {
            if !d.valid() || sources.insert(&d.id, d).is_some() || !names.insert(d.name.trim()) {
                return Err(format!(
                    "请检查字典「{}」的名称、选项值、上级值和 GET 接口映射",
                    d.name
                ));
            }
        }
        for (fields, list) in std::iter::once((&self.columns, false)).chain(
            self.operations
                .iter()
                .map(|o| (&o.fields, o.kind == "list")),
        ) {
            let pagination =
                |f: &Field| list && (f.name == self.page_key || f.name == self.size_key);
            let index: HashMap<_, _> = fields.iter().map(|f| ((&f.place, &f.name), f)).collect();
            for f in fields {
                let Some(d) = f.dictionary.as_ref().and_then(|id| sources.get(id)) else {
                    if f.dictionary.is_some() || f.depends_on.is_some() {
                        return Err(format!("{} · 未找到绑定的字典", f.name));
                    }
                    continue;
                };
                if !d.accepts(f) || pagination(f) || d.dependent() != f.depends_on.is_some() {
                    return Err(format!(
                        "{} · 请核对「{}」的值类型和上级字段",
                        f.name, d.name
                    ));
                }
                let mut current = f;
                let mut seen = HashSet::new();
                while let Some(parent) = &current.depends_on {
                    if !seen.insert(&current.name) {
                        return Err(format!("{} · 级联字段不能循环依赖", f.name));
                    }
                    current = index
                        .get(&(&f.place, parent))
                        .copied()
                        .filter(|p| {
                            !p.write_only
                                && p.kind != "password"
                                && !pagination(p)
                                && (!f.visible || p.visible || f.place == "output")
                        })
                        .ok_or_else(|| format!("{} · 上级字段 {} 不可用", f.name, parent))?;
                }
            }
        }
        Ok(())
    }
}

// Preserve the existing [name, required] Studio payload. The contract
// type is needed only when the compiler validates the parent mapping.
#[derive(Serialize)]
struct Parameter(String, bool, #[serde(skip)] String);

#[derive(Serialize)]
pub(super) struct Endpoint {
    id: String,
    path: String,
    rows: String,
    columns: Vec<(String, String)>,
    query: Vec<Parameter>,
}

pub(super) fn endpoints(groups: &[Page]) -> Vec<Endpoint> {
    groups
        .iter()
        .flat_map(|page| {
            page.operations
                .iter()
                .filter(|op| {
                    op.kind == "list"
                        && op.method == "GET"
                        && !op.path.contains('{')
                        && !op
                            .fields
                            .iter()
                            .any(|f| f.required && (f.write_only || f.kind == "password"))
                })
                .map(|op| Endpoint {
                    id: op.id.clone(),
                    path: op.path.clone(),
                    rows: page.rows.clone(),
                    columns: page
                        .columns
                        .iter()
                        .filter(|f| !f.write_only && f.kind != "password")
                        .map(|f| (f.name.clone(), kind(f).into()))
                        .collect(),
                    query: op
                        .fields
                        .iter()
                        .filter(|f| f.place == "query" && !f.write_only && f.kind != "password")
                        .map(|f| Parameter(f.name.clone(), f.required, kind(f).into()))
                        .collect(),
                })
        })
        .collect()
}

fn parent_types<'a>(
    columns: &'a [Field],
    operations: &'a [Operation],
) -> HashMap<&'a str, HashSet<&'a str>> {
    let mut types = HashMap::<&str, HashSet<&str>>::new();
    for fields in std::iter::once(columns).chain(operations.iter().map(|op| op.fields.as_slice())) {
        if !fields.iter().any(|f| f.depends_on.is_some()) {
            continue;
        }
        let index: HashMap<_, _> = fields
            .iter()
            .map(|f| ((&f.place, &f.name), kind(f)))
            .collect();
        for field in fields {
            if let (Some(id), Some(parent)) = (&field.dictionary, &field.depends_on)
                && let Some(&scalar) = index.get(&(&field.place, parent))
            {
                types.entry(id).or_default().insert(scalar);
            }
        }
    }
    types
}

// Resolve a linked GET from the same contract, even when no page is generated
// for that resource. A different HTTP method must never become an option source.
pub(super) fn refresh(
    page: &mut Page,
    catalog: &[Endpoint],
    changes: &mut Vec<String>,
) -> Result<()> {
    if !page
        .dictionaries
        .iter()
        .any(|d| d.remote.as_ref().is_some_and(|r| r.operation.is_some()))
    {
        return Ok(());
    }
    let parents = parent_types(&page.columns, &page.operations);
    for d in &mut page.dictionaries {
        let Some(r) = &mut d.remote else { continue };
        let Some(id) = &r.operation else { continue };
        let error = || {
            format!(
                "字典「{}」的关联 GET 或字段已变化，请重新配置后同步",
                d.name
            )
        };
        let mut by_id = catalog.iter().filter(|ep| ep.id == *id);
        let ep = if let Some(ep) = by_id.next() {
            if by_id.next().is_some() {
                return Err(error());
            }
            ep
        } else {
            let mut by_path = catalog.iter().filter(|ep| ep.path == r.path);
            let ep = by_path.next().ok_or_else(error)?;
            if by_path.next().is_some() {
                return Err(error());
            }
            ep
        };
        if !ep.columns.iter().any(|(n, t)| {
            n == &r.value_key && (*t == d.kind || t == "integer" && d.kind == "number")
        }) || !ep.columns.iter().any(|(n, _)| n == &r.label_key)
            || r.parameter.as_ref().is_some_and(|p| {
                !ep.query.iter().any(|Parameter(n, _, expected)| {
                    n == p
                        && parents.get(d.id.as_str()).is_none_or(|types| {
                            types.iter().all(|&actual| {
                                actual == expected || actual == "integer" && expected == "number"
                            })
                        })
                })
            })
            || ep
                .query
                .iter()
                .any(|Parameter(n, required, _)| *required && r.parameter.as_ref() != Some(n))
        {
            return Err(error());
        }
        if *id != ep.id || r.path != ep.path || r.rows != ep.rows {
            changes.push(format!(
                "字典「{}」· GET {} → GET {}，列表路径 {}",
                d.name, r.path, ep.path, ep.rows
            ));
            r.path.clone_from(&ep.path);
            r.rows.clone_from(&ep.rows);
            r.operation = Some(ep.id.clone());
        }
    }
    Ok(())
}
