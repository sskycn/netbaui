//! A flat SWC tree with verified UTF-8 offsets into the original source.
use super::{Result, source};
use serde_json::{Value, json};
use swc_html_ast::{Child, Namespace};

fn opening(raw: &str, at: usize) -> Option<usize> {
    let mut quote = None;
    for (pos, c) in raw.get(at..)?.char_indices() {
        match quote {
            Some(q) if q == c => quote = None,
            Some(_) => (),
            None if matches!(c, '"' | '\'') => quote = Some(c),
            None if c == '>' => return Some(at + pos + 1),
            None if c == '<' => return None,
            _ => (),
        }
    }
    None
}

fn close(raw: &str, tag: &str) -> Option<usize> {
    let (before, end) = raw.trim_end().rsplit_once("</")?;
    end.strip_suffix('>')?
        .trim_end()
        .eq_ignore_ascii_case(tag)
        .then_some(before.len())
}

fn dynamic(s: &str, template: bool) -> bool {
    s.contains("{{")
        || s.contains("<%")
        || s.contains("${")
        || (template && s.contains(['@', '{', '}']))
}

pub(super) fn scan(raw: &str, template: bool) -> Result<Value> {
    let (doc, offset) = source::parse(raw, template)?;
    let mut pending: Vec<_> = doc
        .children
        .iter()
        .rev()
        .map(|n| (n, None::<usize>, false))
        .collect();
    let mut nodes: Vec<Value> = vec![];
    let mut ids = vec![];
    let mut styles = vec![];
    let mut links = vec![];
    let mut head = None;
    let mut root = None;
    let mut body = json!({});
    let mut html = json!({});
    let mut body_seen = false;
    let mut fragment = true;
    let mut blocked = template
        && raw.trim_start_matches('\u{feff}').lines().next() == Some("---")
        && !raw.lines().skip(1).any(|line| line.trim_end() == "---");
    while let Some((child, parent, in_head)) = pending.pop() {
        if nodes.len() >= 5000 {
            return Err("元素超过 5000，请使用源码模式".into());
        }
        let Child::Element(el) = child else {
            if let Child::Text(t) = child
                && !in_head
                && !t.data.is_empty()
            {
                nodes.push(json!({"parent":parent,"value":t.data.as_ref()}));
            } else if let Some(p) = parent {
                nodes[p]["locked"] = json!(true);
            }
            continue;
        };
        let tag = el.tag_name.as_ref();
        let start = offset(el.span.lo);
        let end = offset(el.span.hi);
        let at = start + tag.len() + 1;
        let literal = !el.span.is_dummy()
            && raw
                .get(start..at)
                .is_some_and(|s| s.starts_with('<') && s[1..].eq_ignore_ascii_case(tag))
            && raw
                .as_bytes()
                .get(at)
                .is_some_and(|c| c.is_ascii_whitespace() || matches!(c, b'>' | b'/'));
        let inner = literal.then(|| opening(raw, at)).flatten();
        let mut attrs = json!({});
        let mut unsafe_open = false;
        if let Some(inner) = inner {
            unsafe_open = dynamic(&raw[start..inner], template);
            let mut cursor = at;
            for a in &el.attributes {
                let key = a.name.as_ref();
                let lo = offset(a.span.lo);
                let hi = offset(a.span.hi);
                let value = a.value.as_deref().unwrap_or_default();
                if raw
                    .get(cursor..lo)
                    .is_none_or(|s| s.is_empty() || !s.trim().is_empty())
                    || attrs.get(key).is_some()
                    || lo < at
                    || hi >= inner
                    || raw.get(lo..hi).is_none_or(|s| {
                        !s.get(..key.len())
                            .is_some_and(|k| k.eq_ignore_ascii_case(key))
                    })
                {
                    unsafe_open = true;
                } else {
                    attrs[key] = json!({"start":lo,"end":hi,"value":value});
                }
                cursor = hi;
            }
            // Reject any unaccounted input left by parser recovery.
            if raw
                .get(cursor..inner)
                .is_none_or(|s| !matches!(s.trim(), ">" | "/>"))
            {
                unsafe_open = true;
            }
        }
        if let Some(id) = attrs["id"]["value"].as_str().filter(|v| !v.is_empty()) {
            ids.push(id.to_owned());
        }
        let mut stop = raw.get(..end).and_then(|s| close(s, tag));
        if tag == "body" && literal && stop.is_none() {
            stop = close(&raw[..close(raw, "html").unwrap_or(raw.len())], "body");
        }
        let mut next = parent;
        if matches!(tag, "html" | "head" | "body") {
            if literal {
                fragment = false;
            }
            if tag == "html" {
                html = attrs.clone();
            }
            if tag == "head" && inner.is_some_and(|lo| stop.is_some_and(|hi| hi >= lo)) {
                head = stop;
            }
            if tag == "body" {
                body_seen = true;
                body = attrs;
                if inner.is_some_and(|at| stop.is_some_and(|s| s >= at)) {
                    root = stop;
                }
            }
        } else if tag == "link" && attrs["rel"]["value"] == "stylesheet" {
            if let Some(href) = attrs["href"]["value"].as_str()
                && attrs.get("disabled").is_none()
            {
                links.push(json!({"href":href,"at":start,"media":attrs["media"]["value"]}));
            }
            continue;
        } else if tag == "style" {
            if let (Some(lo), Some(hi)) = (inner, stop)
                && let Some(css) = raw.get(lo..hi)
            {
                styles
                    .push(json!({"start":lo,"end":hi,"text":css,"plain":el.attributes.is_empty(),"media":attrs["media"]["value"]}));
            }
            if let Some(p) = parent {
                nodes[p]["locked"] = json!(true);
            }
            continue;
        } else if in_head || !body_seen {
            continue;
        } else {
            let void = matches!(
                tag,
                "area"
                    | "base"
                    | "br"
                    | "col"
                    | "embed"
                    | "hr"
                    | "img"
                    | "input"
                    | "link"
                    | "meta"
                    | "param"
                    | "source"
                    | "track"
                    | "wbr"
            );
            let opaque = el.namespace != Namespace::HTML
                || matches!(
                    tag,
                    "script"
                        | "template"
                        | "noscript"
                        | "iframe"
                        | "xmp"
                        | "noembed"
                        | "plaintext"
                        | "object"
                        | "embed"
                        | "base"
                        | "meta"
                        | "nb-include"
                        | "nb-use"
                        | "nb-slot"
                );
            let complete = inner.is_some_and(|lo| {
                if void {
                    lo == end
                } else {
                    stop.is_some_and(|s| s >= lo)
                }
            }) && raw.get(start..end).is_some();
            let invalid = unsafe_open || !complete || opaque;
            if !complete && !el.span.is_dummy() && !opaque {
                blocked = true;
            }
            let protected = unsafe_open
                || !complete
                || el.attributes.iter().any(|a| a.name.starts_with("on"))
                || tag == "nb-layout"
                || raw.get(start..end).is_none_or(|s| dynamic(s, template));
            let locked = protected || opaque;
            let mut text = Value::Null;
            if let (false, Some(lo), Some(hi)) = (invalid, inner, stop)
                && let Some(s) = raw.get(lo..hi)
                && !s.contains('<')
                && !dynamic(s, template)
                && !matches!(tag, "textarea" | "nb-textarea")
            {
                let value = match el.children.as_slice() {
                    [Child::Text(t)] => Some(t.data.as_ref()),
                    [] if s.is_empty() => Some(""),
                    _ => None,
                };
                if let Some(value) = value {
                    text = json!({"start":lo,"end":hi,"value":value});
                }
            }
            next = Some(nodes.len());
            nodes.push(json!({"tag":tag,"parent":parent,"start":start,"at":at,"end":end,
                "staticTag":complete && !unsafe_open,"inner":inner,"close":stop,"attrs":attrs,"text":text,"locked":locked,"invalid":invalid}));
            if opaque {
                // A literal instance is a reference. Copy it without allowing
                // structural edits to its source or the surrounding container.
                if tag == "nb-use"
                    && el.namespace == Namespace::HTML
                    && !protected
                    && attrs["src"]["value"].is_string()
                    && el
                        .children
                        .iter()
                        .all(|child| matches!(child, Child::Text(_)))
                {
                    nodes.last_mut().unwrap()["copyOnly"] = json!(true);
                }
                // Descendants cannot be edited, but their IDs still occupy
                // the document namespace (e.g. a gradient inside an SVG).
                let mut hidden = el.children.iter().collect::<Vec<_>>();
                while let Some(descendant) = hidden.pop() {
                    let Child::Element(child) = descendant else {
                        continue;
                    };
                    for a in &child.attributes {
                        if a.name == "id"
                            && let Some(v) = &a.value
                            && !v.is_empty()
                        {
                            ids.push(v.to_string());
                        }
                    }
                    hidden.extend(child.children.iter());
                }
                continue;
            }
        }
        pending.extend(
            el.children
                .iter()
                .rev()
                .map(|n| (n, next, in_head || tag == "head")),
        );
    }
    // Reject repaired sibling ordering. An opaque descendant also protects
    // its ancestors from structural edits without locking adjacent elements.
    let mut ends = vec![0; nodes.len() + 1];
    for n in 0..nodes.len() {
        if !nodes[n]["tag"].is_string() {
            continue;
        }
        let parent = nodes[n]["parent"].as_u64().map(|p| p as usize);
        let start = nodes[n]["start"].as_u64().unwrap();
        let end = nodes[n]["end"].as_u64().unwrap();
        let slot = parent.unwrap_or(nodes.len());
        if nodes[n]["invalid"] == false
            && (start < ends[slot]
                || parent.is_some_and(|p| {
                    nodes[p]["inner"].as_u64().is_some_and(|v| v > start)
                        || nodes[p]["close"].as_u64().is_some_and(|v| v < end)
                }))
        {
            blocked = true;
        }
        ends[slot] = end;
    }
    for n in (0..nodes.len()).rev() {
        if nodes[n]["locked"] == true
            && let Some(p) = nodes[n]["parent"].as_u64()
        {
            let p = p as usize;
            if nodes[p]["locked"] != true || nodes[p]["copyOnly"] == true {
                nodes[p]["copyOnly"] = json!(nodes[n]["copyOnly"] == true);
            }
            nodes[p]["locked"] = json!(true);
        }
    }
    if fragment && !blocked {
        let mut layouts = nodes
            .iter()
            .filter(|n| n["parent"].is_null() && n["tag"] == "nb-layout");
        root = match layouts.next() {
            Some(n) if layouts.next().is_none() && n["invalid"] == false => {
                n["close"].as_u64().map(|pos| pos as usize)
            }
            Some(_) => None,
            None => Some(raw.len()),
        };
    }
    Ok(
        json!({"nodes":nodes,"ids":ids,"html":html,"head":head,"root":root,"body":body,"links":links,"styles":styles,"blocked":blocked}),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn literal_offsets_and_protected_regions() {
        let raw = "\u{feff}---\r\ntitle: 示例\r\n---\n<section id='中'><p>你 &amp; 我</p><!--note--><b>@data</b></section>";
        let doc = scan(raw, true).unwrap();
        let nodes = doc["nodes"].as_array().unwrap();
        let get = |tag: &str| nodes.iter().find(|n| n["tag"] == tag).unwrap();
        let range = |v: &Value| {
            &raw[v["start"].as_u64().unwrap() as usize..v["end"].as_u64().unwrap() as usize]
        };
        assert_eq!(range(&get("section")["attrs"]["id"]), "id='中'");
        assert_eq!(range(&get("p")["text"]), "你 &amp; 我");
        assert_eq!(get("section")["locked"], true);
        assert!(get("b")["text"].is_null());
        assert_eq!(doc["blocked"], false);
    }

    #[test]
    fn fragments_use_real_container_boundaries_and_reject_ambiguous_properties() {
        let raw = "<nb-layout src='../layouts/site.html'><p>Hi</p></nb-layout>\n";
        let doc = scan(raw, false).unwrap();
        assert_eq!(doc["root"], raw.find("</nb-layout>").unwrap());
        assert_eq!(
            scan("<p id='a' id='b'>Hi</p>", false).unwrap()["nodes"][0]["invalid"],
            true
        );
        assert_eq!(
            scan("---\ntitle: missing\n<h1>X</h1>", true).unwrap()["blocked"],
            true
        );
    }

    #[test]
    fn copy_literal_instances_without_weakening_other_locks() {
        let instance = "<nb-use src='part.html'></nb-use>";
        let doc = scan(&format!("<div>{instance}{instance}</div>"), false).unwrap();
        for node in doc["nodes"].as_array().unwrap() {
            assert_eq!(node["locked"], true);
            assert_eq!(node["copyOnly"], true);
        }
        for unsafe_child in [
            "<script></script>",
            "<i onclick='f()'></i>",
            "<nb-use src='{{file}}'></nb-use>",
            "<nb-use src='x'><b>slot</b></nb-use>",
            "<style></style>",
        ] {
            for body in [
                format!("{unsafe_child}{instance}"),
                format!("{instance}{unsafe_child}"),
            ] {
                let doc = scan(&format!("<div>{body}</div>"), false).unwrap();
                assert_ne!(doc["nodes"][0]["copyOnly"], true, "{body}");
            }
        }
    }

    #[test]
    fn real_body_and_head_boundaries() {
        let raw = "<!doctype html>\n<html><head><title>hi</title></head><body><img src='a'><p>X</p></body></html>\n";
        let doc = scan(raw, false).unwrap();
        assert_eq!(doc["head"], raw.find("</head>").unwrap(), "{doc}");
        assert_eq!(doc["root"], raw.find("</body>").unwrap(), "{doc}");
        assert_eq!(doc["blocked"], false, "{doc}");
        assert!(scan("<div>broken", false).unwrap()["blocked"] == true);
    }
}
