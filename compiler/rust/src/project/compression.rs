//! Cache candidate and final wire sizes by content. Identical resources share one pair of encoding
//! attempts even if the public URLs must remain different.
use super::{File, FileRecord, Files};
use crate::{CompileResult, html::Location};
pub(super) use netbaui_encoding::encode;
use std::{collections::HashMap, rc::Rc};

type Pair<T> = [Option<T>; 2];
type Encodings = HashMap<String, Pair<Rc<File>>>;

#[derive(Default)]
pub(super) struct Cache {
    active: Encodings,
    retired: Encodings,
    estimates: HashMap<String, usize>,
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
        .is_some_and(|(_, ext)| TEXT.iter().any(|kind| ext.eq_ignore_ascii_case(kind)))
}

fn variants(result: std::io::Result<Pair<Vec<u8>>>) -> CompileResult<Pair<Rc<File>>> {
    let [br, gz] = result.map_err(|e| Location::project().error("NB2005", e.to_string()))?;
    Ok([
        br.map(|data| Rc::new(File::new("br:".into(), data))),
        gz.map(|data| Rc::new(File::new("gz:".into(), data))),
    ])
}

// Cold builds only. Bound concurrent encoder memory by assigning small
// buffers to the worker. Keep all trials on large inputs sequential.
fn batch(files: &Files, next: &mut Cache) -> CompileResult<()> {
    const MIN_BYTES: usize = 24 * 1024;
    if files.len() < 4 || files.values().map(|file| file.data.len()).sum::<usize>() < MIN_BYTES {
        return Ok(());
    }
    let mut missing = indexmap::IndexMap::new();
    for (path, file) in files {
        if eligible(path) && !next.active.contains_key(&file.hash) {
            missing.insert(file.hash.as_str(), file.data.as_ref());
        }
    }
    let bytes = missing.values().map(|data| data.len()).sum::<usize>();
    if bytes < MIN_BYTES || missing.len() < 4 {
        return Ok(());
    }
    // Finish the largest stream before starting a second encoder. This
    // keeps its high-water mark separate from the worker's scratch space.
    let mut remaining = bytes;
    if let Some((hash, data)) = missing
        .iter()
        .max_by_key(|(_, data)| data.len())
        .map(|(&hash, &data)| (hash, data))
        && data.len() >= 16 * 1024
    {
        next.active.insert(hash.into(), variants(encode(data))?);
        remaining -= data.len();
        missing.shift_remove(hash);
    }
    let mut jobs = [vec![], vec![]];
    let mut spare = remaining / 2;
    for (hash, data) in missing {
        let small = data.len() <= 4096 && data.len() <= spare;
        if small {
            spare -= data.len();
        }
        jobs[usize::from(small)].push((hash, data, None));
    }
    let [mut main, mut worker] = jobs;
    super::together(&mut main, &mut worker, |(_, data, result)| {
        *result = Some(encode(data))
    });
    for (hash, _, result) in main.into_iter().chain(worker) {
        next.active.insert(hash.into(), variants(result.unwrap())?);
    }
    Ok(())
}

fn cached<'a>(
    file: &File,
    previous: &Cache,
    next: &'a mut Cache,
) -> CompileResult<&'a Pair<Rc<File>>> {
    use std::collections::hash_map::Entry;
    Ok(match next.active.entry(file.hash.clone()) {
        Entry::Occupied(pair) => pair.into_mut(),
        Entry::Vacant(slot) => {
            let pair = match previous
                .active
                .get(&file.hash)
                .or_else(|| previous.retired.get(&file.hash))
            {
                Some(pair) => pair.clone(),
                None => variants(encode(&file.data))?,
            };
            slot.insert(pair)
        }
    })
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
        let estimate = next.estimates.entry(file.hash.clone()).or_insert_with(|| {
            previous
                .estimates
                .get(&file.hash)
                .copied()
                .unwrap_or_else(|| netbaui_encoding::estimate(&file.data))
        });
        return Ok(2 * *estimate);
    }
    Ok(cached(file, previous, next)?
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
    if previous.active.is_empty() && previous.retired.is_empty() {
        batch(files, next)?;
    }
    let mut records = [vec![], vec![]];
    let mut variants = Vec::new();
    let expected = previous.active.len().min(files.len());
    next.active.reserve(expected);
    variants.reserve(expected * 2);
    for list in &mut records {
        list.reserve(expected);
    }
    for (path, file) in files.iter().filter(|(name, _)| eligible(name)) {
        let pair = cached(file, previous, next)?;
        for (i, ext) in ["br", "gz"].iter().enumerate() {
            let name = format!("{path}.{ext}");
            if files.contains_key(&name) {
                return Err(at.error(
                    "NB5001",
                    format!("Asset collides with encoded output {name}"),
                ));
            }
            if let Some(variant) = &pair[i] {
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
    use brotli::{BrotliCompress, enc::BrotliEncoderParams};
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
fn uncompressed_plans_cache_only_estimates_for_current_inputs() {
    let first = File::new("sheet".into(), b"p {color:red}".repeat(100));
    let other = File::new("trial".into(), b"p {color:green}".repeat(100));
    let mut cold = Cache::default();
    let cost_before = cost(&first, &Cache::default(), &mut cold, false).unwrap();
    cost(&other, &Cache::default(), &mut cold, false).unwrap();
    assert_eq!(cold.estimates.len(), 2);
    assert!(cold.active.is_empty());
    let mut next = Cache::default();
    assert_eq!(cost(&first, &cold, &mut next, false).unwrap(), cost_before);
    assert_eq!(next.estimates.len(), 1);
    assert!(!next.estimates.contains_key(&other.hash));
    assert!(next.active.is_empty());
}

#[test]
fn cold_batch_and_cached_edits_match_serial_encodings() {
    let mut files = Files::new();
    for i in 0..8 {
        let body = format!("<p>Document {i}</p>").repeat(if i == 0 { 1000 } else { 130 });
        files.insert(
            format!("{i}.html"),
            File::new("page".into(), body.into_bytes()),
        );
    }
    files.insert("copy.html".into(), files["1.html"].clone());
    files.insert("image.png".into(), files["2.html"].clone());
    let originals = files.clone();
    let mut cold = Cache::default();
    cost(&files["3.html"], &Cache::default(), &mut cold, true).unwrap();
    let trial = cold.active[&files["3.html"].hash].clone();
    let records = precompress(&mut files, &Cache::default(), &mut cold).unwrap();
    assert_eq!(cold.active.len(), 8);
    assert!(Rc::ptr_eq(
        trial[0].as_ref().unwrap(),
        cold.active[&files["3.html"].hash][0].as_ref().unwrap()
    ));
    assert!(!files.contains_key("image.png.br"));
    for (name, file) in &originals {
        if eligible(name) {
            for (ext, expected) in ["br", "gz"].into_iter().zip(encode(&file.data).unwrap()) {
                assert_eq!(
                    files[&format!("{name}.{ext}")].data.as_ref(),
                    expected.unwrap()
                );
            }
        }
    }
    let mut warm = originals;
    let repeated = precompress(&mut warm, &cold, &mut Cache::default()).unwrap();
    assert_eq!(
        serde_json::to_vec(&records).unwrap(),
        serde_json::to_vec(&repeated).unwrap()
    );
    assert!(files.keys().eq(warm.keys()));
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
