//! Resolve only syntax-level references. Keep the original URL base and
//! source positions until the graph has been recorded.
use crate::{
    CompileResult, Diagnostic,
    html::{Location, Origin},
};
use std::{collections::BTreeSet, rc::Rc};
use swc_common::EqIgnoreSpan;
use swc_common::{FileName, GLOBALS, Globals, Mark, SourceMap, Spanned, sync::Lrc};
use swc_css_ast::{ClassSelector, ImportHref, Stylesheet, Url, UrlValue};
use swc_css_visit::{VisitMut as CssVisit, VisitMutWith as CssVisitWith};
use swc_ecma_ast::*;
use swc_ecma_minifier::option::{CompressOptions, ExtraOptions, MangleOptions, MinifyOptions};
use swc_ecma_transforms_base::{fixer::fixer, hygiene::hygiene, resolver};
use swc_ecma_visit::{VisitMut, VisitMutWith};

// Module specifiers can be linked. URL assets must keep their browser identity.
pub(super) type ScriptLink<'a> = dyn FnMut(&str, usize, bool) -> CompileResult<String> + 'a;
pub(super) type Link<'a> = dyn FnMut(&str, usize) -> CompileResult<String> + 'a;

pub(super) fn location(file: &str, input: &str) -> Location {
    Location {
        offset: 0,
        origin: Rc::new(Origin {
            file: file.into(),
            input: input.into(),
            chain: vec![],
        }),
    }
}

// SWC strips a leading UTF-8 BOM before assigning positions. Keep the original
// bytes for readable output, integrity checks and source diagnostics.
fn source_offset(source: &Location, offset: usize) -> usize {
    if source.origin.input.starts_with('\u{feff}') {
        offset + '\u{feff}'.len_utf8()
    } else {
        offset
    }
}

fn problem(source: &Location, at: impl Spanned, message: impl AsRef<str>) -> Box<Diagnostic> {
    let mut loc = source.clone();
    loc.offset = source_offset(source, at.span().lo.0.saturating_sub(1) as usize);
    loc.error("NB2005", message)
}

/// Cached before linking so page edits never require parsing emitted JavaScript.
pub(super) struct Script {
    pub tree: Module,
    pub lazy: Vec<String>,
    pub edges: indexmap::IndexMap<String, String>,
    pub preserve: bool,
}

struct Imports<'a> {
    source: &'a Location,
    link: &'a mut ScriptLink<'a>,
    unresolved: Mark,
    lazy: Vec<String>,
    preserve: bool,
    verify: bool,
    edits: Vec<(swc_common::Span, String)>,
    error: Option<Box<Diagnostic>>,
}

impl Imports<'_> {
    fn rewrite(&mut self, literal: &mut Str, module: bool) {
        if self.error.is_some() {
            return;
        }
        let Some(value) = literal.value.as_str() else {
            self.error = Some(
                self.source
                    .error("NB2003", "Expected a Unicode module path"),
            );
            return;
        };
        self.preserve |= !super::paths::external(value) && value.contains(['?', '#']);
        match (self.link)(
            value,
            source_offset(self.source, literal.span.lo.0 as usize),
            module,
        ) {
            Ok(name) if name != value => {
                self.edits
                    .push((literal.span, serde_json::to_string(&name).unwrap()));
                literal.value = name.into();
                literal.raw = None;
            }
            Ok(_) => {}
            Err(e) => self.error = Some(e),
        }
    }
}

fn literal_url(expr: &mut Expr) -> Option<&mut Str> {
    let expr = expr.unwrap_parens_mut();
    if let Expr::Tpl(t) = expr
        && t.exprs.is_empty()
        && let Some(value) = t.quasis[0].cooked.clone()
    {
        *expr = Expr::Lit(Lit::Str(Str {
            span: t.span,
            value,
            raw: None,
        }));
    }
    expr.as_mut_lit()?.as_mut_str()
}

