//! Only replace image URLs whose complete set of consumers is known.
use super::super::{Config, Files, Graph, PageRecord};
use base64::prelude::*;
use std::collections::{HashMap, HashSet};

fn mime(name: &str) -> Option<&'static str> {
    Some(match name.rsplit_once('.')?.1 {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "gif" => "image/gif",
        "svg" => "image/svg+xml",
        _ => return None,
    })
}

pub(super) enum Choice {
    Alias(String),
    Inline,
}

pub(super) fn data_url(name: &str, data: &[u8]) -> String {
    let kind = mime(name).expect("inline candidate has a supported type");
    format!("data:{kind};base64,{}", BASE64_STANDARD.encode(data))
}

pub(super) fn choices(
    cfg: &Config,
    pages: &[PageRecord],
    files: &Files,
    old: &Graph,
    next: &mut Graph,
) -> HashMap<String, Choice> {
    let mut choices = HashMap::new();
    if !cfg.settings.styles.is_empty()
        || !next
            .pages
            .values()
            .any(|p| p.classes.is_some() && !p.assets.usage.images.is_empty())
    {
        return choices;
    }
    let mut groups = HashMap::<_, Vec<&str>>::new();
    let mut seen = HashSet::new();
    let mut fixed = HashSet::new();
    let mut repeated = HashSet::new();
    for page in pages {
        let built = &next.pages[&page.entry];
        for name in page.assets.keys().map(String::as_str) {
            let Some(kind) = mime(name) else { continue };
            match built.assets.usage.images.get(name) {
                Some(count) if built.classes.is_some() => {
                    if *count > 1 {
                        repeated.insert(name);
                    }
                }
                _ => {
                    fixed.insert(name);
                }
            }
            if !seen.insert(name) {
                repeated.insert(name);
                continue;
            }
            // SVG resources may themselves contain relative paths.
            let dir = if kind == "image/svg+xml" {
                name.rsplit_once('/').map(|p| p.0)
            } else {
                None
            };
            groups
                .entry((&files[name].hash, kind, dir))
                .or_default()
                .push(name);
        }
    }
    for ((hash, kind, _), names) in groups {
        let shared = names.len() > 1;
        let canonical = *names
            .iter()
            .min_by_key(|&&n| (!fixed.contains(n), n.len(), n))
            .unwrap();
        let data = &files[canonical].data;
        if !shared
            && (!cfg.settings.inline_assets
                || kind == "image/svg+xml"
                || data.len() > 4096
                || repeated.contains(canonical))
        {
            continue;
        }
        if names.iter().all(|name| fixed.contains(name)) {
            continue;
        }
        let key = (hash.clone(), kind);
        let still = old
            .still_images
            .get(&key)
            .copied()
            .unwrap_or_else(|| static_image(kind, data));
        next.still_images.insert(key, still);
        if !still {
            continue;
        }
        if shared {
            for name in names {
                if name != canonical && !fixed.contains(name) {
                    choices.insert(name.to_owned(), Choice::Alias(canonical.to_owned()));
                }
            }
        } else {
            choices.insert(canonical.to_owned(), Choice::Inline);
        }
    }
    choices
}

// A malformed or unsupported header keeps the original asset. Skip compressed
// payloads by length and never search for marker bytes inside pixel data.
fn static_image(kind: &str, data: &[u8]) -> bool {
    match kind {
        "image/png" => png(data),
        "image/gif" => gif(data),
        "image/webp" => webp(data),
        "image/avif" => avif(data),
        "image/jpeg" => data.starts_with(&[0xff, 0xd8, 0xff]),
        "image/svg+xml" => true,
        _ => false,
    }
}

