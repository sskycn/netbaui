//! Link-time component specialization. Trust only the implementation and
//! dependencies of the feature under consideration.
use super::super::{
    analysis::Analysis,
    chunks,
    transform::{ClearMarks, Script},
};
use super::usage::{Consumer, Usage};
use super::{Classes, Files, INPUTS, Setup, forms, key, member};
use std::{
    collections::{HashMap, HashSet},
    rc::Rc,
};
use swc_common::{EqIgnoreSpan, Mark};
use swc_ecma_ast::*;
use swc_ecma_transforms_base::resolver;
use swc_ecma_visit::{VisitMut, VisitMutWith};

const FORM: &str = "_netba/components/form.js";
const SELECT: &str = "_netba/components/select.js";
const CHOICES: &str = "_netba/advanced/choices.js";
pub(super) const TABLE: &str = "_netba/components/table.js";
const PAGER: &str = "_netba/components/pagination.js";

pub(super) fn symbol(spec: &ImportNamedSpecifier) -> Option<&str> {
    match &spec.imported {
        None => Some(&spec.local.sym),
        Some(ModuleExportName::Ident(i)) => Some(&i.sym),
        _ => None,
    }
}
pub(super) fn imported(tree: &Module, source: &str, name: &str) -> Option<Id> {
    tree.body.iter().find_map(|item| {
        let ModuleItem::ModuleDecl(ModuleDecl::Import(import)) = item else {
            return None;
        };
        if import.src.value != source {
            return None;
        }
        import.specifiers.iter().find_map(|s| match s {
            ImportSpecifier::Named(n) if symbol(n) == Some(name) => Some(n.local.to_id()),
            _ => None,
        })
    })
}

fn resolved(tree: &Module, unresolved: Mark) -> Module {
    let mut tree = tree.clone();
    tree.visit_mut_with(&mut resolver(unresolved, Mark::new(), false));
    tree
}

// Resolve the setup function through the imported factory, not its local
// spelling. Select forwards to a reviewed, private exported implementation.
fn setup(tree: &Module, public: Option<&str>) -> Option<Id> {
    let setup = if public.is_some() {
        None
    } else {
        let factory = imported(tree, "../core/handle.js", "handle")?;
        Some(tree.body.iter().find_map(|item| {
            let decl = match item {
                ModuleItem::ModuleDecl(ModuleDecl::ExportDecl(e)) => &e.decl,
                ModuleItem::Stmt(Stmt::Decl(d)) => d,
                _ => return None,
            };
            let Decl::Var(v) = decl else { return None };
            let call = v.decls.first()?.init.as_deref()?.as_call()?;
            let Callee::Expr(callee) = &call.callee else {
                return None;
            };
            if callee.as_ident()?.to_id() != factory {
                return None;
            }
            Some(call.args.get(1)?.expr.as_ident()?.to_id())
        })?)
    };
    tree.body.iter().find_map(|item| {
        let f = match item {
            ModuleItem::ModuleDecl(ModuleDecl::ExportDecl(ExportDecl {
                decl: Decl::Fn(f),
                ..
            })) if public == Some(f.ident.sym.as_ref()) => f,
            ModuleItem::Stmt(Stmt::Decl(Decl::Fn(f))) if Some(f.ident.to_id()) == setup => f,
            _ => return None,
        };
        Some(f.ident.to_id())
    })
}

pub(super) const LIST: &str = "_netba/components/list-page.js";
const VIEW: &str = "_netba/data/view.js";
const CONTROLS: &str = "_netba/data/controls.js";
const VALIDATE: &str = "_netba/form/validation.js";

// A hash is the fast path. Reformatting, comments and source positions do
// not change the AST contract. Never accept an unknown executable change.
fn reviewed(path: &str, file: &super::File) -> bool {
    let Some(hash) = &file.ui_input else {
        return false;
    };
    if INPUTS.contains(&(path, hash)) {
        return true;
    }
    let reference = match path {
        TABLE => include_str!("../../../../../src/components/table.js"),
        SELECT => include_str!("../../../../../src/components/select.js"),
        FORM => include_str!("../../../../../src/components/form.js"),
        CHOICES => include_str!("../../../../../src/advanced/choices.js"),
        forms::PAGE => include_str!("../../../../../src/components/form-page.js"),
        _ => return false,
    };
    let loc = super::transform::location(path, reference);
    super::transform::javascript(
        &loc,
        String::new(),
        false,
        true,
        &mut |s, _, _| Ok(s.into()),
    )
    .is_ok_and(|f| {
        f.module
            .unwrap()
            .tree
            .eq_ignore_span(&file.module.as_ref().unwrap().tree)
    })
}

