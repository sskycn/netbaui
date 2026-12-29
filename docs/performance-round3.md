# Native memory, transfer and page loading

[简体中文](performance-round3.zh-CN.md) · [Previous measurements](native-performance.md) · [Compiler options](compiler-rust.md)

This review compares NetbaUI 0.13.0 at `2459449` with the third optimization pass. It uses the six-page Fleetdesk application and the 11-page compiler example. The main improvements were lower peak memory, faster data display under network latency and a smaller Fleetdesk stylesheet. Existing projects can keep their settings. Full builds took slightly longer and some first paints moved later.

## What the profile showed

- In an instrumented Fleetdesk release build, peak resident memory reached roughly 18 MiB after linking and 24 MiB during compression. With precompression disabled it stayed near 18 MiB. The compiler now runs encoders for assets over 16 KiB individually. Small inputs can still use one worker. A watched project stores the linked text, source membership, export aliases and final bytes for reusable minified chunks. It checks the input paths and hashes, entry, root status and linked text before reuse. Lazy imports that need a post-minification scan still go through SWC.
- On the 39,489-byte shared JS chunk, Brotli quality 11 gave 13,440 bytes and quality 10 gave 13,696. The extra trial took about 9 ms. Gzip level 7 gave 14,994 bytes against 15,057 at level 9. The [encoding policy](compiler-rust.md#static-assets-and-http-delivery) limits repeated trials and retains the smaller Gzip variant. Short multilingual scripts can use a signed byte context. These choices are empirical and individual files can grow.
- The largest CSS input was the complete 39,830-byte UI sheet. Fleetdesk now declares the runtime groups `card`, `data`, `modal` and `pages`. The regular sheet shrank to 33,020 bytes, or 6,060 bytes in Brotli compared with 7,034. Automatic grouping keeps its three script-free pages on a 3,123-byte sheet. The compiler still falls back to full CSS for arbitrary scripts without a declaration. Add missing groups or remove `styles` when extending the example.
- In a cold browser the entry modules delayed discovery of the shared chunks by a network round trip. The [linker](compiler-rust.md#share-javascript-across-pages) now adds bounded native module hints to eligible HTML. It keeps `import()` lazy. We excluded generated initializers after measuring an increase in the Agri navigation budget. No new browser runtime is required.

## Output attribution

Each row sums distinct original files or their respective encoded alternatives in bytes. The manifest is excluded. All 15 Fleetdesk files and all 35 compiler example files had both encodings. Each variant was decoded and checked against its original.

| Project and build | Original | Brotli | Gzip |
| --- | ---: | ---: | ---: |
| Fleetdesk baseline | 126,358 | 36,151 | 42,158 |
| New compiler on existing generated files and configuration | 126,653 | 36,226 | 42,163 |
| Regenerate page modules, keep old configuration | 125,842 | 36,167 | 42,103 |
| Also declare Fleetdesk runtime styles | 119,032 | 35,193 | 41,031 |
| Compiler example baseline | 143,750 | 46,383 | 53,479 |
| Compiler example updated, unchanged inputs | 143,750 | 46,380 | 53,339 |

Module hints cost 295 bytes of HTML across three pages. The largest transfer saving came from Fleetdesk's explicit CSS dependencies. Regenerating with the original configuration alone produced 16 more Brotli bytes and 55 fewer Gzip bytes overall. The combined example change saved 5.80% uncompressed, 2.65% in Brotli and 2.67% in Gzip. There is no uniform size improvement across projects.

The new generator omits input-only detail settings and unused operation defaults. Review `netbaui-rs openapi --json` before applying `openapi --write --expect "$REVIEWED_PLAN_HASH"`. Run `openapi --check` afterwards. Only `src/scripts/generated/devices.js`, `src/scripts/generated/orders.js` and `.netbaui/studio.json` changed in the migration test. A repeated sync left all files unchanged.

## Native measurements

Apple M4, macOS arm64, Rust 1.100.0, locked release builds, warm filesystem cache and empty CLI PATH. We alternated versions for 11 measured pairs after one warm-up pair. Each CLI build used a new destination. RSS is the process maximum reported by `/usr/bin/time -l`, divided by 1,048,576. Both versions generated their own modules. The first two rows keep the original configuration. The remaining Fleetdesk rows include the updated example configuration.

| Median | Baseline | Updated |
| --- | ---: | ---: |
| CLI peak RSS, original configuration (MiB) | 23.734 | 22.469 |
| CLI, original configuration (ms) | 97.238 | 100.843 |
| CLI peak RSS, example (MiB) | 23.609 | 23.094 |
| CLI, example (ms) | 97.678 | 100.399 |
| Persistent bridge, initial (ms) | 95.226 | 98.409 |
| Overview HTML (ms) | 6.346 | 4.910 |
| Shell CSS (ms) | 8.107 | 7.193 |
| Overview TypeScript (ms) | 10.887 | 10.388 |
| SSG model (ms) | 3.599 | 3.550 |
| Shared layout (ms) | 9.456 | 7.530 |
| No change (ms) | 0.453 | 0.465 |
| Rust benchmark process peak RSS (MiB) | 34.906 | 32.812 |
| 1,000 pages, full (ms) | 101.62 | 100.75 |
| 1,000 pages, one edit (ms) | 3.13 | 3.31 |
| Shared example, module edit (ms) | 5.92 | 6.53 |

Each bridge pair started fresh, then applied the listed edits in order. The verification pass compared the manifest and all file digests against clean builds at every step. All repeated full outputs were identical within each variant. The final four rows use five alternating pairs of the Rust `benchmark` example. Its complete process includes several workloads. Serializing linked inputs saves memory but adds work on module edits. The macOS CLI grew from 12,873,376 to 13,055,504 bytes.

## Browser measurements

Chromium 141.0.7390.37, a fresh context per visit, 1280 × 900, local native `serve` with Brotli. Each row uses 11 alternating pairs after warm-up. CDP network emulation used 80 ms latency, 10 Mbit/s down and 5 Mbit/s up. These are laboratory observations. Data ready records the first table row or revealed overview through a MutationObserver. Load uses `loadEventEnd`. The largest contentful paint (LCP) is the latest candidate observed after allowing 140 ms for paint reporting. It can change as the page fills.

| Page | Brotli body bytes | Last request start (ms) | Data ready (ms) | Load (ms) | First contentful paint (ms) | LCP (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Overview | 17,176 → 16,210 | 184.8 → 92.2 | 296.1 → 233.3 | 301.4 → 240.7 | 220 → 248 | 312 → 248 |
| Devices | 29,855 → 28,895 | 188.3 → 93.2 | 301.9 → 242.1 | 308.8 → 247.1 | 220 → 236 | 220 → 236 |
| Orders | 29,939 → 28,959 | 189.3 → 93.1 | 302.6 → 239.4 | 308.7 → 244.1 | 224 → 232 | 292 → 232 |

Request counts stayed at six, seven and seven. On loopback without shaping, median load times were 23.4 → 22.7, 25.7 → 24.7 and 25.5 → 24.7 ms. Earlier script requests share bandwidth with CSS. First paint regressed on the shaped network and devices LCP also moved later. A low-priority hint did not consistently improve first paint. Test the trade-off with the application's own assets and network. Chromium and WebKit produced byte-identical screenshots for all six pages at widths 375 and 1280 with a fixed clock.

## Reproduction

Build each revision in a separate checkout. Use the same Rust toolchain, the matching UI files and empty destinations. The workflow script checks response bodies against the manifest. The optional throttled run provides a five-context spot check using the same network profile.

```sh
pnpm build
pnpm pack:compiler
cargo +1.100.0 run --release --locked --manifest-path compiler/rust/Cargo.toml --features project --example benchmark
NETBAUI_RS="$PWD/compiler/rust/target/release/netbaui-rs" node scripts/review/workflow.mjs --throttle
```

For a CLI sample, extract each host kit, enter its `fleetdesk` directory and run `/usr/bin/time -l /usr/bin/env PATH= ../netbaui-rs build --json --out-dir site-1`. Use a different output directory for each run. To isolate configuration changes, repeat with the baseline `netbaui.config.json`. Measure encoded bodies separately from HTTP headers and disk usage.
