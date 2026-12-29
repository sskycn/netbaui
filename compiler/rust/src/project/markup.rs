//! Convert the already expanded tree directly to SWC. Only touch nodes whose
//! namespace and text semantics are known. The compatibility writer also
//! enforces exact byte accounting for documents near the configured limit.
use crate::{
    CompileResult, HtmlOptions,
    html::{self, Node},
};
use std::sync::LazyLock;
use swc_common::{DUMMY_SP as SP, GLOBALS, Globals};
use swc_html_ast::*;
use swc_html_codegen::{CodeGenerator, CodegenConfig, Emit, writer::basic::BasicHtmlWriter};
use swc_html_minifier::{
    minify_document,
    option::{
        CollapseWhitespaces, CssOptions, MinifyCssOption, MinifyJsOption, MinifyJsonOption,
        MinifyOptions, RemoveRedundantAttributes,
    },
};

pub(super) fn protected(node: &Node) -> bool {
    node.has("nonce")
        || node.has("integrity")
        || node
            .attr("http-equiv")
            .is_some_and(|v| v.eq_ignore_ascii_case("content-security-policy"))
}

fn convert(node: &Node, budget: &mut usize, comments: &mut bool) -> Option<Child> {
    // Worst-case escaped string length is six bytes per input byte.
    let overhead = node.tag.len() * 2
        + 16
        + node.text.len() * 6
        + node
            .attrs
            .iter()
            .map(|(k, v)| k.len() + 4 + v.len() * 6)
            .sum::<usize>();
    *budget = budget.checked_sub(overhead)?;
    let tag = node.tag.as_str();
    // SWC can also encounter comments in the nested document of an iframe.
    *comments |= matches!(tag, "#comment" | "iframe");
    if (node.foreign
        && (!matches!(
            tag,
            "svg"
                | "g"
                | "path"
                | "rect"
                | "circle"
                | "ellipse"
                | "line"
                | "polygon"
                | "polyline"
                | "title"
                | "desc"
        ) || node.attrs.iter().any(|(key, _)| key.contains(':'))))
        || matches!(
            tag,
            "template" | "pre" | "textarea" | "listing" | "noscript" | "plaintext"
        )
        || protected(node)
        || node.text.contains("{{")
        || node.text.contains("{%")
        || node
            .attrs
            .iter()
            .any(|(key, v)| key.starts_with("on") || v.contains("{{") || v.contains("{%"))
    {
        return None;
    }
    Some(match tag {
        "#doctype" => Child::DocumentType(DocumentType {
            span: SP,
            name: Some(node.text.as_str().into()),
            public_id: None,
            system_id: None,
            raw: None,
        }),
        "#text" => Child::Text(Text {
            span: SP,
            data: node.text.as_str().into(),
            raw: None,
        }),
        "#comment" => Child::Comment(Comment {
            span: SP,
            data: node.text.as_str().into(),
            raw: None,
        }),
        _ => Child::Element(Element {
            span: SP,
            tag_name: tag.into(),
            namespace: if node.foreign {
                Namespace::SVG
            } else {
                Namespace::HTML
            },
            is_self_closing: false,
            content: None,
            attributes: node
                .attrs
                .iter()
                .map(|(key, value)| Attribute {
                    span: SP,
                    namespace: None,
                    prefix: None,
                    name: key.as_str().into(),
                    raw_name: None,
                    value: (!value.is_empty()).then(|| value.as_str().into()),
                    raw_value: None,
                })
                .collect(),
            children: node
                .children
                .iter()
                .map(|c| convert(c, budget, comments))
                .collect::<Option<_>>()?,
        }),
    })
}

// SWC deserializes defaults and compiles its comment expressions. Only
// construct them once, and only when the document can contain comments.
type Options = MinifyOptions<CssOptions>;
static PLAIN: Options = Options {
    force_set_html5_doctype: false,
    collapse_whitespaces: CollapseWhitespaces::None,
    remove_empty_attributes: false,
    remove_empty_metadata_elements: false,
    merge_metadata_elements: false,
    normalize_attributes: false,
    minify_conditional_comments: false,
    sort_space_separated_attribute_values: false,
    minify_json: MinifyJsonOption::Bool(false),
    remove_comments: true,
    preserve_comments: None,
    remove_redundant_attributes: RemoveRedundantAttributes::Smart,
    collapse_boolean_attributes: true,
    minify_js: MinifyJsOption::Bool(true),
    minify_css: MinifyCssOption::Bool(true),
    minify_additional_scripts_content: None,
    minify_additional_attributes: None,
    sort_attributes: false,
};
static COMMENTS: LazyLock<Options> = LazyLock::new(|| Options {
    preserve_comments: Options::default().preserve_comments,
    ..PLAIN.clone()
});