struct Options<'a> {
    config: Id,
    fields: Option<Id>,
    column: Option<Id>,
    selection: Option<Id>,
    absent: &'a [&'a str],
    usage: &'a Usage,
    pager: bool,
    table: bool,
    removed: std::collections::BTreeSet<String>,
}
impl VisitMut for Options<'_> {
    fn visit_mut_for_of_stmt(&mut self, s: &mut ForOfStmt) {
        // Only specialize property reads bound to a normalized column in
        // the reviewed view and toolbar loops.
        let previous = self.column.take();
        if let Expr::Call(c) = &*s.right
            && let Callee::Expr(callee) = &c.callee
            && let Some((Expr::Ident(fields), "values")) = member(callee)
            && self.fields.as_ref() == Some(&fields.to_id())
            && let ForHead::VarDecl(decl) = &s.left
            && let [d] = &decl.decls[..]
        {
            self.column = d.name.as_ident().map(|i| i.to_id());
        }
        s.visit_mut_children_with(self);
        self.column = previous;
    }
    fn visit_mut_expr(&mut self, e: &mut Expr) {
        if let Expr::Ident(i) = e
            && self.selection.as_ref() == Some(&i.to_id())
        {
            self.removed.insert("selection".into());
            *e = *Expr::undefined(swc_common::DUMMY_SP);
            return;
        }
        if let Some((Expr::Ident(id), name)) = member(e)
            && self.column.as_ref() == Some(&id.to_id())
            && ((!self.usage.sorting && name == "sortable")
                || (!self.usage.filters && name == "filter"))
        {
            self.removed.insert(name.into());
            *e = false.into();
            return;
        }
        if let Some((Expr::Ident(id), name)) = member(e)
            && id.to_id() == self.config
        {
            if self.pager && name == "pagination" {
                *e = false.into();
                self.removed.insert("pagination".into());
                return;
            }
            if self.absent.contains(&name) && !self.usage.keys.contains(name) {
                self.removed.insert(name.into());
                *e = *Expr::undefined(swc_common::DUMMY_SP);
                return;
            }
        }
        if self.table
            && let Expr::Bin(b) = e
            && b.op == BinaryOp::In
            && b.right.as_ident().is_some_and(|i| i.to_id() == self.config)
            && matches!(&*b.left,Expr::Lit(Lit::Str(s)) if s.value=="dataSource")
            && !self.usage.methods.contains("setData")
            && !self.usage.methods.contains("setDataSource")
            && let Some(remote) = self.usage.remote
        {
            self.removed.insert(
                if remote {
                    "local processing"
                } else {
                    "remote processing"
                }
                .into(),
            );
            *e = remote.into();
            return;
        }
        e.visit_mut_children_with(self);
    }
}

// Restrict method elimination to the setup function's final object. No
// callback return, nested object or unrelated function may match.
fn options(tree: &mut Module, path: &str, usage: &Usage, pager: bool) -> Option<String> {
    let (public, absent): (_, &[&str]) = match path {
        TABLE => (
            None,
            &["actions", "initialQuery", "selection", "toolbar", "search"],
        ),
        FORM => (None, &["conditions", "onSubmit", "rules", "controls"]),
        CHOICES => (
            Some("choices"),
            &[
                "dataSource",
                "resolveValues",
                "render",
                "getValue",
                "getLabel",
            ],
        ),
        VIEW => (Some("tableView"), &["actions", "renderEmpty"]),
        CONTROLS => (Some("toolbar"), &["toolbar", "selection", "search"]),
        VALIDATE => (Some("validation"), &["rules", "controls"]),
        _ => return None,
    };
    let id = setup(tree, public)?;
    let body = tree.body.iter_mut().find_map(|item| {
        let d = match item {
            ModuleItem::Stmt(Stmt::Decl(d)) => d,
            ModuleItem::ModuleDecl(ModuleDecl::ExportDecl(e)) => &mut e.decl,
            _ => return None,
        };
        let Decl::Fn(f) = d else { return None };
        (f.ident.to_id() == id).then_some(&mut f.function)
    })?;
    let config = body.params.get(1)?.pat.as_ident()?.to_id();
    let mut pass = Options {
        config,
        fields: if matches!(path, VIEW | CONTROLS) {
            Some(body.params.get(2)?.pat.as_ident()?.to_id())
        } else {
            None
        },
        column: None,
        selection: if path == VIEW && !usage.keys.contains("selection") {
            Some(body.params.get(3)?.pat.as_ident()?.to_id())
        } else {
            None
        },
        absent,
        usage,
        pager,
        table: path == TABLE,
        removed: Default::default(),
    };
    if matches!(path, TABLE | CHOICES | FORM) && !usage.page {
        let Stmt::Return(ret) = body.body.as_mut()?.stmts.last_mut()? else {
            return None;
        };
        let o = ret.arg.as_mut()?.as_mut_object()?;
        if !o.props.iter().any(|p|matches!(p,PropOrSpread::Prop(p) if matches!(&**p,Prop::Method(m) if key(&m.key)==Some("destroy")))) {
            return None;
        }
        o.props.retain(|p| {
            let PropOrSpread::Prop(p) = p else {
                return true;
            };
            let name = match &**p {
                Prop::Method(m) => key(&m.key),
                Prop::Shorthand(i) => Some(i.sym.as_ref()),
                Prop::KeyValue(k) if matches!(&*k.value, Expr::Arrow(_) | Expr::Ident(_)) => {
                    key(&k.key)
                }
                _ => None,
            };
            let Some(name) = name else { return true };
            if usage.methods.contains(name)
                || matches!(name, "destroy" | "refresh" | "sync" | "target" | "reset")
            {
                return true;
            }
            pass.removed.insert(format!("{name}()"));
            false
        });
    }
    body.visit_mut_with(&mut pass);
    if pager {
        let before = tree.body.len();
        tree.body.retain(|item|!matches!(item,ModuleItem::ModuleDecl(ModuleDecl::Import(i)) if i.src.value=="./pagination.js" && i.specifiers.len()==1));
        if tree.body.len() + 1 != before || !pass.removed.contains("pagination") {
            return None;
        }
    }
    (!pass.removed.is_empty()).then(|| pass.removed.into_iter().collect::<Vec<_>>().join(", "))
}

