//! Class sets for native controller pages. Require the entire graph to consist
//! of reviewed UI code, compiler bindings and simple, inspectable setup code.
//! Any unknown operation keeps the normal dynamic sheet for the whole site.
use super::{File, Files, Graph, constants, paths, transform};
use std::{
    collections::{BTreeSet, HashMap, HashSet},
    rc::Rc,
};
use swc_ecma_ast::*;
use swc_ecma_visit::{Visit, VisitWith};

const INPUTS: &[(&str, &str)] = include!(concat!(env!("OUT_DIR"), "/controllers.rs"));
type Classes = BTreeSet<String>;

#[derive(Clone)]
pub(super) struct Sheet {
    input: String,
    scripts: Classes,
    classes: Classes,
    file: File,
    union: Option<(Classes, File)>,
}

pub(super) fn extract(full: &File, old: &Graph, next: &mut Graph, retain: bool) -> Option<File> {
    let scripts = match (&old.bundle, &next.bundle, &old.controller_sheet) {
        (Some(before), Some(now), Some(cached))
            if full.owner == "css:*" && Rc::ptr_eq(before, now) && old.ui == next.ui =>
        {
            if cached.input == full.hash
                && old.pages.len() == next.pages.len()
                && next.pages.iter().all(|(entry, page)| {
                    old.pages.get(entry).is_some_and(|before| {
                        Rc::ptr_eq(before, page)
                            || before.controller_classes == page.controller_classes
                                && before.classes.is_some() == page.classes.is_some()
                    })
                })
            {
                next.controller_sheet = Some(cached.clone());
                return Some(cached.file.clone());
            }
            Some(cached.scripts.clone())
        }
        _ if full.owner == "css:*" && next.bundle.is_some() => inventory(next),
        _ => None,
    };
    // Class discovery consumes the last script trees. Avoid overlapping
    // those allocations with the full SWC stylesheet and encoder workspace.
    if !retain {
        for page in next.pages.values_mut().filter_map(Rc::get_mut) {
            page.assets.files.clear();
        }
    }
    let scripts = scripts?;
    let mut classes = scripts.clone();
    // Do not invalidate the interactive asset on a static-only edit.
    for page in next.pages.values().filter(|p| p.classes.is_none()) {
        let names = page.controller_classes.as_ref()?;
        classes.extend(names.iter().map(|name| name.to_ascii_lowercase()));
    }
    let file = if let Some(cached) = &old.controller_sheet
        && cached.input == full.hash
        && cached.classes == classes
    {
        cached.file.clone()
    } else {
        let bytes = transform::controller_css(&classes, &full.data)?;
        File::new("css:controllers".into(), bytes)
    };
    next.controller_sheet = Some(Rc::new(Sheet {
        input: full.hash.clone(),
        scripts,
        classes,
        file: file.clone(),
        union: None,
    }));
    Some(file)
}

// Only a close decision needs a second candidate. A static-only edit
// can change the union without invalidating the controller candidate.
pub(super) fn union(full: &File, extra: &Classes, old: &Graph, next: &mut Graph) -> Option<File> {
    let sheet = next.controller_sheet.as_mut()?;
    if extra.is_subset(&sheet.classes) {
        return Some(sheet.file.clone());
    }
    let classes = sheet.classes.union(extra).cloned().collect();
    let file = if let Some((_, file)) = old
        .controller_sheet
        .as_ref()
        .filter(|cached| cached.input == full.hash)
        .and_then(|cached| cached.union.as_ref())
        .filter(|(names, _)| *names == classes)
    {
        file.clone()
    } else {
        File::new(
            "css:controllers".into(),
            transform::controller_css(&classes, &full.data)?,
        )
    };
    if sheet
        .union
        .as_ref()
        .is_none_or(|(names, _)| *names != classes)
    {
        Rc::make_mut(sheet).union = Some((classes, file.clone()));
    }
    Some(file)
}

