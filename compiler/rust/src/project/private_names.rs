//! Assign one namespace per opt-in prefix across all consumers. Cached source
//! trees stay untouched so a new consumer or edit can invalidate the entire map.
use super::{File, Files, Graph, PageRecord, analysis::Analysis, markup, paths, transform};
use crate::html::Node;
use std::{
    collections::{BTreeSet, HashMap, HashSet},
    rc::Rc,
};
use swc_css_ast::{ClassSelector, DashedIdent, IdSelector, Token, TokenAndSpan};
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

    fn html(&mut self, node: &mut Node, links: &HashSet<String>) -> Option<()> {
        if markup::protected(node) || node.foreign || node.tag.contains('-') || node.has("is") {
            return None;
        }
        for (key, value) in &mut node.attrs {
            if key == "href"
                && node.tag != "link"
                && value.contains('#')
                && (value.contains('%')
                    || (!value.starts_with('#') && !links.contains(paths::split_url(value).0)))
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
                "href" if node.tag == "a" => {
                    let (url, id) = value.split_once('#')?;
                    *value = format!("{url}#{}", self.short(id))
                }
                _ => return None,
            }
        }
        for child in &mut node.children {
            self.html(child, links)?;
        }
        Some(())
    }

    // A small selector grammar avoids treating escapes, strings or attribute
    // predicates as class tests. No dynamic selector fragments are accepted.
    fn lookup(&mut self, e: &mut Expr) -> Option<()> {
        let call = e.as_mut_call()?;
        let Callee::Expr(callee) = &call.callee else {
            return None;
        };
        let m = callee.as_member()?;
        let [arg] = &mut call.args[..] else {
            return None;
        };
        if m.obj.as_ident()?.sym != "document" || arg.spread.is_some() {
            return None;
        }
        let Expr::Lit(Lit::Str(s)) = &mut *arg.expr else {
            return None;
        };
        let raw = s.value.as_str()?;
        let mut out = String::new();
        match m.prop.as_ident()?.sym.as_ref() {
            "getElementById" => out = self.short(raw),
            "querySelector" | "querySelectorAll" => {
                let mut rest = raw;
                while let Some(first) = rest.chars().next() {
                    out.push(first);
                    rest = &rest[first.len_utf8()..];
                    match first {
                        '.' | '#' => {
                            let end = rest
                                .find(|c: char| {
                                    !c.is_ascii_alphanumeric() && !matches!(c, '-' | '_')
                                })
                                .unwrap_or(rest.len());
                            let name = &rest[..end];
                            if name.is_empty() || name.starts_with(|c: char| c.is_ascii_digit()) {
                                return None;
                            }
                            out.push_str(&self.short(name));
                            rest = &rest[end..];
                        }
                        ' ' | '>' | '+' | '~' | ',' | '*' => (),
                        c if c.is_ascii_alphabetic() => (),
                        _ => return None,
                    }
                }
            }
            _ => return None,
        }
        s.value = out.into();
        s.raw = None;
        Some(())
    }

    fn script(&mut self, tree: &mut Module) -> Option<()> {
        let mut elements = HashSet::new();
        for item in &mut tree.body {
            if let ModuleItem::Stmt(Stmt::Decl(swc_ecma_ast::Decl::Var(v))) = item
                && v.kind == swc_ecma_ast::VarDeclKind::Const
            {
                for d in &mut v.decls {
                    let id = d.name.as_ident()?;
                    if id.sym == "document" {
                        return None;
                    }
                    self.lookup(d.init.as_deref_mut()?)?;
                    elements.insert(id.sym.clone());
                }
                continue;
            }
            let ModuleItem::Stmt(Stmt::Expr(stmt)) = item else {
                return None;
            };
            let call = stmt.expr.as_mut_call()?;
            let Callee::Expr(callee) = &mut call.callee else {
                return None;
            };
            let m = callee.as_mut_member()?;
            let method = m.prop.as_ident()?.sym.as_ref();
            if !matches!(method, "add" | "remove" | "toggle" | "replace" | "contains") {
                self.lookup(&mut stmt.expr)?;
                continue;
            }
            let list = m.obj.as_mut_member()?;
            if !list.prop.is_ident_with("classList") {
                return None;
            }
            if !list
                .obj
                .as_ident()
                .is_some_and(|i| elements.contains(&i.sym))
            {
                self.lookup(&mut list.obj)?;
            }
            for (i, arg) in call.args.iter_mut().enumerate() {
                if arg.spread.is_some() {
                    return None;
                }
                if method == "toggle" && i == 1 && matches!(&*arg.expr, Expr::Lit(Lit::Bool(_))) {
                    continue;
                }
                let Expr::Lit(Lit::Str(s)) = &mut *arg.expr else {
                    return None;
                };
                let name = s.value.as_str()?;
                if name.is_empty() || name.contains(char::is_whitespace) {
                    return None;
                }
                self.classes.insert(name.into());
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
    // SWC preserves var() references in custom property values as tokens.
    fn visit_mut_token_and_span(&mut self, t: &mut TokenAndSpan) {
        if let Token::Ident { value, raw } = &mut t.token
            && let Some(name) = value.strip_prefix("--")
            && name.starts_with(self.prefix)
        {
            *value = format!("--{}", self.short(name)).into();
            *raw = value.clone();
        }
    }
    fn visit_mut_dashed_ident(&mut self, d: &mut DashedIdent) {
        d.value = self.short(&d.value).into();
        d.raw = None;
    }
}

pub(super) fn prefix(root: &Node) -> Option<String> {
    let prefix = root
        .children
        .iter()
        .find(|n| n.tag == "html")?
        .attr(MARKER)?;
    (root
        .children
        .iter()
        .any(|n| n.tag == "#doctype" && n.text.eq_ignore_ascii_case("html"))
        && prefix.len() >= 3
        && prefix.ends_with('-')
        && !prefix.starts_with("nb-")
        && prefix.bytes().all(|b| b.is_ascii_lowercase() || b == b'-'))
    .then(|| prefix.to_owned())
}

pub(super) fn optimize(
    graph: &mut Graph,
    pages: &[PageRecord],
    base: &str,
    files: &mut Files,
    mut analysis: Option<&mut Analysis>,
) {
    let mut groups = indexmap::IndexMap::<String, Vec<&str>>::new();
    for page in pages {
        if let Some(p) = &graph.pages[&page.entry].private_prefix {
            groups.entry(p.clone()).or_default().push(&page.entry);
        }
    }
    for (prefix, entries) in groups {
        let result = group(graph, &prefix, &entries, files, base);
        if let Some(a) = analysis.as_mut() {
            if let Some(n) = result {
                a.private_names += n;
                a.note(
                    &prefix,
                    "rename",
                    format!("{n} private names across {} pages", entries.len()),
                );
            } else {
                a.note(
                    &prefix,
                    "retain",
                    "public link or asset, dynamic script or unsupported selector",
                );
            }
        }
    }
}

fn group(
    graph: &mut Graph,
    prefix: &str,
    entries: &[&str],
    files: &mut Files,
    base: &str,
) -> Option<usize> {
    let mut paths = indexmap::IndexSet::new();
    let mut roots = Vec::new();
    let mut used = HashSet::new();
    let mut reserve = |s: &str| {
        used.extend(
            s.split(|c: char| !c.is_ascii_alphanumeric())
                .filter(|s| s.starts_with('p'))
                .map(str::to_owned),
        )
    };
    for &entry in entries {
        let page = &graph.pages[entry];
        if !page.assets.originals.is_empty() || page.assets.preserve_modules {
            return None;
        }
        let mut root = page.pending.clone()?;
        root.visit(&mut |n| {
            for (_, v) in &n.attrs {
                reserve(v)
            }
            Ok(())
        })
        .ok()?;
        roots.push((entry.to_owned(), root));
        for path in page.assets.files.keys() {
            if path.starts_with("_netba/")
                || !(path.ends_with(".css") || page.assets.scripts.contains(path))
            {
                return None;
            }
            paths.insert(path.clone());
        }
    }
    if graph.pages.values().any(|p| {
        p.private_prefix.as_deref() != Some(prefix)
            && (p.assets.files.keys().any(|name| paths.contains(name))
                || p.record
                    .links
                    .iter()
                    .any(|link| entries.contains(&link.as_str())))
    }) {
        return None;
    }
    for path in &paths {
        let text = std::str::from_utf8(&files[path].data).ok()?;
        if text.contains('\\') {
            return None;
        }
        reserve(text);
    }
    let mut names = Names {
        prefix,
        used,
        names: HashMap::new(),
        classes: BTreeSet::new(),
        next: 0,
    };
    for (entry, root) in &mut roots {
        let page = &graph.pages[entry].record;
        let links = page
            .links
            .iter()
            .filter(|link| entries.contains(&link.as_str()))
            .map(|link| paths::url(&page.html, &graph.pages[link].record.html, base))
            .collect();
        names.html(root, &links)?;
        root.children
            .iter_mut()
            .find(|n| n.tag == "html")?
            .attrs
            .retain(|(k, _)| k != MARKER);
    }
    let mut outputs = Files::new();
    for path in paths.iter().filter(|p| !p.ends_with(".css")) {
        let input = &files[path];
        let mut tree = input.module.as_ref()?.tree.clone();
        names.script(&mut tree)?;
        let mut result = File::new(
            input.owner.clone(),
            transform::emit(tree.clone(), false).ok()?,
        );
        result.module = Some(Rc::new(transform::Script {
            tree,
            lazy: vec![],
            edges: Default::default(),
            preserve: false,
        }));
        outputs.insert(path.clone(), result);
    }
    for path in paths.iter().filter(|p| p.ends_with(".css")) {
        let file = &files[path];
        let css = std::str::from_utf8(&file.data).ok()?;
        if css.contains(['[', '"', '\'', '&'])
            || css.to_ascii_lowercase().contains("attr(")
            || css.split('@').skip(1).any(|tail| {
                !matches!(
                    tail.split(|c: char| !c.is_ascii_alphabetic()).next(),
                    Some("layer" | "media" | "supports")
                )
            })
        {
            return None;
        }
        for (offset, _) in css.match_indices(&format!("--{prefix}")) {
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
        if css.to_ascii_lowercase().contains("url(") {
            return None;
        }
        let mut sheet = match &file.private_sheet {
            Some(sheet) => sheet.as_ref().clone(),
            None => transform::stylesheet(&transform::location(path, css), None, None).ok()?,
        };
        transform::closed_css::selectors(&mut sheet, &names.classes);
        sheet.visit_mut_with(&mut names);
        let code = transform::print_css(&mut sheet, true);
        if code.contains(prefix) || code.len() > css.len() {
            return None;
        }
        outputs.insert(
            path.clone(),
            File::new(file.owner.clone(), code.into_bytes()),
        );
    }
    if names.names.is_empty() {
        return None;
    }
    files.extend(outputs);
    graph.private_roots.extend(roots);
    Some(names.names.len())
}