fn png(data: &[u8]) -> bool {
    let Some(mut rest) = data
        .strip_prefix(b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR")
        .and_then(|s| s.get(17..))
    else {
        return false;
    };
    while rest.len() >= 12 {
        let len = u32::from_be_bytes(rest[..4].try_into().unwrap()) as usize;
        if len > rest.len() - 12 {
            return false;
        }
        match &rest[4..8] {
            b"acTL" | b"IEND" => return false,
            b"IDAT" => return true,
            _ => rest = &rest[len + 12..],
        }
    }
    false
}

fn webp(data: &[u8]) -> bool {
    if data.len() < 20 || &data[..4] != b"RIFF" || &data[8..12] != b"WEBP" {
        return false;
    }
    let size = u32::from_le_bytes(data[4..8].try_into().unwrap()) as usize;
    let len = u32::from_le_bytes(data[16..20].try_into().unwrap()) as usize;
    if size != data.len() - 8 || len > data.len() - 20 {
        return false;
    }
    match &data[12..16] {
        b"VP8X" => len == 10 && data[20] & 2 == 0,
        b"VP8 " => len >= 10,
        b"VP8L" => len >= 5,
        _ => false,
    }
}

fn avif(data: &[u8]) -> bool {
    if data.len() < 16 || &data[4..8] != b"ftyp" {
        return false;
    }
    let len = u32::from_be_bytes(data[..4].try_into().unwrap()) as usize;
    let Some(brands) = data.get(16..len) else {
        return false;
    };
    let (brands, trailing) = brands.as_chunks::<4>();
    if !trailing.is_empty() {
        return false;
    }
    let mut avif = false;
    for brand in std::iter::once(&data[8..12]).chain(brands.iter().map(|v| v.as_slice())) {
        if brand == b"avis" {
            return false;
        }
        avif |= brand == b"avif";
    }
    avif
}

fn gif(data: &[u8]) -> bool {
    fn palette(flags: u8) -> usize {
        if flags & 0x80 == 0 {
            0
        } else {
            6 << (flags & 7)
        }
    }
    if data.len() < 13 || !matches!(&data[..6], b"GIF87a" | b"GIF89a") {
        return false;
    }
    let mut at = 13 + palette(data[10]);
    let mut frame = false;
    while let Some(byte) = data.get(at) {
        match byte {
            0x3b => return frame,
            0x21 => at += 2, // extension and label
            0x2c if !frame && data.len() - at >= 11 => {
                frame = true;
                at += 11 + palette(data[at + 9]); // descriptor, palette and LZW code size
            }
            _ => return false,
        }
        loop {
            let Some(&len) = data.get(at) else {
                return false;
            };
            at += 1 + len as usize;
            if len == 0 {
                break;
            }
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gif_skips_palettes_extensions_and_lzw_blocks() {
        let mut one = b"GIF89a\x01\0\x01\0\x80\0\0,12345!\xfe\x03,,,\0".to_vec();
        let frame = b",\0\0\0\0\x01\0\x01\0\x80,,1234\x02\x03,,,\0";
        one.extend_from_slice(frame);
        assert!(!gif(&one));
        one.push(b';');
        assert!(gif(&one));
        one.pop();
        one.extend_from_slice(frame);
        one.push(b';');
        assert!(!gif(&one));
        assert!(!gif(b"not a GIF"));
    }

    #[test]
    fn webp_uses_animation_flag_and_checks_declared_lengths() {
        let mut header = *b"RIFF\x16\0\0\0WEBPVP8X\x0a\0\0\0\0\0\0\0ANIM\x01\0";
        assert!(webp(&header));
        assert!(!webp(&header[..28]));
        header[20] = 2;
        assert!(!webp(&header));
        assert!(webp(b"RIFF\x16\0\0\0WEBPVP8 \x0a\0\0\0ANIMxxANMF"));
    }

    #[test]
    fn avif_only_considers_aligned_brands_in_the_ftyp_box() {
        assert!(avif(b"\0\0\0\x14ftypavifavismif1avis"));
        assert!(!avif(b"\0\0\0\x14ftypavif0000avis"));
        assert!(!avif(b"\0\0\0\x14ftypavis0000avif"));
        assert!(!avif(b"\0\0\0\x18ftypavif0000mif1"));
        assert!(!avif(b"\0\0\0\x11ftypavif0000x"));
    }

    #[test]
    fn png_stops_at_idat_and_rejects_truncated_metadata() {
        let mut png = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR".to_vec();
        png.extend([0; 17]);
        png.extend_from_slice(b"\0\0\0\x04IDATacTL0000");
        assert!(static_image("image/png", &png));
        for len in 0..png.len() {
            assert!(!static_image("image/png", &png[..len]));
        }
        png[33] = 255;
        assert!(!super::png(&png));
    }
}