fn inventory(graph: &Graph) -> Option<Classes> {
    let mut classes = Classes::new();
    let mut visited = HashSet::new();
    let mut ui = false;
    for page in graph.pages.values() {
        for (path, file) in &page.assets.files {
            let Some(script) = &file.module else { continue };
            if !visited.insert(path) || file.owner.starts_with("init:") {
                continue;
            }
            if let Some(hash) = &file.ui_input {
                if !INPUTS.contains(&(path, hash)) {
                    return None;
                }
                ui = true;
                script.tree.visit_with(&mut Literals(&mut classes));
            } else if Setup::analyze(path, &page.assets.files, &script.tree, &mut classes).is_none()
            {
                return None;
            }
        }
    }
    (ui || !classes.is_empty()).then_some(classes)
}

// Reviewed UI sources use literal class lists, with three constructed families.
// Capture literals in callbacks too, regardless of current DOM or input data.
struct Literals<'a>(&'a mut Classes);
impl Visit for Literals<'_> {
    fn visit_str(&mut self, value: &Str) {
        for name in value
            .value
            .as_str()
            .unwrap_or_default()
            .split_ascii_whitespace()
        {
            match name {
                "nb-button-" => {
                    for suffix in [
                        "primary",
                        "secondary",
                        "ghost",
                        "outline",
                        "danger",
                        "block",
                        "icon",
                        "sm",
                        "lg",
                    ] {
                        self.0.insert(format!("nb-button-{suffix}"));
                    }
                }
                "nb-badge-" => {
                    for suffix in ["success", "warning", "danger", "info", "primary"] {
                        self.0.insert(format!("nb-badge-{suffix}"));
                    }
                }
                "nb-" => self.0.extend(["nb-checkbox".into(), "nb-radio".into()]),
                _ if name.starts_with("nb-") => {
                    self.0.insert(name.to_ascii_lowercase());
                }
                _ => {}
            }
        }
    }
}

// Positive grammar for native setup modules. Local modules may export data,
// never executable bindings. Reject indirect calls, dynamic imports, computed
// properties, HTML insertion and unbounded class construction.
mod classes;
pub(super) mod features;
mod forms;
mod usage;

struct Setup<'a> {
    classes: &'a mut Classes,
    controllers: HashSet<String>,
    known: HashMap<Id, Lit>,
    bindings: HashSet<String>,
    anchors: HashSet<String>,
    elements: HashSet<String>,
    strings: HashMap<String, Vec<String>>,
    data: HashSet<String>,
}

fn member(expr: &Expr) -> Option<(&Expr, &str)> {
    let Expr::Member(m) = expr else { return None };
    Some((&m.obj, m.prop.as_ident()?.sym.as_ref()))
}

fn key(name: &PropName) -> Option<&str> {
    match name {
        PropName::Ident(i) => Some(&i.sym),
        PropName::Str(s) => s.value.as_str(),
        _ => None,
    }
}

fn plain(expr: &Expr) -> bool {
    match expr {
        Expr::Lit(_) => true,
        Expr::Array(a) => a
            .elems
            .iter()
            .flatten()
            .all(|v| v.spread.is_none() && plain(&v.expr)),
        Expr::Object(o) => o.props.iter().all(|p| {
            matches!(p, PropOrSpread::Prop(p)
            if matches!(&**p, Prop::KeyValue(k) if safe_key(&k.key) && plain(&k.value)))
        }),
        _ => false,
    }
}

// Table action variants can be supplied by application code and are
// concatenated into class lists. Leave those pages on the full stylesheet.
fn safe_key(name: &PropName) -> bool {
    key(name).is_some_and(|s| !matches!(s, "__proto__" | "actions" | "variant"))
}

fn relative(expr: &Expr) -> bool {
    match expr {
        Expr::Lit(Lit::Str(s)) => s.value.as_str().is_some_and(|s| {
            s.starts_with(['/', '#', '?'])
                || s.split_once(['/', '#', '?'])
                    .is_some_and(|(part, _)| !part.contains(':') && !part.trim().is_empty())
        }),
        Expr::Bin(b) if b.op == BinaryOp::Add => relative(&b.left),
        _ => false,
    }
}

fn ident(expr: &Expr, name: &str) -> bool {
    expr.as_ident().is_some_and(|i| i.sym == name)
}

