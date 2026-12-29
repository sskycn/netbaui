use percent_encoding::percent_decode_str;
use std::path::Path;
use tiny_http::Request;

pub(crate) fn mime(file: &Path) -> &'static str {
    match file
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
        .as_str()
    {
        "html" | "htm" => "text/html",
        "css" => "text/css",
        "js" | "mjs" | "cjs" => "text/javascript",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "avif" => "image/avif",
        "woff" => "font/woff",
        "ttf" => "font/ttf",
        "otf" => "font/otf",
        "woff2" => "font/woff2",
        "json" => "application/json",
        "webmanifest" => "application/manifest+json",
        "wasm" => "application/wasm",
        "xml" => "application/xml",
        "txt" => "text/plain",
        _ => "application/octet-stream",
    }
}

pub(crate) fn negotiate(request: &Request, has_br: bool, has_gzip: bool) -> Option<&'static str> {
    let values = request
        .headers()
        .iter()
        .filter(|h| h.field.equiv("Accept-Encoding"))
        .map(|h| h.value.as_str());
    crate::negotiation::select_encoding(values, has_br, has_gzip)
}

// Decode only after splitting. An encoded slash cannot turn into a route boundary.
pub(crate) fn request_path(raw: &str) -> Option<String> {
    let raw = raw.strip_prefix('/')?;
    if raw.contains('#')
        || raw.split('%').skip(1).any(|p| {
            !p.as_bytes()
                .get(..2)
                .is_some_and(|pair| pair.iter().all(u8::is_ascii_hexdigit))
        })
    {
        return None;
    }
    let mut decoded = String::with_capacity(raw.len() + 1);
    let mut parts = raw.split('/').peekable();
    while let Some(part) = parts.next() {
        let segment = percent_decode_str(part).decode_utf8().ok()?;
        if (segment.is_empty() && parts.peek().is_some())
            || matches!(segment.as_ref(), "." | "..")
            || segment.contains(['/', '\\', '\0', ':'])
            || segment.chars().any(char::is_control)
        {
            return None;
        }
        decoded.push('/');
        decoded.push_str(&segment);
    }
    Some(decoded)
}

pub(crate) fn index_path(name: &str) -> std::borrow::Cow<'_, str> {
    if name.is_empty() || name.ends_with('/') {
        format!("{name}index.html").into()
    } else {
        name.into()
    }
}
