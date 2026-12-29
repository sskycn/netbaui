# SWC toolchain validation against 0.10.0

[简体中文](swc-validation.zh-CN.md) · [Production benchmarks and method](compiler-benchmark.md)

## Follow-up at `107443d`

**Check the host's cache rules before switching applications that share modules.** This revision fixed the property assignment fallback. The same Console journey still made 26 repeat requests for chunks. Extending the cache rule in a temporary host eliminated all 26 repeat transfers.

| Compiler and host | Static requests | Response body bytes |
|---|---:|---:|
| 0.10.0 release `aae8bbc`, original host | 34 | 393,243 |
| Initial SWC `82551ee`, original host | 104 | 402,584 |
| SWC `107443d`, original host | 56 | 393,401 |
| SWC `107443d`, experimental host | 30 | 271,849 |

Both test hosts used Console `63e3d1f` and the same lockfile. Only the experimental host extended its immutable cache rule to `/_netba/c/<hash>.js`. All 15 chunk names matched the first 12 hexadecimal digits of the file's SHA-256. Each host reproduced its result in three fresh Chromium contexts using the four steps below. Maximum compression also went from 56 to 30 requests. This was a local experiment. Verify that changed content gets a new URL before enabling long-lived caching in a deployment.

On Linux x64 the [11-page example](compiler-benchmark.md#cache-and-transfer-follow-up) totaled 46,501 Brotli bytes. Five clean builds per workload gave median times of 381.14 ms for examples, 122.23 ms for static and 283.64 ms for mixed. Input hashes matched the original study. These samples ran separately from the ten-run comparison below.

Chromium, Firefox and WebKit on Linux passed 667 tests with two expected skips, 96 checks across four build modes and 60 Console recovery checks. macOS arm64 and Linux x64 produced 177 identical distribution files and 108 identical production site files. Both hosts passed offline package checks. Pin the package and native executable together while different builds report 0.10.0.

## Original comparison at `82551ee`

The baseline is the released 0.10.0 commit `aae8bbc`. The candidate is `82551ee`, the SWC merge, also labeled 0.10.0. Later changes are outside this comparison. Pin the commit and check the archive digest when reproducing these results.

## Main finding in a consumer

An isolated Netba Console snapshot at `63e3d1f` used its existing eight pages, 37 component instances, `optimize: true`, shared JS and full CSS. Both compilers used their own matching assets. With three fresh Chromium contexts per build, the request counts and response body sizes below repeated exactly. The local application host served identity responses with its existing cache rules. Counts include uncached HTML, CSS, JS and SVG entries with positive transfer size from the browser performance timeline. The byte column sums encoded body sizes, excluding HTTP headers, API traffic and TLS.

| Step | Release requests | SWC requests | Release bytes | SWC bytes |
|---|---:|---:|---:|---:|
| Login page | 7 | 12 | 65,753 | 66,690 |
| Home after login | 7 | 18 | 74,730 | 75,846 |
| User list | 10 | 37 | 126,380 | 130,024 |
| Reload the list | 10 | 37 | 126,380 | 130,024 |
| Total | 34 | 104 | 393,243 | 402,584 |

The whole site grew from 24 to 55 public files and from 180,764 to 185,567 bytes. With explicit maximum compression, the same journey still took 34 versus 104 requests. Whole-site Brotli totals for that preset were 57,178 versus 63,549 bytes. A change in request count alone cannot predict page latency.

### Why the graph stays modular

The [write visitor and linker](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/compiler/rust/src/project/chunks.rs) protect read-only imported bindings. At this revision the visitor also collects identifiers **read** inside a member assignment. Tracing the unmodified build decisions identified the imported `$` helper in a statement such as `$('#edit-title').textContent = title`. The linker declined to merge the entire graph. The traced output matched the optimized SWC output byte for byte.

A minimal reproduction uses two pages under `src/pages/`. Give the first an empty `h1` and a module script pointing to `../a.js`. Give the second an empty form and a module script pointing to `../b.js`. Put both entries and `dom.js` under `src/`. Set `{"optimize":true,"jsMode":"shared","manifest":true}` in `netbaui.config.json`.

```js
// dom.js
export const lookup = name => document.querySelector(name);

// a.js
import { lookup } from './dom.js';
lookup('h1').textContent = 'Ready';

// b.js
import { lookup } from './dom.js';
export const form = lookup('form');
```

Inspect the manifest after `build`. At `82551ee` the direct assignment keeps `dom.js`. Replacing the last line in `a.js` with `const header = lookup('h1'); header.textContent = 'Ready';` restores a shared chunk. The release emits a shared chunk in both cases.

In a diagnostic build only, treating reads inside a member expression separately while still visiting nested assignments reduced the application to 34 files, 58 requests and 393,769 bytes. This experiment did not change the shipped compiler. The host only marks paths beginning with `_netba/chunks/chunk-` as immutable. The new minified chunks use `_netba/c/`. Check both graph partitioning and cache rules before rollout. Keep the read-only assignment, nested mutation, evaluation order and dynamic import tests when revising the linker.

## Compatibility checks

- On macOS arm64 and Linux x64, both Rust formatting checks, Clippy with warnings denied, the Rust test suites and 44 native integration tests passed. All 701 inputs matched the recorded Node reference in exact and minimal comparisons, including 184 expected errors and eight warnings. The reference digests come from `7d95e3b`. The current Node API delegates to Rust.
- Both hosts passed 66 compiler and 20 UI Node tests, strict NodeNext and Bundler consumers, both API inventories, a clean build, 24 standalone entries and 38 controller contracts. Linux also passed the 86 Node tests and package checks under Node 22.22.0.
- Rocky Linux 10.3 x64 ran Playwright 1.56.1 using the Noble image's browser binaries and libraries under a temporary directory. Chromium 141.0.7390.37, Firefox 142.0.1 and WebKit 26.0 ran the suite. 637 passed and two Chromium-only forced-colors cases were skipped on the other engines. Full CSS, per-page CSS, optimized shared assets and production defaults each passed 24 tests. The macOS-generated site was byte-identical to the Linux production tree, including sidecars, and passed all 24 tests again on Linux.
- The offline Cargo consumer built on both hosts. A temporary HTTP server served its embedded assets on Linux. Chromium and Firefox each received six Brotli responses, WebKit received six Gzip responses. Keyboard opening, Escape, focus restoration and button closing passed in all three.
- The application snapshot passed 15 Node tests and 44 Chromium/WebKit browser cases on macOS using temporary data. Linux ran 30 mock recovery cases per build across the three engines for the application settings and explicit maximum compression. No deployed service or application dependency changed.

### Watch startup

One macOS test of the internal Node `watchProject` helper initially observed stale output. The isolated test passed 24 reruns and the full rerun passed. In 20 groups of five concurrent temporary projects, the probe replaced a source file atomically after the first build wrote its output, while the caller held that build open. 36 of 100 projects on macOS still had the old page after 2.5 seconds. Delaying that edit by 200 ms left 12 misses in another 100. Linux had zero misses in both runs. These figures apply only to that stress scenario.

The packaged `watch` command runs the native watcher. In separate checks after its first successful publication it observed 100 of 100 atomic replacements on each host. Keep the two watch paths distinct when investigating startup timing.

## Build measurements

The [production harness](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/compiler/benchmark-production/run.mjs) built the same three source trees with `maxCompress`, `manifest` and `precompress` enabled. Each host ran five samples per revision, then reversed the order for another five. Rows show medians of ten observations. Fresh output directories include CLI startup. The OS file cache was warm. The incremental Rust driver times one changed page without watcher delay. RSS is peak resident memory for a clean production build. For each host the harness checked input hashes, repeated manifests, 20 Chromium visits with screenshots and accessibility snapshots, three dark compact screenshots, lazy imports and decompressed bytes.

| Host and fixture | Clean ms | Without precompression ms | Edit ms | RSS MiB |
|---|---:|---:|---:|---:|
| Apple M4, examples | 288.05 → 295.97 | 28.79 → 43.53 | 7.32 → 6.65 | 70.50 → 57.68 |
| Apple M4, static | 116.31 → 73.87 | 13.05 → 13.31 | 3.76 → 3.35 | 55.43 → 44.76 |
| Apple M4, mixed | 230.63 → 183.18 | 27.04 → 20.79 | 5.04 → 4.15 | 65.39 → 51.53 |
| Ryzen 7 7840H, examples | 379.11 → 406.98 | 25.95 → 45.40 | 7.76 → 7.63 | 75.50 → 54.15 |
| Ryzen 7 7840H, static | 144.52 → 121.00 | 6.85 → 7.83 | 3.86 → 4.14 | 54.00 → 41.82 |
| Ryzen 7 7840H, mixed | 282.99 → 284.36 | 15.68 → 14.14 | 5.53 → 5.44 | 66.76 → 47.49 |

Node 24.22.3 and pnpm 12.4.1 ran the harness. Rust 1.100.0 built the new binaries and both incremental drivers. The released macOS binary used Rust 1.100.0 and the released Linux binary used 1.100.1. Repeating both Linux builds with Rust 1.100.0 gave clean medians of 408.38 → 482.75 ms for examples, 153.48 → 144.17 ms for static and 297.09 → 344.07 ms for mixed. Host load varied. Avoid treating these timings as fixed budgets or promising faster builds across workloads.

## Size and distribution

| Site | Files | Raw bytes | Brotli bytes | Gzip level 9 bytes |
|---|---:|---:|---:|---:|
| 11 examples | 41 → 43 | 144,377 → 154,027 | 46,674 → 49,568 | 53,903 → 57,172 |
| 32 static pages | 33 → 33 | 32,822 → 20,391 | 9,566 → 7,364 | 12,689 → 9,993 |
| 24 interactive + 8 static | 86 → 63 | 77,330 → 76,903 | 23,482 → 21,348 | 29,541 → 25,793 |

Each public file counts once, excluding the manifest. Brotli uses emitted variants with identity fallback. Comparable Gzip uses Node zlib on both builds. The static workload shipped zero JS. The example lookup fell from 7,292 to 2,597 response bytes, while five Agri pages rose from 38,314 to 38,772 at 32 requests. Whole-site and first-visit costs can move in different directions.

The two SWC hosts produced identical hashes for all 177 files under `dist`. Relative to 0.10.0 the path sets match, 149 files match byte for byte and all 77 declaration files match. The minified CSS changed from 39,543 to 39,752 bytes and the automatic JS bundle from 21,094 to 20,916.

| Host | Stripped CLI bytes | Native archive bytes | Private UI archive bytes |
|---|---:|---:|---:|
| macOS arm64 | 28,862,224 → 16,016,400 | 11,632,288 → 6,456,717 | 642,457 → 7,105,357 |
| Linux x64 | 31,799,800 → 18,062,536 | 12,710,834 → 7,173,119 | 642,457 → 7,755,609 |

The private archive now includes a host binary. Browser consumers fetch only the files they reference. Keep host-specific private packages in separate directories to avoid name collisions. The packaged CLI failed with the expected diagnostic on the opposite host, then built identical output with `NETBAUI_RS` pointing at the local executable. Both standalone archives shipped all 100 runtime files.

| Additional target | Level of evidence |
|---|---|
| Linux x64 GNU | Native build and execution. The highest glibc symbol version observed was GLIBC_2.34. Older distributions were not exercised. |
| Linux x64 musl | Static cross-build, native execution, 11-page output matched GNU x64. |
| Linux arm64 musl | Static cross-build, QEMU user-mode execution, 11-page output matched GNU x64. No physical ARM server tested. |
| macOS x64 | Cross-linked Mach-O and inspected linked libraries. The arm64 host could not run the Intel binary. |
| Windows x64 GNU | `cargo check` only. Linking, packaging and execution remain unverified. |

## Repeat the package check

Use matching trusted archives from one revision. From a clean checkout on each host, run `pnpm install --frozen-lockfile`, `pnpm build`, `pnpm pack:compiler` and `pnpm pack --pack-destination artifacts`. Copy the other host's UI package into a separate directory.

```sh
node compiler/benchmark-production/check-packages.mjs \
  artifacts/netbaui-rs-*.tar.gz artifacts/netba-ui-*.tgz \
  other-host/netba-ui-*.tgz
```

The optional third argument enables the foreign-host check. The script installs offline with lifecycle scripts disabled, uses an empty tool search path for compilation, exercises TypeScript and a dialog, compares manifests, and decodes Brotli and Gzip. To repeat the benchmark, follow the [paired method](compiler-benchmark.md#reproduce) with the baseline checkout at `aae8bbc` and the candidate at `82551ee`. Keep each distribution beside its own executable and use each revision's release library for incremental measurements.
