//! The supported, data-only subset of OpenAPI shared by the CLI and Studio.
use super::{
    Result,
    generate::{Field, Operation, Page, key, size_value, valid_route},
};
use indexmap::IndexMap;
use percent_encoding::percent_decode_str;
use serde_json::Value;
use std::{
    cell::Cell,
    collections::{HashMap, HashSet},
};

pub(super) struct Contract {
    pub groups: Vec<Page>,
    pub warnings: Vec<String>,
}

#[derive(Clone, Copy, Default)]
pub(super) struct ListPaths<'a> {
    pub rows: Option<&'a str>,
    pub total: Option<&'a str>,
    pub paging: Option<&'a str>,
    pub position: Option<&'a str>,
    pub size: Option<&'a str>,
    pub more: Option<&'a str>,
    pub next: Option<&'a str>,
    pub previous: Option<&'a str>,
}

struct Reader<'a> {
    doc: &'a Value,
    paths: &'a HashMap<&'a str, ListPaths<'a>>,
    swagger: bool,
    nested: bool,
    budget: Cell<usize>,
    warnings: Vec<String>,
}

struct Schema<'a> {
    raw: &'a Value,
    kind: &'a str,
    nullable: bool,
    properties: IndexMap<&'a str, &'a Value>,
    required: HashSet<&'a str>,
}

fn array(value: &Value) -> Result<&[Value]> {
    match value {
        Value::Null => Ok(&[]),
        Value::Array(a) => Ok(a),
        _ => Err("需要数组".into()),
    }
}

fn title(value: &Value, fallback: &str) -> String {
    value
        .as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(fallback)
        .chars()
        .take(80)
        .collect()
}

impl<'a> Reader<'a> {
    fn spend(&self, count: usize) -> Result<()> {
        self.budget.set(self.budget.get().saturating_sub(count));
        if self.budget.get() == 0 {
            return Err("文档过于复杂，请按资源拆分".into());
        }
        Ok(())
    }

