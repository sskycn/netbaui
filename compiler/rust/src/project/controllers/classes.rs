//! Finite class strings for the setup grammar. This never runs the script.
//! Unknown values or a large expansion keep the complete dynamic stylesheet.
use super::{Setup, ident, member};
use std::collections::HashMap;
use swc_ecma_ast::*;

const MAX_CASES: usize = 32;
const MAX_BYTES: usize = 4096;

fn append(left: Vec<String>, right: &[String]) -> Option<Vec<String>> {
    if left.len() * right.len() > MAX_CASES {
        return None;
    }
    let mut result = Vec::with_capacity(left.len() * right.len());
    for a in left {
        for b in right {
            if a.len() + b.len() > MAX_BYTES {
                return None;
            }
            result.push(format!("{a}{b}"));
        }
    }
    Some(result)
}

pub(super) fn values(e: &Expr, known: &HashMap<String, Vec<String>>) -> Option<Vec<String>> {
    match e.unwrap_parens() {
        Expr::Lit(Lit::Str(s)) => {
            let s = s.value.as_str()?;
            (s.len() <= MAX_BYTES).then(|| vec![s.to_owned()])
        }
        Expr::Ident(id) => known.get(id.sym.as_ref()).cloned(),
        Expr::Cond(c) => {
            let mut left = values(&c.cons, known)?;
            left.extend(values(&c.alt, known)?);
            (left.len() <= MAX_CASES).then_some(left)
        }
        Expr::Bin(b) if b.op == BinaryOp::Add => {
            append(values(&b.left, known)?, &values(&b.right, known)?)
        }
        Expr::Tpl(t) => {
            let mut strings = vec![String::new()];
            for (i, part) in t.quasis.iter().enumerate() {
                let suffix = part.cooked.as_ref()?.as_str()?;
                for s in &mut strings {
                    if s.len() + suffix.len() > MAX_BYTES {
                        return None;
                    }
                    s.push_str(suffix);
                }
                if let Some(hole) = t.exprs.get(i) {
                    strings = append(strings, &values(hole, known)?)?;
                }
            }
            Some(strings)
        }
        _ => None,
    }
}

impl Setup<'_> {
    pub(super) fn element(&self, e: &Expr) -> bool {
        match e.unwrap_parens() {
            Expr::Ident(i) => self.elements.contains(i.sym.as_ref()),
            Expr::Call(call) => {
                matches!(&call.callee, Callee::Expr(c)
                if matches!(member(c), Some((obj,"querySelector"|"getElementById"|"createElement")) if ident(obj,"document")))
                    && matches!(&call.args[..], [arg] if arg.spread.is_none() && matches!(&*arg.expr, Expr::Lit(Lit::Str(_))))
            }
            Expr::Member(_) => {
                matches!(member(e.unwrap_parens()), Some((obj,"body"|"documentElement")) if ident(obj,"document"))
            }
            _ => false,
        }
    }

    pub(super) fn tokens(&mut self, e: &Expr) -> bool {
        if !self.expr(e) {
            return false;
        }
        let Some(strings) = values(e, &self.strings) else {
            return false;
        };
        for names in strings {
            self.classes
                .extend(names.split_ascii_whitespace().map(str::to_ascii_lowercase));
        }
        true
    }

    pub(super) fn class_list(&mut self, method: &str, args: &[ExprOrSpread]) -> bool {
        if args.iter().any(|arg| arg.spread.is_some()) {
            return false;
        }
        match (method, args) {
            ("toggle", [name, force]) => self.tokens(&name.expr) && self.expr(&force.expr),
            ("toggle" | "contains", [name]) => self.tokens(&name.expr),
            ("add" | "remove", _) | ("replace", [_, _]) => {
                args.iter().all(|arg| self.tokens(&arg.expr))
            }
            _ => false,
        }
    }
}
