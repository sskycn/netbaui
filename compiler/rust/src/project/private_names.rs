//! Explicit page-private names. Work on copies and commit HTML, CSS and
//! script together only for a closed document with fully understood uses.
use super::{File, assets::Generated, markup, transform};
use crate::html::Node;
use std::{
    collections::{BTreeSet, HashMap, HashSet},
    rc::Rc,
};
use swc_css_ast::{ClassSelector, DashedIdent, IdSelector};
use swc_css_visit::{VisitMut, VisitMutWith};
use swc_ecma_ast::{Callee, Expr, Lit, Module, ModuleItem, Stmt};

const MARKER: &str = "data-nb-private";
struct Names<'a> {
    prefix: &'a str,
    used: HashSet<String>,
    names: HashMap<String, String>,
    classes: BTreeSet<String>,
    next: usize,
}
impl Names<'_> {
    fn short(&mut self, name: &str) -> String {
        if !name.starts_with(self.prefix) || name.len() < 4 {
            return name.into();
        }
        if let Some(s) = self.names.get(name) {
            return s.clone();
        }
        loop {
            let s = format!("p{}", self.next);
            self.next += 1;
            if !self.used.contains(&s) {
                self.names.insert(name.into(), s.clone());
                return s;
            }
        }
    }

    fn html(&mut self, node: &mut Node) -> Option<()> {
        if markup::protected(node) || node.foreign || node.tag.contains('-') || node.has("is") {
            return None;
        }
        for (key, value) in &mut node.attrs {
            if key == "href"
                && node.tag != "link"
                && (!value.starts_with('#') || value.contains('%'))
                || key == "id" && value.contains(char::is_whitespace)
            {
                return None;
            }
            if key == "class" {
                self.classes
                    .extend(value.split_ascii_whitespace().map(str::to_owned));
            }
            if key == MARKER || !value.contains(self.prefix) {
                continue;
            }
            match key.as_str() {
                "class"
                | "id"
                | "for"
                | "list"
                | "form"
                | "headers"
                | "popovertarget"
                | "commandfor"
                | "aria-labelledby"
                | "aria-describedby"
                | "aria-controls"
                | "aria-owns"
                | "aria-details"
                | "aria-errormessage"
                | "aria-activedescendant"
                | "aria-flowto" => {
                    *value = value
                        .split_ascii_whitespace()
                        .map(|s| self.short(s))
                        .collect::<Vec<_>>()
                        .join(" ");
                }
                "href" if value.starts_with('#') => {
                    *value = format!("#{}", self.short(&value[1..]))
                }
                _ => return None,
            }
        }
        for child in &mut node.children {
            self.html(child)?;
        }
        Some(())
    }

    // A syntactic whitelist also rules out shadowed document bindings,
    // reflection, other imports, exports, string escapes into user code, etc.
    fn script(&mut self, tree: &mut Module) -> Option<()> {
        for item in &mut tree.body {
            let ModuleItem::Stmt(Stmt::Expr(stmt)) = item else {
                return None;
            };
            let call = stmt.expr.as_mut_call()?;
            let Callee::Expr(callee) = &mut call.callee else {
                return None;
            };
            let m = callee.as_mut_member()?;
            if !matches!(
                m.prop.as_ident()?.sym.as_ref(),
                "add" | "remove" | "toggle" | "replace"
            ) {
                return None;
            }
            let list = m.obj.as_mut_member()?;
            if !list.prop.is_ident_with("classList") {
                return None;
            }
            let lookup = list.obj.as_mut_call()?;
            let Callee::Expr(callee) = &lookup.callee else {
                return None;
            };
            let selector = callee.as_member()?;
            if !selector.prop.is_ident_with("getElementById")
                || selector.obj.as_ident()?.sym != "document"
                || lookup.args.len() != 1
            {
                return None;
            }
            for (i, arg) in lookup.args.iter_mut().chain(&mut call.args).enumerate() {
                if arg.spread.is_some() {
                    return None;
                }
                let Expr::Lit(Lit::Str(s)) = &mut *arg.expr else {
                    return None;
                };
                let name = s.value.as_str()?;
                if name.is_empty() || name.contains(char::is_whitespace) {
                    return None;
                }
                if i > 0 {
                    self.classes.insert(name.into());
                }
                s.value = self.short(name).into();
                s.raw = None;
            }
        }
        Some(())
    }
}