    fn resolve(&self, mut value: &'a Value) -> Result<&'a Value> {
        for _ in 0..20 {
            self.spend(1)?;
            if !value.is_object() {
                return Err("缺少对象定义".into());
            }
            let Some(reference) = value.get("$ref") else {
                return Ok(value);
            };
            let Some(pointer) = reference
                .as_str()
                .and_then(|s| s.strip_prefix('#'))
                .filter(|s| s.starts_with('/'))
            else {
                return Err("不支持外部引用".into());
            };
            let pointer = percent_decode_str(pointer)
                .decode_utf8()
                .map_err(|_| "引用编码错误")?;
            value = self.doc.pointer(&pointer).ok_or("找不到内部引用")?;
        }
        Err("引用递归或展开量过大".into())
    }

    fn schema(&self, input: &'a Value, depth: usize) -> Result<Schema<'a>> {
        let raw = self.resolve(input)?;
        if depth >= 12
            || ["oneOf", "anyOf", "not"]
                .iter()
                .any(|k| raw.get(k).is_some())
        {
            return Err("不支持递归或联合模型".into());
        }
        let mut kind = raw["type"].as_str().unwrap_or("");
        let mut nullable = raw["nullable"] == true || raw["x-nullable"] == true;
        if let Some(types) = raw["type"].as_array() {
            let mut values = types.iter().filter(|v| **v != "null");
            kind = values
                .next()
                .and_then(Value::as_str)
                .ok_or("不支持联合类型")?;
            if values.next().is_some() {
                return Err("不支持联合类型".into());
            }
            nullable = types.iter().any(|v| v == "null");
        }
        let mut properties = IndexMap::new();
        let mut required = HashSet::new();
        for part in array(&raw["allOf"])? {
            let schema = self.schema(part, depth + 1)?;
            if !matches!(schema.kind, "" | "object") || !matches!(kind, "" | "object") {
                return Err("只支持对象的 allOf".into());
            }
            kind = "object";
            for (name, v) in schema.properties {
                if properties.insert(name, v).is_some() {
                    return Err(format!("allOf 字段重复 · {name}"));
                }
            }
            required.extend(schema.required);
        }
        if let Some(props) = raw["properties"].as_object() {
            self.spend(props.len())?;
            for (name, v) in props {
                if properties.insert(name, v).is_some() {
                    return Err(format!("allOf 字段重复 · {name}"));
                }
            }
        }
        // A Swagger parameter's required flag is a boolean, unlike a schema's array.
        if !raw["required"].is_boolean() {
            let names = array(&raw["required"])?;
            self.spend(names.len())?;
            for name in names {
                required.insert(name.as_str().ok_or("无效的必填字段")?);
            }
        }
        Ok(Schema {
            raw,
            kind,
            nullable,
            properties,
            required,
        })
    }

    fn field(
        &self,
        name: &str,
        input: &'a Value,
        place: &str,
        required: bool,
    ) -> Result<Option<Field>> {
        self.child(name, input, place, required, 0)
    }
    fn child(
        &self,
        name: &str,
        input: &'a Value,
        place: &str,
        required: bool,
        depth: usize,
    ) -> Result<Option<Field>> {
        if !key(name) {
            return Err(format!("无法映射字段 {name}"));
        }
        let schema = self.schema(input, depth)?;
        let s = schema.raw;
        let format = s["format"].as_str().unwrap_or("");
        if place == "body" && s["readOnly"] == true
            || place == "output" && (s["writeOnly"] == true || format == "password")
        {
            return Ok(None);
        }
        let mut fields = Vec::new();
        let mut items = None;
        let kind = match schema.kind {
            "object" | "" if self.nested && !schema.properties.is_empty() => {
                if schema
                    .required
                    .iter()
                    .any(|name| !schema.properties.contains_key(name))
                {
                    return Err(format!("缺少必填字段定义 · {name}"));
                }
                for (key, value) in schema.properties {
                    if let Some(f) =
                        self.child(key, value, place, schema.required.contains(key), depth + 1)?
                    {
                        fields.push(f);
                    }
                }
                "object"
            }
            "array" if self.nested => {
                let item = self
                    .child("item", &s["items"], place, true, depth + 1)?
                    .ok_or("数组元素无法映射")?;
                items = Some(Box::new(item));
                "array"
            }
            "string" if self.nested && matches!(format, "decimal" | "money") => "decimal",
            "string" if matches!(format, "date" | "email" | "password") => format,
            "string" | "integer" | "number" | "boolean" if !matches!(format, "byte" | "binary") => {
                schema.kind
            }
            _ => return Err(format!("不支持的字段类型 · {name}")),
        };
        let mut options = Vec::new();
        for option in array(&s["enum"])?.iter().filter(|v| !v.is_null()) {
            self.spend(1 + option.as_str().map_or(0, str::len) / 128)?;
            if options.len() >= 200 || option.is_object() || option.is_array() {
                return Err(format!("无效枚举 · {name}"));
            }
            options.push(option.clone());
        }
        let length = |k: &str| {
            s.get(k)
                .map(|v| {
                    v.as_u64()
                        .and_then(|x| u32::try_from(x).ok())
                        .ok_or_else(|| format!("无效长度 · {name}"))
                })
                .transpose()
        };
        let number = |k: &str| {
            s.get(k)
                .map(|v| v.as_f64().ok_or_else(|| format!("无效数值 · {name}")))
                .transpose()
        };
        Ok(Some(Field {
            name: name.into(),
            label: title(&s["title"], name),
            place: place.into(),
            kind: kind.into(),
            required,
            visible: true,
            nullable: schema.nullable,
            write_only: s["writeOnly"] == true || kind == "password",
            options,
            min: number("minimum")?,
            max: number("maximum")?,
            min_length: length("minLength")?,
            max_length: length("maxLength")?,
            fields,
            items,
            min_items: if kind == "array" {
                length("minItems")?
            } else {
                None
            },
            max_items: if kind == "array" {
                length("maxItems")?
            } else {
                None
            },
            ..Default::default()
        }))
    }

    fn fields(&mut self, s: &Schema<'a>, place: &str, location: &str) -> Result<Vec<Field>> {
        if s.properties.is_empty() && !s.raw["properties"].is_object() {
            return Err("需要包含 properties 的对象模型".into());
        }
        for name in &s.required {
            if !s.properties.contains_key(name) {
                return Err(format!("缺少必填字段定义 · {name}"));
            }
        }
        let mut fields = Vec::new();
        for (&name, &prop) in &s.properties {
            match self.field(name, prop, place, s.required.contains(name)) {
                Ok(Some(f)) => fields.push(f),
                Ok(None) => (),
                Err(e) if place == "output" => self
                    .warnings
                    .push(format!("{location} · 已跳过响应字段 {name} · {e}")),
                Err(e) => return Err(e),
            }
        }
        Ok(fields)
    }

    fn json_model(&self, item: &'a Value) -> Result<Schema<'a>> {
        let item = self.resolve(item)?;
        let schema = if self.swagger {
            &item["schema"]
        } else {
            &item["content"]["application/json"]["schema"]
        };
        if schema.is_null() {
            return Err("需要 application/json 的 schema".into());
        }
        self.schema(schema, 0)
    }

    fn at_path(&self, root: &Schema<'a>, path: &str) -> Result<Schema<'a>> {
        let mut model = self.schema(root.raw, 0)?;
        if path.is_empty() {
            return Ok(model);
        }
        for part in path.split('.') {
            let child = model
                .properties
                .get(part)
                .ok_or_else(|| format!("找不到响应路径 · {path}"))?;
            let write_only = child["writeOnly"] == true;
            model = self.schema(child, 0)?;
            if write_only || model.raw["writeOnly"] == true {
                return Err(format!("不能读取只写字段 · {path}"));
            }
        }
        Ok(model)
    }

    // Preserve the original data envelope priority. Only descend through
    // additional wrappers when no peer could be a business field.
    fn envelope(&self, root: &Schema<'a>, explicit: bool) -> Result<(Option<Schema<'a>>, String)> {
        let mut current = None;
        let mut prefix = String::new();
        for _ in 0..12 {
            let model = current.as_ref().unwrap_or(root);
            let mut next = None;
            let data = prefix.is_empty() && model.properties.contains_key("data");
            let wrapper = |key: &str| matches!(key, "data" | "payload" | "result" | "page");
            let metadata = |key: &str| {
                matches!(
                    key,
                    "status"
                        | "code"
                        | "message"
                        | "success"
                        | "timestamp"
                        | "requestId"
                        | "meta"
                        | "pagination"
                )
            };
            if !data
                && model
                    .properties
                    .keys()
                    .any(|key| !wrapper(key) && !metadata(key))
            {
                return Ok((current, prefix));
            }
            for (&name, &raw) in &model.properties {
                if !wrapper(name) || (data && name != "data") {
                    continue;
                }
                let schema = self.schema(raw, 0)?;
                if schema.kind != "array" && schema.properties.is_empty() {
                    return Ok((current, prefix));
                }
                if raw["writeOnly"] == true || schema.raw["writeOnly"] == true {
                    return Err(format!("不能读取只写字段 · {name}"));
                }
                if let Some((other, _)) = next {
                    if explicit {
                        return Ok((current, prefix));
                    }
                    return Err(format!("响应路径不唯一 · {other} / {name}，请指定 rows"));
                }
                next = Some((name, schema));
            }
            let Some((name, schema)) = next else {
                return Ok((current, prefix));
            };
            if !prefix.is_empty() {
                prefix.push('.');
            }
            prefix.push_str(name);
            current = Some(schema);
        }
        Err("响应模型递归或层级过深".into())
    }

    fn count(&self, model: &Schema<'a>) -> Option<&'a str> {
        model.properties.iter().find_map(|(&name, &field)| {
            (matches!(name, "total" | "totalCount" | "count")
                && field["writeOnly"] != true
                && self.resolve(field).is_ok_and(|p| {
                    p["writeOnly"] != true
                        && matches!(p["type"].as_str(), Some("number" | "integer"))
                }))
            .then_some(name)
        })
    }

    fn response(
        &mut self,
        op: &'a Value,
        location: &str,
        action: &mut Operation,
        list: &mut Page,
    ) -> Result<()> {
        let mut responses = op["responses"]
            .as_object()
            .ok_or("缺少响应模型")?
            .iter()
            .filter(|(code, _)| {
                *code == "2XX"
                    || code.len() == 3
                        && code.starts_with('2')
                        && *code != "204"
                        && code.bytes().all(|c| c.is_ascii_digit())
            });
        let (_, item) = responses.next().ok_or("缺少成功响应模型")?;
        if responses.next().is_some() {
            return Err("需要明确且唯一的成功响应模型".into());
        }
        let root = self.json_model(item)?;
        // An explicit array path can identify a list inside a non-standard
        // envelope. Never apply a list mapping to row detail responses.
        let paths = self
            .paths
            .get(location)
            .or_else(|| self.paths.get(action.id.as_str()))
            .copied()
            .unwrap_or_default();
        let explicit = paths
            .rows
            .filter(|_| !action.path.contains('{'))
            .and_then(|p| {
                self.at_path(&root, p)
                    .ok()
                    .filter(|m| m.kind == "array")
                    .map(|m| (p, m.raw))
            });
        let (inner, prefix) = self.envelope(&root, explicit.is_some())?;
        let model = inner.as_ref().unwrap_or(&root);
        let path = |name: &str| match (prefix.as_str(), name) {
            ("", _) => name.to_owned(),
            (_, "") => prefix.clone(),
            _ => format!("{prefix}.{name}"),
        };
        let arrays: Vec<_> = model
            .properties
            .iter()
            .filter(|(_, v)| {
                self.resolve(v)
                    .is_ok_and(|p| p["type"] == "array" && p["writeOnly"] != true)
            })
            .map(|(k, _)| *k)
            .collect();
        let array = arrays
            .iter()
            .copied()
            .find(|k| matches!(*k, "items" | "rows" | "results" | "records" | "list"))
            .or_else(|| {
                if arrays.len() == 1 && model.properties.len() <= 3 {
                    Some(arrays[0])
                } else {
                    None
                }
            });
        if model.kind == "array" || array.is_some() || explicit.is_some() {
            if action.path.contains('{') {
                return Err("嵌套列表需要单独页面".into());
            }
            let items = if let Some((p, schema)) = explicit {
                list.rows = p.to_owned();
                schema
            } else {
                list.rows = path(array.unwrap_or(""));
                match array {
                    Some(key) => self.resolve(model.properties[key])?,
                    None => model.raw,
                }
            };
            list.columns = self.fields(&self.schema(&items["items"], 0)?, "output", location)?;
            if list.columns.is_empty() {
                return Err("没有可读列".into());
            }
            if let Some(total) = paths.total {
                if !total.is_empty()
                    && !matches!(self.at_path(&root, total)?.kind, "integer" | "number")
                {
                    return Err(format!("总数路径必须指向数字 · {total}"));
                }
                list.total = total.to_owned();
            } else if let Some(name) = self.count(model) {
                list.total = path(name);
            } else {
                for name in ["pagination", "meta"] {
                    if let Some(raw) = model.properties.get(name)
                        && raw["writeOnly"] != true
                        && let Ok(nested) = self.schema(raw, 0)
                        && nested.raw["writeOnly"] != true
                        && let Some(count) = self.count(&nested)
                    {
                        if !list.total.is_empty() {
                            self.warnings
                                .push(format!("{location} · 总数路径不唯一，请指定 total"));
                            list.total.clear();
                            break;
                        }
                        list.total = path(&format!("{name}.{count}"));
                    }
                }
            }
            list.row_key = list
                .columns
                .iter()
                .find(|f| f.name.eq_ignore_ascii_case("id"))
                .map(|f| f.name.clone())
                .unwrap_or_default();
            let param = |names: &[&str]| {
                let mut fields = action.fields.iter().filter(|f| {
                    f.place == "query" && names.iter().any(|k| f.name.eq_ignore_ascii_case(k))
                });
                let one = fields.next()?;
                fields.next().is_none().then(|| one.name.clone())
            };
            let size = paths
                .size
                .map(str::to_owned)
                .or_else(|| param(&["pageSize", "page_size", "size", "limit", "per_page"]));
            let position = |mode: &str, names: &[&str]| {
                if paths
                    .paging
                    .is_some_and(|p| p != mode && !(p == "zero" && mode.is_empty()))
                {
                    return None;
                }
                paths
                    .position
                    .filter(|_| paths.paging.is_some())
                    .map(str::to_owned)
                    .or_else(|| param(names))
            };
            let number = position("", &["page", "pageNum", "pageNo", "pageNumber"]);
            let offset = position("offset", &["offset", "skip"]);
            let cursor = position(
                "cursor",
                &[
                    "cursor",
                    "pageToken",
                    "page_token",
                    "nextCursor",
                    "continuationToken",
                ],
            );
            let mut more = String::new();
            if let Some(name) = paths.more {
                if !name.is_empty() && self.at_path(&root, name)?.kind != "boolean" {
                    return Err(format!("后续分页标识必须是布尔值 · {name}"));
                }
                more = name.to_owned();
            } else if list.total.is_empty()
                && cursor.is_none()
                && size.is_some()
                && (number.is_some() || offset.is_some())
            {
                let mut candidates = [
                    "hasMore",
                    "has_more",
                    "hasNext",
                    "meta.hasMore",
                    "pagination.hasMore",
                ]
                .into_iter()
                .map(path)
                .filter(|s| self.at_path(&root, s).is_ok_and(|m| m.kind == "boolean"));
                if let Some(name) = candidates.next()
                    && candidates.next().is_none()
                {
                    more = name;
                }
            }
            let numeric = !list.total.is_empty() || !more.is_empty();
            if let (Some(p), Some(s)) = (&number, &size)
                && numeric
            {
                list.page_key = p.clone();
                list.size_key = s.clone();
                list.has_more = more;
            } else if let Some(c) = cursor {
                // Never infer an ambiguous token or treat a URL as a token.
                let token = |specified: Option<&str>, names: &[&str]| -> Result<String> {
                    if let Some(name) = specified {
                        if !name.is_empty() && self.at_path(&root, name)?.kind != "string" {
                            return Err(format!("游标路径必须指向字符串 · {name}"));
                        }
                        return Ok(name.into());
                    }
                    let mut found = String::new();
                    for container in ["", "meta", "pagination", "pageInfo"] {
                        let nested;
                        let fields = if container.is_empty() {
                            model
                        } else {
                            let Some(raw) = model.properties.get(container) else {
                                continue;
                            };
                            let Ok(value) = self.schema(raw, 0) else {
                                continue;
                            };
                            if raw["writeOnly"] == true || value.raw["writeOnly"] == true {
                                continue;
                            }
                            nested = value;
                            &nested
                        };
                        for &name in names {
                            if let Some(raw) = fields.properties.get(name)
                                && raw["writeOnly"] != true
                                && self
                                    .schema(raw, 0)
                                    .is_ok_and(|s| s.kind == "string" && s.raw["writeOnly"] != true)
                            {
                                if !found.is_empty() {
                                    return Ok(String::new());
                                }
                                found = if container.is_empty() {
                                    path(name)
                                } else {
                                    path(&format!("{container}.{name}"))
                                };
                            }
                        }
                    }
                    Ok(found)
                };
                let next = token(
                    paths.next,
                    &[
                        "nextCursor",
                        "next_cursor",
                        "nextPageToken",
                        "next_page_token",
                        "continuationToken",
                    ],
                )?;
                let previous = token(
                    paths.previous,
                    &[
                        "previousCursor",
                        "prevCursor",
                        "previous_cursor",
                        "prev_cursor",
                        "previousPageToken",
                    ],
                )?;
                if !next.is_empty()
                    && offset.is_none()
                    && number.is_none()
                    && action
                        .fields
                        .iter()
                        .any(|f| f.name == c && f.kind == "string" && !f.required)
                {
                    list.paging = "cursor".into();
                    list.page_key = c;
                    list.size_key = size.unwrap_or_default();
                    list.next_cursor = next;
                    list.previous_cursor = previous;
                } else {
                    self.warnings.push(format!("{location} · {c} 是游标参数，无法确认分页参数或唯一的下一页游标，请手动核对"));
                }
            } else if let (Some(p), Some(s)) = (&offset, &size)
                && number.is_none()
                && numeric
            {
                list.page_key = p.clone();
                list.size_key = s.clone();
                list.paging = "offset".into();
                list.has_more = more;
            } else if size.is_some() || number.is_some() || offset.is_some() {
                self.warnings
                    .push(format!("{location} · 请确认分页参数与总数路径"));
            }
            action.kind = "list".into();
        } else {
            let fields = self.fields(model, "output", location)?;
            if fields.is_empty() {
                return Err("没有可读详情字段".into());
            }
            action.fields.extend(fields);
            action.kind = "detail".into();
            action.result = prefix;
        }
        Ok(())
    }

    fn operation(
        &mut self,
        path: &str,
        method: &str,
        item: &'a Value,
        op: &'a Value,
    ) -> Result<(String, Page)> {
        let location = format!("{method} {path}");
        if !valid_route(path) {
            return Err("仅支持一个完整路径参数".into());
        }
        let param = path
            .split('/')
            .find_map(|p| p.strip_prefix('{')?.strip_suffix('}'));
        let mut params = IndexMap::new();
        for p in array(&item["parameters"])?
            .iter()
            .chain(array(&op["parameters"])?)
        {
            let p = self.resolve(p)?;
            let place = p["in"].as_str().ok_or("无效参数位置")?;
            let name = p["name"].as_str().unwrap_or("");
            params.insert((place, name), p);
        }
        if let Some(name) = param
            && !params.contains_key(&("path", name))
        {
            return Err(format!("请声明路径参数 {name}"));
        }
        let mut action = Operation {
            id: op["operationId"]
                .as_str()
                .map(str::trim)
                .filter(|id| !id.is_empty())
                .unwrap_or(&location)
                .into(),
            method: method.into(),
            path: path.into(),
            after: "refresh".into(),
            ..Default::default()
        };
        for (&(place, name), &p) in &params {
            let schema = if self.swagger { p } else { &p["schema"] };
            match place {
                "path" => {
                    if param != Some(name)
                        || !matches!(
                            self.schema(schema, 0)?.kind,
                            "string" | "integer" | "number"
                        )
                    {
                        return Err("路径参数必须为标量".into());
                    }
                }
                "query" => {
                    if !p["content"].is_null()
                        || p["allowReserved"] == true
                        || p.get("style").is_some_and(|v| v != "form")
                    {
                        return Err("需要自定义查询序列化".into());
                    }
                    action.fields.push(
                        self.field(name, schema, "query", p["required"] == true)?
                            .ok_or("查询参数无效")?,
                    );
                }
                "body" if self.swagger => {
                    if let Some(consumes) = op.get("consumes").or_else(|| self.doc.get("consumes"))
                        && !array(consumes)?.iter().any(|s| s == "application/json")
                    {
                        return Err("只支持 JSON 请求".into());
                    }
                    action
                        .fields
                        .extend(self.fields(&self.json_model(p)?, "body", &location)?);
                }
                _ if p["required"] == true || place == "formData" => {
                    return Err(format!("需要适配参数 {place} · {name}"));
                }
                _ => self
                    .warnings
                    .push(format!("{location} · 可选参数由请求适配器提供 · {name}")),
            }
        }
        if !self.swagger
            && let Some(body) = op.get("requestBody")
        {
            action
                .fields
                .extend(self.fields(&self.json_model(body)?, "body", &location)?);
        }
        let mut group = Page {
            title: title(&op["tags"][0], ""),
            ..Default::default()
        };
        match method {
            "GET" => {
                if action.fields.iter().any(|f| f.place != "query") {
                    return Err("不支持带请求体的 GET".into());
                }
                self.response(op, &location, &mut action, &mut group)?;
                if !group.size_key.is_empty()
                    && let Some(field) = action.fields.iter_mut().find(|f| f.name == group.size_key)
                    && let Some(param) = params.get(&("query", group.size_key.as_str()))
                {
                    let schema = if self.swagger {
                        *param
                    } else {
                        &param["schema"]
                    };
                    field.page_sizes = field.sizes(size_value(&self.resolve(schema)?["default"]));
                }
            }
            "DELETE" if param.is_none() => return Err("不自动生成批量删除".into()),
            "DELETE" => action.kind = "delete".into(),
            "PATCH" | "PUT" if path.ends_with('}') => action.kind = "edit".into(),
            "POST" if param.is_none() && item.get("get").is_some() => action.kind = "create".into(),
            _ => action.kind = "action".into(),
        }
        let default = match action.kind.as_str() {
            "list" => "查询",
            "detail" => "详情",
            "edit" => "编辑",
            "delete" => "删除",
            "create" => "新增",
            _ => &action.id,
        };
        action.label = title(&op["summary"], default);
        if matches!(action.kind.as_str(), "delete" | "action") {
            action.confirm = format!("确认执行“{}”吗？", action.label)
        }
        group.operations.push(action);
        let route = path
            .split_once("/{")
            .map(|v| v.0)
            .unwrap_or_else(|| path.trim_end_matches('/'));
        Ok((route.into(), group))
    }
}

pub(super) fn parse(doc: &Value, paths: &HashMap<&str, ListPaths<'_>>) -> Result<Contract> {
    parse_with(doc, paths, false)
}

pub(super) fn parse_with(
    doc: &Value,
    paths: &HashMap<&str, ListPaths<'_>>,
    nested: bool,
) -> Result<Contract> {
    let swagger = doc["swagger"] == "2.0";
    let version = doc["openapi"].as_str().unwrap_or("");
    if !swagger
        && !["3.0.", "3.1."].iter().any(|v| {
            version
                .strip_prefix(v)
                .is_some_and(|v| !v.is_empty() && v.bytes().all(|c| c.is_ascii_digit()))
        })
    {
        return Err("请选择 OpenAPI 3.0、3.1 或 Swagger 2.0 的 JSON / YAML 文档".into());
    }
    let mut reader = Reader {
        doc,
        paths,
        swagger,
        nested,
        budget: Cell::new(30_000),
        warnings: Vec::new(),
    };
    let mut parsed = Vec::new();
    let mut ids = HashMap::new();
    for (path, value) in doc["paths"].as_object().ok_or("缺少 paths 对象")? {
        let item = match reader.resolve(value) {
            Ok(v) => v,
            Err(e) => {
                reader.warnings.push(format!("{path} · {e}"));
                continue;
            }
        };
        for method in [
            "GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS", "TRACE",
        ] {
            let Some(raw) = item.get(method.to_ascii_lowercase()) else {
                continue;
            };
            let result = reader.resolve(raw).and_then(|op| {
                if let Some(id) = op["operationId"].as_str() {
                    *ids.entry(id.trim()).or_insert(0) += 1;
                }
                if matches!(method, "HEAD" | "OPTIONS" | "TRACE") {
                    return Err("不支持该请求方法".into());
                }
                reader.operation(path, method, item, op)
            });
            match result {
                Ok(pair) => parsed.push(pair),
                Err(e) => reader.warnings.push(format!("{method} {path} · {e}")),
            }
            if reader.budget.get() == 0 || parsed.len() > 500 {
                return Err("文档过于复杂，请按资源拆分".into());
            }
        }
    }
    let lists: HashSet<_> = parsed
        .iter()
        .filter(|(_, p)| !p.columns.is_empty())
        .map(|(base, _)| base.clone())
        .collect();
    let mut groups = IndexMap::<String, Page>::new();
    for (route, mut page) in parsed {
        let op = &mut page.operations[0];
        if ids.get(op.id.as_str()).is_some_and(|n| *n > 1) {
            reader
                .warnings
                .push(format!("{} 重名，改用方法与路径", op.id));
            op.id = op.route();
        }
        // Only segment ancestors can own this operation. Prefer the
        // longest list prefix without scanning every other resource.
        let mut candidate = route.as_str();
        let base = loop {
            if lists.contains(candidate) {
                break candidate;
            }
            let Some((parent, _)) = candidate.rsplit_once('/') else {
                break route.as_str();
            };
            candidate = parent;
        };
        let name = base.rsplit('/').next().unwrap_or("");
        let group = groups.entry(base.to_owned()).or_insert_with(|| {
            let mut slug: String = name
                .chars()
                .take(48)
                .map(|c| {
                    if c.is_ascii_alphanumeric() {
                        c.to_ascii_lowercase()
                    } else {
                        '-'
                    }
                })
                .collect();
            if !slug.starts_with(|c: char| c.is_ascii_lowercase()) {
                slug = "records".into();
            }
            Page {
                slug,
                title: if page.title.is_empty() {
                    if name.is_empty() {
                        "数据管理"
                    } else {
                        name
                    }
                    .into()
                } else {
                    page.title.clone()
                },
                ..Default::default()
            }
        });
        group.operations.append(&mut page.operations);
        if !page.columns.is_empty() {
            group.columns = page.columns;
            group.rows = page.rows;
            group.total = page.total;
            group.row_key = page.row_key;
            group.page_key = page.page_key;
            group.size_key = page.size_key;
            group.paging = page.paging;
            group.has_more = page.has_more;
            group.next_cursor = page.next_cursor;
            group.previous_cursor = page.previous_cursor;
        }
    }
    for page in groups.values_mut() {
        page.capture_defaults();
    }
    Ok(Contract {
        groups: groups.into_values().collect(),
        warnings: reader.warnings,
    })
}

impl Operation {
    pub(super) fn route(&self) -> String {
        format!("{} {}", self.method, self.path)
    }
}

#[test]
fn model_reader_keeps_nested_items_but_does_not_change_crud_controls() {
    let doc = serde_json::json!({
        "definitions":{"Line":{"type":"object","required":["qty"],"properties":{
            "qty":{"type":"integer","minimum":1},
            "amount":{"type":"string","format":"decimal"},
            "note":{"type":["string","null"]},
            "server":{"type":"string","readOnly":true}
        }}},
        "input":{"type":"array","minItems":1,"items":{"allOf":[{"$ref":"#/definitions/Line"}]}},
        "loop":{"type":"object","properties":{"item":{"$ref":"#/loop"}}}
    });
    let mut reader = Reader {
        doc: &doc,
        paths: &HashMap::new(),
        swagger: false,
        nested: true,
        budget: Cell::new(10000),
        warnings: vec![],
    };
    let field = reader
        .field("lines", &doc["input"], "body", true)
        .unwrap()
        .unwrap();
    assert_eq!(field.min_items, Some(1));
    let row = field.items.unwrap();
    assert_eq!(row.fields.len(), 3);
    assert!(row.fields[0].required);
    assert_eq!(row.fields[1].kind, "decimal");
    assert!(row.fields[2].nullable);
    assert!(reader.field("loop", &doc["loop"], "body", true).is_err());
    reader.nested = false;
    assert!(reader.field("lines", &doc["input"], "body", true).is_err());
}
