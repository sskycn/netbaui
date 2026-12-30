//! Prune embedded UI CSS for pages with a complete class set. Verified
//! private author sheets share only the selector pass, never token pruning.
use std::collections::{BTreeSet, HashMap};
use swc_atoms::Atom;
use swc_css_ast::{
    AtRule, AtRuleName, ComplexSelector, ComplexSelectorChildren::CompoundSelector, ComponentValue,
    DashedIdent, DeclarationName, ForgivingComplexSelector, Ident,
    PseudoClassSelectorChildren::ForgivingSelectorList, QualifiedRule,
    QualifiedRulePrelude::SelectorList, Rule, Stylesheet, SubclassSelector, Token, TokenAndSpan,
};
use swc_css_visit::{Visit, VisitWith};

fn plain_class(branch: &ForgivingComplexSelector) -> Option<&str> {
    let ForgivingComplexSelector::ComplexSelector(selector) = branch else {
        return None;
    };
    if let [CompoundSelector(c)] = &selector.children[..]
        && c.type_selector.is_none()
        && c.nesting_selector.is_none()
        && let [SubclassSelector::Class(class)] = &c.subclass_selectors[..]
    {
        return Some(&class.text.value);
    }
    None
}

fn possible(selector: &mut ComplexSelector, classes: &BTreeSet<String>) -> bool {
    for part in &mut selector.children {
        let CompoundSelector(compound) = part else {
            continue;
        };
        for test in &mut compound.subclass_selectors {
            match test {
                SubclassSelector::Class(c) if !classes.contains(c.text.value.as_ref()) => {
                    return false;
                }
                SubclassSelector::PseudoClass(pseudo) => {
                    // :where always has zero specificity. For :is, every
                    // alternative must have identical, known specificity.
                    let Some([ForgivingSelectorList(list)]) = pseudo.children.as_deref_mut() else {
                        continue;
                    };
                    if pseudo.name.value == "where"
                        || (pseudo.name.value == "is"
                            && list.children.iter().all(|s| plain_class(s).is_some()))
                    {
                        list.children.retain(|branch| {
                            plain_class(branch).is_none_or(|class| classes.contains(class))
                        });
                        if list.children.is_empty() {
                            return false;
                        }
                    }
                }
                _ => {}
            }
        }
    }
    true
}

// Restrict recursion to conditional rule lists. Empty layers, for example,
// establish cascade order and must survive even when they contain no rules.
fn group(at: &mut AtRule, keep: &mut impl FnMut(&mut QualifiedRule) -> bool) -> bool {
    if let AtRuleName::Ident(name) = &at.name
        && matches!(
            name.value.as_ref(),
            "media" | "container" | "supports" | "layer"
        )
        && let Some(block) = &mut at.block
    {
        block.value.retain_mut(|child| match child {
            ComponentValue::QualifiedRule(rule) => keep(rule),
            ComponentValue::AtRule(at) => group(at, keep),
            _ => true,
        });
        return name.value == "layer" || !block.value.is_empty();
    }
    true
}

fn retain_rules(sheet: &mut Stylesheet, mut keep: impl FnMut(&mut QualifiedRule) -> bool) {
    sheet.rules.retain_mut(|rule| match rule {
        Rule::QualifiedRule(rule) => keep(rule),
        Rule::AtRule(at) => group(at, &mut keep),
        _ => true,
    });
}

// Keep every definition of each reachable custom property, across all
// selectors and conditions. Include nested fallbacks and cyclic dependencies.
#[derive(Default)]
struct Tokens {
    roots: Vec<Atom>,
    dependencies: HashMap<Atom, Vec<Atom>>,
}

impl Visit for Tokens {
    fn visit_component_value(&mut self, value: &ComponentValue) {
        if let ComponentValue::Declaration(decl) = value
            && let DeclarationName::DashedIdent(name) = &decl.name
        {
            let start = self.roots.len();
            decl.value.visit_with(self);
            self.dependencies
                .entry(name.value.clone())
                .or_default()
                .extend(self.roots.drain(start..));
        } else {
            value.visit_children_with(self);
        }
    }

    fn visit_dashed_ident(&mut self, ident: &DashedIdent) {
        self.roots.push(ident.value.clone());
    }

    fn visit_ident(&mut self, ident: &Ident) {
        if let Some(name) = ident.value.strip_prefix("--") {
            self.roots.push(name.into());
        }
    }

    // SWC preserves tokens inside custom properties. Only parsed dashed
    // identifiers already have their leading "--" stripped.
    fn visit_token_and_span(&mut self, token: &TokenAndSpan) {
        if let Token::Ident { value, .. } = &token.token
            && let Some(name) = value.strip_prefix("--")
        {
            self.roots.push(name.into());
        }
    }
}