impl VisitMut for Imports<'_> {
    fn visit_mut_import_decl(&mut self, node: &mut ImportDecl) {
        self.rewrite(&mut node.src, true)
    }
    fn visit_mut_named_export(&mut self, node: &mut NamedExport) {
        if let Some(s) = &mut node.src {
            self.rewrite(s, true)
        }
    }
    fn visit_mut_export_all(&mut self, node: &mut ExportAll) {
        self.rewrite(&mut node.src, true)
    }
    fn visit_mut_ident(&mut self, id: &mut Ident) {
        if !self.verify
            && id.sym == "require"
            && id.ctxt.has_mark(self.unresolved)
            && self.error.is_none()
        {
            self.error = Some(self.source.error("NB2005", "Expected a native ES module"));
        }
    }
    fn visit_mut_meta_prop_expr(&mut self, prop: &mut MetaPropExpr) {
        self.preserve |= prop.kind == MetaPropKind::ImportMeta;
    }

    fn visit_mut_new_expr(&mut self, node: &mut NewExpr) {
        // Only the global constructor and an exact import.meta.url base have
        // a known resolution context. Leave arbitrary URLs and workers alone.
        if let Expr::Ident(id) = node.callee.unwrap_parens()
            && id.sym == "URL"
            && id.ctxt.has_mark(self.unresolved)
            && let Some([path, base]) = node.args.as_deref_mut()
            && path.spread.is_none()
            && base.spread.is_none()
            && let Expr::Member(m) = base.expr.unwrap_parens()
            && m.prop.is_ident_with("url")
            && matches!(m.obj.unwrap_parens(), Expr::MetaProp(p) if p.kind == MetaPropKind::ImportMeta)
            && let Some(literal) = literal_url(&mut path.expr)
            && let Some(raw) = literal.value.as_str()
            && (self.verify || !super::paths::external(raw))
            && let (name, _) = super::paths::split_url(raw)
            && !name.ends_with('/')
            && (self.verify || !super::paths::is_html(name))
            && let Some(ext) = std::path::Path::new(name)
                .extension()
                .and_then(|s| s.to_str())
            && (self.verify || !matches!(ext, "js" | "ts" | "cjs" | "mjs" | "mts"))
        {
            self.rewrite(literal, false);
        }
        node.visit_mut_children_with(self);
    }

    fn visit_mut_call_expr(&mut self, node: &mut CallExpr) {
        if matches!(&node.callee, Callee::Expr(expr) if matches!(expr.unwrap_parens(), Expr::Ident(id) if id.sym == "eval"))
        {
            self.preserve = true;
        }
        if matches!(node.callee, Callee::Import(_))
            && let Some(arg) = node.args.first_mut()
        {
            if let Some(lit) = literal_url(&mut arg.expr) {
                self.rewrite(lit, true);
                if let Some(raw) = lit.value.as_str()
                    && !super::paths::external(raw)
                {
                    self.lazy.push(raw.to_owned());
                }
            } else {
                self.preserve = true;
            }
        }
        node.visit_mut_children_with(self);
    }
}

const TARGET: EsVersion = EsVersion::Es2022;

// Published scripts can include classic code. Inspect their resolved
// bindings without emitting code or imposing the source-module dialect.
pub(super) fn inspect_script(source: &Location, link: &mut ScriptLink<'_>) -> CompileResult<()> {
    if !source.origin.input.contains("import") && !source.origin.input.contains("export") {
        return Ok(());
    }
    GLOBALS.set(&Globals::new(), || {
        let cm = SourceMap::default();
        let file = cm.new_source_file(FileName::Anon.into(), source.origin.input.to_string());
        let mut errors = vec![];
        let ts = source.origin.file.ends_with(".ts") || source.origin.file.ends_with(".mts");
        let mut program = swc_ecma_parser::parse_file_as_program(
            &file,
            if ts {
                swc_ecma_parser::Syntax::Typescript(Default::default())
            } else {
                Default::default()
            },
            TARGET,
            None,
            &mut errors,
        )
        .map_err(|e| problem(source, &e, e.kind().msg()))?;
        if let Some(e) = errors.first() {
            return Err(problem(source, e, e.kind().msg()));
        }
        let unresolved = Mark::new();
        program.mutate(resolver(unresolved, Mark::new(), ts));
        let mut imports = Imports {
            source,
            link,
            unresolved,
            verify: true,
            error: None,
            edits: vec![],
            lazy: vec![],
            preserve: false,
        };
        program.visit_mut_with(&mut imports);
        imports.error.map_or(Ok(()), Err)
    })
}

