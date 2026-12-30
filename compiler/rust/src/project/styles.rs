//! Select whole UI modules. Preserve states, themes and the original cascade.
use super::{Config, File, paths, transform};
use crate::{
    CompileResult, CompiledHtml,
    html::{Location, Node, Origin},
};
use std::{
    collections::{BTreeSet, HashMap},
    rc::Rc,
    sync::LazyLock,
};

// Bit positions follow src/netbaui.css and the existing public filenames.
const SOURCES: &[(&str, &str)] = include!(concat!(env!("OUT_DIR"), "/styles.rs"));
const FAMILIES: &[(&str, &str)] = &[
    (
        "foundation",
        "body heading secondary muted small code number",
    ),
    ("layout", "container grid flex stack"),
    ("button", "button"),
    ("link", "link"),
    ("divider", "divider"),
    ("controls", "input textarea select checkbox radio switch"),
    ("field", "field label required help error"),
    ("card", "card"),
    ("status", "badge tag alert"),
    ("table", "table"),
    ("modal", "dialog drawer confirm"),
    ("floating", "tooltip dropdown popover"),
    ("disclosure", "tabs collapse accordion"),
    ("feedback", "loading messages message notification toast"),
    ("data", "data datatable pagination sticky page-buttons"),
    ("form", "form"),
    (
        "advanced",
        "calendar cascader choice combobox date drop file image input-source multiselect option options preview time tree upload",
    ),
    ("application", "app sidebar menu brand breadcrumb skip"),
    (
        "pages",
        "page actions auth dashboard descriptions master metric panel result separator settings split statistic status toolbar trend form-footer",
    ),
];

static OWNERS: LazyLock<HashMap<&str, &str>> = LazyLock::new(|| {
    FAMILIES
        .iter()
        .flat_map(|&(group, names)| {
            names
                .split_ascii_whitespace()
                .map(move |stem| (stem, group))
        })
        .collect()
});

pub fn known(group: &str) -> bool {
    SOURCES.iter().any(|&(name, _)| group == name)
}

pub(super) fn full_name(cfg: &Config) -> &'static str {
    if cfg.settings.minify {
        "netbaui.min.css"
    } else {
        "netbaui.css"
    }
}

// Class membership can be known even when public fragment links, label IDs or
// form names make ID shortening unsafe. Check author markup before expansion.
pub(super) fn closed(node: &Node) -> bool {
    bounded(node, false)
}

pub(super) fn bounded(node: &Node, controllers: bool) -> bool {
    let literal = |s: &str| !s.contains("{{") && !s.contains("{%");
    let local = |key| {
        node.attr(key)
            .is_some_and(|s| !s.is_empty() && !paths::external(s) && !s.contains(['#', '?', ':']))
    };
    let supported = match node.tag.as_str() {
        "script" => {
            controllers
                && node.attr("type") == Some("module")
                && local("src")
                && !node.has("integrity")
        }
        // Local CSS can observe IDs but cannot add classes to a script-free
        // document. markup::closed still disallows ID shortening with a link.
        "link" => node.attr("rel") == Some("stylesheet") && local("href"),
        "style" | "template" | "noscript" | "iframe" | "frame" | "object" | "embed" | "base" => {
            false
        }
        _ if node.foreign => controllers && matches!(node.tag.as_str(), "svg" | "path" | "#text"),
        _ => true,
    };
    supported
        && literal(&node.text)
        && node.attrs.iter().all(|(name, value)| {
            if name.get(..2).is_some_and(|s| s.eq_ignore_ascii_case("on")) || !literal(value) {
                return false;
            }
            match name.as_str() {
                "style" | "contenteditable" | "http-equiv" | "srcdoc" => false,
                // Accept ordinary navigation and form targets, but no script
                // URLs, including schemes obfuscated with tabs or newlines.
                "href" | "action" | "formaction" => {
                    value.split_once(':').is_none_or(|(scheme, _)| {
                        matches!(
                            scheme.to_ascii_lowercase().as_str(),
                            "https" | "http" | "mailto" | "tel"
                        )
                    })
                }
                _ => true,
            }
        })
        && node
            .children
            .iter()
            .all(|child| bounded(child, controllers))
}

fn bit(group: &str) -> u32 {
    1 << SOURCES
        .iter()
        .position(|&(name, _)| group == name)
        .expect("known UI module")
}

fn base36(mut bits: u32) -> String {
    let mut digits = Vec::new();
    while bits > 0 {
        digits.push(char::from_digit(bits % 36, 36).unwrap());
        bits /= 36;
    }
    digits.into_iter().rev().collect()
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash)]
pub struct Selection(u32);

impl Selection {
    pub(super) const ALL: Self = Self(u32::MAX);

    pub fn merge(&mut self, other: Self) {
        self.0 |= other.0;
    }

    fn add(&mut self, group: &str) {
        let flag = bit(group);
        if self.0 & flag != 0 {
            return;
        }
        self.0 |= flag;
        let dependencies = match group {
            "field" => "form",
            "modal" => "layout",
            "data" => "table button controls field floating layout status feedback",
            "advanced" => "button controls field floating layout modal status",
            "pages" => "application",
            "feedback" => "button",
            "form" => "field controls",
            "application" => "pages",
            _ => "",
        };
        for name in dependencies.split_ascii_whitespace() {
            self.add(name);
        }
    }

    fn class(&mut self, mut stem: &str) {
        loop {
            if let Some(name) = OWNERS.get(stem) {
                self.add(name);
                return;
            }
            let Some((prefix, _)) = stem.rsplit_once('-') else {
                *self = Self::ALL;
                return;
            };
            stem = prefix;
        }
    }

