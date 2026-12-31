//! Project source references. Only splice literals that agree byte-for-byte
//! with the parser. Computed specifiers and encoded syntax stay in source.
use super::{
    Result, source,
    store::{Plan, Workspace},
    work,
};
use netbaui_compiler::Project;
use std::collections::{HashMap, HashSet};
use swc_html_ast::Child;

type Links = Vec<(usize, String)>;
fn syntax(name: &str, text: &str, base: usize, links: &mut Links) -> Result<()> {
    for (at, value) in Project::editor_links(name, text).map_err(|e| e.to_string())? {
        if text.get(at..at + value.len()) == Some(&value) {
            links.push((base + at, value));
        }
    }
    Ok(())
}
fn scan(name: &str, text: &str) -> Result<Links> {
    let mut links = vec![];
    let name = &name.to_ascii_lowercase();
    if [".md", ".xml", ".json"].iter().any(|s| name.ends_with(s)) {
        return Ok(links);
    }
    if !name.ends_with("html") && !name.ends_with(".htm") {
        syntax(name, text, 0, &mut links)?;
        return Ok(links);
    }
    let template = name.ends_with(".nbhtml");
    let (doc, offset) = source::parse(text, template)?;
    if template && text.trim_start_matches('\u{feff}').lines().next() == Some("---") {
        let mut at = 0;
        for (i, line) in text.split_inclusive('\n').enumerate() {
            if i > 0 && line.trim() == "---" {
                break;
            }
            if let Some((key, value)) = line.split_once(':')
                && matches!(key, "layout" | "model")
            {
                let value = value.trim().trim_matches(['\'', '"']);
                if !value.is_empty()
                    && let Some(pos) = line[key.len() + 1..].find(value)
                {
                    links.push((at + key.len() + 1 + pos, value.to_owned()));
                }
            }
            at += line.len();
        }
    }
    let mut pending: Vec<_> = doc.children.iter().collect();
    while let Some(child) = pending.pop() {
        let Child::Element(el) = child else { continue };
        let tag = el.tag_name.as_ref();
        if matches!(tag, "script" | "style")
            && let [Child::Text(t)] = el.children.as_slice()
        {
            let start = offset(t.span.lo);
            if let Some(content) = text.get(start..offset(t.span.hi)) {
                if tag == "style" {
                    syntax("inline.css", content, start, &mut links)?;
                } else if el
                    .attributes
                    .iter()
                    .any(|a| a.name == "type" && a.value.as_deref() == Some("module"))
                {
                    syntax("inline.js", content, start, &mut links)?;
                }
            }
        }
        for a in &el.attributes {
            let Some(value) = a.value.as_deref() else {
                continue;
            };
            if value.is_empty() || value.contains(['{', '}']) || (template && value.contains('@')) {
                continue;
            }
            let start = offset(a.span.lo);
            let Some(attr) = text.get(start..offset(a.span.hi)) else {
                continue;
            };
            let Some((_, tail)) = attr.split_once('=') else {
                continue;
            };
            let raw = tail.trim_start().trim_matches(['\'', '"']);
            if raw != value {
                continue;
            }
            let pos = start + attr.len() - tail.trim_start().len()
                + usize::from(tail.trim_start().starts_with(['\'', '"']));
            match a.name.as_ref() {
                "src" | "href" | "poster" | "action" | "formaction" => {
                    links.push((pos, value.to_owned()))
                }
                "srcset" if !value.contains("data:") => {
                    let mut p = pos;
                    for field in value.split_inclusive(',') {
                        if let Some(url) =
                            field.trim_end_matches(',').split_ascii_whitespace().next()
                        {
                            links
                                .push((p + field.len() - field.trim_start().len(), url.to_owned()));
                        }
                        p += field.len();
                    }
                }
                "style" => {
                    let mut urls = vec![];
                    syntax("inline.css", &format!("a{{{value}}}"), 0, &mut urls)?;
                    links.extend(
                        urls.into_iter()
                            .filter(|(i, _)| *i >= 2)
                            .map(|(i, v)| (pos + i - 2, v)),
                    );
                }
                _ => (),
            }
        }
        pending.extend(el.children.iter());
    }
    Ok(links)
}
fn parent(entry: &str) -> Vec<&str> {
    let mut dirs: Vec<_> = entry.split('/').collect();
    dirs.pop();
    dirs
}
pub(super) fn resolve(entry: &str, value: &str) -> Option<String> {
    if value.is_empty() || value.starts_with("//") || value.contains([':', '\\', '%']) {
        return None;
    }
    let mut parts = if value.starts_with('/') {
        vec![]
    } else {
        parent(entry)
    };
    for part in value.split('/') {
        match part {
            "" | "." => (),
            ".." => {
                parts.pop()?;
            }
            p => parts.push(p),
        }
    }
    Some(parts.join("/"))
}
fn relative(entry: &str, target: &str) -> String {
    let from = parent(entry);
    let to: Vec<_> = target.split('/').collect();
    let common = from.iter().zip(&to).take_while(|(a, b)| a == b).count();
    let up = if common == from.len() {
        "./".into()
    } else {
        "../".repeat(from.len() - common)
    };
    up + &to[common..].join("/")
}
fn moved<'a>(name: &'a str, from: &str, to: &str) -> std::borrow::Cow<'a, str> {
    if let Some(rest) = name.strip_prefix(from)
        && (rest.is_empty() || rest.starts_with('/'))
    {
        format!("{to}{rest}").into()
    } else {
        name.into()
    }
}

