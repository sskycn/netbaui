//! Specialize private, fingerprinted controllers at link time. A second
//! consumer, an escaped handle, or an unknown option restores the full API.
use super::super::{
    chunks,
    transform::{ClearMarks, Script},
};
use super::{Classes, Files, INPUTS, Setup, forms, key, member, paths};
use std::{
    collections::{HashMap, HashSet},
    rc::Rc,
};
use swc_common::{GLOBALS, Globals, Mark};
use swc_ecma_ast::*;
use swc_ecma_transforms_base::resolver;
use swc_ecma_visit::{Visit, VisitMut, VisitMutWith, VisitWith};

const FORM: &str = "_netba/components/form.js";
const SELECT: &str = "_netba/components/select.js";
const CHOICES: &str = "_netba/advanced/choices.js";
const TABLE: &str = "_netba/components/table.js";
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

fn resolved(tree: &Module) -> Module {
    let mut tree = tree.clone();
    tree.visit_mut_with(&mut resolver(Mark::new(), Mark::new(), false));
    tree
}

// Count only direct statement calls or immutable handles used through
// known methods. Export lists, destructuring, optional and computed calls
// all have unaccounted references and therefore keep the generic version.
#[derive(Default)]
struct Uses {
    reads: HashMap<Id, usize>,
    methods: HashMap<Id, usize>,
}
impl Visit for Uses {
    fn visit_ident(&mut self, id: &Ident) {
        *self.reads.entry(id.to_id()).or_default() += 1;
    }
    fn visit_call_expr(&mut self, call: &CallExpr) {
        if let Callee::Expr(callee) = &call.callee
            && let Some((
                Expr::Ident(obj),
                "open" | "close" | "getValue" | "getValues" | "getState" | "refresh" | "destroy"
                | "isDirty" | "reset",
            )) = member(callee)
        {
            *self.methods.entry(obj.to_id()).or_default() += 1;
        }
        call.visit_children_with(self);
    }
}

#[derive(Default)]
struct Usage {
    keys: HashSet<String>,
    count: usize,
    paginated: bool,
}
impl Usage {
    fn record(&mut self, options: Option<&Expr>, page: bool) -> Option<()> {
        self.count += 1;
        let Some(options) = options else {
            self.paginated = true;
            return Some(());
        };
        let Expr::Object(o) = options.unwrap_parens() else {
            return None;
        };
        let mut off = false;
        for p in &o.props {
            let PropOrSpread::Prop(p) = p else {
                return None;
            };
            match &**p {
                Prop::KeyValue(k) => {
                    let name = key(&k.key)?;
                    if matches!(name, "__proto__" | "fields") {
                        return None;
                    }
                    if page && name == "form" {
                        self.record(Some(&k.value), false)?;
                    }
                    if name == "pagination" {
                        off = matches!(&*k.value,Expr::Lit(Lit::Bool(b)) if !b.value);
                    }
                    self.keys.insert(name.to_owned());
                }
                Prop::Method(m) if key(&m.key) == Some("onSubmit") => (),
                _ => return None,
            }
        }
        self.paginated |= !off;
        Some(())
    }

    fn scan(&mut self, tree: &Module, id: Id, page: bool) -> Option<()> {
        let mut uses = Uses::default();
        tree.visit_with(&mut uses);
        let mut calls = 0;
        for item in &tree.body {
            let (expr, handle) = match item {
                ModuleItem::Stmt(Stmt::Expr(e)) => (&*e.expr, None),
                ModuleItem::Stmt(Stmt::Decl(Decl::Var(v)))
                    if v.kind == VarDeclKind::Const && v.decls.len() == 1 =>
                {
                    let var = &v.decls[0];
                    let (Pat::Ident(i), Some(init)) = (&var.name, &var.init) else {
                        continue;
                    };
                    (&**init, Some(i.to_id()))
                }
                _ => continue,
            };
            let Expr::Call(c) = expr.unwrap_parens() else {
                continue;
            };
            if !matches!(&c.callee,Callee::Expr(e) if e.as_ident().is_some_and(|i|i.to_id()==id)) {
                continue;
            }
            if !matches!(c.args.len(), 1 | 2) || c.args.iter().any(|a| a.spread.is_some()) {
                return None;
            }
            if !page && c.args.get(1).is_some_and(|arg| !super::plain(&arg.expr)) {
                return None;
            }
            if let Some(handle) = handle
                && uses.reads[&handle] != 1 + uses.methods.get(&handle).copied().unwrap_or(0)
            {
                return None;
            }
            self.record(c.args.get(1).map(|a| &*a.expr), page)?;
            calls += 1;
        }
        (uses.reads.get(&id) == Some(&(calls + 1))).then_some(())
    }
}

