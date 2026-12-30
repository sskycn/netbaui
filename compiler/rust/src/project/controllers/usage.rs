//! Prove that each factory reference is a call or a direct argument to an
//! imported function. Count every other reference as a potential escape.
use super::{
    Files,
    features::{LIST, TABLE, symbol},
    forms, key, member, plain,
};
use std::collections::{HashMap, HashSet};
use swc_common::Spanned;
use swc_ecma_ast::*;
use swc_ecma_visit::{Visit, VisitWith};

#[derive(Default)]
pub(super) struct Usage {
    pub keys: HashSet<String>,
    pub count: usize,
    pub paginated: bool,
    pub methods: HashSet<String>,
    pub page: bool,
    pub remote: Option<bool>,
    pub filters: bool,
    pub sorting: bool,
}

fn column_keys(value: &Expr) -> Option<HashSet<&str>> {
    let mut keys = HashSet::new();
    for element in &value.as_array()?.elems {
        let element = element.as_ref()?;
        if element.spread.is_some() {
            return None;
        }
        for p in &element.expr.as_object()?.props {
            let PropOrSpread::Prop(prop) = p else {
                return None;
            };
            let Prop::KeyValue(k) = &**prop else {
                return None;
            };
            let name = key(&k.key)?;
            if name == "__proto__" {
                return None;
            }
            keys.insert(name);
        }
    }
    Some(keys)
}

impl Usage {
    fn record(
        &mut self,
        options: Option<&Expr>,
        page: bool,
        spreads: &HashMap<Id, ObjectLit>,
    ) -> Option<()> {
        let mut keys = HashSet::new();
        let mut paginated = true;
        let mut collect = |o: &ObjectLit| -> Option<()> {
            for prop in &o.props {
                let PropOrSpread::Prop(prop) = prop else {
                    return None;
                };
                let (name, value) = match &**prop {
                    Prop::KeyValue(k) => (key(&k.key)?, Some(&*k.value)),
                    Prop::Shorthand(i) => (i.sym.as_ref(), None),
                    Prop::Method(m) => (key(&m.key)?, None),
                    _ => return None,
                };
                if matches!(name, "__proto__" | "fields") {
                    return None;
                }
                if page && name == "form" {
                    self.record(Some(value?), false, spreads)?;
                }
                if name == "columns" {
                    let keys = value.and_then(column_keys);
                    self.filters |= keys.as_ref().is_none_or(|keys| keys.contains("filter"));
                    self.sorting |= keys.as_ref().is_none_or(|keys| keys.contains("sortable"));
                }
                if name == "pagination" {
                    paginated = !matches!(value,Some(Expr::Lit(Lit::Bool(b))) if !b.value);
                }
                keys.insert(name.to_owned());
            }
            Some(())
        };
        if let Some(e) = options {
            let object = e.unwrap_parens().as_object()?;
            if object
                .props
                .iter()
                .any(|p| matches!(p, PropOrSpread::Spread(_)))
            {
                let mut expanded = ObjectLit::default();
                for p in &object.props {
                    match p {
                        PropOrSpread::Spread(s) => expanded.props.extend(
                            spreads
                                .get(&s.expr.as_ident()?.to_id())?
                                .props
                                .iter()
                                .cloned(),
                        ),
                        _ => expanded.props.push(p.clone()),
                    }
                }
                collect(&expanded)?;
            } else {
                collect(object)?
            }
        }
        let remote = keys.contains("dataSource");
        if self.count == 0 {
            self.remote = Some(remote)
        } else if self.remote != Some(remote) {
            self.remote = None
        }
        self.count += 1;
        self.keys.extend(keys);
        self.paginated |= paginated;
        self.page |= page;
        Some(())
    }
}

#[derive(Default)]
struct Uses {
    reads: HashMap<Id, usize>,
    safe: HashMap<Id, usize>,
    methods: HashMap<Id, HashSet<String>>,
    imports: HashMap<Id, (String, String)>,
    sites: Vec<(Id, Option<Id>, Vec<ExprOrSpread>)>,
    arguments: bool,
    local: HashSet<Id>,
    forwarded: HashMap<Id, Vec<(Id, usize)>>,
}

impl Uses {
    fn safe(&mut self, i: &Ident) {
        *self.safe.entry(i.to_id()).or_default() += 1;
    }
    fn test(&mut self, e: &Expr) {
        match e {
            Expr::Ident(i) => self.safe(i),
            Expr::Bin(b) if matches!(b.op, BinaryOp::LogicalAnd | BinaryOp::LogicalOr) => {
                self.test(&b.left);
                self.test(&b.right);
            }
            _ => (),
        }
    }
    fn site(&mut self, e: &Expr, handle: Option<&Ident>) {
        if let Expr::Call(c) = e.unwrap_parens()
            && let Callee::Expr(callee) = &c.callee
            && let Some(i) = callee.as_ident()
        {
            self.sites
                .push((i.to_id(), handle.map(Ident::to_id), c.args.clone()));
        }
    }
}

