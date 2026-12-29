// Prefer Brotli on ties, unless an explicit preference excludes it.
pub fn select_encoding<'a>(
    values: impl Iterator<Item = &'a str>,
    has_br: bool,
    has_gzip: bool,
) -> Option<&'static str> {
    let mut br = None;
    let mut gzip = None;
    let mut wildcard = None;
    let mut identity = None;
    for item in values.flat_map(|value| value.split(',')) {
        let (coding, q) = match item.split_once(';') {
            None => (item, 1.0),
            Some((coding, parameters)) => {
                let q = parameters
                    .trim()
                    .split_once('=')
                    .filter(|(k, _)| k.trim().eq_ignore_ascii_case("q"))
                    .and_then(|(_, v)| v.trim().parse::<f32>().ok())
                    .filter(|q| (0.0..=1.0).contains(q))
                    .unwrap_or(0.0);
                (coding, q)
            }
        };
        match coding.trim().to_ascii_lowercase().as_str() {
            "br" => br = Some(q),
            "gzip" | "x-gzip" => gzip = Some(q),
            "identity" => identity = Some(q),
            "*" => wildcard = Some(q),
            _ => (),
        }
    }
    let br = if has_br {
        br.or(wildcard).unwrap_or(0.0)
    } else {
        0.0
    };
    let gzip = if has_gzip {
        gzip.or(wildcard).unwrap_or(0.0)
    } else {
        0.0
    };
    if br > 0.0 && br >= gzip && br >= identity.unwrap_or(0.0) {
        Some("br")
    } else if gzip > 0.0 && gzip >= identity.unwrap_or(0.0) {
        Some("gzip")
    } else if identity == Some(0.0) || (identity.is_none() && wildcard == Some(0.0)) {
        None
    } else {
        Some("identity")
    }
}
