//! NetbaUI's fixed encoding trials. Keep their generic implementations
//! out of the project library's code generation and incremental rebuilds.
use brotli::{
    BrotliCompress, BrotliCompressCustomAlloc,
    enc::{
        BrotliEncoderParams, StandardAlloc,
        backward_references::BrotliEncoderMode::{BROTLI_FORCE_SIGNED_PRIOR, BROTLI_MODE_GENERIC},
    },
};
use flate2::{Compression, write::GzEncoder};
use std::io::{self, Write};

pub fn estimate(data: &[u8]) -> usize {
    let mut encoder = GzEncoder::new(Vec::new(), Compression::fast());
    encoder.write_all(data).expect("writing to a Vec");
    encoder
        .finish()
        .expect("writing to a Vec")
        .len()
        .min(data.len())
}

pub fn encode(data: &[u8]) -> io::Result<[Option<Vec<u8>>; 2]> {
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