impl VisitMut for Names<'_> {
    fn visit_mut_class_selector(&mut self, c: &mut ClassSelector) {
        c.text.value = self.short(&c.text.value).into();
        c.text.raw = None;
    }
    fn visit_mut_id_selector(&mut self, c: &mut IdSelector) {
        c.text.value = self.short(&c.text.value).into();
        c.text.raw = None;
    }
    fn visit_mut_dashed_ident(&mut self, d: &mut DashedIdent) {
        d.value = self.short(&d.value).into();
        d.raw = None;
    }
}

pub(super) fn optimize(root: &mut Node, assets: &mut Generated) -> Option<()> {
    let prefix = root
        .children
        .iter()
        .find(|n| n.tag == "html")?
        .attr(MARKER)?
        .to_owned();
    if !root
        .children
        .iter()
        .any(|n| n.tag == "#doctype" && n.text.eq_ignore_ascii_case("html"))
        || prefix.len() < 3
        || !prefix.ends_with('-')
        || !prefix.bytes().all(|b| b.is_ascii_lowercase() || b == b'-')
        || prefix.starts_with("nb-")
        || !assets.originals.is_empty()
        || assets.preserve_modules
    {
        return None;
    }
    let mut sheets = assets
        .files
        .iter()
        .filter(|(k, _)| k.ends_with(".css") && !k.starts_with("_netba/"));
    let (path, file) = sheets.next()?;
    if sheets.next().is_some()
        || assets.files.len() != 1 + assets.scripts.len()
        || assets.scripts.len() > 1
    {
        return None;
    }
    let css = std::str::from_utf8(&file.data).ok()?;
    // Attribute selectors, imports, nesting, escapes, strings, URLs and
    // attribute-dependent properties require a broader observability model.
    if css.contains(['[', '@', '\\', '"', '\'', '&']) || css.to_ascii_lowercase().contains("attr(")
    {
        return None;
    }
    // A dashed identifier can also be a grid line or animation name.
    // Only accept definitions and the first argument of var().
    let property = format!("--{prefix}");
    for (offset, _) in css.match_indices(&property) {
        let before = css[..offset].trim_end();
        if !(before.ends_with("var(")
            || before.ends_with(['{', ';'])
                && css[offset..].split_once(':').is_some_and(|(s, _)| {
                    s.bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b"-_".contains(&b))
                }))
        {
            return None;
        }
    }
    let mut sheet = transform::stylesheet(&transform::location(path, css), None, None).ok()?;
    let mut tree = root.clone();
    let mut used = HashSet::new();
    let mut reserve = |s: &str| {
        used.extend(
            s.split(|c: char| !c.is_ascii_alphanumeric())
                .filter(|s| s.starts_with('p'))
                .map(str::to_owned),
        )
    };
    reserve(css);
    if let Some(name) = assets.scripts.first() {
        let js = std::str::from_utf8(&assets.files.get(name)?.data).ok()?;
        if js.contains('\\') {
            return None;
        }
        reserve(js);
    }
    tree.visit(&mut |n| {
        for (_, v) in &n.attrs {
            reserve(v);
        }
        Ok(())
    })
    .ok()?;
    let mut names = Names {
        prefix: &prefix,
        used,
        names: HashMap::new(),
        classes: BTreeSet::new(),
        next: 0,
    };
    names.html(&mut tree)?;
    let mut script = None;
    if let Some(name) = assets.scripts.first() {
        let input = assets.files.get(name)?;
        let mut module = input.module.as_ref()?.tree.clone();
        names.script(&mut module)?;
        let mut result = File::new(
            input.owner.clone(),
            transform::emit(module.clone(), false).ok()?,
        );
        result.module = Some(Rc::new(transform::Script {
            tree: module,
            lazy: vec![],
            preserve: false,
        }));
        script = Some((name.clone(), result));
    }
    transform::closed_css::selectors(&mut sheet, &names.classes);
    sheet.visit_mut_with(&mut names);
    let code = transform::print_css(&mut sheet, true);
    if names.names.is_empty() || code.contains(&prefix) || code.len() > css.len() {
        return None;
    }
    let html = tree.children.iter_mut().find(|n| n.tag == "html")?;
    html.attrs.retain(|(k, _)| k != MARKER);
    let style = File::new(file.owner.clone(), code.into_bytes());
    assets.files.insert(path.clone(), style);
    if let Some((name, js)) = script {
        assets.files.insert(name, js);
    }
    *root = tree;
    Some(())
}
