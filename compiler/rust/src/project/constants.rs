//! A small primitive domain shared by the linker and class discovery.
//! No calls, implicit coercions, prototype reads or mutable bindings.
use std::collections::{HashMap, HashSet};
use swc_ecma_ast::*;
use swc_ecma_visit::{Visit, VisitMut, VisitMutWith, VisitWith};

const LIMIT: usize = 128;

pub(super) fn value(expr: &Expr, known: &HashMap<Id, Lit>) -> Option<Lit> {
    let number = |n: f64| {
        (n.is_finite() && n.abs() <= 9_007_199_254_740_991. && !(n == 0. && n.is_sign_negative()))
            .then(|| Lit::Num(n.into()))
    };
    let eval = |expr: &Expr| value(expr, known);
    let text = |expr: &Expr| match eval(expr)? {
        Lit::Str(s) => Some(s.value.as_str()?.to_owned()),
        _ => None,
    };
    let flag = |expr: &Expr| eval(expr)?.as_bool().map(|b| b.value);
    let string = |s: String| (s.len() <= LIMIT).then(|| Lit::Str(s.into()));
    match expr.unwrap_parens() {
        Expr::Ident(i) => known.get(&i.to_id()).cloned(),
        Expr::Lit(Lit::Num(n)) => number(n.value),
        Expr::Unary(u) if u.op == UnaryOp::Minus => number(-eval(&u.arg)?.as_num()?.value),
        Expr::Lit(v @ Lit::Bool(_)) => Some(v.clone()),
        Expr::Lit(v @ Lit::Str(s)) if s.value.as_str()?.len() <= LIMIT => Some(v.clone()),
        Expr::Unary(u) if u.op == UnaryOp::Bang => Some(Lit::Bool((!flag(&u.arg)?).into())),
        Expr::Cond(c) => eval(if flag(&c.test)? { &c.cons } else { &c.alt }),
        Expr::Bin(b) => match b.op {
            BinaryOp::LogicalAnd | BinaryOp::LogicalOr => {
                let left = flag(&b.left)?;
                if left == (b.op == BinaryOp::LogicalOr) {
                    Some(Lit::Bool(left.into()))
                } else {
                    eval(&b.right)
                }
            }
            BinaryOp::Add
            | BinaryOp::Sub
            | BinaryOp::Mul
            | BinaryOp::Div
            | BinaryOp::Mod
            | BinaryOp::Lt
            | BinaryOp::LtEq
            | BinaryOp::Gt
            | BinaryOp::GtEq => {
                let (left, right) = (eval(&b.left)?, eval(&b.right)?);
                if b.op == BinaryOp::Add
                    && let (Lit::Str(a), Lit::Str(b)) = (&left, &right)
                {
                    return string(a.value.as_str()?.to_owned() + b.value.as_str()?);
                }
                let (x, y) = (left.as_num()?.value, right.as_num()?.value);
                match b.op {
                    BinaryOp::Add => number(x + y),
                    BinaryOp::Sub => number(x - y),
                    BinaryOp::Mul => number(x * y),
                    BinaryOp::Div => number(x / y),
                    BinaryOp::Mod => number(x % y),
                    BinaryOp::Lt => Some(Lit::Bool((x < y).into())),
                    BinaryOp::LtEq => Some(Lit::Bool((x <= y).into())),
                    BinaryOp::Gt => Some(Lit::Bool((x > y).into())),
                    _ => Some(Lit::Bool((x >= y).into())),
                }
            }
            BinaryOp::EqEqEq | BinaryOp::NotEqEq => {
                let equal = match (eval(&b.left)?, eval(&b.right)?) {
                    (Lit::Str(a), Lit::Str(b)) => a.value == b.value,
                    (Lit::Bool(a), Lit::Bool(b)) => a.value == b.value,
                    (Lit::Num(a), Lit::Num(b)) => a.value == b.value,
                    _ => return None,
                };
                Some(Lit::Bool((equal == (b.op == BinaryOp::EqEqEq)).into()))
            }
            _ => None,
        },
        Expr::Tpl(t) => {
            let mut s = String::new();
            for (i, q) in t.quasis.iter().enumerate() {
                s.push_str(q.cooked.as_ref()?.as_str()?);
                if let Some(hole) = t.exprs.get(i) {
                    s.push_str(&text(hole)?);
                }
                if s.len() > LIMIT {
                    return None;
                }
            }
            string(s)
        }
        _ => None,
    }
}

