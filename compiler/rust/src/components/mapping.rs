use crate::CompileResult;
use crate::html::{Node, contains};

const GLOBAL: &str = "id class title style lang dir hidden inert tabindex role accesskey autofocus draggable translate spellcheck contenteditable";
const FIELD: &str = "name disabled required form autocomplete";
const BOOLEAN: &str = "disabled hidden required readonly checked multiple autofocus inert open close vertical block dot fluid backdrop sticky enhance formnovalidate novalidate pagination sortable searchable selected";
const PLACEMENT: &str = "top bottom left right bottom-start bottom-end top-start top-end";

// Component name, native tag, forwarded attributes, consumed attributes.
// All fields additionally accept FIELD and the three descriptive attributes.
#[rustfmt::skip]
const MAPPINGS: &[(&str,&str,&str,&str)] = &[
    ("button","button","type disabled name value form formmethod formaction formnovalidate formtarget formenctype","variant size open close block"),
    ("input","input","type value placeholder readonly min max step minlength maxlength checked multiple accept pattern list inputmode capture","size"),
    ("textarea","textarea","placeholder readonly minlength maxlength rows cols wrap","size"),
    ("select","select","multiple","size searchable"),
    ("checkbox","input","value checked",""),
    ("radio","input","value checked",""),
    ("switch","input","value checked",""),
    ("card","section","","title"),
    ("tag","span","","variant"),
    ("badge","span","","variant dot"),
    ("alert","div","","variant"),
    ("divider","hr","","vertical"),
    ("container","div","","fluid"),
    ("grid","div","","columns gap"),
    ("flex","div","","gap"),
    ("stack","div","","gap"),
    ("dialog","dialog","open","title size backdrop"),
    ("drawer","dialog","open","title placement backdrop"),
    ("dropdown","div","","label placement"),
    ("popover","div","","label placement"),
    ("tooltip","button","disabled","text placement"),
    ("tabs","div","","label activation orientation"),
    ("collapse","details","open name","title"),
    ("accordion","div","","multiple"),
    ("app","div","","enhance"),
    ("header","header","","sticky"),
    ("sidebar","aside","",""),
    ("menu","nav","","label enhance"),
    ("breadcrumb","nav","","label"),
    ("page-header","header","","title"),
    ("form","form","action name method enctype novalidate autocomplete target",""),
    ("table","table","","row-key pagination caption"),
    ("link","a","href target rel download",""),
    ("main","main","",""),
    ("footer","footer","",""),
];

pub(super) fn words(value: &str) -> String {
    let mut seen = std::collections::HashSet::new();
    value
        .split_whitespace()
        .filter(|w| seen.insert(*w))
        .collect::<Vec<_>>()
        .join(" ")
}

pub(super) fn field(name: &str) -> bool {
    matches!(
        name,
        "input" | "textarea" | "select" | "checkbox" | "radio" | "switch"
    )
}

pub(super) fn flag(n: &Node, key: &str) -> CompileResult<bool> {
    if n.attr(key).is_some_and(|v| v.eq_ignore_ascii_case("false")) {
        return Err(n.at.error(
            "NB1002",
            format!("Remove {key} to disable a boolean attribute"),
        ));
    }
    Ok(n.has(key))
}

fn choice<'a>(n: &'a Node, key: &str, allowed: &str) -> CompileResult<Option<&'a str>> {
    let v = n.attr(key);
    if v.is_some_and(|s| !contains(allowed, s)) {
        return Err(n.at.error("NB1002", format!("Use {key} from {allowed}")));
    }
    Ok(v)
}

pub(super) fn placement(n: &Node) -> CompileResult<Option<&str>> {
    choice(n, "placement", PLACEMENT)
}

fn layout(n: &Node, out: &mut Node, classes: &mut String) -> CompileResult<()> {
    let mut style = vec![];
    if let Some(columns) = n.attr("columns") {
        if columns == "auto" {
            classes.push_str(" nb-grid-auto");
        } else if columns.is_empty()
            || columns.starts_with('0')
            || !columns.bytes().all(|b| b.is_ascii_digit())
        {
            return Err(n.at.error("NB1002", "Use a positive column count or auto"));
        } else {
            style.push(format!("--nb-grid-columns:{columns}"));
        }
    }
    if let Some(gap) = choice(n, "gap", "1 2 3 4 5 6")? {
        style.push(format!("--nb-gap:var(--nb-space-{gap})"));
    }
    if let Some(s) = n.value("style") {
        style.push(s.into());
    }
    if !style.is_empty() {
        out.set("style", style.join(";"));
    }
    Ok(())
}

