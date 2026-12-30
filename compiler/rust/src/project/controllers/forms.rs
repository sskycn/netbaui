//! A native form page need not ship the schema renderer. Only specialize
//! reviewed, private UI modules if every use has closed, literal options.
use super::super::{chunks, transform::Script};
use super::{Classes, Files, INPUTS, Setup, ident, key, member, paths};
use std::rc::Rc;
use swc_ecma_ast::*;
use swc_ecma_visit::{VisitMut, VisitMutWith};

pub(super) const PAGE: &str = "_netba/components/form-page.js";
const DATA: &str = "_netba/components/data-form.js";
const RENDER: &str = "_netba/form/render.js";

pub(super) fn native_options(expr: &Expr) -> bool {
    let Expr::Object(options) = expr else {
        return false;
    };
    options.props.iter().all(|item| {
        let PropOrSpread::Prop(prop) = item else {
            return false;
        };
        let Prop::KeyValue(k) = &**prop else {
            return false;
        };
        match key(&k.key) {
            Some("form") => matches!(&*k.value, Expr::Object(form) if form.props.iter().all(|p| {
                matches!(p, PropOrSpread::Prop(p) if match &**p {
                    Prop::KeyValue(k) => key(&k.key).is_some_and(|s|s!="fields" && s!="__proto__"),
                    Prop::Method(m) => key(&m.key)==Some("onSubmit"),
                    _ => false
                })
            })),
            None | Some("__proto__") => false,
            _ => true,
        }
    })
}

fn exclusive(files: &Files, entries: &[String]) -> bool {
    let private = [PAGE, DATA, RENDER];
    if !private.iter().all(|name| {
        files
            .get(*name)
            .and_then(|f| f.ui_input.as_deref())
            .is_some_and(|hash| INPUTS.contains(&(*name, hash)))
    }) || entries
        .iter()
        .any(|entry| private.contains(&entry.as_str()))
    {
        return false;
    }
    for (path, file) in files {
        let Some(script) = &file.module else {
            return false;
        };
        if script.preserve
            || !script.lazy.is_empty()
            || file
                .ui_input
                .as_deref()
                .is_some_and(|hash| !INPUTS.contains(&(path.as_str(), hash)))
        {
            return false;
        }
        let mut imports_page = false;
        for item in &script.tree.body {
            let ModuleItem::ModuleDecl(decl) = item else {
                continue;
            };
            let Some(src) = chunks::source(decl) else {
                continue;
            };
            let Some(raw) = src.value.as_str() else {
                return false;
            };
            let Ok(target) = paths::dependency(path, raw, &crate::html::Location::project()) else {
                return false;
            };
            match target.as_str() {
                PAGE => imports_page = true,
                DATA if path != PAGE => return false,
                RENDER if path != DATA => return false,
                _ => {}
            }
        }
        if imports_page
            && !Setup::analyze(path, files, &script.tree, &mut Classes::new())
                .is_some_and(|setup| setup.native_forms)
        {
            return false;
        }
    }
    true
}

struct NativeForm {
    replacements: usize,
}
impl VisitMut for NativeForm {
    fn visit_mut_expr(&mut self, expr: &mut Expr) {
        if let Expr::Cond(c) = expr
            && let Some((obj, "fields")) = member(&c.test)
            && ident(obj, "opts")
            && matches!(&*c.cons, Expr::Call(call) if matches!(&call.callee,Callee::Expr(e) if ident(e,"createDataForm")))
            && matches!(&*c.alt, Expr::Call(call) if matches!(&call.callee,Callee::Expr(e) if ident(e,"createForm")))
        {
            self.replacements += 1;
            *expr = *c.alt.clone();
        } else {
            expr.visit_mut_children_with(self);
        }
    }
}

pub(in crate::project) fn specialize(files: &mut Files, entries: &[String]) {
    if !exclusive(files, entries) {
        return;
    }
    // Only edit the linker's private copy. Keep every source edge in the
    // input key so an edit or a second consumer restores the full graph.
    let page = files.get_mut(PAGE).unwrap();
    let mut tree = page.module.as_ref().unwrap().tree.clone();
    tree.body.retain(|item| !matches!(item, ModuleItem::ModuleDecl(ModuleDecl::Import(i)) if i.src.value=="./data-form.js"));
    let mut native = NativeForm { replacements: 0 };
    tree.visit_mut_with(&mut native);
    if native.replacements != 1
        || tree.body.len() + 1 != page.module.as_ref().unwrap().tree.body.len()
    {
        return;
    }
    page.module = Some(Rc::new(Script {
        tree,
        lazy: vec![],
        preserve: false,
    }));
    files.shift_remove(DATA);
    files.shift_remove(RENDER);
}
