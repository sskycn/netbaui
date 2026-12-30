//! A native form page need not ship the schema renderer. Only specialize
//! reviewed, private UI modules if every use has closed, literal options.

use super::features::imported;
use super::member;

use swc_ecma_ast::*;
use swc_ecma_visit::{Visit, VisitMut, VisitMutWith, VisitWith};

pub(super) const PAGE: &str = "_netba/components/form-page.js";
pub(super) const DATA: &str = "_netba/components/data-form.js";
pub(super) const RENDER: &str = "_netba/form/render.js";

// Both branches must forward the same node and the very object tested
// for schema fields. Id includes the SWC syntax context of the declaration.
fn arguments(branch: &Expr, binding: &Id) -> Option<(Id, Id)> {
    let call = branch.unwrap_parens().as_call()?;
    let Callee::Expr(callee) = &call.callee else {
        return None;
    };
    let [host, options] = &call.args[..] else {
        return None;
    };
    if callee.as_ident()?.to_id() != *binding || host.spread.is_some() || options.spread.is_some() {
        return None;
    }
    Some((
        host.expr.as_ident()?.to_id(),
        options.expr.as_ident()?.to_id(),
    ))
}

struct NativeForm {
    data: Id,
    native: Id,
    uses: usize,
    replacements: usize,
}
impl Visit for NativeForm {
    fn visit_ident(&mut self, id: &Ident) {
        self.uses += usize::from(id.to_id() == self.data);
    }
}
impl VisitMut for NativeForm {
    fn visit_mut_expr(&mut self, expr: &mut Expr) {
        if let Expr::Cond(c) = expr
            && let Some((obj, "fields")) = member(c.test.unwrap_parens())
            && let Some(id) = obj.as_ident()
            && let Some(args) = arguments(&c.cons, &self.data)
            && id.to_id() == args.1
            && arguments(&c.alt, &self.native).as_ref() == Some(&args)
        {
            self.replacements += 1;
            *expr = *c.alt.clone();
        } else {
            expr.visit_mut_children_with(self);
        }
    }
}

pub(super) fn native(tree: &mut Module) -> bool {
    let Some(data) = imported(tree, "./data-form.js", "createDataForm") else {
        return false;
    };
    let Some(native) = imported(tree, "./form.js", "createForm") else {
        return false;
    };
    let mut pass = NativeForm {
        data,
        native,
        uses: 0,
        replacements: 0,
    };
    tree.body.retain(|item| {
        !matches!(item, ModuleItem::ModuleDecl(ModuleDecl::Import(i))
        if i.src.value=="./data-form.js" && i.specifiers.len()==1)
    });
    tree.visit_with(&mut pass);
    tree.visit_mut_with(&mut pass);
    pass.uses == 1 && pass.replacements == 1
}

#[test]
fn branch_matches_bindings_not_spelling() {
    use swc_common::{GLOBALS, Globals, Mark};
    use swc_ecma_transforms_base::resolver;
    let matches = |body: &str| {
        let text = format!(
            r#"import {{createDataForm as schema}} from "./data-form.js";
            import {{createForm as plain}} from "./form.js"; {body}"#
        );
        let file = super::transform::javascript(
            &super::transform::location("demo.js", &text),
            String::new(),
            false,
            true,
            &mut |s, _, _| Ok(s.to_owned()),
        )
        .unwrap();
        GLOBALS.set(&Globals::new(), || {
            let mut tree = file.module.unwrap().tree.clone();
            tree.visit_mut_with(&mut resolver(Mark::new(), Mark::new(), false));
            native(&mut tree)
        })
    };
    assert!(matches(
        "function f(x,y){return y.fields?schema(x,y):plain(x,y)}"
    ));
    assert!(!matches(
        "function f(x,y,schema){return y.fields?schema(x,y):plain(x,y)}"
    ));
    assert!(!matches(
        "function f(x,y){return y.fields?schema(x,y):plain(x,x)}"
    ));
    assert!(!matches(
        "function f(x,y){return y.fields?schema(x,y):plain(x,y)} export {schema}"
    ));
}
