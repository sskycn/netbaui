//! Cache candidate and final wire sizes by content. Identical resources share one pair of encoding
//! attempts even if the public URLs must remain different.
use super::{File, FileRecord, Files};
use crate::{CompileResult, html::Location};
use brotli::{BrotliCompress, enc::BrotliEncoderParams};
use flate2::{Compression, write::GzEncoder};

use std::{
    collections::HashMap,
    io::{self, Write},
    rc::Rc,
};

type Pair<T> = [Option<T>; 2];
pub(super) type Cache = HashMap<String, Pair<Rc<[u8]>>>;

pub(super) fn encode(data: &[u8]) -> io::Result<Pair<Vec<u8>>> {
    let mut br = None;
    let mut limit = data.len();
    // Higher quality is not monotonic, particularly for small ES modules.
    for (quality, disable_literal_context_modeling) in [(11, 0), (11, 1), (10, 0), (9, 0)] {
        let params = BrotliEncoderParams {
            quality,
            disable_literal_context_modeling,
            size_hint: data.len(),
            lgwin: (data.len() + 16).next_power_of_two().ilog2().clamp(10, 22) as i32,
            ..Default::default()
        };
        let mut bytes = Vec::new();
        BrotliCompress(&mut &data[..], &mut bytes, &params)?;
        if bytes.len() < limit {
            limit = bytes.len();
            br = Some(bytes);
        }
    }
    let mut encoder = GzEncoder::new(Vec::new(), Compression::best());
    encoder.write_all(data)?;
    let gzip = encoder.finish()?;
    Ok([br, (gzip.len() < data.len()).then_some(gzip)])
}

fn eligible(path: &str) -> bool {
    const TEXT: &[&str] = &[
        "html",
        "htm",
        "css",
        "js",
        "mjs",
        "cjs",
        "json",
        "svg",
        "xml",
        "txt",
        "webmanifest",
        "wasm",
    ];
    path.rsplit_once('.')
        .is_some_and(|(_, ext)| TEXT.contains(&ext.to_ascii_lowercase().as_str()))
}

// Compare both encodings, with identity fallback. Reuse the winning bytes
// when publishing and remember even an unsuccessful compression attempt.
pub(super) fn cost(
    file: &File,
    previous: &Cache,
    next: &mut Cache,
    precompress: bool,
) -> CompileResult<usize> {
    // An explicit opt-out should also avoid expensive Brotli trials. Use a
    // fast Gzip estimate on the same two-encoding scale for plan comparisons.
    if !precompress {
        let mut encoder = GzEncoder::new(Vec::new(), Compression::fast());
        encoder.write_all(&file.data).expect("writing to a Vec");
        return Ok(2 * encoder
            .finish()
            .expect("writing to a Vec")
            .len()
            .min(file.data.len()));
    }
    if !next.contains_key(&file.hash) {
        let pair = match previous.get(&file.hash) {
            Some(cached) => cached.clone(),
            None => encode(&file.data)
                .map_err(|e| Location::project().error("NB2005", e.to_string()))?
                .map(|value| value.map(Rc::from)),
        };
        next.insert(file.hash.clone(), pair);
    }
    Ok(next[&file.hash]
        .iter()
        .map(|v| v.as_ref().map_or(file.data.len(), |b| b.len()))
        .sum())
}

pub(super) fn precompress(
    files: &mut Files,
    previous: &Cache,
    next: &mut Cache,
) -> CompileResult<[Vec<FileRecord>; 2]> {
    let at = Location::project();
    let mut records = [vec![], vec![]];
    let mut variants = Vec::new();
    for (path, file) in files.iter().filter(|(name, _)| eligible(name)) {
        cost(file, previous, next, true)?;
        for (i, ext) in ["br", "gz"].iter().enumerate() {
            let name = format!("{path}.{ext}");
            if files.contains_key(&name) {
                return Err(at.error(
                    "NB5001",
                    format!("Asset collides with encoded output {name}"),
                ));
            }
            if let Some(data) = &next[&file.hash][i] {
                let variant = File::new(format!("{ext}:{path}"), data.clone());
                records[i].push(variant.record(&name));
                variants.push((name, variant));
            }
        }
    }
    files.extend(variants);
    Ok(records)
}