impl<'a> Setup<'a> {
    fn analyze(
        path: &str,
        files: &Files,
        module: &Module,
        classes: &'a mut Classes,
    ) -> Option<Self> {
        let mut setup = Self {
            classes,
            controllers: HashSet::new(),
            known: HashMap::new(),
            bindings: HashSet::new(),
            anchors: HashSet::new(),
            elements: HashSet::new(),
            strings: HashMap::new(),
            data: HashSet::new(),
        };
        module
            .body
            .iter()
            .all(|item| match item {
                ModuleItem::ModuleDecl(ModuleDecl::Import(import)) => {
                    let Some(raw) = import.src.value.as_str().filter(|s| s.starts_with('.')) else {
                        return false;
                    };
                    let Ok(target) =
                        paths::dependency(path, raw, &crate::html::Location::project())
                    else {
                        return false;
                    };
                    let Some(dep) = files.get(&target) else {
                        return false;
                    };
                    let ui = dep.ui_input.is_some();
                    if ui && !target.starts_with("_netba/components/") {
                        return false;
                    }
                    let constants = (!ui)
                        .then(|| {
                            dep.module
                                .as_ref()
                                .map(|script| constants::exports(&script.tree))
                        })
                        .flatten();
                    import.specifiers.iter().all(|s| {
                        let ImportSpecifier::Named(n) = s else {
                            return false;
                        };
                        if ui {
                            !matches!(
                                n.local.sym.as_ref(),
                                "Number"
                                    | "document"
                                    | "location"
                                    | "JSON"
                                    | "URLSearchParams"
                                    | "sessionStorage"
                            ) && setup.controllers.insert(n.local.sym.to_string())
                        } else {
                            if let Some(values) = &constants
                                && let Some(name) = features::symbol(n)
                                && let Some(v) = values.get(&(name.into(), Default::default()))
                            {
                                setup.known.insert(n.local.to_id(), v.clone());
                                if let Lit::Str(s) = v {
                                    setup.strings.insert(
                                        n.local.sym.to_string(),
                                        vec![s.value.to_string_lossy().into_owned()],
                                    );
                                }
                            }
                            setup.data.insert(n.local.sym.to_string());
                            setup.bindings.insert(n.local.sym.to_string())
                        }
                    })
                }
                ModuleItem::ModuleDecl(ModuleDecl::ExportDecl(export)) => {
                    let Decl::Var(v) = &export.decl else {
                        return false;
                    };
                    v.decls.iter().all(|d| {
                        d.init.as_deref().is_some_and(|e| {
                            plain(e) || constants::value(e, &setup.known).is_some()
                        })
                    }) && setup.vars(v)
                }
                ModuleItem::Stmt(stmt) => setup.stmt(stmt),
                _ => false,
            })
            .then_some(setup)
    }

    fn vars(&mut self, v: &VarDecl) -> bool {
        v.kind == VarDeclKind::Const
            && v.decls.iter().all(|var| {
                let (Pat::Ident(name), Some(expr)) = (&var.name, &var.init) else {
                    return false;
                };
                if let Expr::Call(c) = &**expr
                    && let Callee::Expr(callee) = &c.callee
                    && let Some((obj, "createElement")) = member(callee)
                    && ident(obj, "document")
                    && let [arg] = &c.args[..]
                    && arg.spread.is_none()
                    && matches!(&*arg.expr, Expr::Lit(Lit::Str(s)) if s.value == "a")
                {
                    self.anchors.insert(name.sym.to_string());
                } else if !self.expr(expr) {
                    return false;
                }
                if let Some(value) = constants::value(expr, &self.known) {
                    self.known.insert(name.to_id(), value);
                }
                if self.element(expr) {
                    self.elements.insert(name.sym.to_string());
                } else if let Some(values) = classes::values(expr, &self.strings) {
                    self.strings.insert(name.sym.to_string(), values);
                }
                self.bindings.insert(name.sym.to_string())
            })
    }

