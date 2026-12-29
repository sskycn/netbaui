use crate::html::{Attributes, Location, Node, Origin};
use crate::{CompileResult, HtmlOptions, parser};
use std::{
    collections::{HashMap, HashSet},
    fs, mem,
    path::{Component, Path, PathBuf},
    rc::Rc,
};

#[derive(Default)]
pub struct Slots {
    pub content: Vec<(String, Vec<Node>)>,
    consumed: HashSet<String>,
}

impl Slots {
    pub fn collect(n: &mut Node) -> CompileResult<Self> {
        let mut slots = Self::default();
        let mut body = Vec::new();
        let mut names = HashSet::new();
        for child in mem::take(&mut n.children) {
            if child.tag != "nb-slot" {
                body.push(child);
                continue;
            }
            child.only("name")?;
            let key = child.attr("name").unwrap_or_default();
            if !names.insert(key.to_owned()) {
                return Err(child
                    .at
                    .error("NB4002", format!("Duplicate slot {}", slot_name(key))));
            }
            slots.content.push((key.into(), child.children));
        }
        if body.iter().any(Node::meaningful) {
            if names.contains("") {
                return Err(n.at.error(
                    "NB4002",
                    "Use either direct children or an explicit default slot",
                ));
            }
            slots.content.push((String::new(), body));
        }
        Ok(slots)
    }

    pub fn take(&mut self, key: &str) -> Option<Vec<Node>> {
        let index = self.content.iter().position(|(name, _)| name == key)?;
        Some(self.content.remove(index).1)
    }
}

fn slot_name(key: &str) -> &str {
    if key.is_empty() { "default" } else { key }
}

// One source root per build. Cache pristine fragments only, before binding
// parameters, slots or the diagnostic chain for a particular use.
pub struct Templates {
    #[cfg(feature = "project")]
    pub template: Option<crate::project::ssr::Source>,
    #[cfg(feature = "project")]
    pub inputs: Option<crate::project::Inputs>,
    root: PathBuf,
    nodes: HashMap<PathBuf, Node>,
    bytes: usize,
}

struct Composer<'a> {
    options: &'a HtmlOptions,
    cache: &'a mut Templates,
    dependencies: Option<&'a mut HashSet<String>>,
    visits: usize,
    bytes: usize,
    expanded: usize,
    nesting: usize,
}

// Resolve dot segments before touching the filesystem. Every include is rooted at its declaration.
fn relative(path: &Path, at: &Location) -> CompileResult<PathBuf> {
    let mut out = PathBuf::new();
    for part in path.components() {
        match part {
            Component::Normal(name) => out.push(name),
            Component::CurDir => {}
            Component::ParentDir if out.pop() => {}
            _ => return Err(at.error("NB2003", "Path must stay inside src")),
        }
    }
    Ok(out)
}

pub fn compose(source: &str, options: &HtmlOptions) -> CompileResult<Node> {
    let at = Location::project();
    if options.depth == 0 || options.depth > 128 || options.max_bytes == 0 {
        return Err(at.error("NB5002", "Expected depth 1 to 128 and a positive maxBytes"));
    }
    let root = fs::canonicalize(&options.cwd)
        .ok()
        .filter(|p| p.is_dir())
        .ok_or_else(|| at.error("NB5002", "Expected an existing cwd directory"))?;
    Templates::new(root).compose(Some(source), options, None)
}

impl Templates {
    // Project configuration has already validated the limits and canonicalized src.
    pub fn new(root: PathBuf) -> Self {
        Self {
            root,
            #[cfg(feature = "project")]
            template: None,
            #[cfg(feature = "project")]
            inputs: None,
            nodes: HashMap::new(),
            bytes: 0,
        }
    }

    pub fn compose(
        &mut self,
        source: Option<&str>,
        options: &HtmlOptions,
        dependencies: Option<&mut HashSet<String>>,
    ) -> CompileResult<Node> {
        let at = Location::project();
        let path = options
            .filename
            .strip_prefix(&self.root)
            .unwrap_or(&options.filename);
        let path =
            relative(path, &at).map_err(|_| at.error("NB5002", "filename must be inside cwd"))?;
        #[cfg(feature = "project")]
        {
            self.template = (source.is_none()
                && crate::project::ssr::is_template(&path.to_string_lossy()))
            .then(crate::project::ssr::Source::default);
        }
        let mut composer = Composer {
            options,
            cache: self,
            dependencies,
            visits: 0,
            bytes: 0,
            expanded: 0,
            nesting: 0,
        };
        composer.load(&path, &at, source, &[], None, false)
    }
}