// Resolve the setup function through the imported factory, not its local
// spelling. Select forwards to a reviewed, private exported implementation.
fn config(tree: &Module, choices: bool) -> Option<Id> {
    let setup = if choices {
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
            })) if choices && f.ident.sym == "choices" => f,
            ModuleItem::Stmt(Stmt::Decl(Decl::Fn(f))) if Some(f.ident.to_id()) == setup => f,
            _ => return None,
        };
        Some(f.function.params.get(1)?.pat.as_ident()?.to_id())
    })
}

struct Options<'a> {
    config: Id,
    absent: &'a [&'a str],
    usage: &'a Usage,
    pager: bool,
    changed: bool,
    local_select: bool,
}
impl VisitMut for Options<'_> {
    fn visit_mut_return_stmt(&mut self, stmt: &mut ReturnStmt) {
        if self.local_select && let Some(Expr::Object(o))=stmt.arg.as_deref_mut()
            && o.props.iter().any(|p|matches!(p,PropOrSpread::Prop(p) if matches!(&**p,Prop::Method(m) if key(&m.key)==Some("destroy"))))
        {
            o.props.retain(|p|!matches!(p,PropOrSpread::Prop(p) if matches!(&**p,Prop::Method(m) if key(&m.key)==Some("update"))));
        }
        stmt.visit_mut_children_with(self);
    }
    fn visit_mut_expr(&mut self, e: &mut Expr) {
        if let Some((Expr::Ident(id), name)) = member(e)
            && id.to_id() == self.config
        {
            if self.pager && name == "pagination" {
                *e = false.into();
                self.changed = true;
                return;
            }
            if self.absent.contains(&name) && !self.usage.keys.contains(name) {
                *e = *Expr::undefined(swc_common::DUMMY_SP);
                self.changed = true;
                return;
            }
        }
        e.visit_mut_children_with(self);
    }
}

fn rewrite(files: &mut Files, path: &str, pass: impl FnOnce(&mut Module) -> bool) -> bool {
    let file = files.get_mut(path).unwrap();
    let mut tree = resolved(&file.module.as_ref().unwrap().tree);
    if !pass(&mut tree) {
        return false;
    }
    tree.visit_mut_with(&mut ClearMarks);
    file.module = Some(Rc::new(Script {
        tree,
        lazy: vec![],
        preserve: false,
    }));
    true
}

pub(in crate::project) fn specialize(files: &mut Files, entries: &[String]) {
    if ![forms::PAGE, FORM, TABLE, SELECT]
        .iter()
        .any(|k| files.contains_key(*k))
    {
        return;
    }
    GLOBALS.set(&Globals::new(), || {
        analyze(files, entries);
    });
}