pub(super) fn javascript(
    source: &Location,
    owner: String,
    minify: bool,
    shared: bool,
    link: &mut ScriptLink<'_>,
) -> CompileResult<super::File> {
    GLOBALS.set(&Globals::new(), || {
        let cm: Lrc<SourceMap> = Default::default();
        let file = cm.new_source_file(FileName::Anon.into(), source.origin.input.to_string());
        let mut errors = vec![];
        let ts = source.origin.file.ends_with(".ts") || source.origin.file.ends_with(".mts");
        let syntax = if ts {
            swc_ecma_parser::Syntax::Typescript(Default::default())
        } else {
            Default::default()
        };
        let parsed =
            swc_ecma_parser::parse_file_as_module(&file, syntax, TARGET, None, &mut errors)
                .map_err(|e| problem(source, &e, e.kind().msg()))?;
        if let Some(e) = errors.first() {
            return Err(problem(source, e, e.kind().msg()));
        }
        let unresolved = Mark::new();
        let top = Mark::new();
        let mut program = Program::Module(parsed).apply(resolver(unresolved, top, ts));
        if ts {
            // Type-only imports must disappear before dependency discovery.
            program = program.apply(swc_ecma_transforms_typescript::strip(unresolved, top));
        }
        let mut imports = Imports {
            verify: false,
            source,
            link,
            unresolved,
            error: None,
            edits: vec![],
            lazy: vec![],
            preserve: false,
        };
        program.visit_mut_with(&mut imports);
        if let Some(error) = imports.error {
            return Err(error);
        }
        if minify && !shared {
            return Ok(super::File::new(
                owner,
                print(program, cm, Some((unresolved, top)), None)?,
            ));
        }
        // Syntax contexts belong to the current SWC Globals, never to a cached page.
        if ts {
            program = program.apply(hygiene());
        }
        let bytes = if ts {
            print(program.clone(), cm, None, None)?
        } else {
            let mut code = source.origin.input.to_string();
            let start = source_offset(source, 0);
            for (span, replacement) in imports.edits.into_iter().rev() {
                code.replace_range(
                    start + (span.lo.0 - 1) as usize..start + (span.hi.0 - 1) as usize,
                    &replacement,
                );
            }
            code.into_bytes()
        };
        let mut file = super::File::new(owner, bytes);
        if shared {
            let Program::Module(mut tree) = program else {
                unreachable!()
            };
            tree.visit_mut_with(&mut ClearMarks);
            file.module = Some(Rc::new(Script {
                tree,
                lazy: imports.lazy,
                edges: Default::default(),
                preserve: imports.preserve,
            }));
        }
        Ok(file)
    })
}

pub(super) struct ClearMarks;
impl VisitMut for ClearMarks {
    fn visit_mut_syntax_context(&mut self, ctxt: &mut swc_common::SyntaxContext) {
        *ctxt = Default::default();
    }
}

pub(super) fn emit(tree: Module, minify: bool) -> CompileResult<Vec<u8>> {
    emit_linked(tree, minify, None)
}

pub(super) fn emit_linked(
    mut tree: Module,
    minify: bool,
    inspect: Option<&mut dyn FnMut(&mut Program)>,
) -> CompileResult<Vec<u8>> {
    GLOBALS.set(&Globals::new(), || {
        tree.visit_mut_with(&mut ClearMarks);
        let mut program = Program::Module(tree);
        let marks = minify.then(|| {
            let marks = (Mark::new(), Mark::new());
            program.mutate(resolver(marks.0, marks.1, false));
            marks
        });
        print(program, Default::default(), marks, inspect)
    })
}

