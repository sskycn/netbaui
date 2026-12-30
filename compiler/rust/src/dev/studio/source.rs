//! Locate editable spans without generating a new document. SWC may repair
//! markup internally, so only offer ranges verified against literal source.
//! All edits still pass through the regular staged project and review queue.
use super::{
    Result,
    store::{Plan, Workspace, hash},
};
use netbaui_compiler::ProjectOptions;
use serde::Deserialize;
use serde_json::{Value, json};
use swc_html_ast::{Child, Namespace};
use swc_html_parser::{parse_file_as_document, parser::ParserConfig};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Open {
    entry: String,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Edit {
    entry: String,
    revision: String,
    digest: String,
    text: String,
}

fn verified(ws: &Workspace, body: &[u8]) -> Result<(Edit, String)> {
    let edit: Edit = serde_json::from_slice(body).map_err(|_| "缺少页面版本或源码")?;
    if edit.text.len() > 4 * 1024 * 1024 || edit.text.contains('\0') {
        return Err("页面过大或包含无效字符".into());
    }
    let before = ws.handwritten(&edit.entry)?;
    if ws.revision != edit.revision || hash(&before) != edit.digest {
        return Err("项目或页面已被修改，草稿已保留。请先另存草稿，重新打开后合并".into());
    }
    Ok((edit, before))
}

pub(super) fn review(ws: &Workspace, options: &ProjectOptions, body: &[u8]) -> Result<Plan> {
    let (edit, before) = verified(ws, body)?;
    if edit.text.trim().is_empty() && !before.trim().is_empty() {
        return Err("不允许清空整个页面，草稿已保留".into());
    }
    let mut plan = ws.empty_plan()?;
    plan.patch(ws, &edit.entry, before, edit.text)?;
    if !plan.changes.is_empty() {
        ws.check_staged(&plan, options)?;
    }
    Ok(plan)
}

pub(super) fn inspect(ws: &Workspace, body: &[u8], scan: bool) -> Result<Value> {
    let (entry, text) = if scan {
        let (edit, _) = verified(ws, body)?;
        (edit.entry, edit.text)
    } else {
        let open: Open = serde_json::from_slice(body).map_err(|_| "请选择页面")?;
        let text = ws.handwritten(&open.entry)?;
        (open.entry, text)
    };
    let mut value = outline(&text, entry.to_ascii_lowercase().ends_with(".nbhtml"))?;
    if !scan {
        value["digest"] = json!(hash(&text));
        value["revision"] = json!(ws.revision);
        value["text"] = Value::String(text);
    }
    Ok(value)
}

pub(super) fn parse(
    raw: &str,
    template: bool,
) -> Result<(
    swc_html_ast::Document,
    impl Fn(swc_common::BytePos) -> usize,
)> {
    let mut html = raw.trim_start_matches('\u{feff}');
    if template && html.lines().next() == Some("---") {
        let mut lines = html.split_inclusive('\n');
        lines.next();
        if lines.any(|line| line.trim_end() == "---") {
            html = &html[html.len() - lines.map(str::len).sum::<usize>()..];
        }
    }
    let cm = swc_common::SourceMap::default();
    let file = cm.new_source_file(swc_common::FileName::Anon.into(), html.to_owned());
    let tree = parse_file_as_document(&file, ParserConfig::default(), &mut vec![])
        .map_err(|_| "无法定位页面元素")?;
    let base = raw.len() - file.src.len();
    let offset =
        move |pos: swc_common::BytePos| base + pos.0.saturating_sub(file.start_pos.0) as usize;
    Ok((tree, offset))
}

// The canvas deliberately treats slots as opaque. A portable fragment needs
// their public names and a full scan of the fallback children instead.
pub(super) fn fragment(text: &str) -> Result<Value> {
    const UNSUPPORTED: &str = "仅支持独立的静态片段，脚本和链接请在源码中逐项审阅";
    if text.is_empty() || text.len() > 256 * 1024 {
        return Err("片段不能为空或超过 256 KiB".into());
    }
    let (doc, _) = parse(text, false)?;
    let mut pending = doc.children.iter().collect::<Vec<_>>();
    let mut slots = Vec::new();
    while let Some(node) = pending.pop() {
        let Child::Element(el) = node else { continue };
        let tag = el.tag_name.as_ref();
        if el.namespace != Namespace::HTML
            || matches!(
                tag,
                "script"
                    | "iframe"
                    | "object"
                    | "embed"
                    | "style"
                    | "link"
                    | "base"
                    | "meta"
                    | "form"
                    | "template"
                    | "noscript"
                    | "nb-use"
                    | "nb-layout"
                    | "nb-include"
                    | "xmp"
                    | "plaintext"
                    | "noembed"
                    | "title"
                    | "frameset"
                    | "frame"
            )
            || (matches!(tag, "html" | "head" | "body") && !el.span.is_dummy())
            || el.attributes.iter().any(|a| {
                let k = a.name.as_ref();
                k.starts_with("on")
                    || matches!(
                        k,
                        "src"
                            | "href"
                            | "srcset"
                            | "style"
                            | "action"
                            | "formaction"
                            | "poster"
                            | "is"
                            | "background"
                            | "srcdoc"
                    )
            })
        {
            return Err(UNSUPPORTED.into());
        }
        if tag == "nb-slot" {
            let name = el
                .attributes
                .iter()
                .find(|a| a.name == "name")
                .and_then(|a| a.value.as_deref())
                .unwrap_or("default");
            if name.is_empty()
                || !name
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
            {
                return Err(UNSUPPORTED.into());
            }
            slots.push(name);
        }
        pending.extend(&el.children);
    }
    Ok(json!(slots))
}

fn outline(raw: &str, template: bool) -> Result<Value> {
    let (tree, offset) = parse(raw, template)?;
    let mut pending: Vec<_> = tree
        .children
        .iter()
        .rev()
        .map(|node| (node, None))
        .collect();
    let mut previous = None;
    let mut blocks = vec![];
    let mut targets = vec![];
    // SWC may synthesize the body or extend its span to include </html>.
    // Only consume actual suffix tags, never a lookalike in script text.
    let before_end = |end: usize, tag: &str| {
        let (before, close) = raw[..end].trim_end().rsplit_once("</")?;
        close
            .strip_suffix('>')?
            .trim_end()
            .eq_ignore_ascii_case(tag)
            .then_some(before.len())
    };
    let end = before_end(raw.len(), "html").unwrap_or(raw.len());
    let insert = before_end(end, "body")
        .or_else(|| before_end(end, "nb-layout"))
        .unwrap_or(end);
    let dynamic = |s: &str| s.contains("{{nb:") || (template && s.contains(['@', '{', '}']));
    while let Some((node, parent)) = pending.pop() {
        let Child::Element(e) = node else { continue };
        let tag = e.tag_name.as_ref();
        if e.namespace != Namespace::HTML
            || matches!(
                tag,
                "script"
                    | "style"
                    | "template"
                    | "noscript"
                    | "iframe"
                    | "textarea"
                    | "xmp"
                    | "noembed"
                    | "plaintext"
            )
        {
            continue;
        }
        pending.extend(
            e.children
                .iter()
                .rev()
                .map(|child| (child, Some(e.span.lo))),
        );
        if e.span.is_dummy() {
            continue;
        }
        let start = offset(e.span.lo);
        let end = offset(e.span.hi);
        if tag == "body" || raw.get(start..end).is_none() {
            continue;
        }
        let at = start + tag.len() + 1;
        if !raw
            .get(start..at)
            .is_some_and(|s| s.starts_with('<') && s[1..].eq_ignore_ascii_case(tag))
            || !raw
                .as_bytes()
                .get(at)
                .is_some_and(|b| b.is_ascii_whitespace() || matches!(b, b'/' | b'>'))
        {
            continue;
        }
        let mut attrs = json!({});
        for attr in &e.attributes {
            let key = attr.name.as_ref();
            let value = attr.value.as_deref().unwrap_or_default();
            if key == "id"
                && matches!(
                    tag,
                    "dialog"
                        | "nb-dialog"
                        | "nb-drawer"
                        | "nb-popover"
                        | "nb-dropdown"
                        | "nb-collapse"
                )
                && value.starts_with(|c: char| c.is_ascii_alphabetic() || c == '_')
                && value
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-'))
            {
                targets.push(json!([value, tag]));
            }
            if matches!(tag, "nb-use" | "nb-layout") {
                // Only existing literal parameters. Keep identity, paths and
                // executable attributes under direct source control.
                if attr.value.is_none()
                    || !key.starts_with(|c: char| c.is_ascii_lowercase())
                    || !key.bytes().all(|b| {
                        b.is_ascii_lowercase() || b.is_ascii_digit() || matches!(b, b'_' | b'-')
                    })
                    || key.starts_with("on")
                    || matches!(
                        key,
                        "id" | "src"
                            | "href"
                            | "srcdoc"
                            | "style"
                            | "slot"
                            | "class"
                            | "action"
                            | "formaction"
                    )
                {
                    continue;
                }
            } else if !matches!(
                key,
                "title"
                    | "alt"
                    | "placeholder"
                    | "aria-label"
                    | "variant"
                    | "size"
                    | "open"
                    | "close"
                    | "label"
                    | "disabled"
                    | "checked"
                    | "required"
                    | "readonly"
                    | "help"
                    | "columns"
                    | "gap"
            ) {
                continue;
            }
            let lo = offset(attr.span.lo);
            let hi = offset(attr.span.hi);
            if lo >= at && hi <= end && raw.get(lo..hi).is_some_and(|s| !dynamic(s)) {
                attrs[key] = json!({"start":lo,"end":hi,"value":value});
            } else {
                attrs[key] = Value::Null;
            }
        }
        let mut text = Value::Null;
        if let [Child::Text(t)] = &e.children[..] {
            let lo = offset(t.span.lo);
            let hi = offset(t.span.hi);
            if lo > at
                && hi < end
                && !t.data.trim().is_empty()
                && raw
                    .get(lo..hi)
                    .is_some_and(|s| !s.contains('<') && !dynamic(s))
                && raw[hi..end].starts_with("</")
            {
                text = json!({"start":lo,"end":hi,"value":t.data.as_ref()});
            }
        }
        if !text.is_null()
            || tag.starts_with("nb-")
            || matches!(tag, "img" | "input" | "button" | "a")
            || attrs.as_object().is_some_and(|a| !a.is_empty())
        {
            if blocks.len() >= 1000 {
                break;
            }
            // A move exchanges two literal siblings. Never cross a comment,
            // a directive, a nested block or an unrecognized element.
            let movable = !text.is_null()
                && matches!(
                    tag,
                    "p" | "h1"
                        | "h2"
                        | "h3"
                        | "h4"
                        | "h5"
                        | "h6"
                        | "nb-button"
                        | "nb-badge"
                        | "nb-tag"
                        | "nb-alert"
                )
                && !dynamic(&raw[start..end])
                && before_end(end, tag).is_some();
            let follows = movable
                && previous.is_some_and(|(owner, hi)| {
                    owner == parent
                        && raw
                            .get(hi..start)
                            .is_some_and(|gap| gap.bytes().all(|b| b.is_ascii_whitespace()))
                });
            previous = movable.then_some((parent, end));
            // Require an explicit closing tag. Never infer a child insertion
            // point in a slot, template expression or implicitly closed node.
            let child = if matches!(
                tag,
                "nb-stack"
                    | "nb-grid"
                    | "nb-flex"
                    | "nb-container"
                    | "nb-card"
                    | "nb-dialog"
                    | "nb-drawer"
                    | "nb-collapse"
            ) {
                before_end(end, tag).filter(|&pos| pos > at && !dynamic(&raw[start..end]))
            } else {
                None
            };
            blocks.push(json!({"child":child,"tag":tag,"start":start,"end":end,"at":at,"attrs":attrs,"text":text,"follows":follows}));
        }
    }
    Ok(json!({"blocks":blocks,"targets":targets,"insert":insert}))
}
