//! Parse source languages before rewriting references. Do not interpret strings in
//! comments, inline examples or computed dynamic imports as dependency declarations.
use crate::{CompileResult, Diagnostic, html::Location};
use lightningcss::{
    rules::CssRule,
    stylesheet::{MinifyOptions, ParserOptions, PrinterOptions, StyleSheet},
    values::url::Url,
    visitor::{Visit, VisitTypes, Visitor},
};
use oxc::{
    allocator::Allocator,
    ast::{
        ast::{
            ExportAllDeclaration, ExportFromDeclaration, Expression, ImportDeclaration,
            ImportExpression, StringLiteral,
        },
        builder::AstBuilder,
    },
    ast_visit::{VisitMut, walk_mut},
    codegen::{Codegen, CodegenOptions, CommentOptions},
    diagnostics::OxcDiagnostic,
    minifier::{Minifier, MinifierOptions},
    parser::Parser,
    semantic::SemanticBuilder,
    span::SourceType,
    str::JSStr,
    transformer::{TransformOptions, Transformer},
};
use std::path::Path;

type Link<'a> = dyn FnMut(&str, usize) -> CompileResult<String> + 'a;

struct Imports<'a, 'b> {
    ast: AstBuilder<'a>,
    source: &'b Location,
    link: &'b mut Link<'b>,
    error: Option<Box<Diagnostic>>,
}

impl<'a> Imports<'a, '_> {
    fn rewrite(&mut self, literal: &mut StringLiteral<'a>) {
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
        match (self.link)(value, literal.span.start as usize + 1) {
            Ok(name) => {
                literal.value = JSStr::from_str_in(&name, &self.ast);
                literal.raw = None;
            }
            Err(e) => self.error = Some(e),
        }
    }
}

impl<'a> VisitMut<'a> for Imports<'a, '_> {
    fn visit_import_declaration(&mut self, node: &mut ImportDeclaration<'a>) {
        self.rewrite(&mut node.source);
    }
    fn visit_export_from_declaration(&mut self, node: &mut ExportFromDeclaration<'a>) {
        self.rewrite(&mut node.source);
    }
    fn visit_export_all_declaration(&mut self, node: &mut ExportAllDeclaration<'a>) {
        self.rewrite(&mut node.source);
    }
    fn visit_import_expression(&mut self, node: &mut ImportExpression<'a>) {
        let expr = node.source.get_inner_expression_mut();
        if let Expression::TemplateLiteral(t) = expr
            && let Some(value) = t.single_quasi()
        {
            *expr = Expression::new_string_literal(t.span, value, None, &self.ast);
        }
        if let Expression::StringLiteral(lit) = expr {
            self.rewrite(lit);
        }
        walk_mut::walk_import_expression(self, node);
    }
}

fn problem(source: &Location, error: &OxcDiagnostic) -> Box<Diagnostic> {
    let mut at = source.clone();
    at.offset = error
        .labels
        .first()
        .map_or(0, |label| label.offset() as usize);
    at.error("NB2005", error.to_string())
}

pub fn javascript(source: &Location, minify: bool, link: &mut Link<'_>) -> CompileResult<Vec<u8>> {
    let arena = Allocator::default();
    let parsed = Parser::new(&arena, &source.origin.input, SourceType::mjs()).parse();
    if let Some(e) = parsed.diagnostics.first() {
        return Err(problem(source, e));
    }
    let mut program = parsed.program;
    let checked = SemanticBuilder::new()
        .with_check_syntax_error(true)
        .build(&program);
    if let Some(e) = checked.diagnostics.first() {
        return Err(problem(source, e));
    }
    let scoping = checked.semantic.into_scoping();
    if scoping.root_unresolved_references().contains_key("require") {
        return Err(source.error("NB2005", "Expected a native ES module"));
    }
    let options = TransformOptions::from_target("es2022").expect("fixed ES target");
    let transformed = Transformer::new(&arena, Path::new(&source.origin.file), &options)
        .build_with_scoping(scoping, &mut program);
    if let Some(e) = transformed.diagnostics.first() {
        return Err(problem(source, e));
    }
    let mut imports = Imports {
        ast: AstBuilder::from_program(&arena, &program),
        source,
        link,
        error: None,
    };
    imports.visit_program(&mut program);
    if let Some(e) = imports.error {
        return Err(e);
    }
    let mut printer = Codegen::new();
    if minify {
        let result = Minifier::new(MinifierOptions::default()).minify(&arena, &mut program);
        printer = printer
            .with_options(CodegenOptions {
                minify: true,
                comments: CommentOptions::disabled(),
                ..Default::default()
            })
            .with_scoping(result.scoping);
    }
    Ok(printer.build(&program).code.into_bytes())
}

struct CssLinks<'a> {
    text: &'a str,
    link: &'a mut Link<'a>,
}

impl<'i> Visitor<'i> for CssLinks<'_> {
    type Error = Box<Diagnostic>;
    fn visit_types(&self) -> VisitTypes {
        VisitTypes::RULES | VisitTypes::URLS
    }
    fn visit_rule(&mut self, rule: &mut CssRule<'i>) -> CompileResult<()> {
        if let CssRule::Import(import) = rule {
            (self.link)(
                &import.url,
                self.text.find(import.url.as_ref()).unwrap_or(0),
            )?;
        }
        rule.visit_children(self)
    }
    fn visit_url(&mut self, url: &mut Url<'i>) -> CompileResult<()> {
        (self.link)(&url.url, self.text.find(url.url.as_ref()).unwrap_or(0))?;
        Ok(())
    }
}

pub fn css(source: &Location, minify: bool, link: Option<&mut Link<'_>>) -> CompileResult<Vec<u8>> {
    let text = &source.origin.input;
    let mut sheet = StyleSheet::parse(
        text,
        ParserOptions {
            filename: source.origin.file.clone(),
            ..Default::default()
        },
    )
    .map_err(|e| {
        let mut at = source.clone();
        if let Some(loc) = &e.loc {
            at.offset = text
                .split_inclusive('\n')
                .take(loc.line as usize)
                .map(str::len)
                .sum();
        }
        at.error("NB2005", e.to_string())
    })?;
    // Local styles retain their relative URLs. The embedded UI is self-contained.
    let bundled = link.is_none();
    if let Some(link) = link {
        sheet.visit(&mut CssLinks { text, link })?;
    } else {
        sheet.visit(&mut CssLinks {
            text,
            link: &mut |url, _| {
                Err(source.error("NB2005", format!("Unexpected resource in UI styles: {url}")))
            },
        })?;
    }
    // UI bundles run the declaration pass independently of printer whitespace.
    if minify || bundled {
        sheet
            .minify(MinifyOptions::default())
            .map_err(|e| source.error("NB2005", e.to_string()))?;
    }
    let result = sheet
        .to_css(PrinterOptions {
            minify,
            ..Default::default()
        })
        .map_err(|e| source.error("NB2005", e.to_string()))?;
    Ok(result.code.into_bytes())
}
