//! A small primitive domain shared by the linker and class discovery.
//! No calls, property lookups, coercions, or reads of mutable bindings.
use std::collections::HashMap;
use swc_ecma_ast::*;
use swc_ecma_visit::{VisitMut, VisitMutWith};

const LIMIT: usize = 128;

pub(super) fn value(expr: &Expr, known: &HashMap<Id, Lit>) -> Option<Lit> {
    let eval = |expr: &Expr| value(expr, known);
    let text = |expr: &Expr| match eval(expr)? {
        Lit::Str(s) => Some(s.value.as_str()?.to_owned()),
        _ => None,
    };
    let flag = |expr: &Expr| eval(expr)?.as_bool().map(|b| b.value);
    let string = |s: String| (s.len() <= LIMIT).then(|| Lit::Str(s.into()));
    match expr.unwrap_parens() {
        Expr::Ident(i) => known.get(&i.to_id()).cloned(),
        Expr::Lit(v @ Lit::Bool(_)) => Some(v.clone()),
        Expr::Lit(v @ Lit::Str(s)) if s.value.as_str()?.len() <= LIMIT => Some(v.clone()),
        Expr::Unary(u) if u.op == UnaryOp::Bang => Some(Lit::Bool((!flag(&u.arg)?).into())),
        Expr::Cond(c) => eval(if flag(&c.test)? { &c.cons } else { &c.alt }),
        Expr::Bin(b) => match b.op {
            BinaryOp::Add => string(text(&b.left)? + &text(&b.right)?),
            BinaryOp::EqEqEq | BinaryOp::NotEqEq => {
                let equal = match (eval(&b.left)?, eval(&b.right)?) {
                    (Lit::Str(a), Lit::Str(b)) => a.value == b.value,
                    (Lit::Bool(a), Lit::Bool(b)) => a.value == b.value,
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

pub(super) struct Substitute<'a>(pub &'a HashMap<Id, Lit>);
impl VisitMut for Substitute<'_> {
    fn visit_mut_expr(&mut self, expr: &mut Expr) {
        if let Expr::Ident(i) = expr
            && let Some(v) = self.0.get(&i.to_id())
        {
            *expr = Expr::Lit(v.clone());
        } else {
            expr.visit_mut_children_with(self);
        }
    }
}