impl Composer<'_> {
    fn read(&self, path: &Path, name: &str, at: &Location) -> CompileResult<Rc<str>> {
        let file = self.cache.root.join(path);
        let missing = || at.error("NB2001", format!("Missing local file {name}"));
        let canonical = fs::canonicalize(&file).map_err(|_| missing())?;
        let info = fs::metadata(&canonical).map_err(|_| missing())?;
        if canonical != file || !info.is_file() {
            return Err(at.error("NB2003", "Use a regular file inside src without symlinks"));
        }
        if info.len() > self.options.max_bytes as u64 {
            return Err(at.error("NB2004", "Source exceeds byte limit"));
        }
        let bytes = fs::read(file).map_err(|_| missing())?;
        Ok(Rc::from(String::from_utf8_lossy(&bytes).as_ref()))
    }

    fn load(
        &mut self,
        path: &Path,
        at: &Location,
        source: Option<&str>,
        params: &[(String, String)],
        outlets: Option<&mut Slots>,
        layout: bool,
    ) -> CompileResult<Node> {
        let name = path
            .to_string_lossy()
            .replace(std::path::MAIN_SEPARATOR, "/");
        let entry = at.origin.chain.is_empty();
        let mut chain = at.origin.chain.clone();
        if chain.contains(&name) {
            chain.push(name);
            return Err(at.error("NB2002", format!("Circular include: {}", chain.join(" → "))));
        }
        self.visits += 1;
        if chain.len() >= self.options.depth || self.visits > 10_000 {
            return Err(at.error("NB2004", "Too many nested or repeated fragments"));
        }
        chain.push(name.clone());
        if let Some(files) = self.dependencies.as_mut() {
            files.insert(name.clone());
        }
        let cached = self.cache.nodes.get(path);
        let input = match (source, cached) {
            (Some(text), _) => Rc::from(text),
            (_, Some(node)) => node.at.origin.input.clone(),
            _ => self.read(path, &name, at)?,
        };
        #[cfg(feature = "project")]
        if cached.is_none()
            && let Some(inputs) = &mut self.cache.inputs
        {
            inputs.record(&name, crate::project::digest(input.as_bytes()));
        }
        self.bytes += input.len();
        if self.bytes > self.options.max_bytes {
            return Err(at.error("NB2004", "Expanded sources exceed byte limit"));
        }
        let origin = Rc::new(Origin {
            file: name,
            input,
            chain,
        });
        #[cfg(feature = "project")]
        if self.cache.template.is_some() && crate::project::ssr::is_template(&origin.file) {
            return self.load_template(origin, entry, at, outlets);
        }
        let mut root = if let Some(node) = cached {
            let mut copy = node.clone();
            copy.visit(&mut |n| {
                n.at.origin = origin.clone();
                Ok(())
            })?;
            copy
        } else {
            let node = parser::parse(origin)?;
            if !entry {
                // Bound retained sources even when every page uses different fragments.
                let size = node.at.origin.input.len();
                if self.cache.bytes + size > self.options.max_bytes
                    || self.cache.nodes.len() >= 10_000
                {
                    self.cache.nodes.clear();
                    self.cache.bytes = 0;
                }
                self.cache.bytes += size;
                self.cache.nodes.insert(path.into(), node.clone());
            }
            node
        };
        if root.at.origin.input.contains("{{nb:") || root.at.origin.input.contains('&') {
            self.substitute(&mut root, "", params, at)?;
        }
        if !entry && !layout && root.tag == "#document" {
            return Err(at.error("NB1004", "Includes and custom components must be fragments"));
        }
        if entry {
            let mut roots = root.children.iter().filter(|n| n.visible_content());
            if roots.next().is_some_and(|n| n.tag == "nb-layout") && roots.next().is_none() {
                let i = root
                    .children
                    .iter()
                    .position(|n| n.tag == "nb-layout")
                    .unwrap();
                let layout = root.children.remove(i);
                let mut result = self.instantiate(layout, params, None)?;
                root.children.retain(|n| n.tag == "#comment");
                root.children.append(&mut result.children);
                result.children = root.children;
                return Ok(result);
            }
        }
        self.expand(&mut root, params, outlets)?;
        Ok(root)
    }

    // Template markers and layout parameters belong to this page only.
    // Keep them out of the fragment cache and the recursive static load frame.
    #[cfg(feature = "project")]
    fn load_template(
        &mut self,
        origin: Rc<Origin>,
        entry: bool,
        at: &Location,
        outlets: Option<&mut Slots>,
    ) -> CompileResult<Node> {
        let template = self.cache.template.as_mut().unwrap();
        let mut root = template.parse(origin, entry)?;
        let data = template.params.clone();
        let layout = template.layout.clone();
        self.substitute(&mut root, "", &data, at)?;
        if entry && let Some(src) = layout {
            root.tag = "nb-layout".into();
            root.set("src", src);
            root.attrs.extend(data.iter().cloned());
            return self.instantiate(root, &data, None);
        }
        self.expand(&mut root, &data, outlets)?;
        Ok(root)
    }

    fn include(
        &mut self,
        n: &Node,
        params: &[(String, String)],
        outlets: Option<&mut Slots>,
    ) -> CompileResult<Node> {
        let src = n.required("src")?;
        let lower = src.to_ascii_lowercase();
        #[cfg(feature = "project")]
        let template_layout =
            n.tag == "nb-layout" && self.cache.template.is_some() && lower.ends_with(".nbhtml");
        #[cfg(not(feature = "project"))]
        let template_layout = false;
        if !(lower.ends_with(".html") || lower.ends_with(".htm") || template_layout)
            || src.starts_with('/')
            || src.contains(['\\', '?', '#', '\0'])
            || src.split_once(':').is_some_and(|(scheme, _)| {
                !scheme.is_empty() && scheme.bytes().all(|b| b.is_ascii_alphabetic())
            })
        {
            return Err(n.at.error("NB2003", "Use a relative HTML file"));
        }
        let dir = Path::new(&n.at.origin.file)
            .parent()
            .unwrap_or(Path::new(""));
        let path = relative(&dir.join(src), &n.at)?;
        let loaded = self.load(&path, &n.at, None, params, outlets, n.tag == "nb-layout")?;
        if n.tag == "nb-layout" && loaded.tag != "#document" {
            return Err(n.at.error("NB1004", "Layout must be an HTML document"));
        }
        Ok(loaded)
    }

    fn instantiate(
        &mut self,
        mut n: Node,
        params: &[(String, String)],
        outlets: Option<&mut Slots>,
    ) -> CompileResult<Node> {
        self.expand(&mut n, params, outlets)?;
        let data: Attributes = n
            .attrs
            .iter()
            .filter(|(key, _)| key != "src")
            .cloned()
            .collect();
        let mut slots = Slots::collect(&mut n)?;
        let result = self.include(&n, &data, Some(&mut slots))?;
        #[cfg(feature = "project")]
        if n.tag == "nb-layout" && self.cache.template.is_some() && !slots.consumed.contains("") {
            return Err(n.at.error("NB4002", "SSR layout requires a default slot"));
        }
        if let Some((key, _)) = slots.content.first() {
            return Err(n
                .at
                .error("NB4002", format!("Unused slot {}", slot_name(key))));
        }
        Ok(result)
    }

    fn expand(
        &mut self,
        n: &mut Node,
        params: &[(String, String)],
        mut outlets: Option<&mut Slots>,
    ) -> CompileResult<()> {
        if n.inert() {
            return Ok(());
        }
        // File boundaries do not add elements to the composed tree.
        let level = usize::from(!matches!(n.tag.as_str(), "#fragment" | "#document"));
        self.nesting += level;
        for mut child in mem::take(&mut n.children) {
            if self.nesting >= 200 {
                return Err(child.at.error("NB2004", "HTML nesting exceeds 200 levels"));
            }
            let current = outlets.as_deref_mut();
            match child.tag.as_str() {
                "nb-layout" => {
                    return Err(child
                        .at
                        .error("NB1004", "Layout must be the only page root"));
                }
                "nb-include" => {
                    child.only("src")?;
                    if child.children.iter().any(Node::meaningful) {
                        return Err(child.at.error("NB1004", "An include must be empty"));
                    }
                    n.children
                        .extend(self.include(&child, params, current)?.children);
                }
                "nb-use" => n
                    .children
                    .extend(self.instantiate(child, params, current)?.children),
                "nb-slot" if current.is_some() && n.tag != "nb-use" => {
                    let slots = current.unwrap();
                    child.only("name")?;
                    let key = child.attr("name").unwrap_or_default().to_owned();
                    if !slots.consumed.insert(key.clone()) {
                        return Err(child
                            .at
                            .error("NB4002", format!("Duplicate slot outlet {key}")));
                    }
                    let keep_slot = !key.is_empty()
                        && matches!(
                            n.tag.as_str(),
                            "nb-card" | "nb-dialog" | "nb-drawer" | "nb-page-header"
                        );
                    if let Some(content) = slots.take(&key) {
                        // Projected nodes were expanded at the call site, at a different depth.
                        check_projection(&content, self.nesting + 1 + usize::from(keep_slot))?;
                        child.children = content;
                    } else {
                        self.expand(&mut child, params, Some(slots))?;
                    }
                    if keep_slot {
                        n.children.push(child);
                    } else {
                        n.children.extend(child.children);
                    }
                }
                _ => {
                    if !child.children.is_empty() {
                        self.expand(&mut child, params, current)?;
                    }
                    n.children.push(child);
                }
            }
        }
        self.nesting -= level;
        Ok(())
    }

    fn substitute(
        &mut self,
        n: &mut Node,
        parent: &str,
        params: &[(String, String)],
        at: &Location,
    ) -> CompileResult<()> {
        if matches!(n.tag.as_str(), "pre" | "code") {
            return Ok(());
        }
        let mut replace = |value: &mut String| -> CompileResult<()> {
            if !value.contains("{{nb:") {
                return Ok(());
            }
            let mut result = String::new();
            let mut rest = value.as_str();
            while let Some((before, tail)) = rest.split_once("{{nb:") {
                let Some((key, after)) = tail
                    .split_once("}}")
                    .filter(|(key, _)| !key.contains(['{', '}']))
                else {
                    return Err(n
                        .at
                        .error("NB4001", "Use {{nb:name}} for a static parameter"));
                };
                let param = params
                    .iter()
                    .find(|(k, _)| k == key)
                    .filter(|_| {
                        key.starts_with(|c: char| c.is_ascii_lowercase())
                            && key.bytes().all(|b| {
                                b.is_ascii_lowercase()
                                    || b.is_ascii_digit()
                                    || b == b'_'
                                    || b == b'-'
                            })
                    })
                    .ok_or_else(|| {
                        n.at.error("NB4001", format!("Supply a static parameter named {key}"))
                    })?;
                self.expanded += param.1.len();
                if self.expanded > self.options.max_bytes {
                    return Err(at.error("NB2004", "Parameter expansion exceeds byte limit"));
                }
                result.push_str(before);
                result.push_str(&param.1);
                rest = after;
            }
            result.push_str(rest);
            *value = result;
            Ok(())
        };
        if n.tag == "#text" && !crate::html::raw_text(parent) {
            replace(&mut n.text)?;
        }
        for (name, value) in &mut n.attrs {
            if !value.contains("{{nb:") {
                continue;
            }
            if name.starts_with("on")
                || matches!(name.as_str(), "style" | "srcdoc")
                || matches!(n.tag.as_str(), "script" | "style")
                || (name == "src"
                    && matches!(n.tag.as_str(), "nb-use" | "nb-include" | "nb-layout"))
            {
                return Err(n.at.error(
                    "NB4003",
                    "Parameters are not allowed in executable contexts or directive paths",
                ));
            }
            replace(value)?;
            if matches!(
                name.as_str(),
                "href"
                    | "src"
                    | "action"
                    | "formaction"
                    | "data"
                    | "srcset"
                    | "poster"
                    | "xlink:href"
            ) {
                let url: String = value.chars().filter(|c| *c > ' ').collect();
                if url.split_once(':').is_some_and(|(s, _)| {
                    matches!(
                        s.to_ascii_lowercase().as_str(),
                        "javascript" | "vbscript" | "data"
                    )
                }) {
                    return Err(n.at.error("NB4003", "Use a non-executable URL"));
                }
            }
        }
        if !n.inert() {
            for child in &mut n.children {
                self.substitute(child, &n.tag, params, at)?;
            }
        }
        Ok(())
    }
}

fn check_projection(nodes: &[Node], depth: usize) -> CompileResult<()> {
    for node in nodes {
        if depth > 200 {
            return Err(node.at.error("NB2004", "HTML nesting exceeds 200 levels"));
        }
        check_projection(&node.children, depth + 1)?;
    }
    Ok(())
}