#[test]
fn fixed_options_keep_swc_comment_semantics() {
    let expected = Options {
        force_set_html5_doctype: false,
        collapse_whitespaces: CollapseWhitespaces::None,
        remove_empty_attributes: false,
        remove_empty_metadata_elements: false,
        merge_metadata_elements: false,
        normalize_attributes: false,
        minify_conditional_comments: false,
        sort_space_separated_attribute_values: false,
        minify_json: MinifyJsonOption::Bool(false),
        ..Default::default()
    };
    assert_eq!(
        serde_json::to_value(&*COMMENTS).unwrap(),
        serde_json::to_value(expected).unwrap()
    );
    let root = Node::new(html::Location::project(), "#document");
    let mut doc = root.clone();
    doc.children.push(root.element(
        "iframe",
        &[("srcdoc", "<p>text<!--!keep--><!--drop--></p>")],
        vec![],
    ));
    let options = HtmlOptions::default();
    let nested = production(&doc, &options).unwrap();
    assert!(
        nested.contains("!keep") && !nested.contains("drop"),
        "{nested}"
    );
    let mut comment = Node::new(html::Location::project(), "#comment");
    comment.text = "@license example".into();
    doc.children = vec![root.element("p", &[], vec![comment])];
    assert!(
        production(&doc, &options)
            .unwrap()
            .contains("@license example")
    );
}

pub fn production(root: &Node, options: &HtmlOptions) -> CompileResult<String> {
    let mut budget = options.max_bytes;
    let mut comments = false;
    let Some(children) = root
        .children
        .iter()
        .map(|n| convert(n, &mut budget, &mut comments))
        .collect::<Option<_>>()
    else {
        return html::serialize(root, options);
    };
    let mut doc = Document {
        span: SP,
        mode: DocumentMode::NoQuirks,
        children,
    };
    GLOBALS.set(&Globals::new(), || {
        minify_document(&mut doc, if comments { &COMMENTS } else { &PLAIN })
    });
    let mut out = String::new();
    let writer = BasicHtmlWriter::new(&mut out, None, Default::default());
    CodeGenerator::new(
        writer,
        CodegenConfig {
            minify: true,
            scripting_enabled: true,
            tag_omission: Some(root.tag == "#document"),
            ..Default::default()
        },
    )
    .emit(&doc)
    .expect("writing to a String");
    if out.len() > options.max_bytes {
        return html::serialize(root, options);
    }
    Ok(out)
}

// Author code, references, forms with named controls, foreign content and
// external styles can observe generated identifiers or add classes later.
pub(super) fn closed(n: &Node) -> bool {
    !n.foreign
        && !matches!(
            n.tag.as_str(),
            "script"
                | "style"
                | "link"
                | "template"
                | "noscript"
                | "iframe"
                | "object"
                | "nb-table"
                | "nb-tabs"
                | "nb-dialog"
                | "nb-drawer"
                | "nb-popover"
                | "nb-tooltip"
                | "nb-dropdown"
                | "nb-collapse"
                | "nb-accordion"
        )
        && !n.text.contains("{{")
        && !n.text.contains("{%")
        && n.attrs.iter().all(|(key, value)| {
            !key.starts_with("on")
                && !key.starts_with("data-")
                && !key.starts_with("aria-")
                && !matches!(
                    key.as_str(),
                    "style"
                        | "contenteditable"
                        | "for"
                        | "form"
                        | "list"
                        | "headers"
                        | "href"
                        | "open"
                        | "enhance"
                        | "searchable"
                        | "usemap"
                        | "name"
                        | "popovertarget"
                        | "commandfor"
                )
                && !value.contains("{{")
                && !value.contains("{%")
        })
        && n.children.iter().all(closed)
}