fn analyze(files: &mut Files, entries: &[String]) -> Option<()> {
    let mut uses = HashMap::<String, Usage>::new();
    let mut blocked: HashSet<_> = entries.iter().cloned().collect();
    for (path, file) in files.iter() {
        let script = file.module.as_ref()?;
        if script.preserve || !script.lazy.is_empty() {
            return None;
        }
        if let Some(hash) = &file.ui_input {
            if !INPUTS.contains(&(path, hash)) {
                return None;
            }
        } else if path.starts_with("_netba/") && !file.owner.starts_with("init:") {
            return None;
        }
        let mut tree = None;
        for (index, item) in script.tree.body.iter().enumerate() {
            let ModuleItem::ModuleDecl(decl) = item else {
                continue;
            };
            let Some(s) = chunks::source(decl) else {
                continue;
            };
            let raw = s.value.as_str()?;
            if !raw.contains("_netba")
                && file.ui_input.is_none()
                && !path.starts_with("_netba/")
                && !raw.contains('%')
            {
                continue;
            }
            let target = paths::dependency(path, raw, &crate::html::Location::project()).ok()?;
            let expected = match target.as_str() {
                forms::DATA if path == forms::PAGE => continue,
                forms::RENDER if path == forms::DATA => continue,
                PAGER if path == TABLE => continue,
                CHOICES if path == SELECT => continue,
                FORM if path == forms::PAGE || path == forms::DATA => continue,
                forms::DATA | forms::RENDER | PAGER | CHOICES => {
                    blocked.insert(target);
                    continue;
                }
                SELECT => "createSelect",
                TABLE => "createTable",
                FORM => "createForm",
                forms::PAGE => "createFormPage",
                _ => continue,
            };
            let mut closed = || -> Option<()> {
                if file.ui_input.is_some() {
                    return None;
                }
                let ModuleDecl::Import(i) = decl else {
                    return None;
                };
                let [ImportSpecifier::Named(n)] = &i.specifiers[..] else {
                    return None;
                };
                if symbol(n) != Some(expected) {
                    return None;
                }
                if target == forms::PAGE {
                    Setup::analyze(path, files, &script.tree, &mut Classes::new())?;
                }
                let resolved = tree.get_or_insert_with(|| resolved(&script.tree));
                let ModuleItem::ModuleDecl(ModuleDecl::Import(binding)) = &resolved.body[index]
                else {
                    return None;
                };
                let id = binding.specifiers.first()?.local().to_id();
                uses.entry(target.clone())
                    .or_default()
                    .scan(resolved, id, target == forms::PAGE)
            };
            if closed().is_none() {
                blocked.insert(target);
            }
        }
    }
    let private = |name: &str| !blocked.contains(name);
    if [forms::PAGE, forms::DATA, forms::RENDER]
        .iter()
        .all(|s| private(s) && files.contains_key(*s))
        && uses.get(forms::PAGE).is_some_and(|u| u.count > 0)
        && rewrite(files, forms::PAGE, forms::native)
    {
        files.shift_remove(forms::DATA);
        files.shift_remove(forms::RENDER);
        let page = uses.remove(forms::PAGE)?;
        let form = uses.entry(FORM.into()).or_default();
        form.keys.extend(page.keys);
        form.count += page.count;
    }
    for (target, path, absent) in [
        (SELECT, CHOICES, &["dataSource", "resolveValues"][..]),
        (TABLE, TABLE, &["actions", "initialQuery", "selection"]),
        (FORM, FORM, &["conditions"]),
    ] {
        let Some(usage) = uses.get(target) else {
            continue;
        };
        if usage.count == 0
            || !private(target)
            || !private(path)
            || !files.contains_key(path)
            || (target == FORM
                && (files.contains_key(forms::DATA)
                    || files.contains_key(forms::PAGE)
                        && (uses.contains_key(forms::PAGE) || !private(forms::PAGE))))
        {
            continue;
        }
        let pager =
            target == TABLE && !usage.paginated && private(PAGER) && files.contains_key(PAGER);
        if rewrite(files, path, |tree| {
            let Some(config) = config(tree, target == SELECT) else {
                return false;
            };
            let mut options = Options {
                config,
                absent,
                usage,
                pager,
                changed: false,
                local_select: target == SELECT,
            };
            tree.visit_mut_with(&mut options);
            if pager {
                tree.body.retain(|item|!matches!(item,ModuleItem::ModuleDecl(ModuleDecl::Import(i)) if i.src.value=="./pagination.js"));
            }
            options.changed
        }) && pager
        {
            files.shift_remove(PAGER);
        }
    }
    Some(())
}