    pub fn collect(
        cfg: &Config,
        root: &mut Node,
        page: &CompiledHtml,
    ) -> CompileResult<Option<Self>> {
        let s = &cfg.settings;
        if s.css_mode == "full" {
            return Ok(None);
        }
        let mut used = Self::default();
        used.add("foundation");
        for action in &page.actions {
            match action.kind.as_str() {
                "app" => {
                    used.add("modal");
                    used.add("button");
                }
                "dialog" | "drawer" => used.add("modal"),
                "tooltip" | "popover" | "dropdown" => used.add("floating"),
                "accordion" | "tabs" | "collapse" => used.add("disclosure"),
                _ => (),
            }
        }
        let mut dynamic = !s.modules.is_empty()
            || s.extra.iter().any(|file| {
                matches!(
                    file.rsplit_once('.'),
                    Some((_, "js" | "mjs" | "cjs" | "ts" | "mts"))
                )
            });
        root.visit(&mut |node| {
            let classes = node.attr("class").unwrap_or_default();
            dynamic |= matches!(node.tag.as_str(), "script" | "template")
                || node
                    .attrs
                    .iter()
                    .any(|(key, _)| key.get(..2).is_some_and(|s| s.eq_ignore_ascii_case("on")))
                || classes.contains("{{")
                || classes.contains("{%");
            if node.has("data-nb-sidebar-toggle") {
                used.add("pages");
            }
            if node.has("data-nb-loading") {
                used.add("feedback");
            }
            for token in classes.split_ascii_whitespace() {
                // In quirks mode class selectors match ASCII case-insensitively.
                // Keep the full sheet for ambiguous author spelling.
                if token
                    .get(..3)
                    .is_some_and(|s| s.eq_ignore_ascii_case("nb-"))
                    && token.bytes().any(|c| c.is_ascii_uppercase())
                {
                    used = Self::ALL;
                } else if let Some(stem) = token.strip_prefix("nb-") {
                    used.class(stem);
                }
            }
            Ok(())
        })?;
        // Include application root variables without pulling in the optional page layouts.
        used.0 |= bit("application");
        if dynamic && s.styles.is_empty() {
            used = Self::ALL;
        }
        Ok(Some(used))
    }

    // The regular sheet includes all requested runtime groups. Keep the
    // markup selection separate for the optional script-free sheet.
    pub fn with_groups(mut self, cfg: &Config) -> Self {
        for name in &cfg.settings.styles {
            self.add(name);
        }
        self
    }

    pub fn path(self, cfg: &Config) -> String {
        let key = if cfg.settings.css_mode == "shared" && cfg.single.is_none() {
            "shared".into()
        } else if self == Self::ALL {
            "all".into()
        } else {
            base36(self.0)
        };
        let suffix = if cfg.settings.minify { ".min" } else { "" };
        format!("_netba/styles-{key}{suffix}.css")
    }

    pub fn reason(self) -> String {
        if self == Self::ALL {
            return "full CSS fallback for dynamic markup".into();
        }
        let mut names: Vec<_> = SOURCES
            .iter()
            .filter_map(|&(name, _)| (self.0 & bit(name) != 0).then_some(name))
            .collect();
        names.sort_unstable();
        format!("CSS modules: {}", names.join(", "))
    }

    pub fn render(
        self,
        cfg: &Config,
        classes: Option<&BTreeSet<String>>,
        previous: Option<&File>,
    ) -> CompileResult<File> {
        let minify = cfg.settings.minify;
        if let Some(file) = previous {
            return Ok(file.clone());
        }
        if self == Self::ALL {
            return Ok(File::new(
                "css:*".into(),
                paths::read(&cfg.dist, full_name(cfg), &Location::project())?,
            ));
        }
        let mut text = String::new();
        for &(name, css) in SOURCES {
            if self.0 & bit(name) != 0 {
                text.push_str(css);
                text.push('\n');
            }
        }
        let source = Location {
            offset: 0,
            origin: Rc::new(Origin {
                file: "netbaui.css".into(),
                input: text.into(),
                chain: vec![],
            }),
        };
        let (bytes, _) = transform::css(&source, minify, None, classes)?;
        Ok(File::new(format!("css:{}", self.0), bytes))
    }
}

#[test]
fn source_order_matches_class_groups() {
    assert!(SOURCES.len() < u32::BITS as usize);
    assert!(SOURCES.iter().map(|s| s.0).eq(FAMILIES.iter().map(|s| s.0)));
}

#[test]
fn static_classes_allow_public_references_but_not_untracked_consumers() {
    let root = Node::new(Location::project(), "body");
    let named = root.element("input", &[("name", "q"), ("aria-label", "Search")], vec![]);
    let link = root.element("a", &[("href", "#contents")], vec![]);
    assert!(closed(&root.element(
        "main",
        &[("data-nb-theme", "dark")],
        vec![named, link]
    )));
    for (tag, key, value) in [
        ("a", "href", "java\nscript:run()"),
        ("button", "formaction", "javascript:run()"),
        ("input", "oninput", "run()"),
        ("p", "contenteditable", ""),
        ("div", "style", "color:var(--nb-color-info)"),
        ("div", "class", "{{dynamic}}"),
        ("link", "rel", "stylesheet"),
        ("script", "type", "module"),
    ] {
        assert!(
            !closed(&root.element(tag, &[(key, value)], vec![])),
            "{tag}"
        );
    }
}

pub(super) fn all_sources() -> String {
    SOURCES
        .iter()
        .map(|(_, css)| *css)
        .collect::<Vec<_>>()
        .join("\n")
}