fn print(
    mut program: Program,
    cm: Lrc<SourceMap>,
    marks: Option<(Mark, Mark)>,
    inspect: Option<&mut dyn FnMut(&mut Program)>,
) -> CompileResult<Vec<u8>> {
    let minify = marks.is_some();
    if let Some((unresolved_mark, top_level_mark)) = marks {
        program = swc_ecma_minifier::optimize(
            program,
            cm.clone(),
            None,
            None,
            &MinifyOptions {
                compress: Some(CompressOptions {
                    passes: 3,
                    ecma: TARGET,
                    module: true,
                    inline: 3,
                    ..Default::default()
                }),
                mangle: Some(MangleOptions {
                    top_level: Some(true),
                    ..Default::default()
                }),
                ..Default::default()
            },
            &ExtraOptions {
                unresolved_mark,
                top_level_mark,
                mangle_name_cache: None,
            },
        );
    }
    if let Program::Module(tree) = &mut program {
        for item in &mut tree.body {
            match item {
                ModuleItem::ModuleDecl(ModuleDecl::Import(d)) => {
                    for s in &mut d.specifiers {
                        if let ImportSpecifier::Named(n) = s
                            && matches!(&n.imported,Some(ModuleExportName::Ident(key)) if key.sym==n.local.sym)
                        {
                            n.imported = None;
                        }
                    }
                }
                ModuleItem::ModuleDecl(ModuleDecl::ExportNamed(d)) => {
                    for s in &mut d.specifiers {
                        if let ExportSpecifier::Named(n) = s
                            && matches!((&n.orig,&n.exported),(ModuleExportName::Ident(local),Some(ModuleExportName::Ident(key))) if key.sym==local.sym)
                        {
                            n.exported = None;
                        }
                    }
                }
                _ => {}
            }
        }
    }
    program.mutate(fixer(None));
    if let Some(inspect) = inspect {
        inspect(&mut program);
    }
    let mut bytes = Vec::new();
    swc_ecma_codegen::Emitter {
        cfg: swc_ecma_codegen::Config::default()
            .with_target(TARGET)
            .with_minify(minify)
            .with_omit_last_semi(minify),
        wr: swc_ecma_codegen::text_writer::omit_trailing_semi(
            swc_ecma_codegen::text_writer::JsWriter::new(cm.clone(), "\n", &mut bytes, None),
        ),
        cm,
        comments: None,
    }
    .emit_program(&program)
    .map_err(|e| Location::project().error("NB2005", e.to_string()))?;
    Ok(bytes)
}

struct CssLinks<'a> {
    link: &'a mut Link<'a>,
    classes: Option<&'a mut Vec<String>>,
    observes_images: bool,
    error: Option<Box<Diagnostic>>,
}
impl CssLinks<'_> {
    fn rewrite(
        &mut self,
        value: &mut swc_atoms::Atom,
        raw: &mut Option<swc_atoms::Atom>,
        offset: u32,
    ) {
        if self.error.is_some() {
            return;
        }
        match (self.link)(value, offset as usize) {
            Ok(name) if name != **value => {
                *value = name.into();
                *raw = None;
            }
            Ok(_) => {}
            Err(e) => self.error = Some(e),
        }
    }
    fn string(&mut self, s: &mut swc_css_ast::Str) {
        self.rewrite(&mut s.value, &mut s.raw, s.span.lo.0)
    }
}
impl CssVisit for CssLinks<'_> {
    fn visit_mut_attribute_selector(&mut self, selector: &mut swc_css_ast::AttributeSelector) {
        self.observes_images |= selector.name.value.value.eq_ignore_ascii_case("src");
    }

    fn visit_mut_class_selector(&mut self, selector: &mut ClassSelector) {
        if let Some(classes) = &mut self.classes {
            classes.push(selector.text.value.to_string())
        }
    }
    fn visit_mut_import_href(&mut self, href: &mut ImportHref) {
        let target = match href {
            ImportHref::Str(s) => Some(s.value.as_ref()),
            ImportHref::Url(url) => match url.value.as_deref() {
                Some(UrlValue::Str(s)) => Some(s.value.as_ref()),
                Some(UrlValue::Raw(s)) => Some(s.value.as_ref()),
                None => None,
            },
        };
        self.observes_images |= target.is_none_or(super::paths::external);
        match href {
            ImportHref::Str(s) => self.string(s),
            ImportHref::Url(url) => self.visit_mut_url(url),
        }
    }
    fn visit_mut_function(&mut self, func: &mut swc_css_ast::Function) {
        use swc_css_ast::{ComponentValue, FunctionName, Token};
        self.observes_images |=
            matches!(&func.name, FunctionName::Ident(n) if n.value.eq_ignore_ascii_case("attr"));
        // Custom properties keep their token stream. Only image-set() and
        // url() expose string URLs, never arbitrary strings or type("...").
        if let FunctionName::Ident(name) = &func.name
            && ["url", "image-set", "-webkit-image-set"]
                .iter()
                .any(|s| name.value.eq_ignore_ascii_case(s))
        {
            for value in &mut func.value {
                match value {
                    ComponentValue::Str(s) => self.string(s),
                    ComponentValue::PreservedToken(t) => {
                        if let Token::String { value, raw } = &mut t.token {
                            let mut replacement = Some(raw.clone());
                            self.rewrite(value, &mut replacement, t.span.lo.0);
                            if replacement.is_none() {
                                *raw = format!("\"{value}\"").into()
                            }
                        }
                    }
                    _ => {}
                }
            }
        }
        func.visit_mut_children_with(self);
    }
    fn visit_mut_token_and_span(&mut self, t: &mut swc_css_ast::TokenAndSpan) {
        if let swc_css_ast::Token::Url { value, raw } = &mut t.token {
            let mut replacement = Some(raw.1.clone());
            self.rewrite(value, &mut replacement, t.span.lo.0 + raw.0.len() as u32);
            if replacement.is_none() {
                raw.1 = value.clone()
            }
        }
    }
    fn visit_mut_url(&mut self, url: &mut Url) {
        match url.value.as_deref_mut() {
            Some(UrlValue::Str(s)) => self.string(s),
            Some(UrlValue::Raw(s)) => self.rewrite(&mut s.value, &mut s.raw, s.span.lo.0 - 1),
            None => {}
        }
    }
}

