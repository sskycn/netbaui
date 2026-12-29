# Data distribution and verification · 0.3.0

These measurements use the historical toolchain. For current sizes, follow the [native build instructions](development.md#native-library-build).

## Asset sizes

The 0.3.0 build at `23a703f` measured bytes using Node.js 24.22.3, default gzip and Brotli settings, esbuild 0.25.12 and Lightning CSS 1.30.2. Standalone ES modules include their transitive imports. Data combines both APIs, including the shared DOM, positioning, overlay, popover, dropdown and loading code it uses. Pagination alone is an alternative transfer. Do not add the two together. The CSS entry includes all component styles and excludes the optional reset.

| File | Bytes | gzip | Brotli |
| --- | ---: | ---: | ---: |
| netbaui-data.js | 56,977 | 15,487 | 13,634 |
| netbaui-data.min.js | 31,548 | 12,122 | 11,082 |
| netbaui-pagination.js | 8,447 | 2,925 | 2,571 |
| netbaui-pagination.min.js | 4,685 | 2,230 | 2,016 |
| netbaui.css | 27,034 | 5,184 | 4,519 |
| netbaui.min.css | 23,259 | 4,909 | 4,352 |
| netbaui.js | 37,557 | 9,791 | 8,623 |
| netbaui.min.js | 20,939 | 7,762 | 6,956 |
| netbaui-reset.css | 214 | 171 | 126 |
| netbaui-reset.min.css | 163 | 148 | 101 |

The [0.2.0 baseline](development.md#phase-2-build-measurements) has the same interaction and reset sizes. The minified stylesheet grew from 20,034 to 23,259 bytes (+594 gzip). Adding the standalone data bundle costs 11.84 KiB minified gzip, below the 20 KiB engineering target even with shared code included. Loading CSS or the automatic interactions alone adds zero JS bytes relative to 0.2.0. Modular consumers can share dependencies through identical module URLs.

## Reproduction

Run `pnpm benchmark` with Playwright Chromium installed. The [benchmark](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/scripts/benchmark.mjs) used macOS arm64, Apple M4, headless Chromium 141.0.7390.37, 1280 × 900, production modular files, a local HTTP server and a 20-row page. Each size ran twice for warm-up and nine times for measurement. The table shows medians in milliseconds. A reading below 0.1 ms includes results rounded to zero by the browser clock.

[Generated records](../examples/data/large/rows.js) contain a sequential numeric id, permuted sensor name and reading, and a boolean flag. Generation and module loading are excluded. Initialization includes key validation, control creation and first-page DOM insertion. First layout is the additional synchronous style and layout flush. Subsequent interface operations include a layout flush. Paint, network and human input latency are excluded. Counts include all nodes under the generated wrapper, including that wrapper, controls and text. The smaller dataset has two extra nodes because all five pages fit.

| Records | Init | First layout | Next | Select page | Search | Filter | Numeric sort | Text sort | Replace | Destroy | Nodes |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 0.3 | 0.6 | 0.5 | 0.1 | 0.4 | 0.5 | 0.4 | 0.5 | 0.4 | 0.1 | 253 |
| 1,000 | 0.3 | 0.6 | 0.5 | 0.2 | 0.5 | 0.5 | 0.6 | 1.1 | 0.5 | 0.1 | 251 |
| 10,000 | 0.6 | 0.7 | 0.5 | 0.1 | 0.8 | 0.6 | 1.6 | 7.1 | 0.7 | 0.1 | 251 |
| 100,000 | 2.9 | 0.7 | 0.5 | 0.1 | 3.4 | 1.8 | 16.4 | 84.2 | 3.0 | 0.1 | 251 |

The same local processor was timed separately without DOM operations. These independent medians cannot be subtracted to compute precise rendering costs.

| Records | Search “Sensor 1” | Active filter | Numeric sort | Text sort |
| ---: | ---: | ---: | ---: | ---: |
| 100 | <0.1 | <0.1 | <0.1 | <0.1 |
| 1,000 | <0.1 | 0.1 | 0.1 | 0.5 |
| 10,000 | 0.3 | 0.1 | 1.2 | 6.6 |
| 100,000 | 3.0 | 1.2 | 16.2 | 83.9 |

The benchmark asserts 20 rendered body rows at each size. Sorting 100,000 localized names can occupy the main thread for several frames. Use a caller-provided paged source for heavier workloads. The [large example](../examples/data/large/index.html) displays live timings with different boundaries, from initialization or query notification through the load event, before forced layout. Results vary by host, row shape and renderer.

## Acceptance runs

The browser tests used Playwright 1.56.1. The 35 distribution files and four browser specs matched by SHA-256 between macOS and the temporary Rocky Linux test directory.

| Engine and host | Earlier phases | Data | Skipped |
| --- | ---: | ---: | ---: |
| Chromium 141, macOS | 34 | 18 | 0 |
| WebKit 26.0, macOS | 33 | 18 | 1 |
| Firefox 142, Linux | 33 | 18 | 1 |

The two skips are the Chromium-only forced colors test. The Node suite includes five pure processing tests and four distribution checks. The browser suite covers the five examples and showcase at 360, 768, 1280 and 1920 CSS pixels. Representative Chromium screenshots were inspected. Input composition is simulated. Real IMEs, screen readers and physical touch devices still need manual review.

Each engine ran 1,000 table lifecycles, each including repeat initialization, page, sort, filter, selection, dataset replacement, pending search and two superseded remote loads. The test observed 5,000 expected local load callbacks, 2,000 aborted requests, matching cell creation and disposal, no DOM growth, and zero remaining tracked signal-bound listeners, timeouts, mutation and resize observers. This does not prove absence of heap leaks. During review, size containment on the scrolling table made repeated Firefox layouts expensive. Only visible state messages now observe the viewport width, and scroll position resets only after movement.
