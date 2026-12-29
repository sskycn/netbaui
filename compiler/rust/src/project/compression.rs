//! Cache candidate and final wire sizes by content. Identical resources share one pair of encoding
//! attempts even if the public URLs must remain different.
use super::{File, FileRecord, Files};
use crate::{CompileResult, html::Location};
use brotli::{
    BrotliCompress, BrotliCompressCustomAlloc,
    enc::{
        BrotliEncoderParams, StandardAlloc,
        backward_references::BrotliEncoderMode::{BROTLI_FORCE_SIGNED_PRIOR, BROTLI_MODE_GENERIC},
    },
};
use flate2::{Compression, write::GzEncoder};

use std::{
    collections::HashMap,
    io::{self, Write},
    rc::Rc,
};

type Pair<T> = [Option<T>; 2];
type Encodings = HashMap<String, Pair<Rc<File>>>;

#[derive(Default)]
pub(super) struct Cache {
    active: Encodings,
    retired: Encodings,
}

impl Cache {
    // Undoing a small edit should not run every encoder again. Only retain
    // replaced content from one successful build, never an unbounded history.
    pub fn remember(&mut self, previous: &mut Self) {
        let mut budget = 64 * 1024;
        for (hash, pair) in previous.active.drain() {
            if self.active.contains_key(&hash) {
                continue;
            }
            let size = pair.iter().flatten().map(|b| b.data.len()).sum::<usize>();
            if size <= budget {
                budget -= size;
                self.retired.insert(hash, pair);
                if self.retired.len() == 16 {
                    break;
                }
            }
        }
    }
}

pub(super) fn encode(data: &[u8]) -> io::Result<Pair<Vec<u8>>> {
    // A second input read makes Brotli expand a short first block into a
    // full ring buffer. Feed sub-64 KiB assets in one read and reuse the
    // scratch space across trials. Keep larger inputs on the streaming path.
    let mut scratch = (4097..65536)
        .contains(&data.len())
        .then(|| vec![0; data.len()]);
    // Quality 9 allocates a 32 MiB match table even for tiny inputs.
    // Compare the two high-quality encodings first. On large files the
    // second quality-11 context pass cost more than any measured saving.
    let mut trial = |quality, disable_literal_context_modeling, mode| {
        let params = BrotliEncoderParams {
            mode,
            quality,
            disable_literal_context_modeling,
            size_hint: data.len(),
            lgwin: (data.len() + 16).next_power_of_two().ilog2().clamp(10, 22) as i32,
            ..Default::default()
        };
        let mut bytes = Vec::new();
        if let Some(input) = scratch.as_mut() {
            BrotliCompressCustomAlloc(
                &mut &data[..],
                &mut bytes,
                input,
                &mut [0; 4096],
                &params,
                StandardAlloc::default(),
            )?;
        } else {
            BrotliCompress(&mut &data[..], &mut bytes, &params)?;
        }
        Ok::<_, io::Error>(bytes)
    };
    let mut best = trial(11, 0, BROTLI_MODE_GENERIC)?;
    let other = trial(10, 0, BROTLI_MODE_GENERIC)?;
    let close = other.len() <= best.len() + best.len() / 100;
    if other.len() < best.len() {
        best = other;
    }
    let mut consider = |candidate: Vec<u8>| {
        if candidate.len() < best.len() {
            best = candidate;
        }
    };
    if data.len() <= 4096 {
        // Short mixed-script documents favor byte context over disabling
        // context entirely. Try an alternate prior when the first two are close.
        let mixed =
            data.len() >= 1024 && data.iter().filter(|b| !b.is_ascii()).count() > data.len() / 16;
        if !mixed {
            consider(trial(11, 1, BROTLI_MODE_GENERIC)?);
        } else if close {
            consider(trial(11, 0, BROTLI_FORCE_SIGNED_PRIOR)?);
        }
        if data.len() <= 512 {
            consider(trial(4, 0, BROTLI_MODE_GENERIC)?);
        }
    }
    let br = (best.len() < data.len()).then_some(best);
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
    if !next.active.contains_key(&file.hash) {
        let pair = match previous
            .active
            .get(&file.hash)
            .or_else(|| previous.retired.get(&file.hash))
        {
            Some(cached) => cached.clone(),
            None => {
                // The digest belongs to the encoded bytes, independent of the
                // public URL. Reuse it for duplicates and unchanged outputs.
                let [br, gz] = encode(&file.data)
                    .map_err(|e| Location::project().error("NB2005", e.to_string()))?;
                [
                    br.map(|data| Rc::new(File::new("br:".into(), data))),
                    gz.map(|data| Rc::new(File::new("gz:".into(), data))),
                ]
            }
        };
        next.active.insert(file.hash.clone(), pair);
    }
    Ok(next.active[&file.hash]
        .iter()
        .map(|v| v.as_ref().map_or(file.data.len(), |b| b.data.len()))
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
            if let Some(variant) = &next.active[&file.hash][i] {
                records[i].push(variant.record(&name));
                variants.push((name, variant.as_ref().clone()));
            }
        }
    }
    files.extend(variants);
    Ok(records)
}

#[test]
fn short_blocks_match_streaming_brotli_at_buffer_boundaries() {
    let source = b".row{color:var(--nb-color-primary)}".repeat(2000);
    for size in [4097, 8192, 65535, 65536, 65537] {
        let input = &source[..size];
        let expected = [11, 10].map(|quality| {
            let params = BrotliEncoderParams {
                quality,
                size_hint: size,
                lgwin: (size + 16).next_power_of_two().ilog2() as i32,
                ..Default::default()
            };
            let mut bytes = Vec::new();
            BrotliCompress(&mut &input[..], &mut bytes, &params).unwrap();
            bytes
        });
        let best = expected.iter().min_by_key(|bytes| bytes.len()).unwrap();
        assert_eq!(encode(input).unwrap()[0].as_ref().unwrap(), best);
    }
}

#[test]
fn undo_reuses_exact_encodings_and_expires_after_one_generation() {
    let file = File::new("page".into(), "hello world".repeat(200).into_bytes());
    let mut first = Cache::default();
    cost(&file, &Cache::default(), &mut first, true).unwrap();
    let original = first.active[&file.hash].clone();

    let mut edited = Cache::default();
    edited.remember(&mut first);
    let mut restored = Cache::default();
    cost(&file, &edited, &mut restored, true).unwrap();
    for (before, after) in original.iter().zip(&restored.active[&file.hash]) {
        assert!(Rc::ptr_eq(
            before.as_ref().unwrap(),
            after.as_ref().unwrap()
        ));
    }
    restored.remember(&mut edited);
    assert!(restored.retired.is_empty());

    let entry = |n| Some(Rc::new(File::new("br:".into(), vec![0; n])));
    for n in 0..50 {
        restored.active.insert(n.to_string(), [entry(5000), None]);
    }
    restored.active.insert("large".into(), [entry(65537), None]);
    let mut next = Cache::default();
    next.remember(&mut restored);
    assert!(!next.retired.contains_key("large"));
    assert!(next.retired.len() <= 16);
    assert!(
        next.retired
            .values()
            .flatten()
            .flatten()
            .map(|b| b.data.len())
            .sum::<usize>()
            <= 65536
    );
    let mut later = Cache::default();
    later.remember(&mut next);
    assert!(later.retired.is_empty());
}