fn properties(n: &Node, name: &str, out: &mut Node, classes: &mut String) -> CompileResult<()> {
    let mut add = |key: &str, value: &str| -> CompileResult<()> {
        if n.attr(key).is_some_and(|s| s != value) {
            return Err(n.at.error("NB1002", format!("Conflicting {key}")));
        }
        out.set(key, value);
        Ok(())
    };
    match name {
        "button" => {
            add(
                "type",
                choice(n, "type", "button submit reset")?.unwrap_or("button"),
            )?;
            if n.has("close") && n.has("open") {
                return Err(n.at.error("NB1002", "Choose open or close"));
            }
            if n.has("close") {
                add("data-nb-close", "")?;
            }
        }
        "link" => {
            n.required("href")?;
        }
        "checkbox" | "switch" | "radio" => {
            add("type", if name == "radio" { "radio" } else { "checkbox" })?;
            if name == "switch" {
                add("role", "switch")?;
            }
        }
        "divider" if n.has("vertical") => {
            add("aria-hidden", "true")?;
            out.tag = "span".into();
            classes.push_str(" nb-divider-vertical");
        }
        "dropdown" | "popover" => {
            add("hidden", "")?;
            if let Some(label) = n.value("label") {
                add("aria-label", label)?;
            }
        }
        "tooltip" => {
            add("type", "button")?;
            add("data-nb-tooltip", n.required("text")?)?;
            if let Some(p) = placement(n)? {
                add("data-nb-placement", p)?;
            }
        }
        "accordion" => {
            add("data-nb-accordion", "")?;
            if n.has("multiple") {
                add("data-nb-multiple", "")?;
            }
        }
        "tabs" => {
            add("data-nb-tabs", "")?;
            if let Some(a) = choice(n, "activation", "auto manual")? {
                add("data-nb-activation", a)?;
            }
            if let Some(o) = choice(n, "orientation", "horizontal vertical")? {
                add("data-nb-orientation", o)?;
            }
        }
        "menu" | "breadcrumb"
            if n.value("aria-labelledby").is_none() && n.value("aria-label").is_none() =>
        {
            let default = if name == "menu" {
                "Navigation"
            } else {
                "Breadcrumb"
            };
            add("aria-label", n.attr("label").unwrap_or(default))?;
        }
        "header" if n.has("sticky") => add("data-nb-sticky", "")?,
        _ => {}
    }
    Ok(())
}

pub(super) fn native(n: &Node, name: &str) -> CompileResult<Option<Node>> {
    let Some(&(_, tag, forward, consume)) = MAPPINGS.iter().find(|d| d.0 == name) else {
        return Ok(None);
    };
    let is_field = field(name);
    let description = |key: &str| is_field && matches!(key, "label" | "help" | "error");
    for (key, _) in &n.attrs {
        if !(contains(GLOBAL, key)
            || contains(forward, key)
            || contains(consume, key)
            || (is_field && contains(FIELD, key))
            || description(key)
            || (key.len() > 5 && (key.starts_with("aria-") || key.starts_with("data-"))))
        {
            return Err(n
                .at
                .error("NB1002", format!("Unsupported {key} on {}", n.tag)));
        }
        if contains(BOOLEAN, key) && !(name == "button" && key == "open") {
            flag(n, key)?;
        }
    }
    let mut classes = match name {
        "header" => "nb-app-header",
        "main" => "nb-app-content",
        "footer" => "nb-app-footer",
        "tooltip" => "nb-button",
        _ => &n.tag,
    }
    .to_owned();
    if let Some(size) = choice(n, "size", "sm md lg")?
        && size != "md"
    {
        classes.push_str(&format!(" {}-{size}", n.tag));
    }
    let variants = match name {
        "button" => "primary secondary outline ghost danger",
        "alert" => "success warning danger info",
        _ => "primary success warning danger info",
    };
    if let Some(variant) = choice(n, "variant", variants)? {
        classes.push_str(&format!(" {}-{variant}", n.tag));
    }
    for key in ["dot", "block", "fluid"] {
        if n.has(key) {
            classes.push_str(&format!(" {}-{key}", n.tag));
        }
    }
    let mut out = Node::new(n.at.clone(), tag);
    let styled = n.has("gap") || n.has("columns");
    if styled {
        layout(n, &mut out, &mut classes)?;
    }
    properties(n, name, &mut out, &mut classes)?;
    out.set(
        "class",
        words(&format!(
            "{classes} {}",
            n.attr("class").unwrap_or_default()
        )),
    );
    for (key, value) in &n.attrs {
        if key == "class"
            || (styled && key == "style")
            || contains(consume, key)
            || description(key)
        {
            continue;
        }
        out.set(key, value);
    }
    out.enhance = n.has("enhance");
    Ok(Some(out))
}

#[test]
fn registry_matches_shared_fixtures() {
    let fixtures: serde_json::Value =
        serde_json::from_str(include_str!("../../../tests/mappings.json")).unwrap();
    assert_eq!(MAPPINGS.len(), 35);
    let mut names = MAPPINGS.iter().map(|m| m.0).collect::<Vec<_>>();
    let mut expected = fixtures.as_object().unwrap().keys().collect::<Vec<_>>();
    names.sort_unstable();
    expected.sort_unstable();
    assert_eq!(names, expected);
}