impl Visit for Uses {
    fn visit_ident(&mut self, i: &Ident) {
        self.arguments |= i.sym == "arguments";
        *self.reads.entry(i.to_id()).or_default() += 1;
    }
    fn visit_import_decl(&mut self, d: &ImportDecl) {
        for s in &d.specifiers {
            if let ImportSpecifier::Named(n) = s
                && let Some(name) = symbol(n)
            {
                self.imports.insert(
                    n.local.to_id(),
                    (d.src.value.to_string_lossy().into_owned(), name.into()),
                );
            }
        }
        d.visit_children_with(self);
    }
    fn visit_export_decl(&mut self, d: &ExportDecl) {
        d.visit_children_with(self);
        if let Decl::Var(v) = &d.decl {
            for var in &v.decls {
                if let Some(i) = var.name.as_ident() {
                    self.local.remove(&i.to_id());
                }
            }
        }
    }
    fn visit_var_declarator(&mut self, d: &VarDeclarator) {
        if let Some(i) = d.name.as_ident() {
            self.safe(i);
            self.local.insert(i.to_id());
            if let Some(init) = &d.init {
                self.site(init, Some(i));
            }
        }
        d.visit_children_with(self);
    }
    fn visit_expr_stmt(&mut self, s: &ExprStmt) {
        if let Expr::Assign(a) = s.expr.unwrap_parens()
            && a.op == AssignOp::Assign
            && let Some(i) = a.left.as_ident()
        {
            self.safe(i);
            self.site(&a.right, Some(i));
        } else {
            self.site(&s.expr, None)
        }
        s.visit_children_with(self);
    }
    fn visit_if_stmt(&mut self, s: &IfStmt) {
        self.test(&s.test);
        s.visit_children_with(self);
    }
    fn visit_unary_expr(&mut self, e: &UnaryExpr) {
        if e.op == UnaryOp::Bang
            && let Some(i) = e.arg.as_ident()
        {
            self.safe(i)
        }
        e.visit_children_with(self);
    }
    fn visit_call_expr(&mut self, c: &CallExpr) {
        if let Callee::Expr(e) = &c.callee {
            if let Some(i) = e.as_ident()
                && c.args.iter().all(|a| a.spread.is_none())
            {
                for (position, arg) in c.args.iter().enumerate() {
                    if let Some(a) = arg.expr.as_ident() {
                        self.forwarded
                            .entry(a.to_id())
                            .or_default()
                            .push((i.to_id(), position));
                    }
                }
            }
            let pair = match &**e {
                Expr::OptChain(chain) => match &*chain.base {
                    OptChainBase::Member(m) => m.prop.as_ident().map(|p| (&*m.obj, p.sym.as_ref())),
                    _ => None,
                },
                _ => member(e),
            };
            if let Some((Expr::Ident(i), name)) = pair
                && matches!(
                    name,
                    "open"
                        | "close"
                        | "getValue"
                        | "getValues"
                        | "getState"
                        | "refresh"
                        | "destroy"
                        | "isDirty"
                        | "reset"
                        | "setData"
                        | "setDataSource"
                        | "setPage"
                        | "setPageSize"
                        | "setSearch"
                        | "setFilter"
                        | "setSort"
                        | "clearSort"
                        | "clearFilters"
                        | "setValue"
                        | "validate"
                )
            {
                self.safe(i);
                self.methods
                    .entry(i.to_id())
                    .or_default()
                    .insert(name.to_owned());
            }
        }
        c.visit_children_with(self);
    }
    fn visit_opt_call(&mut self, c: &OptCall) {
        if let Expr::OptChain(chain) = &*c.callee
            && let OptChainBase::Member(m) = &*chain.base
            && m.prop.is_ident_with("destroy")
            && let Some(i) = m.obj.as_ident()
        {
            self.safe(i);
        }
        c.visit_children_with(self);
    }
}

pub(super) struct Consumer {
    uses: Uses,
    spreads: HashMap<Id, ObjectLit>,
}