// Publish direct immutable exports only. Initializers may use earlier
// constants. Keep the import edge so other top-level effects still run.
pub(super) fn exports(tree: &Module) -> HashMap<Id, Lit> {
    let mut values = HashMap::new();
    for item in &tree.body {
        let ModuleItem::ModuleDecl(ModuleDecl::ExportDecl(ExportDecl {
            decl: Decl::Var(v), ..
        })) = item
        else {
            continue;
        };
        if v.kind != VarDeclKind::Const {
            continue;
        }
        for d in &v.decls {
            if let Pat::Ident(name) = &d.name
                && let Some(expr) = &d.init
                && let Some(result) = value(expr, &values)
            {
                values.insert(name.to_id(), result);
            }
        }
    }
    values
}

type Fields = HashMap<String, Lit>;

fn key(prop: &PropName) -> Option<&str> {
    match prop {
        PropName::Ident(i) => Some(&i.sym),
        PropName::Str(s) => s.value.as_str(),
        _ => None,
    }
}
fn field(m: &MemberExpr) -> Option<(Id, String)> {
    let name = match &m.prop {
        MemberProp::Ident(i) => i.sym.to_string(),
        MemberProp::Computed(c) => match &*c.expr {
            Expr::Lit(Lit::Str(s)) => s.value.as_str()?.to_owned(),
            Expr::Lit(Lit::Num(n))
                if n.value.fract() == 0. && (0.0..=LIMIT as f64).contains(&n.value) =>
            {
                n.value.to_string()
            }
            _ => return None,
        },
        _ => return None,
    };
    Some((m.obj.as_ident()?.to_id(), name))
}

fn pattern(p: &ObjectPat) -> Option<Vec<(String, Id)>> {
    p.props
        .iter()
        .map(|p| match p {
            ObjectPatProp::KeyValue(k) => {
                Some((key(&k.key)?.to_owned(), k.value.as_ident()?.to_id()))
            }
            ObjectPatProp::Assign(a) if a.value.is_none() => {
                Some((a.key.sym.to_string(), a.key.to_id()))
            }
            _ => None,
        })
        .collect()
}

// An object is usable only if *all* references are static reads of its
// primitive own properties. A write, unknown key, method, alias, publication
// or other escape anywhere in the linked graph invalidates just that object.
#[derive(Default)]
pub(super) struct Facts {
    pub scalar: HashMap<Id, Lit>,
    pub objects: HashMap<Id, Fields>,
    pub replacements: usize,
    escaped: HashSet<Id>,
    reads: HashMap<Id, HashSet<String>>,
    writes: bool,
}
impl Visit for Facts {
    fn visit_ident(&mut self, i: &Ident) {
        self.escaped.insert(i.to_id());
    }
    fn visit_member_expr(&mut self, m: &MemberExpr) {
        if !self.writes
            && let Some((id, key)) = field(m)
        {
            self.reads.entry(id).or_default().insert(key);
        } else {
            m.visit_children_with(self)
        }
    }
    fn visit_var_declarator(&mut self, d: &VarDeclarator) {
        if let Pat::Object(p) = &d.name
            && let Some(keys) = pattern(p)
            && let Some(i) = d.init.as_deref().and_then(Expr::as_ident)
        {
            self.reads
                .entry(i.to_id())
                .or_default()
                .extend(keys.into_iter().map(|(k, _)| k));
            return;
        }
        if !d.name.is_ident() {
            d.name.visit_with(self)
        }
        d.init.visit_with(self);
    }
    fn visit_assign_target(&mut self, a: &AssignTarget) {
        let prev = std::mem::replace(&mut self.writes, true);
        a.visit_children_with(self);
        self.writes = prev;
    }
    fn visit_for_head(&mut self, h: &ForHead) {
        let prev = std::mem::replace(&mut self.writes, true);
        h.visit_children_with(self);
        self.writes = prev;
    }
    fn visit_update_expr(&mut self, e: &UpdateExpr) {
        let prev = std::mem::replace(&mut self.writes, true);
        e.visit_children_with(self);
        self.writes = prev;
    }
    fn visit_unary_expr(&mut self, e: &UnaryExpr) {
        let prev = self.writes;
        self.writes |= e.op == UnaryOp::Delete;
        e.visit_children_with(self);
        self.writes = prev;
    }
}

