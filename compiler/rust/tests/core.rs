use netbaui_compiler::{ControlOptions, HtmlMode, HtmlOptions, compile_html};
use serde_json::{Value, json};

#[test]
fn every_native_mapping_matches_the_shared_contract() {
    let fixtures: Value = serde_json::from_str(include_str!("../../tests/mappings.json")).unwrap();
    for (name, case) in fixtures.as_object().unwrap() {
        let source = case["source"].as_str().unwrap();
        let page = compile_html(source, &HtmlOptions::default()).unwrap();
        assert_eq!(page.html, case["html"], "{name}");
        assert_eq!(
            serde_json::to_value(page).unwrap(),
            json!({
                "html":case["html"],
                "actions":case.get("actions").cloned().unwrap_or(json!([])),
                "options":case.get("options").cloned().unwrap_or(json!({})),
                "warnings":[],
            }),
            "{name}"
        );
        let invalid = source.replacen(&format!("<nb-{name}"), &format!("<nb-{name} invalid"), 1);
        assert_eq!(
            compile_html(&invalid, &HtmlOptions::default())
                .unwrap_err()
                .code,
            "NB1002",
            "{name}"
        );
    }
}

#[test]
fn generated_ids_and_exports_are_page_local_and_ordered() {
    let source = r#"<nb-select id="z" searchable></nb-select><nb-table id="a" pagination><nb-column field="area" sortable></nb-column></nb-table><nb-button open="edit">Edit</nb-button><nb-dialog id="edit" title="Edit"></nb-dialog><i id="nb-1"></i>"#;
    let page = compile_html(source, &HtmlOptions::default()).unwrap();
    assert_eq!(page.options[0].0, "zOptions");
    assert_eq!(page.options[1].0, "aOptions");
    assert!(matches!(
        page.options[1].1,
        ControlOptions::Table {
            pagination: true,
            ..
        }
    ));
    assert_eq!(page.actions[0].id, "nb-3");
    assert!(page.html.contains("aria-labelledby=\"nb-2\""));
    assert_eq!(compile_html(source, &HtmlOptions::default()).unwrap(), page);
}

#[test]
fn diagnostics_keep_original_positions_and_do_not_scan_inert_content() {
    for (source, column) in [
        ("茶🌿<nb-input/>", 4),
        ("<nb-card><nb-card>A</nb-card>", 1),
        ("<table><nb-button></nb-button></table>", 8),
        ("<select><nb-button></nb-button></select>", 9),
        ("<template><nb-input></nb-input></template>", 11),
        ("<svg><nb-tag></nb-tag></svg>", 6),
        ("<form><form></form></form>", 7),
    ] {
        let error = compile_html(source, &HtmlOptions::default()).unwrap_err();
        assert_eq!(
            (error.code, error.line, error.column),
            ("NB1004", 1, column),
            "{source}"
        );
    }
    let opt = HtmlOptions {
        strict: false,
        html_mode: HtmlMode::Compact,
        ..Default::default()
    };
    let page = compile_html(
        "<template><div id=\"a\" data-nb-tabs></div></template>\n<nb-new></nb-new>",
        &opt,
    )
    .unwrap();
    assert_eq!(page.warnings[0].line, 2);
    assert_eq!(page.warnings[0].code, "NB1001");
    assert!(page.actions.is_empty());
    assert!(page.html.contains("id=\"a\""));
}

#[test]
fn limits_are_checked_before_compaction_and_on_deep_input() {
    let opt = HtmlOptions {
        max_bytes: 37,
        html_mode: HtmlMode::Compact,
        ..Default::default()
    };
    assert_eq!(
        compile_html("<nb-button></nb-button>", &opt)
            .unwrap_err()
            .code,
        "NB2004"
    );
    assert_eq!(
        compile_html(&"<div>".repeat(201), &HtmlOptions::default())
            .unwrap_err()
            .code,
        "NB2004"
    );
}

#[test]
fn sample_layout_projects_content_and_fallbacks() {
    let opt = HtmlOptions {
        cwd: std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../examples/src"),
        filename: "pages/static/index.html".into(),
        ..Default::default()
    };
    let page = compile_html(
        include_str!("../../examples/src/pages/static/index.html"),
        &opt,
    )
    .unwrap();
    assert!(page.html.contains("120 ha"));
    assert!(page.html.contains("Updated in June"));
    assert!(page.html.contains("href=\"./about.html\""));
    assert!(!page.html.contains("<nb-"));
    assert!(page.actions.is_empty());
}

#[test]
fn nested_components_within_the_document_limit_render() {
    let source = "<nb-card>".repeat(199) + "A" + &"</nb-card>".repeat(199);
    let page = compile_html(&source, &HtmlOptions::default()).unwrap();
    assert_eq!(page.html.matches("<section").count(), 199);
}

#[test]
fn included_markup_cannot_bypass_the_nesting_limit() {
    let opt = HtmlOptions {
        cwd: std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../examples/src"),
        ..Default::default()
    };
    let source = "<div>".repeat(199)
        + r#"<nb-include src="layouts/header.html"></nb-include>"#
        + &"</div>".repeat(199);
    let error = compile_html(&source, &opt).unwrap_err();
    assert_eq!(error.code, "NB2004");
    assert_eq!(error.file, "layouts/header.html");
}

#[test]
fn file_boundaries_do_not_count_as_element_levels() {
    use std::fs;

    let cwd = std::env::temp_dir().join(format!("netbaui-html-{}", std::process::id()));
    fs::create_dir(&cwd).unwrap();
    let options = HtmlOptions {
        depth: 128,
        cwd: cwd.clone(),
        ..Default::default()
    };
    for i in 1..127 {
        let source = format!(r#"<nb-use src="{}.html"></nb-use>"#, i + 1);
        fs::write(cwd.join(format!("{i}.html")), source).unwrap();
    }
    let source = "<nb-card>".repeat(198) + "<nb-tag>ok</nb-tag>" + &"</nb-card>".repeat(198);
    fs::write(cwd.join("127.html"), source).unwrap();
    let result = compile_html(r#"<nb-use src="1.html"></nb-use>"#, &options);
    fs::remove_dir_all(cwd).unwrap();
    assert!(
        result
            .unwrap()
            .html
            .contains(r#"<span class="nb-tag">ok</span>"#)
    );
}