impl Consumer {
    pub fn new(tree: &Module, files: &Files, edges: &indexmap::IndexMap<String, String>) -> Self {
        let mut uses = Uses::default();
        tree.visit_with(&mut uses);
        let mut spreads = HashMap::new();
        for (id, (raw, name)) in &uses.imports {
            let Some(path) = edges.get(raw) else { continue };
            let Some(file) = files.get(path).filter(|f| f.owner.ends_with(":options")) else {
                continue;
            };
            if uses.imports.values().filter(|(s, _)| s == raw).count() != 1
                || files
                    .values()
                    .filter_map(|f| f.module.as_ref())
                    .flat_map(|m| m.edges.values())
                    .filter(|n| *n == path)
                    .count()
                    != 1
            {
                continue;
            }
            // Accept object spreads and copies of the generated columns.
            // A shallow copy still shares column objects, so keep both
            // column features when a consumer can modify the copy.
            let mut reads = OptionReads(id, 1);
            tree.visit_with(&mut reads);
            let args = uses
                .sites
                .iter()
                .filter(|(_, _, args)| {
                    args.get(1)
                        .is_some_and(|a| a.expr.as_ident().is_some_and(|i| i.to_id() == *id))
                })
                .count();
            if uses.reads[id] != reads.1 && !(uses.reads[id] == 2 && args == 1) {
                continue;
            }
            for item in &file.module.as_ref().unwrap().tree.body {
                if let ModuleItem::ModuleDecl(ModuleDecl::ExportDecl(d)) = item
                    && let Decl::Var(v) = &d.decl
                    && let [var] = &v.decls[..]
                    && var.name.as_ident().is_some_and(|i| i.sym == *name)
                    && let Some(Expr::Object(o)) = var.init.as_deref()
                {
                    let mut generated = o.clone();
                    if reads.1 > 2 {
                        for p in &mut generated.props {
                            if let PropOrSpread::Prop(p) = p
                                && let Prop::KeyValue(k) = &mut **p
                                && key(&k.key) == Some("columns")
                            {
                                // Unknown shape for analysis only. The emitted
                                // options module is never modified.
                                k.value = Expr::undefined(k.value.span());
                            }
                        }
                    }
                    spreads.insert(id.clone(), generated);
                }
            }
        }
        Self { uses, spreads }
    }

    pub fn scan(
        &self,
        usage: &mut Usage,
        id: &Id,
        target: &str,
        forward: bool,
    ) -> Option<Vec<(String, String, usize)>> {
        let table = matches!(target, TABLE | LIST);
        let page = matches!(target, forms::PAGE | LIST);
        let mut count = 1; // import specifier or function parameter
        for (callee, handle, args) in &self.uses.sites {
            if callee != id {
                continue;
            }
            if !matches!(args.len(), 1 | 2) || args.iter().any(|a| a.spread.is_some()) {
                return None;
            }
            if let Some(handle) = handle {
                if !self.uses.local.contains(handle)
                    || self.uses.reads.get(handle) != self.uses.safe.get(handle)
                {
                    return None;
                }
                if let Some(names) = self.uses.methods.get(handle) {
                    usage.methods.extend(names.iter().cloned())
                }
            }
            let options = args.get(1).map(|a| &*a.expr);
            if !page && let Some(i) = options.and_then(Expr::as_ident) {
                let o = self.spreads.get(&i.to_id())?;
                usage.record(Some(&Expr::Object(o.clone())), page, &self.spreads)?;
            } else if page && table {
                // The list wrapper calls getState even if the entry never
                // reads the nested Table handle directly.
                usage.methods.insert("getState".into());
                let opts = options?.as_object()?;
                let mut found = false;
                for p in &opts.props {
                    let PropOrSpread::Prop(p) = p else {
                        return None;
                    };
                    let Prop::KeyValue(k) = &**p else { return None };
                    match key(&k.key)? {
                        "table" => {
                            usage.record(Some(&k.value), false, &self.spreads)?;
                            found = true
                        }
                        "__proto__" => return None,
                        _ => (),
                    }
                }
                if !found {
                    return None;
                }
            } else {
                if !table && !page && options.is_some_and(|e| !plain(e)) {
                    return None;
                }
                usage.record(options, page, &self.spreads)?;
            }
            count += 1;
        }
        let mut calls = vec![];
        if let Some(v) = self.uses.forwarded.get(id) {
            if !forward || !table {
                return None;
            }
            for (callee, position) in v {
                let (path, name) = self.uses.imports.get(callee)?;
                calls.push((path.clone(), name.clone(), *position));
                count += 1;
            }
        }
        if (!forward && self.uses.arguments) || self.uses.reads.get(id) != Some(&count) {
            return None;
        }
        Some(calls)
    }
}

struct OptionReads<'a>(&'a Id, usize);
impl Visit for OptionReads<'_> {
    fn visit_spread_element(&mut self, e: &SpreadElement) {
        if e.expr.as_ident().is_some_and(|i| i.to_id() == *self.0) {
            self.1 += 1
        }
        e.visit_children_with(self);
    }
    fn visit_call_expr(&mut self, c: &CallExpr) {
        if let Callee::Expr(e) = &c.callee
            && let Some((columns, "slice")) = member(e)
            && let Some((Expr::Ident(i), "columns")) = member(columns)
            && i.to_id() == *self.0
        {
            self.1 += 1;
        }
        c.visit_children_with(self);
    }
    fn visit_assign_target(&mut self, _: &AssignTarget) {}
    fn visit_update_expr(&mut self, _: &UpdateExpr) {}
    fn visit_for_head(&mut self, _: &ForHead) {}
    fn visit_unary_expr(&mut self, _: &UnaryExpr) {}
}