pub(super) fn stylesheet(
    source: &Location,
    link: Option<&mut Link<'_>>,
    classes: Option<&mut Vec<String>>,
) -> CompileResult<Stylesheet> {
    Ok(parse_sheet(source, link, classes)?.0)
}

fn parse_sheet(
    source: &Location,
    link: Option<&mut Link<'_>>,
    classes: Option<&mut Vec<String>>,
) -> CompileResult<(Stylesheet, bool)> {
    let cm = SourceMap::default();
    let file = cm.new_source_file(FileName::Anon.into(), source.origin.input.to_string());
    let mut errors = vec![];
    let mut sheet: Stylesheet =
        swc_css_parser::parse_file(&file, None, Default::default(), &mut errors)
            .map_err(|e| problem(source, e.clone().into_inner().0, e.message()))?;
    if let Some(e) = errors.first() {
        return Err(problem(source, e.clone().into_inner().0, e.message()));
    }
    let mut link = link;
    let mut resolve = |url: &str, offset| match &mut link {
        Some(f) => f(url, source_offset(source, offset)),
        None => Err(source.error("NB2005", format!("Unexpected resource in UI styles: {url}"))),
    };
    let mut visitor = CssLinks {
        link: &mut resolve,
        classes,
        observes_images: false,
        error: None,
    };
    sheet.visit_mut_with(&mut visitor);
    if let Some(e) = visitor.error {
        return Err(e);
    }
    Ok((sheet, visitor.observes_images))
}

pub(super) mod closed_css;

// Keep every public token for author styles and JS (including dynamically
// inherited themes). Only selectors with impossible class tests can go.
pub(super) fn controller_css(classes: &BTreeSet<String>, original: &[u8]) -> Option<Vec<u8>> {
    let source = location("netbaui.css", &super::styles::all_sources());
    let mut sheet = stylesheet(&source, None, None).ok()?;
    reduce_rules(&mut sheet, None);
    if print_css(&mut sheet, true).as_bytes() != original {
        return None;
    }
    closed_css::selectors(&mut sheet, classes);
    Some(emit_css(&sheet, true).into_bytes())
}

// Never merge across an intervening rule, an at-rule or an unknown selector.
fn reduce_rules(sheet: &mut Stylesheet, classes: Option<&BTreeSet<String>>) {
    use swc_css_ast::{
        ComplexSelectorChildren::CompoundSelector, QualifiedRulePrelude::SelectorList, Rule,
        SubclassSelector::Class,
    };
    if let Some(classes) = classes {
        closed_css::prune(sheet, classes);
    }
    sheet.rules.dedup_by(|later, earlier| {
        let (Rule::QualifiedRule(a), Rule::QualifiedRule(b)) = (later, earlier) else {
            return false;
        };
        let (SelectorList(left), SelectorList(right)) = (&mut a.prelude, &mut b.prelude) else {
            return false;
        };
        if !a.block.eq_ignore_span(&b.block) {
            return false;
        }
        if left.eq_ignore_span(right) {
            return true;
        }
        // Unsupported selectors can invalidate a whole comma-separated list.
        if left.children.iter().chain(&right.children).all(|s| {
            matches!(&s.children[..],
            [CompoundSelector(c)] if c.type_selector.is_none() && c.nesting_selector.is_none()
                && matches!(&c.subclass_selectors[..],[Class(_)]))
        }) {
            right.children.append(&mut left.children);
            return true;
        }
        false
    });
}