fn rewrite(
    files: &mut Files,
    path: &str,
    pass: impl FnOnce(&mut Module) -> Option<String>,
) -> Option<String> {
    let file = files.get_mut(path)?;
    let script = file.module.as_ref()?;
    let mut tree = resolved(&script.tree, Mark::new());
    let reason = pass(&mut tree)?;
    tree.visit_mut_with(&mut ClearMarks);
    file.module = Some(Rc::new(Script {
        tree,
        edges: script.edges.clone(),
        lazy: script.lazy.clone(),
        preserve: script.preserve,
    }));
    Some(reason)
}

pub(in crate::project) fn specialize(
    files: &mut Files,
    entries: &[String],
    mut analysis: Option<&mut Analysis>,
    unresolved: Mark,
) -> HashMap<String, Module> {
    if ![forms::PAGE, FORM, TABLE, SELECT]
        .iter()
        .any(|k| files.contains_key(*k))
    {
        return HashMap::new();
    }
    let mut uses = HashMap::<String, Usage>::new();
    let mut blocked: HashMap<String, &str> = entries
        .iter()
        .map(|s| (s.clone(), "public entry"))
        .collect();
    let mut rejected = HashSet::new();
    for (path, file) in files.iter() {
        if path.starts_with("_netba/") && !file.owner.starts_with("init:") && !reviewed(path, file)
        {
            rejected.insert(path.clone());
        }
    }
    // Propagate incompatible controller contracts only to importers.
    loop {
        let before = rejected.len();
        for (path, file) in files.iter().filter(|(_, f)| f.ui_input.is_some()) {
            if file
                .module
                .as_ref()
                .unwrap()
                .edges
                .values()
                .any(|dep| rejected.contains(dep))
            {
                rejected.insert(path.clone());
            }
        }
        if before == rejected.len() {
            break;
        }
    }
    for path in rejected {
        blocked.insert(path, "UI implementation contract changed");
    }
    let mut consumers = HashMap::new();
    for (path, file) in files.iter() {
        let script = file.module.as_ref().unwrap();
        for raw in &script.lazy {
            if let Some(target) = script.edges.get(raw) {
                blocked.insert(target.clone(), "lazy namespace");
            }
        }
        for (index, item) in script.tree.body.iter().enumerate() {
            let ModuleItem::ModuleDecl(decl) = item else {
                continue;
            };
            let Some(raw) = chunks::source(decl).and_then(|s| s.value.as_str()) else {
                continue;
            };
            let Some(target) = script.edges.get(raw) else {
                continue;
            };
            let expected = match target.as_str() {
                forms::DATA if path == forms::PAGE => continue,
                forms::RENDER if path == forms::DATA => continue,
                PAGER | CONTROLS | VIEW if path == TABLE => continue,
                CONTROLS if path == VIEW && !blocked.contains_key(path) => {
                    continue;
                }
                TABLE if path == LIST => continue,
                VALIDATE if path == FORM => continue,
                CHOICES if path == SELECT => continue,
                FORM if path == forms::PAGE || path == forms::DATA => continue,
                forms::DATA | forms::RENDER | PAGER | CHOICES | CONTROLS | VALIDATE | VIEW => {
                    blocked.insert(target.clone(), "independent consumer");
                    continue;
                }
                LIST => "createListPage",
                SELECT => "createSelect",
                TABLE => "createTable",
                FORM => "createForm",
                forms::PAGE => "createFormPage",
                _ => continue,
            };
            let mut closed = || -> Option<()> {
                if file.ui_input.is_some() || script.preserve {
                    return None;
                }
                if target == forms::PAGE || target == LIST {
                    Setup::analyze(path, files, &script.tree, &mut Classes::new())?;
                }
                let (tree, consumer) = consumers.entry(path.clone()).or_insert_with(|| {
                    let tree = resolved(&script.tree, unresolved);
                    let uses = Consumer::new(&tree, files, &script.edges);
                    (tree, uses)
                });
                let ModuleItem::ModuleDecl(ModuleDecl::Import(i)) = &tree.body[index] else {
                    return None;
                };
                let [ImportSpecifier::Named(n)] = &i.specifiers[..] else {
                    return None;
                };
                if symbol(n) != Some(expected) {
                    return None;
                }
                let usage = uses
                    .entry(if target == LIST {
                        TABLE.to_owned()
                    } else {
                        target.clone()
                    })
                    .or_default();
                for (raw, name, pos) in consumer.scan(usage, &n.local.to_id(), target, true)? {
                    let path = script.edges.get(&raw)?;
                    let dep = files.get(path)?.module.as_ref()?;
                    if dep.preserve {
                        return None;
                    }
                    let (tree, consumer) = consumers.entry(path.clone()).or_insert_with(|| {
                        let tree = resolved(&dep.tree, unresolved);
                        let uses = Consumer::new(&tree, files, &dep.edges);
                        (tree, uses)
                    });
                    let id = setup(tree, Some(&name))?;
                    let param = tree.body.iter().find_map(|item| {
                        let ModuleItem::ModuleDecl(ModuleDecl::ExportDecl(e)) = item else {
                            return None;
                        };
                        let Decl::Fn(f) = &e.decl else { return None };
                        if f.ident.to_id() != id {
                            return None;
                        }
                        Some(f.function.params.get(pos)?.pat.as_ident()?.to_id())
                    })?;
                    consumer.scan(usage, &param, TABLE, false)?;
                }
                Some(())
            };
            if closed().is_none() {
                blocked
                    .entry(target.clone())
                    .or_insert("unresolved options or escaped binding");
            }
        }
    }
    let resolved = consumers
        .into_iter()
        .map(|(path, (tree, _))| (path, tree))
        .collect();
    if let Some(&reason) = blocked.get(LIST) {
        blocked.insert(TABLE.into(), reason);
    }
    let mut note = |path: &str, action, reason: &str| {
        if let Some(a) = analysis.as_mut() {
            a.note(path, action, reason)
        }
    };
    if [forms::PAGE, forms::DATA, forms::RENDER]
        .iter()
        .all(|p| !blocked.contains_key(*p) && files.contains_key(*p))
        && uses.get(forms::PAGE).is_some_and(|u| u.count > 0)
        && rewrite(files, forms::PAGE, |tree| {
            forms::native(tree).then(String::new)
        })
        .is_some()
    {
        files.shift_remove(forms::DATA);
        files.shift_remove(forms::RENDER);
        let page = uses.remove(forms::PAGE).unwrap();
        let form = uses.entry(FORM.into()).or_default();
        form.keys.extend(page.keys);
        form.count += page.count;
        form.page = true;
        note(forms::PAGE, "prune", "schema renderer");
    } else if files.contains_key(forms::PAGE) {
        note(
            forms::PAGE,
            "retain",
            "schema consumer or unverified native form",
        );
    }
    for (target, path) in [
        (SELECT, CHOICES),
        (TABLE, TABLE),
        (TABLE, CONTROLS),
        (TABLE, VIEW),
        (FORM, FORM),
        (FORM, VALIDATE),
    ] {
        if !files.contains_key(path) {
            continue;
        }
        if let Some(reason) = blocked.get(target).or_else(|| blocked.get(path)) {
            note(path, "retain", reason);
            continue;
        }
        if target == FORM && (files.contains_key(forms::DATA) || uses.contains_key(forms::PAGE)) {
            note(path, "retain", "schema form may supply options");
            continue;
        }
        let Some(usage) = uses.get(target).filter(|u| u.count > 0) else {
            continue;
        };
        let pager = path == TABLE
            && !usage.paginated
            && !usage.methods.contains("setDataSource")
            && !blocked.contains_key(PAGER)
            && files.contains_key(PAGER);
        if let Some(reason) = rewrite(files, path, |tree| options(tree, path, usage, pager)) {
            if pager {
                files.shift_remove(PAGER);
            }
            note(path, "prune", &reason);
        } else {
            note(path, "retain", "no absent features or setup shape mismatch");
        }
    }
    resolved
}