pub(in crate::project) fn selectors(sheet: &mut Stylesheet, classes: &BTreeSet<String>) {
    retain_rules(sheet, |rule| {
        if let SelectorList(list) = &mut rule.prelude
            // A nested rule's specificity can depend on *all* parent selectors.
            && rule.block.value.iter().all(|v| matches!(v, ComponentValue::Declaration(_)))
        {
            list.children.retain_mut(|s| possible(s, classes));
            return !list.children.is_empty();
        }
        true
    });
}

pub(super) fn prune(sheet: &mut Stylesheet, classes: &BTreeSet<String>) {
    selectors(sheet, classes);
    let mut tokens = Tokens::default();
    sheet.visit_with(&mut tokens);
    // The layout compiler can emit --nb-gap:var(--nb-space-N) inline.
    if ["nb-grid", "nb-stack", "nb-flex"]
        .iter()
        .any(|s| classes.contains(*s))
    {
        tokens
            .roots
            .extend((1..=6).map(|n| Atom::from(format!("nb-space-{n}"))));
    }
    // Removing a name when first reached also terminates cycles. Only
    // unreachable definitions remain in the map at the end.
    while let Some(name) = tokens.roots.pop() {
        if let Some(deps) = tokens.dependencies.remove(&name) {
            tokens.roots.extend(deps);
        }
    }
    retain_rules(sheet, |rule| {
        rule.block.value.retain(|value| {
            if let ComponentValue::Declaration(decl) = value
                && let DeclarationName::DashedIdent(name) = &decl.name
            {
                return !tokens.dependencies.contains_key(&name.value);
            }
            true
        });
        !rule.block.value.is_empty()
    });
}

#[cfg(test)]
mod tests {
    use super::super::{css, location};

    fn optimize(source: &str, classes: &[&str]) -> String {
        let names = classes.iter().map(|s| s.to_string()).collect();
        let (bytes, _) = css(&location("ui.css", source), true, None, Some(&names)).unwrap();
        String::from_utf8(bytes).unwrap()
    }

    #[test]
    fn conditions_and_positive_alternatives() {
        let sheet = optimize(
            "@media print { .gone { color: red } }
             @media (forced-colors: active) { :where(.gone, .used):focus-visible { color: Highlight } }
             @container box (width < 40rem) { .gone .used { padding: 1rem } }
             :is(.used, .gone):disabled { opacity: .6 }
             :is(.used, .absent#id) { color: green }
             .used:not(.absent) { color: blue }",
            &["used"],
        );
        for absent in ["print", ".gone", "@container"] {
            assert!(!sheet.contains(absent), "{sheet}");
        }
        for present in [
            "forced-colors",
            ":focus-visible",
            ":disabled",
            ".absent#id",
            ":not(.absent)",
        ] {
            assert!(sheet.contains(present), "{sheet}");
        }
    }

    #[test]
    fn token_dependencies_include_fallbacks_overrides_and_cycles() {
        let sheet = optimize(
            ":root { --base: red; --tone: var(--base); --dark: blue; --fallback: pink;
                     --cycle: var(--a); --a: var(--cycle); --unused: var(--unused) }
             @media (prefers-color-scheme: dark) { :root { --tone: var(--dark) } }
             .gone { color: var(--unused) }
             .used { color: var(--tone, var(--fallback)); width: calc(1rem + var(--cycle, 0px)) }",
            &["used"],
        );
        assert!(!sheet.contains("--unused"), "{sheet}");
        for name in [
            "--base:",
            "--tone:",
            "--dark:",
            "--fallback:",
            "--cycle:",
            "--a:",
        ] {
            assert!(sheet.contains(name), "{sheet}");
        }
        assert_eq!(sheet.matches("--tone:").count(), 2);
    }

    #[test]
    fn embedded_ui_keeps_generated_gap_and_accessible_states() {
        let sheet = optimize(
            &crate::project::styles::all_sources(),
            &["nb-grid", "nb-button", "nb-button-primary"],
        );
        for live in [
            "--nb-space-5:",
            "--nb-blue-600:",
            "--nb-color-primary:",
            "--nb-control-height-md:",
            "forced-colors",
            ":focus-visible",
            ":disabled",
            "prefers-reduced-motion",
        ] {
            assert!(sheet.contains(live), "{live}: {sheet}");
        }
        for dead in [
            ".nb-button-danger",
            ".nb-switch",
            "--nb-font-mono:",
            "--nb-panel-padding:",
        ] {
            assert!(!sheet.contains(dead), "{dead}: {sheet}");
        }
    }
}