    fn stmt(&mut self, stmt: &Stmt) -> bool {
        match stmt {
            Stmt::Decl(Decl::Var(v)) => self.vars(v),
            Stmt::Return(r) => r.arg.as_ref().is_none_or(|e| self.expr(e)),
            Stmt::If(i) => {
                if let Some(Lit::Bool(flag)) = constants::value(&i.test, &self.known) {
                    return if flag.value {
                        self.stmt(&i.cons)
                    } else {
                        i.alt.as_ref().is_none_or(|s| self.stmt(s))
                    };
                }
                self.expr(&i.test)
                    && self.stmt(&i.cons)
                    && i.alt.as_ref().is_none_or(|s| self.stmt(s))
            }
            Stmt::Expr(e) => match &*e.expr {
                Expr::Assign(a) if a.op == AssignOp::Assign => {
                    let AssignTarget::Simple(SimpleAssignTarget::Member(m)) = &a.left else {
                        return false;
                    };
                    if !self.expr(&m.obj) {
                        return false;
                    }
                    if let MemberProp::Computed(c) = &m.prop {
                        return matches!(&*c.expr, Expr::Lit(Lit::Num(_))) && self.expr(&a.right);
                    }
                    let Some(prop) = m.prop.as_ident() else {
                        return false;
                    };
                    if prop.sym == "textContent" {
                        return self.expr(&a.right);
                    }
                    if prop.sym == "className" {
                        return self.element(&m.obj) && self.tokens(&a.right);
                    }
                    if !m
                        .obj
                        .as_ident()
                        .is_some_and(|i| self.anchors.contains(i.sym.as_ref()))
                    {
                        return false;
                    }
                    prop.sym == "href" && relative(&a.right) && self.expr(&a.right)
                }
                expr => self.expr(expr),
            },
            _ => false,
        }
    }

