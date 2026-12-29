//! Precompress final bytes only. Keep original URLs and files for identity responses.
use super::{File, FileRecord, Files};
use crate::{CompileResult, html::Location};
use brotli::{BrotliCompress, enc::BrotliEncoderParams};
use std::{collections::HashMap, rc::Rc};

// Cache both wins and misses, keyed by the unencoded content digest.
pub(super) type Cache = HashMap<String, Option<Rc<[u8]>>>;

fn encode(data: &[u8]) -> std::io::Result<Option<Rc<[u8]>>> {
    let mut best = None;
    let mut limit = data.len();
    // Higher quality is not monotonic, particularly for small ES modules.
    for (quality, disable_literal_context_modeling) in [(11, 0), (11, 1), (10, 0), (9, 0)] {
        let params = BrotliEncoderParams {
            quality,
            disable_literal_context_modeling,
            size_hint: data.len(),
            ..Default::default()
        };
        let mut bytes = Vec::new();
        BrotliCompress(&mut &data[..], &mut bytes, &params)?;
        if bytes.len() < limit {
            limit = bytes.len();
            best = Some(bytes.into());
        }
    }
    Ok(best)
}

pub(super) fn precompress(
    files: &mut Files,
    previous: &Cache,
    next: &mut Cache,
) -> CompileResult<Vec<FileRecord>> {
    let at = Location::project();
    let mut variants = Vec::new();
    for (path, file) in files.iter() {
        let Some((_, ext)) = path.rsplit_once('.') else {
            continue;
        };
        if !matches!(
            ext.to_ascii_lowercase().as_str(),
            "html"
                | "htm"
                | "css"
                | "js"
                | "mjs"
                | "cjs"
                | "json"
                | "svg"
                | "xml"
                | "txt"
                | "webmanifest"
                | "wasm"
        ) {
            continue;
        }
        let name = format!("{path}.br");
        if files.contains_key(&name) {
            return Err(at.error(
                "NB5001",
                format!("Asset collides with Brotli output {name}"),
            ));
        }
        let compressed = match next.get(&file.hash).or_else(|| previous.get(&file.hash)) {
            Some(cached) => cached.clone(),
            None => encode(&file.data).map_err(|e| at.error("NB2005", format!("{path}: {e}")))?,
        };
        next.insert(file.hash.clone(), compressed.clone());
        if let Some(data) = compressed {
            variants.push((name, File::new(format!("br:{path}"), data)));
        }
    }
    let records = variants
        .iter()
        .map(|(path, file)| file.record(path))
        .collect();
    files.extend(variants);
    Ok(records)
}