#[derive(Default)]
pub(super) struct Index(HashMap<String, (String, Links)>);
impl Index {
    pub fn analyze(&mut self, ws: &Workspace) -> Result<HashMap<String, Vec<String>>> {
        self.graph(ws, None, &HashMap::new(), false)
    }
    pub fn transfer(
        &mut self,
        ws: &Workspace,
        from: &str,
        to: &str,
        plan: &mut Plan,
        moving: bool,
    ) -> Result<()> {
        self.graph(ws, Some((from, to, plan)), &HashMap::new(), !moving)?;
        Ok(())
    }
    pub fn analyze_with(
        &mut self,
        ws: &Workspace,
        drafts: &HashMap<String, String>,
    ) -> Result<HashMap<String, Vec<String>>> {
        self.graph(ws, None, drafts, false)
    }
    fn graph(
        &mut self,
        ws: &Workspace,
        mut op: Option<(&str, &str, &mut Plan)>,
        drafts: &HashMap<String, String>,
        copying: bool,
    ) -> Result<HashMap<String, Vec<String>>> {
        let mut paths: HashSet<_> = work::walk(ws, "", false)?
            .into_iter()
            .filter(|(_, dir)| !*dir)
            .map(|(p, _)| p)
            .collect();
        paths.extend(drafts.keys().filter(|k| work::valid(k)).cloned());
        self.0.retain(|p, _| paths.contains(p));
        let mut uses: HashMap<String, Vec<String>> = HashMap::new();
        let mut inputs: Vec<_> = paths.iter().filter(|p| work::source_file(p)).collect();
        inputs.sort();
        let mut budget = 128 * 1024 * 1024usize;
        for entry in inputs {
            // A copy must rebase outgoing references without redirecting callers.
            if copying
                && let Some((from, to, _)) = &op
                && moved(entry, from, to) == entry.as_str()
            {
                continue;
            }
            let Some(text) = (if let Some(t) = drafts.get(entry) {
                Some(t.clone())
            } else {
                work::source(ws, entry)?
            }) else {
                continue;
            };
            budget = budget.checked_sub(text.len()).ok_or("源码超过 128 MiB")?;
            let digest = super::store::hash(&text);
            if self.0.get(entry).is_none_or(|v| v.0 != digest) {
                match scan(entry, &text) {
                    Ok(links) => {
                        self.0.insert(entry.clone(), (digest, links));
                    }
                    Err(e) if op.is_some() => return Err(format!("无法安全更新 {entry} · {e}")),
                    Err(e) if !drafts.is_empty() && drafts.contains_key(entry) => {
                        return Err(format!("无法检查 {entry} · {e}"));
                    }
                    Err(_) => continue,
                }
            }
            let mut edits = vec![];
            for (i, value) in &self.0[entry].1 {
                let path = value.split(['?', '#']).next().unwrap_or_default();
                let Some(target) = resolve(entry, path).filter(|v| paths.contains(v)) else {
                    continue;
                };
                let owners = uses.entry(target.clone()).or_default();
                if owners.last() != Some(entry) {
                    owners.push(entry.clone());
                }
                if let Some((from, to, _)) = &op {
                    let dest = moved(entry, from, to);
                    let next = moved(&target, from, to);
                    if target == next && parent(entry) == parent(&dest) {
                        continue;
                    }
                    if next.contains([' ', '"', '\'', '`', '(', ')', '&', '%', '$']) {
                        return Err(format!("请手动调整特殊路径引用 · {entry}"));
                    }
                    let new = if path.starts_with('/') {
                        format!("/{next}")
                    } else {
                        relative(&dest, &next)
                    };
                    if new != path {
                        edits.push((*i, path, new));
                    }
                }
            }
            if !edits.is_empty()
                && let Some((from, to, plan)) = &mut op
            {
                if ws.managed(entry) {
                    return Err(format!("引用来自托管文件 · {entry}"));
                }
                edits.sort_unstable();
                edits.dedup();
                let mut after = text.clone();
                for (start, path, new) in edits.into_iter().rev() {
                    let range = start..start + path.len();
                    if after.get(range.clone()) != Some(path) {
                        return Err(format!("引用已变化 · {entry}"));
                    }
                    after.replace_range(range, &new);
                }
                let new = moved(entry, from, to);
                if new == entry.as_str() {
                    plan.patch(ws, entry, text, after)?;
                } else {
                    let target = format!("{}/{new}", ws.src);
                    let file = plan
                        .changes
                        .iter_mut()
                        .find(|c| c.file == target && c.kind == "create")
                        .ok_or("缺少移动目标")?;
                    if file.after != text || after.len() > 4 * 1024 * 1024 {
                        return Err("源文件已变化或过大".into());
                    }
                    file.after = after;
                }
            }
        }
        Ok(uses)
    }
}
// Rebase only parsed static paths when an element crosses a page directory.
// Preserve fragment-only links for the ID remapper on the destination page.
pub(super) fn rebase(body: &[u8]) -> Result<serde_json::Value> {
    #[derive(serde::Deserialize)]
    struct Paste {
        from: String,
        to: String,
        text: String,
    }
    let Paste { from, to, mut text } = serde_json::from_slice(body).map_err(|e| e.to_string())?;
    if !work::valid(&from) || !work::valid(&to) {
        return Err("页面路径无效".into());
    }
    if parent(&from) != parent(&to) {
        let mut spans = scan(&from, &text)?;
        spans.sort_unstable();
        spans.dedup();
        for (at, value) in spans.into_iter().rev() {
            let path = value.split(['?', '#']).next().unwrap_or_default();
            if path.is_empty() || path.starts_with('/') || path.contains(':') {
                continue;
            }
            let target = resolve(&from, path).ok_or("请在源码中检查跨页相对路径")?;
            let range = at..at + path.len();
            if text.get(range.clone()) != Some(path) {
                return Err("无法安全定位路径".into());
            }
            let mut next = relative(&to, &target);
            if path.ends_with('/') && !next.ends_with('/') {
                next.push('/');
            }
            text.replace_range(range, &next);
        }
    }
    Ok(serde_json::Value::String(text))
}