    fn callback<'b>(
        &mut self,
        mut params: impl Iterator<Item = &'b Pat>,
        body: impl FnOnce(&mut Self) -> bool,
    ) -> bool {
        let outer = self.bindings.clone();
        let known = self.known.clone();
        let anchors = self.anchors.clone();
        let elements = self.elements.clone();
        let strings = self.strings.clone();
        let ok = params.all(|p| {
            let Pat::Ident(i) = p else { return false };
            !matches!(
                i.sym.as_ref(),
                "Number" | "document" | "sessionStorage" | "URLSearchParams" | "location" | "JSON"
            ) && !self.controllers.contains(i.sym.as_ref())
                && self.bindings.insert(i.sym.to_string())
        }) && body(self);
        self.bindings = outer;
        self.known = known;
        self.anchors = anchors;
        self.elements = elements;
        self.strings = strings;
        ok
    }

    fn expr(&mut self, e: &Expr) -> bool {
        match e {
            Expr::Lit(_) => true,
            Expr::Ident(i) => self.bindings.contains(i.sym.as_ref()) || i.sym == "location",
            Expr::Array(a) => a.elems.iter().flatten().all(|v| self.expr(&v.expr)),
            Expr::Object(o) => o.props.iter().all(|p| match p {
                PropOrSpread::Spread(s) => match &*s.expr {
                    Expr::Ident(i) => self.data.contains(i.sym.as_ref()),
                    Expr::Member(m) => matches!(&m.prop, MemberProp::Computed(_)) && self.read(m),
                    _ => false,
                },
                PropOrSpread::Prop(p) => match &**p {
                    Prop::Shorthand(i) => {
                        !matches!(i.sym.as_ref(), "actions" | "variant" | "__proto__")
                            && self.bindings.contains(i.sym.as_ref())
                    }
                    Prop::KeyValue(k) => {
                        if key(&k.key) == Some("data")
                            && let Expr::Call(c) = &*k.value
                            && let Callee::Expr(e) = &c.callee
                            && let Some((obj, "parse")) = member(e)
                            && ident(obj, "JSON")
                        {
                            return c.args.len() == 1
                                && c.args[0].spread.is_none()
                                && self.expr(&c.args[0].expr);
                        }
                        safe_key(&k.key) && self.expr(&k.value)
                    }
                    Prop::Method(m) if matches!(key(&m.key), Some("render" | "onSubmit")) => self
                        .callback(m.function.params.iter().map(|p| &p.pat), |this| {
                            m.function
                                .body
                                .as_ref()
                                .is_some_and(|b| b.stmts.iter().all(|s| this.stmt(s)))
                        }),
                    _ => false,
                },
            }),
            Expr::Arrow(a) => self.callback(
                a.params.iter(),
                |this| matches!(&*a.body, ArrowFunctionBody::Expr(e) if this.expr(e)),
            ),
            Expr::Paren(p) => self.expr(&p.expr),
            Expr::Unary(u) if u.op == UnaryOp::Bang => self.expr(&u.arg),
            Expr::Tpl(t) => t.exprs.iter().all(|e| self.expr(e)),
            Expr::Bin(b) => self.expr(&b.left) && self.expr(&b.right),
            Expr::Cond(c) => self.expr(&c.test) && self.expr(&c.cons) && self.expr(&c.alt),
            Expr::Member(m) => self.element(e) || self.read(m),
            Expr::OptChain(c) => matches!(&*c.base, OptChainBase::Member(m) if self.read(m)),
            Expr::New(n) => {
                ident(&n.callee, "URLSearchParams")
                    && n.args
                        .iter()
                        .flatten()
                        .all(|a| a.spread.is_none() && self.expr(&a.expr))
            }
            Expr::Call(call) => {
                let Callee::Expr(callee) = &call.callee else {
                    return false;
                };
                if let Some((obj, method)) = member(callee)
                    && let Some((target, "classList")) = member(obj)
                {
                    return self.element(target) && self.class_list(method, &call.args);
                }
                let known = match member(callee) {
                    Some((obj, "querySelector" | "querySelectorAll" | "getElementById")) => {
                        ident(obj, "document")
                    }
                    Some((obj, "createElement")) => ident(obj, "document") && self.element(e),
                    Some((obj, "setAttribute")) if self.element(obj) => {
                        return matches!(&call.args[..], [key, value] if key.spread.is_none() && value.spread.is_none()
                            && key.expr.as_lit().and_then(Lit::as_str).is_some_and(|s| s.value == "class")
                            && self.tokens(&value.expr));
                    }
                    Some((obj, "stringify")) => ident(obj, "JSON"),
                    Some((obj, "getItem" | "setItem")) => ident(obj, "sessionStorage"),
                    Some((obj, "find" | "reduce")) => {
                        call.args.first().is_some_and(|a| a.expr.is_arrow()) && self.expr(obj)
                    }
                    Some((
                        obj,
                        "get" | "slice" | "endsWith" | "getAttribute" | "split" | "pop"
                        | "setActive",
                    )) => self.expr(obj),
                    Some(_) => false,
                    None => {
                        ident(callee, "Number")
                            || (callee
                                .as_ident()
                                .is_some_and(|i| self.controllers.contains(i.sym.as_ref()))
                                && matches!(call.args.len(), 1 | 2)
                                && (matches!(&*call.args[0].expr, Expr::Lit(Lit::Str(_)))
                                    || self.element(&call.args[0].expr))
                                && call.args.get(1).is_none_or(|arg| match &*arg.expr {
                                    Expr::Object(_) => true,
                                    Expr::Ident(i) => self.data.contains(i.sym.as_ref()),
                                    _ => false,
                                }))
                    }
                };
                known
                    && call
                        .args
                        .iter()
                        .all(|a| a.spread.is_none() && self.expr(&a.expr))
            }
            _ => false,
        }
    }

    fn read(&mut self, m: &MemberExpr) -> bool {
        self.expr(&m.obj)
            && match &m.prop {
                MemberProp::Ident(i) => !matches!(
                    i.sym.as_ref(),
                    "classList"
                        | "className"
                        | "constructor"
                        | "prototype"
                        | "__proto__"
                        | "innerHTML"
                        | "outerHTML"
                        | "ownerDocument"
                        | "defaultView"
                        | "style"
                ),
                MemberProp::Computed(c) => matches!(&*c.expr, Expr::Lit(Lit::Num(_))),
                _ => false,
            }
    }
}
