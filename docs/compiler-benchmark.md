# Production compiler benchmark

Current benchmarks live in [NetbaCLI](https://github.com/sskycn/netbacli/tree/main/compiler). Build its kit, then run `cargo run --release --locked -p netba-compiler --features project --example benchmark` in that workspace. See [the current procedure](https://github.com/sskycn/netbacli/blob/main/docs/compiler-benchmark.md). Paths and commands below describe the measured historical revisions.


See the [0.10.0 release comparison](swc-validation.md) for the two-host measurements, package checks and application regressions.

## Cold builds and compiler memory

Both sides include the Studio OpenAPI importer and proxy support from `c38328a` (0.11.1). Measurements used an Apple M4, macOS arm64, Rust 1.100.0, Node 24.22.3 and Chromium 141.0.7390.37. The control in the older [release comparison](#release-linking-and-project-builds) predates these features.

| Site | Precompress | Cold ms | Peak RSS MiB | Edit and undo ms | New edit ms |
| --- | --- | ---: | ---: | ---: | ---: |
| Examples | On | 221.556 → 176.936 (−20.1%) | 23.859 → 23.305 | 2.454 → 2.130 | 4.502 → 4.369 |
| Examples | Off | 58.567 → 50.372 (−14.0%) | 20.219 → 19.555 | 1.814 → 1.501 | 1.699 → 1.425 |
| Static | On | 63.154 → 57.599 (−8.8%) | 12.859 → 12.281 | 1.909 → 1.598 | 2.798 → 2.641 |
| Static | Off | 14.692 → 13.121 (−10.7%) | 11.180 → 10.031 | 1.173 → 1.085 | 1.115 → 0.999 |
| Mixed | On | 144.494 → 107.853 (−25.4%) | 18.156 → 17.484 | 2.003 → 1.934 | 3.724 → 3.534 |
| Mixed | Off | 25.852 → 22.564 (−12.7%) | 14.016 → 12.984 | 1.655 → 1.367 | 1.479 → 1.266 |

Each row compares the same fixture in 16 alternating-order blocks. Each block starts one new CLI per revision with a fresh output directory, then uses the Rust library for five edits alternating between two texts and five previously unseen edits per revision. The table gives medians from 192 cold starts and 1,920 timed edits. Every edit rebuilt one page. Every restored manifest and all file hashes matched within each mode. The OS file cache was warm.

The compiler schedules independent SWC passes after their JS dependencies have final names. It handles the largest uncached encoding first when the input is at least 16 KiB. At most one additional worker handles short inputs. Comment-free HTML can avoid initializing SWC's comment matchers. New sites can publish a whole directory in one exclusive rename on supported filesystems. Small replacements keep backups for rollback, and unchanged packing candidates reuse estimates when precompression is off.

| Release measurement | Control | Updated | Change |
| --- | ---: | ---: | ---: |
| Clean Cargo build, s | 46.94 | 47.21 | +0.6% |
| Largest process in the clean build, MiB | 1,524.17 | 1,524.47 | +0.02% |
| Project library, s | 10.70 | 4.05 | −62.1% |
| Project library peak RSS, MiB | 1,054.13 | 784.72 | −25.6% |
| Binary target, s | 2.27 | 1.46 | −35.7% |
| Binary target peak RSS, MiB | 392.16 | 386.17 | −1.5% |
| Cargo rebuild after touching only `main.rs`, s | 2.395 | 1.555 | −35.1% |
| Stripped executable, bytes | 13,017,888 | 11,796,208 | −9.4% |

The release keeps LTO off. The project uses eight code generation units and `opt-level = "s"`. A private path dependency compiles the generic encoders once at level 2 and took 3.73 s with a 189.83 MiB peak. Cargo can compile that crate alongside other dependencies. Peak RSS is per process and excludes concurrent workers. The clean build includes all dependencies and was 0.27 s slower in this single run. The library peak fell below the 897.55 MiB recorded with fat LTO. Two extra library-only rebuilds per version, alternating order with dependencies cached, used 1,065.63 and 1,046.67 MiB before, 769.91 and 768.13 MiB after.

The binary target is the median of three rustc invocations including code generation, linking and stripping. The Cargo rebuild is the median of two CLI-only timestamp changes. Static peak RSS with precompression fell 0.578 MiB in this comparison. It remains 0.406 MiB above the 11.875 MiB recorded with the older 0.11.0 full LTO binary. That comparison spans different versions.

All 177 distribution files, 108 published example files and the ownership file matched byte for byte. Chromium reproduced all 41 full-page screenshots and accessibility snapshots, three dark compact screenshots and the recorded requests, including lazy imports. All 32 static pages still emitted zero JS.

| Identical output | Raw B | Brotli B | Native Gzip B |
| --- | ---: | ---: | ---: |
| Examples | 143,756 | 46,428 | 53,673 |
| Static | 20,391 | 7,364 | 10,058 |
| Mixed | 76,981 | 21,355 | 25,893 |

The five-page Agri visit still transferred 35,845 Brotli bytes in 27 requests. The last three pages used 9,113 bytes in seven requests, and the repeat visit used 3,415 bytes in five requests.

## 0.11.1 transfer checks

The maximum-compression fixture on macOS arm64 produced 46,428 bytes across 11 pages using Brotli where smaller. The Agri cold tour used 35,845 bytes over 27 files. The five steps used 14,082, 12,650, 893, 1,210 and 7,010 bytes. The repeat tour required 3,415 HTML bytes. These sums use the manifest and the cache model in the [transfer regression](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/compiler/rust/tests/packing.test.mjs). The earlier [warm visit comparison](#warm-agri-visits-and-incremental-builds) measured 46,358 bytes for the site and 35,800 for the tour. The increases of 70 and 45 bytes stay inside the existing limits. Static pages still load no JavaScript.

## Release linking and project builds

The control is `8a4d591` (0.11.0), including Dev Studio on both sides. The two builds used the same Apple M4, macOS arm64 and Rust 1.100.0. At `c427148` the release built dependencies as native objects, with size optimization for most dependencies and speed optimization for NetbaUI, the encoders, JSON and SHA-256. The SWC JavaScript minifier used `s` because `z` made clean builds slower. Four code generation units let LLVM compile NetbaUI in parallel. Only the macOS executable limits exports to its entry point. The Rust library retains its public symbols and panic strategy.

| Release measurement | Fat LTO | Updated | Change |
| --- | ---: | ---: | ---: |
| Clean Cargo build, seconds | 99.53 | 42.50 | −57.3% |
| Final binary target, seconds | 52.90 | 1.85 | −96.5% |
| Cargo rebuild after touching only `main.rs`, seconds | 53.08 | 2.09 | −96.1% |
| Binary target peak RSS, MiB | 2,814.34 | 360.58 | −87.2% |
| Largest process in the clean build, MiB | 2,813.81 | 1,531.95 | −45.6% |
| Stripped executable, bytes | 12,830,832 | 11,015,264 | −14.1% |

Each revision started with an empty release directory and cached dependencies. One clean build was followed by two builds with only the CLI source timestamp changed. The binary target rows are medians of the three `rustc --crate-name netbaui_rs` invocations, including code generation, LTO when enabled, the system linker and stripping. The Cargo rebuild row includes Cargo overhead. Peak RSS uses the largest process reported by `wait4`, so concurrent workers' memory is never summed. The project library itself compiled in 10.57 s instead of 17.54 s and its own peak rose from 897.55 to 1,131.19 MiB with parallel code generation. The highest peak now occurs while compiling dependencies. These local measurements are specific to this toolchain and host.

The size row uses ordinary release builds. The original timing wrapper affected crate hashes and moved each executable size by 16 bytes. The [reproduction script](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/compiler/benchmark-production/release.sh) uses Cargo's general wrapper instead and reproduced the updated executable byte for byte.

The same empty-`PATH` CLI commands produced byte-identical trees of 177 UI distribution files and 108 example files, including the manifest and compressed variants. The separate ownership files matched as well. Chromium matched all 41 full-page screenshots and accessibility snapshots, three additional dark compact screenshots and all recorded HTTP requests, including lazy loads. The example site stayed at 143,563 raw bytes, 46,358 Brotli bytes and 53,593 native Gzip bytes. The Agri tour still transferred 35,800 Brotli bytes in 27 requests, including 9,087 bytes in seven requests for the last three pages. Repeating the tour transferred 3,415 bytes in five requests. All 32 static pages remained script-free.

| Project measurement, before → after | Examples | 32 static pages | 32 mixed pages |
| --- | ---: | ---: | ---: |
| Clean build with precompression, ms | 205.979 → 222.266 | 63.686 → 63.440 | 140.198 → 142.617 |
| Clean build without precompression, ms | 46.283 → 59.404 | 13.916 → 14.456 | 21.666 → 23.839 |
| Peak RSS with precompression, MiB | 23.844 → 23.672 | 11.875 → 12.625 | 17.969 → 17.766 |
| Alternating edit and undo, ms | 2.617 → 2.305 | 1.913 → 1.690 | 2.173 → 2.007 |
| Previously unseen edit, ms | 4.8745 → 4.4795 | 2.992 → 2.923 | 3.745 → 3.534 |

Each clean figure is the median of five separate CLI processes writing to new directories. Each edit figure is the median of 40 timed builds per revision and edit type, in eight blocks of five with alternating revision order. All 480 edits rebuilt only the affected page. The driver checked the restored manifest after each block. Small differences can vary with host load. Clean builds without precompression slowed on all three workloads. With precompression, the example and mixed workloads took 16.3 ms and 2.4 ms longer. The static workload used 0.75 MiB more memory.

The one-shot CLI releases page and module data before final compression. Short Brotli inputs reuse a single buffer across encoding trials. Repeated builds reuse encoding digests, the full fallback sheet and the sorted output plan. Each publication still reads the ownership file, inspects all destinations and verifies the previous contents before replacing or retiring files. Where supported, a filesystem exchange leaves the old file staged for rollback.

## Warm Agri visits and incremental builds

**The last three Agri pages now cost 9,087 Brotli bytes in seven requests.** They cost 9,181 bytes at `107443d`, including the 36-byte increase over `e2f1b9e`. The new result saves 94 bytes against the last compiler and 58 bytes against the earlier 9,145-byte total. All five steps improved individually. No example source, public entry path or HTTP cache policy changed.

The control is `163da4b`, including both App Shell templates. Its site sizes and requests match `107443d`. Both releases used the same [harness](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/compiler/benchmark-production/run.mjs), Rust 1.100.0, Node 24.22.3 and Chromium 141.0.7390.37 on macOS arm64 (Apple M4). All 41 full-page screenshot and accessibility pairs matched, as did three dark compact screenshots. Chromium initially produced two different hashes on each build for the same select. The difference affected 17 antialiased pixels at the edge of the input, by one channel level at most. Disabling partial and GPU rasterization and using one raster thread yielded identical hashes on 24 alternating visits. Both measured builds use that setup. The browser received only HTML on the entire second tour.

| HTTP response bodies | Control B | Updated B | Requests each |
| --- | ---: | ---: | ---: |
| Agri dashboard | 14,105 | 14,068 | 13 |
| Farms after dashboard | 12,652 | 12,645 | 7 |
| Devices next | 918 | 895 | 2 |
| Farm detail next | 1,233 | 1,210 | 2 |
| Settings next | 7,030 | 6,982 | 3 |
| First five pages | 35,938 | 35,800 | 27 |
| Repeat five pages | 3,428 | 3,415 | 5 |
| All 11 cold starts summed | 132,211 | 131,876 | 95 |
| Static lookup | 2,597 | 2,597 | 2 |
| Static guide | 2,688 | 2,688 | 2 |
| Journey starting at the lookup | 26,845 | 26,796 | 25 |
| Journey starting at dialogs | 16,172 | 16,139 | 11 |

The three page entry scripts saved 14, 19 and 52 bytes. The settings bootstrap grew by four bytes. The devices and detail documents saved nine and four bytes respectively. The linker forwards live imports through an existing shared dependency and reuses SWC's short local names in private multi-export chunks. Trying the same alias change for single-export helpers increased the 32-page mixed workload by 112 bytes over the control. Keeping their original aliases avoided that cost.

| Site | Raw B | Brotli B | Common Gzip level 9 B | Native Gzip B |
| --- | ---: | ---: | ---: | ---: |
| Examples | 143,797 → 143,563 | 46,501 → 46,358 | 53,608 → 53,499 | 53,709 → 53,593 |
| Static | 20,391 → 20,391 | 7,364 → 7,364 | 9,993 → 9,993 | 10,058 → 10,058 |
| Mixed | 76,903 → 76,903 | 21,348 → 21,347 | 25,793 → 25,793 | 25,877 → 25,877 |

The stripped executable went from **16,117,584 to 12,416,960 bytes** (23.0% smaller). Fat LTO with one code generation unit adds time to linking a release. These five-run medians measure the resulting compiler running on projects. The smaller Brotli search avoids the quality-9 match table. It does not guarantee that every possible input compresses better. UI file verification, chunk reuse and a bounded cache of replaced encodings reduce repeated work. The fresh edits each change the output to previously unseen bytes.

| Site | Clean ms | Without precompression ms | Alternating edits ms | Fresh edits ms | Peak RSS MiB |
| --- | ---: | ---: | ---: | ---: | ---: |
| Examples | 347.98 → 217.98 | 60.07 → 50.29 | 6.27 → 3.28 | 6.56 → 5.42 | 58.11 → 24.08 |
| Static | 72.42 → 68.03 | 13.26 → 14.71 | 3.21 → 2.33 | 3.33 → 3.65 | 44.67 → 12.50 |
| Mixed | 178.26 → 169.68 | 20.49 → 23.37 | 4.14 → 4.76 | 3.98 → 9.25 | 51.61 → 18.89 |

The five-sample mixed result varied substantially. Its five new fresh edits ranged from 6.09 to 12.04 ms. We repeated the incremental test separately after the browser suites finished. Each of eight blocks ran both versions once, alternating which went first. Each invocation used the same fixture and Rust driver, one untimed full build, five alternating edits and five fresh edits. The driver checked the rebuilt entry and restored manifest each time. These local runs used the workspace sandbox for both versions. Compare within each table because startup, file access and machine load vary.

| Median of 40 edits per version and series | Alternating ms | Fresh ms |
| --- | ---: | ---: |
| Examples | 7.49 → 3.77 | 7.41 → 5.85 |
| Static | 3.74 → 2.38 | 3.60 → 3.38 |
| Mixed | 4.79 → 2.57 | 4.56 → 4.08 |

In the separate Node development watcher, a macOS atomic save sometimes reported only the vanished temporary path. The watcher now requests a rescan when the changed path is missing. The atomic replacement and config recovery test passed ten consecutive runs. The native CLI watcher and the timed Rust API do not use this helper.

## Cache and transfer follow-up

**At `107443d` the example site shipped 46,501 Brotli bytes.** The five-page Agri tour transfers 35,938 bytes in 27 requests. Both figures are below the pre-SWC measurements. The lookup still costs 2,597 bytes and makes two requests with zero JS.

All columns use the same 11 example inputs. The first column uses the recorded pre-SWC run below. The next three were measured consecutively on the same Mac with the [expanded harness](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/compiler/benchmark-production/run.mjs). The app layout changed in `63140ae`. The `e2f1b9e` control uses that updated UI distribution with the unchanged `82551ee` compiler. Compare the last two columns to isolate this change.

| Measure | Pre-SWC `7d95e3b` | SWC `82551ee` | Updated layout `e2f1b9e` | `107443d` |
| --- | ---: | ---: | ---: | ---: |
| Example files | 41 | 43 | 43 | 37 |
| Raw bytes | 144,377 | 154,027 | 154,122 | 143,797 |
| Brotli bytes | 46,674 | 49,568 | 49,598 | 46,501 |
| Common Gzip level 9 bytes | 53,903 | 57,172 | 57,210 | 53,608 |
| Native Gzip bytes | — | 57,233 | 57,273 | 53,709 |
| Lookup cold | 7,292 | 2,597 | 2,597 | 2,597 |
| Agri first five pages | 38,314 | 38,772 | 38,802 | 35,938 |
| Agri requests | 32 | 32 | 32 | 27 |

The 3,097-byte reduction from the updated control comprises 1,484 bytes of CSS and 1,613 bytes of JS. HTML and the SVG are unchanged. The [controller analysis](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/compiler/rust/src/project/controllers.rs) reduced the dynamic UI sheet from 7,026 to 5,542 Brotli bytes. The static sheet stayed at 2,356 bytes. The table entry imports related popup dependencies before table-local initialization. This lets the linker keep the table in one shared chunk. The drawer re-exports the dialog binding. Private helpers can now share a chunk across multiple entries with identical page coverage. A write to a property of an imported helper's result no longer forces modular output. The [regression suite](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/compiler/rust/tests/packing.test.mjs) covers nested writes and the transfer budgets.

### Browser visits with the updated layout

Response bodies are counted once per actual HTTP response with Brotli or identity fallback. Both builds matched on 41 initial screenshots, 41 accessibility snapshots and three additional dark compact screenshots. Each of the 11 example routes was also opened as the first visit in a new browser context.

| Visit | Bytes before → after | Requests before → after |
| --- | ---: | ---: |
| All 11 cold starts summed | 146,712 → 132,211 | 116 → 95 |
| Static lookup | 2,597 → 2,597 | 2 → 2 |
| Static guide then About | 2,948 → 2,948 | 3 → 3 |
| Dialogs and tabs cold | 14,609 → 12,576 | 11 → 7 |
| Searchable select cold | 14,861 → 13,231 | 8 → 7 |
| Farms cold | 27,253 → 24,339 | 22 → 17 |
| Agri dashboard | 15,781 → 14,105 | 15 → 13 |
| Farms after dashboard | 13,876 → 12,652 | 10 → 7 |
| Devices next | 906 → 918 | 2 → 2 |
| Farm detail next | 1,226 → 1,233 | 2 → 2 |
| Settings next | 7,013 → 7,030 | 3 → 3 |
| Entire Agri tour with a warm cache | 3,428 → 3,428 | 5 → 5 |
| Lookup → dashboard → dialogs → select → guide → lookup | 28,842 → 26,845 | 29 → 25 |
| Dialogs → lookup → native → dialogs | 18,205 → 16,172 | 15 → 11 |

At `107443d` the last three Agri steps added 36 bytes in total. The [warm visit update](#warm-agri-visits-and-incremental-builds) above covers the subsequent fix. The first two saved 2,900 bytes. The second traversal fetched only HTML. After an interactive visit, the first static lookup still downloads its own sheet. The mixed workload also retains its separate static sheet, costing 1,553 bytes on the first static visit and 185 bytes on its repeat. The mixed lazy click transfers 50 bytes once and zero on subsequent visits. The 32-page static site remains at 7,364 Brotli bytes with zero JS. Mixed remains at 21,348 Brotli bytes.

### Build costs with the updated layout

The stripped CLI grew from 15,983,376 to 16,051,520 bytes. Timings and peak RSS below are five-run medians. Small differences can vary with machine load.

| Site | Clean ms | Without precompression ms | One edit ms | Peak RSS MiB |
| --- | ---: | ---: | ---: | ---: |
| Examples | 301.49 → 280.00 | 44.25 → 46.62 | 6.79 → 6.92 | 57.59 → 57.84 |
| Static | 75.29 → 74.69 | 13.60 → 13.57 | 3.32 → 3.65 | 44.83 → 45.02 |
| Mixed | 185.91 → 184.08 | 21.43 → 21.49 | 4.32 → 4.12 | 51.70 → 51.88 |

For the updated comparison, use `e2f1b9e` in the [reproduction steps](#reproduce). Use `82551ee` for the first SWC build. The JSON includes the two Agri traversals, cold visits and mixed journeys in `workloads.examples.transfers`. The older measurements below are retained for the original migration.

## Original migration benchmark

This benchmark compares the Rust project compiler at `7d95e3b` (NetbaUI 0.9.1) and the SWC compiler with NetbaUI 0.10.0 on the same machine. Each revision supplies its matching UI distribution. The new binary includes the Cargo embedding command. The measurements cover static site builds with identical sources and `maxCompress`, `manifest` and `precompress` enabled.

### Release results at 82551ee

Measured on an Apple M4 with macOS 27.3.1 arm64, Rust 1.100.0, Node 24.22.3 and Chromium 141.0.7390.37. Each pair gives the baseline followed by the SWC build. The stripped native CLI changed from 28,746,112 to 15,983,376 bytes (44.4% smaller). The CLI size excludes the UI distribution.

| Site | Files | Raw bytes | Brotli bytes | Gzip level 9 bytes | New native Gzip bytes |
| --- | ---: | ---: | ---: | ---: | ---: |
| Examples | 41 → 43 | 144,377 → 154,027 | 46,674 → 49,568 | 53,903 → 57,172 | 57,233 |
| Static | 33 → 33 | 32,822 → 20,391 | 9,566 → 7,364 | 12,689 → 9,993 | 10,058 |
| Mixed | 86 → 63 | 77,330 → 76,903 | 23,482 → 21,348 | 29,541 → 25,793 | 25,877 |

### Chromium transfers at 82551ee

| Visit | Response bytes | Requests |
| --- | ---: | ---: |
| Example lookup | 7,292 → 2,597 | 2 → 2 |
| Example dialogs and tabs | 14,582 → 14,609 | 9 → 11 |
| Example searchable select | 15,062 → 14,861 | 9 → 8 |
| Agri dashboard | 15,939 → 15,751 | 15 → 15 |
| Agri farms after dashboard | 12,928 → 13,876 | 8 → 10 |
| Agri first five pages combined | 38,314 → 38,772 | 32 → 32 |
| Agri dashboard revisit | 997 → 998 | 1 → 1 |
| Static first page | 3,777 → 1,554 | 2 → 2 |
| Static second page | 187 → 186 | 1 → 1 |
| Mixed first page | 9,560 → 9,433 | 7 → 6 |
| Mixed first lazy click | 52 → 50 | 1 → 1 |
| Mixed second page | 708 → 564 | 4 → 3 |
| Mixed second lazy click | 0 → 0 | 0 → 0 |
| Static page in mixed site, cold | 7,238 → 1,553 | 2 → 2 |
| Static page after two interactive pages | 187 → 1,553 | 1 → 2 |
| Mixed first page revisit | 327 → 336 | 1 → 1 |

Agri visits the dashboard, farms, devices, farm detail and settings in order. The revisit is separate. The browser checks matched across 20 visits, including 20 accessibility snapshots, 20 initial screenshots and three additional dark compact screenshots.

### Native builds

| Site | Clean (ms) | Clean without precompression (ms) | One edit (ms) | Peak RSS (MiB) |
| --- | ---: | ---: | ---: | ---: |
| Examples | 278.02 → 285.13 | 27.20 → 40.72 | 6.75 → 6.26 | 70.44 → 57.58 |
| Static | 110.64 → 72.06 | 12.19 → 12.81 | 4.17 → 3.31 | 55.42 → 44.78 |
| Mixed | 220.93 → 175.77 | 24.55 → 20.50 | 4.69 → 4.01 | 65.50 → 51.59 |

### One setting at a time

Each column reports the new compiler’s whole-site Brotli bytes. The four alternatives each change one production setting. The effects overlap and cannot be added together.

| Site | Production | Readable HTML | Full CSS | Shared CSS | Separate JS modules |
| --- | ---: | ---: | ---: | ---: | ---: |
| Examples | 49,568 | 49,475 | 47,177 | 47,209 | 53,591 |
| Static | 7,364 | 7,313 | 13,059 | 7,364 | 7,364 |
| Mixed | 21,348 | 21,363 | 19,946 | 19,984 | 24,898 |

The automatic CSS split reduced the first visit to the example lookup by 64%. It added 2,359 Brotli bytes across the example site compared with explicit shared CSS. An interactive visitor who already cached the full sheet can pay for a second stylesheet on the first static page. Use `--css-mode shared` when this pattern dominates.

The static site emitted zero JavaScript in both builds. Its CSS shrank from 17,706 to 5,467 raw bytes. The mixed site's JavaScript shrank from 12,231 to 6,065 bytes. Agri's five-page transfer grew by 458 bytes at the same request count. Clean builds with `--no-precompress` still estimate CSS costs with fast Gzip. Local timings depend on other workloads and the state of the OS file cache.

## Reproduce

Use two separate release directories. For earlier comparisons substitute the desired control revision for `c38328a` and omit `NETBAUI_BENCH_PAIR` if the two versions intentionally produce different files. For a pre-SWC control, run `pnpm install --frozen-lockfile` and `pnpm build` in that checkout in place of its native `dist` command. Run these commands from the new checkout on macOS or Linux with Rustup, Node 24, pnpm and `/usr/bin/time` installed. Linux needs the GNU version of `time`. The JavaScript harness starts Chromium, collects measurements and verifies compressed files. The measured project builds run the native CLI or Rust API with an empty `PATH`.

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
rustup toolchain install 1.100.0 --profile minimal
build_release() {
  cargo +1.100.0 build --locked --release --features project \
    --manifest-path compiler/rust/Cargo.toml --lib
}
before=$(mktemp -d)
git archive c38328a | tar -xf - -C "$before"
(
  cd "$before" &&
  build_release &&
  cargo +1.100.0 build --locked --release --features project --manifest-path compiler/rust/Cargo.toml --bin netbaui-rs &&
  compiler/rust/target/release/netbaui-rs dist
)
build_release
netba ui dist
NETBA_BIN="$before/compiler/rust/target/release/netbaui-rs" NETBAUI_BENCH_LTO=off node compiler/benchmark-production/run.mjs "$before" > "$before/before.json"
NETBA_BIN="$(command -v netba)" NETBAUI_BENCH_PAIR_LTO=off NETBAUI_BENCH_PAIR="$before" \
  node compiler/benchmark-production/run.mjs . compiler/rust/target/release \
  "$before/before.json" > "$before/after.json"
echo "$before"
```

For current SDK release timings, run `compiler/benchmark-production/release.sh` against clean checkouts. It times the library, touches `compiler/rust/src/lib.rs` between builds and reports library bytes. Historical binary timings use the original revisions.

The arguments select the UI root, release directory and optional reference JSON. The default release directory is `compiler/rust/target/release` under the given root. The Rust driver defaults to the current `compact` profile. Set `NETBAUI_BENCH_LTO=off` for the four-unit release, `fat` for the full LTO control or `0` for a pre-LTO control. Driver compilation is outside the timed region. With a reference, different fixture hashes, screenshots or accessibility snapshots fail the run. Keep the browser version, fonts, display settings and host identical.

`NETBAUI_BENCH_PAIR` points to the control checkout. Set `NETBAUI_BENCH_PAIR_LTO` to its driver profile (default `fat`). The paired series runs 16 alternating-order blocks of clean and incremental measurements with precompression on and off. It checks every file hash within each mode, restored manifests, production sizes and all recorded browser requests including lazy loads. Use this stricter comparison when compiler changes should preserve every byte. The JSON includes the raw samples, input and executable hashes, response URLs and encodings, native compression sizes, and separate builds that change one optimization setting at a time.

## Workloads and measurements

* **Examples** uses all 11 pages under `compiler/examples/src`, including the Agri dashboard, table, dialogs and searchable select. Four pages have no scripts.
* **Static** renders 32 pages using a shared card, input, tag and button. The harness checks for zero JavaScript and verifies the input's accessible label. After each screenshot it applies the dark theme and compact density and captures a second image.
* **Mixed** renders 24 interactive pages and eight static pages. The interactive pages use a dialog, two paths to identical SVG data, per-page module entries, a shared helper and a dynamic import. The benchmark opens the dialog, dismisses it with Escape and checks the text loaded on demand.

Site totals count each manifest file once, excluding the manifest, ownership state and separate copies of compressed responses. Brotli uses the actual emitted sidecar or the original bytes. The original pre-SWC baseline has no native Gzip, so the comparable Gzip column uses Node zlib at level 9 on both sets of files, falling back to the original when smaller. The harness decodes each emitted sidecar and compares the result with the original.

Browser measurements use headless Chromium at 1280 × 900 with reduced motion. Each journey starts in a fresh browser context. A local HTTP server serves HTML with `no-store` and other assets with a one-hour cache lifetime. It records response body bytes and actual requests, excluding HTTP headers, TLS, browser-generated favicon requests and cache hits. The mixed workload counts the click that loads the lazy module separately. The benchmark waits for enhanced controls, fonts and a paint before comparing full-page PNGs and Playwright ARIA snapshots. No tolerance is applied to screenshot hashes. This covers the listed desktop visits only.

Build times and peak resident set size (RSS) are medians of five samples. Each clean build starts a new CLI process, writes a fresh directory and includes startup, publication and the timing wrapper. The OS file cache stays warm. The second timing series disables static precompression. A small [Rust driver](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/compiler/benchmark-production/incremental.rs) links against each release library and times only `Project::build(Changed)` for two series of edits to one page. The first alternates between two texts. The second writes a different value on each run to measure cache misses. The driver verifies the rebuilt entry and the restored manifest. The harness also checks that five clean production manifests match byte for byte.
