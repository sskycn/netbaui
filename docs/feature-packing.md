# Feature packing and publication verification

[简体中文](feature-packing.zh-CN.md) · [Samples and executable hashes](feature-packing.json) · [Usage and limits](compiler-rust.md#feature-and-name-optimization)

The largest measured saving in JavaScript came from a controlled page with a native Form, local searchable Select and unpaginated Table. Brotli fell by 2,207 bytes (9.55%). The 11-page example site including Agri saved 164 bytes (0.36%). Fleetdesk passes its Table factory to a generated resource handler. The linker keeps that implementation intact. Its output sizes were unchanged.

## Reproduction

```sh
node scripts/review/packing.mjs /path/to/baseline-kit /path/to/candidate-kit
node scripts/review/packing.mjs --ci /path/to/candidate-kit
```

Use unpacked native 0.13.0 kits with matching UI assets. The control came from `dd9515e`. The candidate used Rust 1.100.0, Apple M4, macOS arm64. Each kit built identical inputs with production defaults and a manifest. The script alternates order, discards two warm-ups and reports medians from ten samples. Clean runs start with no publication or journal. Restart uses a fresh CLI process. Edits change one label in a live project. Peak RSS uses separate clean runs under `/usr/bin/time`. Byte counts include every manifest asset once with identity fallback. Each encoded copy is decompressed and compared. After edits the candidate runs `check --deep` and both editions must match their own clean builds by path and digest.

## Measurements

Values show control → candidate. Times are milliseconds, size columns are bytes and memory is MiB.

| Project | Raw | Gzip | Brotli | Clean | Restart | Edit | Peak RSS |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Fleetdesk | 119,146 → 119,146 | 41,095 → 41,095 | 35,253 → 35,253 | 99.359 → 98.971 | 4.724 → 4.784 | 2.870 → 2.974 | 23.203 → 23.164 |
| Examples | 142,540 → 142,004 | 53,179 → 52,980 | 46,131 → 45,967 | 126.224 → 129.815 | 6.364 → 6.502 | 5.421 → 5.377 | 24.016 → 24.133 |
| Finite classes | 5,270 → 5,270 | 1,877 → 1,877 | 1,540 → 1,540 | 12.579 → 12.588 | 2.975 → 2.989 | 1.810 → 1.749 | 15.149 → 15.328 |
| Table + Form + Select | 77,379 → 70,156 | 25,719 → 23,238 | 23,120 → 20,913 | 79.438 → 75.059 | 3.430 → 3.522 | 2.045 → 1.953 | 22.953 → 22.742 |
| Private names | 653 → 461 | 406 → 298 | 281 → 227 | 7.227 → 7.085 | 2.974 → 2.933 | 1.878 → 1.784 | 11.250 → 11.258 |

The last three rows are targeted fixtures. The finite-class case uses a template and a literal class toggle. Private names uses an opt-in prefix, a label, an input and a local stylesheet. The seven existing static pages and the private fixture stayed script-free. The examples took 3.591 ms longer on a clean build and used 0.117 MiB more peak RSS. Fleetdesk edits took 0.104 ms longer. These small shifts on one host do not establish a general speedup.

## Browser observations

With `FLEETDESK_KIT` pointing to each executable, `pnpm benchmark:workflow` used five fresh Chromium 141.0.7390.37 contexts per route on loopback. Orders kept seven requests and 29,017 body bytes. Median load went from 23.5 to 23.2 ms and script time from 7.19 to 7.07 ms. Devices kept seven requests and 28,952 bytes, with load from 23.5 to 24.1 ms and script time from 7.12 to 7.28 ms.

The standalone [Form](forms.md) preserves replay identity and rechecks asynchronous work. Its minified size went from 16,605 to 16,978 bytes, Gzip from 6,481 to 6,625 and Brotli from 5,895 to 6,036. In `scripts/benchmark-forms.mjs`, 500 fields took 0.345 → 0.340 ms per patch, 0.090 → 0.105 ms per read, 0.295 → 0.295 ms per replacement and 0.500 → 0.530 ms per validation. Each value is the median of nine batches of 20 operations.

The Linux CI benchmark publishes JSON with raw samples, timing, RSS and sizes. It checks integrity, clean equivalence, named script-free pages and measured Brotli limits. Elapsed time and RSS are observations because hosted runner load varies.
