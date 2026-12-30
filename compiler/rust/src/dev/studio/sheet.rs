//! Source positions for declaration edits. Never print a parsed stylesheet:
//! comments, whitespace and unrelated declarations belong to the author.
use super::Result;
use serde_json::{Value, json};
use swc_common::{SourceMap, Span, Spanned};
use swc_css_ast::{AtRule, ComponentValue, QualifiedRule, Stylesheet};
use swc_css_visit::{Visit, VisitWith};

pub(super) fn inspect(text: &str) -> Result<Value> {
    if text.len() > 4 * 1024 * 1024 {
        return Err("样式表过大".into());
    }
    let cm = SourceMap::default();
    let file = cm.new_source_file(swc_common::FileName::Anon.into(), text.to_owned());
    let mut errors = vec![];
    let sheet: Stylesheet =
        swc_css_parser::parse_file(&file, None, Default::default(), &mut errors)
            .map_err(|e| e.message().to_string())?;
    if let Some(e) = errors.first() {
        return Err(e.message().to_string());
    }
    let mut index = Index {
        text,
        base: text.len() - file.src.len(),
        rules: vec![],
        scope: vec![],
    };
    sheet.visit_with(&mut index);
    Ok(json!(index.rules))
}
struct Index<'a> {
    text: &'a str,
    base: usize,
    rules: Vec<Value>,
    scope: Vec<String>,
}
impl Index<'_> {
    fn range(&self, s: Span) -> std::ops::Range<usize> {
        (self.base + s.lo.0.saturating_sub(1) as usize)
            ..(self.base + s.hi.0.saturating_sub(1) as usize)
    }
    fn literal(&self, s: Span) -> &str {
        self.text.get(self.range(s)).unwrap_or_default()
    }
}
impl Visit for Index<'_> {
    fn visit_at_rule(&mut self, n: &AtRule) {
        if let Some(block) = &n.block {
            let range = self.range(n.span).start..self.range(block.span).start;
            self.scope
                .push(self.text.get(range).unwrap_or_default().trim().to_owned());
            block.visit_children_with(self);
            self.scope.pop();
        }
    }
    fn visit_qualified_rule(&mut self, n: &QualifiedRule) {
        let mut fields = vec![];
        let block = self.range(n.block.span);
        let selector = self.literal(n.prelude.span()).trim();
        if selector.is_empty() || !self.literal(n.block.span).ends_with('}') {
            return;
        }
        for c in &n.block.value {
            let ComponentValue::Declaration(d) = c else {
                continue;
            };
            let (Some(first), Some(last)) = (d.value.first(), d.value.last()) else {
                continue;
            };
            let from = self.range(first.span()).start;
            let to = self.range(last.span()).end;
            let range = self.range(d.span);
            let name = self.literal(d.name.span());
            let Some(value) = self.text.get(from..to) else {
                continue;
            };
            if from < range.start || to > range.end || range.end >= block.end {
                continue;
            }
            let end = range.end + usize::from(self.text.as_bytes().get(range.end) == Some(&b';'));
            fields.push(
                json!({"name":name,"value":value,"start":range.start,"end":end,"from":from,"to":to,
                "important":d.important.is_some(),"comment":self.literal(d.span).contains("/*")}),
            );
        }
        self.rules.push(json!({"selector":selector,"scope":self.scope,"start":self.range(n.span).start,"at":block.end-1,"fields":fields}));
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn preserves_comments_and_important() {
        let s = "\u{feff}/*红*/\r\n@media (max-width: 710px){.card:hover {\n  color: /*keep*/ red !important;\n  display: grid\n}}";
        let rules = inspect(s).unwrap();
        assert_eq!(rules[0]["selector"], ".card:hover");
        assert_eq!(rules[0]["scope"][0], "@media (max-width: 710px)");
        let item = &rules[0]["fields"][0];
        assert_eq!(item["important"], true);
        assert_eq!(
            &s[item["from"].as_u64().unwrap() as usize..item["to"].as_u64().unwrap() as usize],
            "red"
        );
        assert_eq!(rules[0]["fields"][1]["value"], "grid");
    }
}
