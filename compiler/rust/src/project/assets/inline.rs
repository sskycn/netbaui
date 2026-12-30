//! Parse and rewrite asset references embedded in HTML.
use super::transform;
use crate::{CompileResult, html::Location};

pub(in crate::project) fn srcset(
    value: &str,
    mut rewrite: impl FnMut(&str) -> CompileResult<String>,
) -> CompileResult<String> {
    // A comma in a data URI is part of the URL. Descriptors end at the next comma.
    let mut list = vec![];
    let mut rest = value.trim();
    while !rest.is_empty() {
        let (token, tail) = rest.split_at(rest.find(char::is_whitespace).unwrap_or(rest.len()));
        if let Some(raw) = token.strip_suffix(',') {
            list.push(rewrite(raw)?);
            rest = tail.trim_start();
        } else {
            let (descriptor, next) = tail.split_once(',').unwrap_or((tail, ""));
            list.push(rewrite(token)? + descriptor);
            rest = next.trim_start();
        }
    }
    Ok(list.join(", "))
}

// Resolve inline URLs at the layout or fragment where they were authored.
// Keep unrelated text verbatim until the HTML optimization pass.
pub(in crate::project) fn inline(
    text: &mut String,
    module: bool,
    attribute: bool,
    at: &Location,
    link: &mut transform::ScriptLink<'_>,
) -> CompileResult<()> {
    if text.contains("{{") || text.contains("{%") {
        return Ok(());
    }
    if module {
        if !text.contains("import") && !text.contains("export") {
            return Ok(());
        }
    } else if !text.as_bytes().contains(&b'\\') && !text.contains('@') {
        let lower = text.to_ascii_lowercase();
        if !lower.contains("url(") && !lower.contains("image-set(") {
            return Ok(());
        }
    }
    let css;
    let input = if attribute {
        css = format!("a{{{text}}}");
        &css
    } else {
        &*text
    };
    let source = transform::location(&at.origin.file, input);
    let mut changed = false;
    let mut rewrite = |url: &str, offset, script| {
        let replacement = link(url, offset, script)?;
        changed |= replacement != url;
        Ok(replacement)
    };
    let code = if module {
        let result = transform::javascript(&source, "inline".into(), false, false, &mut rewrite)?;
        if !changed {
            return Ok(());
        }
        std::str::from_utf8(&result.data).unwrap().to_owned()
    } else {
        let mut sheet =
            transform::stylesheet(&source, Some(&mut |raw, at| rewrite(raw, at, false)), None)?;
        if !changed {
            return Ok(());
        }
        transform::print_css(&mut sheet, false)
    };
    if attribute {
        let Some((_, block)) = code.split_once('{') else {
            return Ok(());
        };
        *text = block
            .trim_end()
            .strip_suffix('}')
            .unwrap_or(block)
            .trim()
            .to_owned();
    } else {
        if code
            .to_ascii_lowercase()
            .contains(if module { "</script" } else { "</style" })
        {
            return Err(at.error("NB2005", "Use an external asset for this inline reference"));
        }
        *text = code;
    }
    Ok(())
}
