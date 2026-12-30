//! Media is transported as base64 only inside the reviewed transaction.
use super::Result;
use base64::{Engine, engine::general_purpose::STANDARD};
use std::borrow::Cow;

pub(super) fn mime(file: &str) -> Option<&'static str> {
    Some(
        match file.rsplit_once('.')?.1.to_ascii_lowercase().as_str() {
            "png" => "image/png",
            "jpg" | "jpeg" => "image/jpeg",
            "gif" => "image/gif",
            "svg" => "image/svg+xml",
            "webp" => "image/webp",
            "avif" => "image/avif",
            "ico" => "image/x-icon",
            "woff" => "font/woff",
            "woff2" => "font/woff2",
            "ttf" => "font/ttf",
            "otf" => "font/otf",
            _ => return None,
        },
    )
}
pub(super) fn encode(bytes: &[u8]) -> String {
    STANDARD.encode(bytes)
}
pub(super) fn bytes<'a>(name: &str, text: &'a str) -> Result<Cow<'a, [u8]>> {
    if mime(name).is_none() {
        return Ok(Cow::Borrowed(text.as_bytes()));
    }
    STANDARD
        .decode(text)
        .map(Cow::Owned)
        .map_err(|_| "无效的资源数据".into())
}
pub(super) fn validate(name: &str, data: &str) -> Result<()> {
    let b = bytes(name, data)?;
    let ok = match mime(name) {
        Some("image/png") => b.starts_with(b"\x89PNG\r\n\x1a\n"),
        Some("image/jpeg") => b.starts_with(b"\xff\xd8\xff"),
        Some("image/gif") => b.starts_with(b"GIF87a") || b.starts_with(b"GIF89a"),
        Some("image/webp") => b.starts_with(b"RIFF") && b.get(8..12) == Some(b"WEBP"),
        Some("image/avif") => b.get(4..12) == Some(b"ftypavif"),
        Some("image/x-icon") => b.starts_with(&[0, 0, 1, 0]),
        Some("image/svg+xml") => std::str::from_utf8(&b).is_ok_and(static_svg),
        Some("font/woff2") => b.starts_with(b"wOF2"),
        Some("font/woff") => b.starts_with(b"wOFF"),
        Some("font/otf") => b.starts_with(b"OTTO"),
        Some("font/ttf") => b.starts_with(&[0, 1, 0, 0]),
        _ => false,
    };
    if !ok || b.len() > 4 * 1024 * 1024 {
        return Err("资源类型不匹配或超过 4 MiB".into());
    }
    Ok(())
}

// Imported icons are displayed as images. Accept static SVG only and keep
// the original bytes. Never insert the markup into the Studio document.
fn static_svg(s: &str) -> bool {
    use swc_html_ast::{Child, Namespace};
    let s = s.trim_start_matches('\u{feff}').trim();
    let s = s
        .strip_prefix("<?xml ")
        .and_then(|v| v.split_once("?>"))
        .map_or(s, |(_, rest)| rest.trim_start());
    if !s.starts_with("<svg")
        || !(s.ends_with("</svg>") || s.ends_with("/>"))
        || s.contains("<!")
        || s.contains("<?")
    {
        return false;
    }
    let Ok((doc, _)) = super::source::parse(s, false) else {
        return false;
    };
    let mut stack: Vec<_> = doc.children.iter().collect();
    let mut svg = false;
    while let Some(child) = stack.pop() {
        let Child::Element(el) = child else { continue };
        if !el.span.is_dummy() {
            if el.namespace != Namespace::SVG
                || !matches!(
                    el.tag_name.as_ref(),
                    "svg"
                        | "g"
                        | "defs"
                        | "symbol"
                        | "use"
                        | "path"
                        | "rect"
                        | "line"
                        | "polyline"
                        | "polygon"
                        | "circle"
                        | "ellipse"
                        | "text"
                        | "tspan"
                        | "title"
                        | "desc"
                        | "linearGradient"
                        | "radialGradient"
                        | "stop"
                        | "clipPath"
                        | "mask"
                        | "pattern"
                        | "marker"
                )
            {
                return false;
            }
            svg |= el.tag_name == "svg";
            for a in &el.attributes {
                let name = a.name.as_ref();
                if name.starts_with("on")
                    || name == "style"
                    || (name == "href" && !a.value.as_deref().is_some_and(|v| v.starts_with('#')))
                {
                    return false;
                }
            }
        }
        stack.extend(el.children.iter());
    }
    svg
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn imports_static_icons_only() {
        assert!(static_svg(
            r#"<svg xmlns="http://www.w3.org/2000/svg"><circle r="6"/></svg>"#
        ));
        assert!(!static_svg(r#"<svg onload = "run()"></svg>"#));
        assert!(!static_svg(
            r#"<svg><foreignObject><div>HTML</div></foreignObject></svg>"#
        ));
        assert!(!static_svg(r#"<svg><use href="elsewhere.svg"/></svg>"#));
    }
}