impl Facts {
    pub fn expose(&mut self, id: &Id) {
        self.escaped.insert(id.clone());
    }
    fn aggregate(&self, e: &Expr) -> Option<Fields> {
        let mut fields = HashMap::new();
        match e.unwrap_parens() {
            Expr::Object(o) if o.props.len() <= LIMIT => {
                for p in &o.props {
                    let PropOrSpread::Prop(p) = p else {
                        return None;
                    };
                    let Prop::KeyValue(k) = &**p else { return None };
                    let name = key(&k.key)?;
                    if name == "__proto__" {
                        return None;
                    }
                    fields.insert(name.into(), value(&k.value, &self.scalar)?);
                }
            }
            Expr::Array(a) if a.elems.len() <= LIMIT => {
                for (i, e) in a.elems.iter().enumerate() {
                    let e = e.as_ref()?;
                    if e.spread.is_some() {
                        return None;
                    }
                    fields.insert(i.to_string(), value(&e.expr, &self.scalar)?);
                }
                fields.insert("length".into(), Lit::Num((a.elems.len() as f64).into()));
            }
            _ => return None,
        }
        Some(fields)
    }

    // Linked Ids already account for aliases, re-exports and nested scopes.
    // Substitute only earlier *modules* in executable code. A local function
    // could run before a later initializer, even in an acyclic graph.
    pub fn module(&mut self, body: &mut [ModuleItem]) {
        if !self.scalar.is_empty() || !self.objects.is_empty() {
            for item in &mut *body {
                item.visit_mut_with(self);
            }
        }
        for item in body {
            let ModuleItem::Stmt(Stmt::Decl(Decl::Var(v))) = item else {
                continue;
            };
            if v.kind != VarDeclKind::Const {
                continue;
            }
            for d in &mut v.decls {
                let Some(e) = d.init.as_deref_mut() else {
                    continue;
                };
                match &d.name {
                    Pat::Ident(i) => {
                        let id = i.to_id();
                        if let Some(lit) = value(e, &self.scalar) {
                            self.scalar.insert(id, lit);
                        } else if !self.escaped.contains(&id)
                            && let Some(reads) = self.reads.get(&id)
                            && let Some(fields) = self.aggregate(e)
                            && reads.iter().all(|k| fields.contains_key(k))
                        {
                            self.objects.insert(id, fields);
                        }
                    }
                    Pat::Object(p) => {
                        if let Some(id) = e.as_ident()
                            && let Some(fields) = self.objects.get(&id.to_id())
                            && let Some(names) = pattern(p)
                        {
                            for (key, local) in names {
                                if let Some(lit) = fields.get(&key) {
                                    self.scalar.insert(local, lit.clone());
                                }
                            }
                        }
                    }
                    _ => (),
                }
            }
        }
    }
}

impl VisitMut for Facts {
    fn visit_mut_expr(&mut self, e: &mut Expr) {
        let lit = match e {
            Expr::Ident(i) => self.scalar.get(&i.to_id()),
            Expr::Member(m) => field(m).and_then(|(id, k)| self.objects.get(&id)?.get(&k)),
            _ => None,
        };
        if let Some(v) = lit {
            *e = Expr::Lit(v.clone());
            self.replacements += 1;
        } else {
            e.visit_mut_children_with(self)
        }
    }
}