pub(super) fn print_css(sheet: &mut Stylesheet, minify: bool) -> String {
    if minify {
        GLOBALS.set(&Globals::new(), || {
            swc_css_minifier::minify(sheet, Default::default())
        });
    }
    emit_css(sheet, minify)
}

fn emit_css(sheet: &Stylesheet, minify: bool) -> String {
    use swc_css_codegen::{CodeGenerator, CodegenConfig, Emit, writer::basic::BasicCssWriter};
    let mut code = String::new();
    let writer = BasicCssWriter::new(&mut code, None, Default::default());
    CodeGenerator::new(writer, CodegenConfig { minify })
        .emit(sheet)
        .expect("writing to a String");
    code
}

pub fn css(
    source: &Location,
    minify: bool,
    link: Option<&mut Link<'_>>,
    classes: Option<&BTreeSet<String>>,
) -> CompileResult<(Vec<u8>, bool)> {
    let (bytes, observes_images, _) = css_tree(source, minify, link, classes)?;
    Ok((bytes, observes_images))
}

pub(super) fn css_tree(
    source: &Location,
    minify: bool,
    link: Option<&mut Link<'_>>,
    classes: Option<&BTreeSet<String>>,
) -> CompileResult<(Vec<u8>, bool, Stylesheet)> {
    let (mut sheet, observes_images) = parse_sheet(source, link, None)?;
    if minify {
        reduce_rules(&mut sheet, classes);
    }
    Ok((
        print_css(&mut sheet, minify).into_bytes(),
        observes_images,
        sheet,
    ))
}

pub(super) fn distribution_css(source: &Location, lint: bool) -> CompileResult<serde_json::Value> {
    let mut classes = vec![];
    if lint {
        stylesheet(
            source,
            Some(&mut |url, _| Ok(url.into())),
            Some(&mut classes),
        )?;
        return Ok(serde_json::json!({"classes":classes}));
    }
    let (code, min) = distribution_pair(source)?;
    Ok(serde_json::json!({"code":code,"min":min}))
}

pub(super) fn distribution_pair(source: &Location) -> CompileResult<(String, String)> {
    let mut sheet = stylesheet(source, None, None)?;
    let code = print_css(&mut sheet, false);
    reduce_rules(&mut sheet, None);
    Ok((code, print_css(&mut sheet, true)))
}

#[test]
fn css_links_are_syntax_aware() {
    let text = r#"@import url("d.css") layer(base) screen;
.a { --x:url("./one.svg"); --y:url(two.svg); background:image-set("b.png" 1x,url(c.png) 2x);content:"url(fake)"; }"#;
    let mut links = vec![];
    let (bytes, _) = css(
        &location("style.css", text),
        true,
        Some(&mut |url, _| {
            links.push(url.to_owned());
            Ok(format!("../{url}"))
        }),
        None,
    )
    .unwrap();
    let code = String::from_utf8(bytes).unwrap();
    assert_eq!(
        links,
        ["d.css", "./one.svg", "two.svg", "b.png", "c.png"],
        "{code}"
    );
    for url in links {
        assert!(code.contains(&format!("../{url}")), "{code}")
    }
}

#[test]
fn merge_adjacent_simple_rules_only() {
    let (css, _) = css(
        &location(
            "site.css",
            ".a{color:red}.a{color:red}.b{color:red}.x{color:blue}.a{color:red}",
        ),
        true,
        None,
        None,
    )
    .unwrap();
    assert_eq!(
        String::from_utf8(css).unwrap(),
        ".a,.b{color:red}.x{color:blue}.a{color:red}"
    );
}
