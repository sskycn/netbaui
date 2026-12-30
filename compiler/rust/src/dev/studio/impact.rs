//! Resolve value imports against the same literal edges as file moves.
//! The controller model is read only from a JSON initializer, never executed.
use super::{
    Result,
    links::{self, Index},
    store::Workspace,
    work,
};
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet, VecDeque};
use swc_common::{FileName, GLOBALS, Globals, Mark, SourceMap, Spanned};
use swc_ecma_ast::*;
use swc_ecma_transforms_base::resolver;
use swc_ecma_visit::{Visit, VisitWith};

type Names = BTreeSet<String>;
#[derive(Default)]
struct ModuleInfo {
    imports: Vec<(String, String, Id)>,
    forwards: Vec<(String, String, String)>,
    exports: Vec<(Id, String)>,
    aliases: Vec<(Id, Id)>,
    reads: Vec<(Id, Option<String>)>,
    model: Option<Value>,
}
struct Collect<'a> {
    info: ModuleInfo,
    text: &'a str,
    base: u32,
}
impl Visit for Collect<'_> {
    fn visit_var_declarator(&mut self, v: &VarDeclarator) {
        if let (Pat::Ident(name), Some(expr)) = (&v.name, &v.init) {
            if let Expr::Ident(id) = expr.as_ref() {
                self.info.aliases.push((id.to_id(), name.to_id()));
            }
            if name.sym == "pageData" && expr.is_object() {
                let s = expr.span();
                self.info.model = self
                    .text
                    .get((s.lo.0 - self.base) as usize..(s.hi.0 - self.base) as usize)
                    .and_then(|s| serde_json::from_str(s).ok());
            }
        }
        v.visit_children_with(self);
    }
    fn visit_member_expr(&mut self, m: &MemberExpr) {
        if let Expr::Ident(id) = m.obj.as_ref() {
            let name = match &m.prop {
                MemberProp::Ident(n) => Some(n.sym.to_string()),
                MemberProp::Computed(c) => c
                    .expr
                    .as_lit()
                    .and_then(Lit::as_str)
                    .map(|v| v.value.to_string_lossy().into_owned()),
                _ => None,
            };
            self.info.reads.push((id.to_id(), name));
        }
        m.visit_children_with(self);
    }
}

fn parse(entry: &str, text: &str) -> Option<ModuleInfo> {
    GLOBALS.set(&Globals::new(), || {
        let ts = entry.ends_with(".ts") || entry.ends_with(".mts");
        let file = SourceMap::default().new_source_file(FileName::Anon.into(), text.to_string());
        let mut errors = vec![];
        let module = swc_ecma_parser::parse_file_as_module(
            &file,
            if ts {
                swc_ecma_parser::Syntax::Typescript(Default::default())
            } else {
                Default::default()
            },
            EsVersion::Es2022,
            None,
            &mut errors,
        )
        .ok()?;
        if !errors.is_empty() {
            return None;
        }
        let mut program = Program::Module(module);
        program.mutate(resolver(Mark::new(), Mark::new(), ts));
        let mut visitor = Collect {
            info: ModuleInfo::default(),
            text,
            base: file.start_pos.0,
        };
        program.visit_with(&mut visitor);
        let mut info = visitor.info;
        let path = |s: &Str| links::resolve(entry, &s.value.to_string_lossy()).unwrap_or_default();
        let name = |n: &ModuleExportName| n.atom().into_owned().to_string();
        for item in &program.as_module()?.body {
            let ModuleItem::ModuleDecl(decl) = item else {
                continue;
            };
            match decl {
                ModuleDecl::Import(d) if !d.type_only => {
                    for s in &d.specifiers {
                        let symbol = match s {
                            ImportSpecifier::Named(n) if n.is_type_only => continue,
                            ImportSpecifier::Named(n) => n
                                .imported
                                .as_ref()
                                .map(name)
                                .unwrap_or_else(|| n.local.sym.to_string()),
                            ImportSpecifier::Default(_) => "default".into(),
                            ImportSpecifier::Namespace(_) => "*".into(),
                        };
                        info.imports.push((path(&d.src), symbol, s.local().to_id()));
                    }
                }
                ModuleDecl::ExportAll(d) if !d.type_only => {
                    info.forwards.push((path(&d.src), "*".into(), "*".into()))
                }
                ModuleDecl::ExportNamed(d) if !d.type_only => {
                    for s in &d.specifiers {
                        if let ExportSpecifier::Named(n) = s
                            && !n.is_type_only
                        {
                            let exported = name(n.exported.as_ref().unwrap_or(&n.orig));
                            if let Some(src) = &d.src {
                                info.forwards.push((path(src), name(&n.orig), exported));
                            } else if let ModuleExportName::Ident(id) = &n.orig {
                                info.exports.push((id.to_id(), exported));
                            }
                        }
                    }
                }
                ModuleDecl::ExportDefaultExpr(d) => {
                    if let Some(id) = d.expr.as_ident() {
                        info.exports.push((id.to_id(), "default".into()));
                    }
                }
                ModuleDecl::ExportDecl(d) => {
                    if let Decl::Var(var) = &d.decl {
                        for v in &var.decls {
                            if let Pat::Ident(id) = &v.name {
                                info.exports.push((id.to_id(), id.sym.to_string()));
                            }
                        }
                    }
                }
                _ => (),
            }
        }
        Some(info)
    })
}

