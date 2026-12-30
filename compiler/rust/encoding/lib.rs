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
    // Prefer quality 11 on mid-sized assets. Keep the quality 10 trial
    // for small payloads, highly repetitive input and the streaming path.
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
    let compare_quality = data.len() <= 2048 || data.len() >= 65536 || best.len() < data.len() / 8;
    let mut consider = |candidate: Vec<u8>| {
        if candidate.len() < best.len() {
            best = candidate;
        }
    };
    if compare_quality {
        consider(trial(10, 0, BROTLI_MODE_GENERIC)?);
    }
    // The alternate context helps short multilingual JS and CSS. On larger
    // HTML documents it repeated the expensive search on each layout edit.
    if data.len() <= 2048 || data.len() <= 4096 && !data.starts_with(b"<") {
        let mixed =
            data.len() >= 1024 && data.iter().filter(|b| !b.is_ascii()).count() > data.len() / 24;
        if !mixed {
            consider(trial(11, 1, BROTLI_MODE_GENERIC)?);
        } else {
            consider(trial(11, 0, BROTLI_FORCE_SIGNED_PRIOR)?);
        }
        if data.len() <= 512 {
            consider(trial(4, 0, BROTLI_MODE_GENERIC)?);
        }
    }
    let br = (best.len() < data.len()).then_some(best);
    let gzip_trial = |level| {
        let mut encoder = GzEncoder::new(Vec::new(), level);
        encoder.write_all(data)?;
        encoder.finish()
    };
    let mut gzip = gzip_trial(Compression::best())?;
    // A shorter match search sometimes encodes minified modules better.
    if (2048..65536).contains(&data.len()) {
        let alternative = gzip_trial(Compression::new(7))?;
        if alternative.len() < gzip.len() {
            gzip = alternative;
        }
    }
    Ok([br, (gzip.len() < data.len()).then_some(gzip)])
}

// Verify previously published bytes against the current uncompressed input.
// Never allocate an output buffer based on a persisted size or archive header.
pub fn matches(source: &[u8], br: &[u8], gz: &[u8]) -> bool {
    matches_variant(source, gz, false) && matches_variant(source, br, true)
}

/// Verify each optional representation separately, including single-codec outputs.
pub fn matches_variant(source: &[u8], bytes: &[u8], brotli: bool) -> bool {
    fn equal(mut decoded: impl std::io::Read, source: &[u8]) -> bool {
        let mut scratch = [0u8; 8192];
        for chunk in source.chunks(scratch.len()) {
            let buf = &mut scratch[..chunk.len()];
            if decoded.read_exact(buf).is_err() || buf != chunk {
                return false;
            }
        }
        matches!(decoded.read(&mut scratch), Ok(0))
    }
    if brotli {
        equal(brotli::Decompressor::new(bytes, 4096), source)
    } else {
        let mut gzip = flate2::bufread::GzDecoder::new(bytes);
        equal(&mut gzip, source) && gzip.into_inner().is_empty()
    }
}

#[test]
fn variants_round_trip_across_trial_boundaries() {
    use std::io::Read;
    let source = "const label='维护工单';document.title=label;\n".repeat(1800);
    for size in [512, 1024, 2047, 2048, 2049, 4096, 4097, 65535, 65536] {
        let input = &source.as_bytes()[..size];
        let [br, gz] = encode(input).unwrap().map(Option::unwrap);
        assert!(matches(input, &br, &gz));
        assert!(!matches(&input[1..], &br, &gz));
        assert!(!matches(input, &br[..br.len() - 1], &gz));
        assert!(!matches(input, &br, &gz[..gz.len() - 1]));
        let mut output = vec![];
        brotli::Decompressor::new(&br[..], 4096)
            .read_to_end(&mut output)
            .unwrap();
        assert_eq!(output.as_slice(), input);
        output.clear();
        flate2::read::GzDecoder::new(&gz[..])
            .read_to_end(&mut output)
            .unwrap();
        assert_eq!(output.as_slice(), input);
        for level in [9, 7] {
            if level == 7 && !(2048..65536).contains(&size) {
                continue;
            }
            let mut encoder = GzEncoder::new(Vec::new(), Compression::new(level));
            encoder.write_all(input).unwrap();
            assert!(gz.len() <= encoder.finish().unwrap().len());
        }
    }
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