#[test]
fn paste_preserves_relative_assets_and_local_anchors() {
    let doc = serde_json::json!({"from":"pages/a.html","to":"pages/about/b.html",
        "text":r##"<a href="#label"><img src="../images/item.jpg?v=1"></a>"##});
    assert_eq!(
        rebase(&serde_json::to_vec(&doc).unwrap()).unwrap(),
        r##"<a href="#label"><img src="../../images/item.jpg?v=1"></a>"##
    );
}

// Fork an imported fragment next to its original, retargeting only statically
// resolved references in selected consumers. Review still verifies all digests.
pub(super) fn retarget(ws: &Workspace, body: &[u8]) -> Result<serde_json::Value> {
    #[derive(serde::Deserialize)]
    struct Fork {
        entry: String,
        to: String,
        owners: Vec<String>,
    }
    let Fork { entry, to, owners } = serde_json::from_slice(body).map_err(|e| e.to_string())?;
    if !work::valid(&to)
        || !to.ends_with(".html")
        || parent(&to) != parent(&entry)
        || !to
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"/.-_".contains(&b))
        || work::source(ws, &to)?.is_some()
    {
        return Err("目标版本路径冲突或无效".into());
    }
    let mut out = vec![];
    for owner in owners {
        let mut text = work::source(ws, &owner)?.ok_or("使用方不存在")?;
        let digest = super::store::hash(&text);
        let mut spans = scan(&owner, &text)?;
        spans.sort_unstable();
        spans.dedup();
        for (start, value) in spans.into_iter().rev() {
            let literal = value.split(['?', '#']).next().unwrap_or_default();
            if resolve(&owner, literal).as_ref() != Some(&entry) {
                continue;
            }
            let range = start..start + literal.len();
            if text.get(range.clone()) != Some(literal) {
                return Err("引用已变化".into());
            }
            text.replace_range(range, &relative(&owner, &to));
        }
        if super::store::hash(&text) == digest {
            return Err(format!("引用已变化 · {owner}"));
        }
        out.push(serde_json::json!({"entry":owner,"file":{"digest":digest,"text":work::source(ws,&owner)?},"text":text}));
    }
    Ok(serde_json::Value::Array(out))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn literal_edges_only() {
        for (name, raw, expected) in [
            (
                "test.ts",
                "// import './no.js'\nimport { a } from './a.ts'; export * from './b'; const s: string='./c';import('./x.js');",
                3,
            ),
            (
                "t.css",
                "/* url(x) */ @import './a.css'; p { background:url(../hero.png) }",
                2,
            ),
            (
                "a.nbhtml",
                "---\nlayout: ../layout.html\n---\n<nb-use src='../a.html'></nb-use><img src=x><script type='module'>import './a.js'</script>",
                4,
            ),
        ] {
            let links = scan(name, raw).unwrap();
            assert_eq!(links.len(), expected, "{links:?}");
            for (i, v) in links {
                assert_eq!(&raw[i..i + v.len()], v);
            }
        }
    }
}