#[derive(Default, serde::Serialize)]
struct Hit {
    fields: Names,
    targets: Names,
    uncertain: bool,
}
fn items(v: &Value) -> &[Value] {
    v.as_array().map(Vec::as_slice).unwrap_or_default()
}
fn bindings(model: &Value, key: &str, hit: &mut Hit) {
    let mut names = Names::new();
    for s in items(&model["sources"]) {
        if s["contract"] == key
            && let Some(n) = s["name"].as_str()
        {
            names.insert(n.to_string());
        }
    }
    let used = |s: &Value, names: &Names| s.as_str().is_some_and(|n| names.contains(n));
    loop {
        let before = names.len();
        for s in items(&model["sources"]) {
            if used(&s["from"], &names)
                && let Some(n) = s["name"].as_str()
            {
                names.insert(n.into());
                for k in ["filter", "select", "sort", "path"] {
                    if let Some(p) = s[k].as_str() {
                        hit.fields.insert(p.into());
                    }
                }
            }
        }
        if names.len() == before {
            break;
        }
    }
    for b in items(&model["bindings"]) {
        if used(&b["source"], &names) || used(&b["fieldsFrom"], &names) {
            if let Some(t) = b["target"].as_str() {
                hit.targets.insert(t.into());
            }
            for k in ["path", "key", "label", "rowKey"] {
                if let Some(p) = b[k].as_str() {
                    hit.fields.extend(p.split(',').map(|s| s.trim().to_owned()));
                }
            }
        }
    }
    for e in items(&model["events"]) {
        if ["steps", "success", "failure"]
            .iter()
            .any(|k| items(&e[k]).iter().any(|s| used(&s["target"], &names)))
            && let Some(t) = e["target"].as_str()
        {
            hit.targets.insert(t.into());
        }
    }
}
impl ModuleInfo {
    fn trace(&self, from: &str, symbol: &str, hit: &mut Hit) -> (bool, Names) {
        let mut exports = Names::new();
        for (src, orig, alias) in &self.forwards {
            if src == from && (orig == symbol || orig == "*" && symbol != "default") {
                exports.insert(if alias == "*" {
                    symbol.to_owned()
                } else {
                    alias.clone()
                });
            }
        }
        let mut locals = HashSet::new();
        for (src, name, id) in &self.imports {
            if src != from {
                continue;
            }
            if name == symbol {
                locals.insert(id);
            }
            if name == "*" {
                for (obj, p) in &self.reads {
                    if obj == id && p.as_deref().is_none_or(|k| k == symbol) {
                        hit.uncertain |= p.is_none();
                        locals.insert(id);
                    }
                }
            }
        }
        loop {
            let n = locals.len();
            for (id, alias) in &self.aliases {
                if locals.contains(id) {
                    locals.insert(alias);
                }
            }
            if n == locals.len() {
                break;
            }
        }
        for (id, alias) in &self.exports {
            if locals.contains(id) {
                exports.insert(alias.clone());
            }
        }
        for (id, field) in &self.reads {
            if locals.contains(id) {
                if let Some(key) = field {
                    if key != symbol {
                        hit.fields.insert(key.clone());
                    }
                } else {
                    hit.uncertain = true;
                }
            }
        }
        (!locals.is_empty() || !exports.is_empty(), exports)
    }
}
#[derive(Deserialize)]
struct Request {
    key: String,
    drafts: HashMap<String, String>,
}
pub(super) fn inspect(ws: &Workspace, index: &mut Index, body: &[u8]) -> Result<Value> {
    let Request { key, drafts } = serde_json::from_slice(body).map_err(|e| e.to_string())?;
    let graph = index.analyze_with(ws, &drafts)?;
    let mut result = BTreeMap::<String, Hit>::new();
    let mut cache = HashMap::new();
    let mut seen = HashSet::new();
    let mut queue = VecDeque::from([(
        "scripts/data-contracts.ts".to_string(),
        format!("api_{key}"),
    )]);
    while let Some((from, symbol)) = queue.pop_front() {
        if !seen.insert((from.clone(), symbol.clone())) {
            continue;
        }
        for entry in graph.get(&from).into_iter().flatten() {
            if symbol.is_empty() || entry.ends_with("html") || entry.ends_with(".htm") {
                if !result.contains_key(entry) {
                    result.insert(entry.clone(), Hit::default());
                    if !entry.starts_with(&format!("{}/", ws.pages)) || !entry.ends_with("html") {
                        queue.push_back((entry.clone(), String::new()));
                    }
                }
                continue;
            }
            if !cache.contains_key(entry) {
                let text = if let Some(t) = drafts.get(entry) {
                    t.clone()
                } else {
                    work::source(ws, entry)?.unwrap_or_default()
                };
                cache.insert(entry.clone(), parse(entry, &text));
            }
            let Some(module) = &cache[entry] else {
                result.entry(entry.clone()).or_default().uncertain = true;
                continue;
            };
            let mut hit = Hit::default();
            let (matched, exports) = module.trace(&from, &symbol, &mut hit);
            if !matched {
                continue;
            }
            if let Some(model) = &module.model {
                bindings(model, &key, &mut hit);
                // A guarded page can load its controller through a lazy boot module.
                queue.push_back((entry.clone(), String::new()));
            }
            for name in exports {
                queue.push_back((entry.clone(), name));
            }
            if module.model.is_none() {
                for owner in graph
                    .get(entry)
                    .into_iter()
                    .flatten()
                    .filter(|p| p.ends_with("html") || p.ends_with(".htm"))
                {
                    if !owner.starts_with(&format!("{}/", ws.pages)) {
                        queue.push_back((owner.clone(), String::new()));
                    }
                    result.entry(owner.clone()).or_default();
                }
            }
            let old = result.entry(entry.clone()).or_default();
            old.fields.extend(hit.fields);
            old.targets.extend(hit.targets);
            old.uncertain |= hit.uncertain;
        }
    }
    Ok(json!(result))
}

#[test]
fn follows_resolved_exports_and_ignores_shadowed_reads() {
    let m = parse(
        "scripts/barrel.ts",
        "export {api_goods as goods} from './data-contracts.ts'",
    )
    .unwrap();
    let mut hit = Hit::default();
    assert!(
        m.trace("scripts/data-contracts.ts", "api_goods", &mut hit)
            .1
            .contains("goods")
    );
    let m=parse("pages/a.ts","import {goods as g} from '../scripts/barrel.ts'; const x=g; function f(x:any){return x.unrelated} export {x as again}; console.log(x.price)").unwrap();
    assert!(
        m.trace("scripts/barrel.ts", "goods", &mut hit)
            .1
            .contains("again")
    );
    assert_eq!(hit.fields, Names::from(["price".into()]));
}
