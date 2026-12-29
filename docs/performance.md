# Performance measurements

The tables below describe historical releases. For current sizes, follow the [native build instructions](development.md#native-library-build) or run the [production compiler benchmark](compiler-benchmark.md).

## Native build and application check in 0.10.0

The 177 files in `dist/` matched the saved 0.9.1 SHA-256 inventory byte for byte. The [host archive and Cargo adapter](compiler-rust.md#install-the-native-compiler) are separate from the browser package. Installing the tool adds no requests to a page.

An isolated Netba Console 0.1.0 source snapshot (`63e3d1f`) exercised eight pages, 37 component instances and 24 public files. The application kept its full stylesheet and shared JS configuration. The extracted macOS arm64 compiler produced the same manifest as the source build. The second run added `--max-compress` in a separate output directory. Explicit CSS and JS modes still applied.

| Build | HTML bytes | CSS bytes | JS bytes | Original bytes | Bytes with available Brotli variants |
|---|---:|---:|---:|---:|---:|
| Application configuration | 37,002 | 43,233 | 100,529 | 180,764 | 180,764 |
| Maximum compression | 36,726 | 43,233 | 100,529 | 180,488 | 57,178 |

Each file is counted once, excluding the manifest and HTTP overhead. All 24 files had smaller Brotli variants in the second run. The last column assumes the client accepts Brotli and the host negotiates it. A single page may fetch only part of this set. Embedding both representations stores both sets of bytes.

Using the application configuration, 15 Node tests passed. Chromium and WebKit passed 44 browser cases with temporary data and simulated responses on macOS. On Linux, the same static build passed 30 recovery cases with simulated responses across Chromium, Firefox and WebKit. The application dependency lock and deployed services were unchanged.

## State and update fixes in 0.9.1

Standalone production files from Node 24.22.3. The minified CSS and automatic interactions remain at 7,891 and 7,823 gzip bytes. The private archive now includes guides and examples for offline use. Loading a browser entry does not fetch these files.

| File | Bytes | gzip bytes | gzip change from 0.9.0 |
|---|---:|---:|---:|
| netbaui-form.min.js | 15,701 | 6,447 | +18 |
| netbaui-selection.min.js | 16,898 | 6,755 | +70 |
| netbaui-hierarchy.min.js | 21,888 | 8,571 | +230 |
| netbaui-files.min.js | 13,987 | 5,662 | +78 |
| netbaui-pages.min.js | 57,043 | 21,365 | +21 |

## Declarations and integration checks in 0.9.0

The 96 JavaScript files and four CSS files in `dist/` matched the 0.8.2 SHA-256 checksums. The 69 compiler example files matched after accounting for the version in `netbaui-manifest.json`. The 77 declaration files add 35,455 uncompressed bytes to `dist/`. The local private archive grew from 391,129 to 417,517 bytes, including source declarations and documentation. Browser requests and runtime dependencies are unchanged.

The Rocky Linux 10.3 x64 test host used the isolated Playwright 1.56.1 Noble environment described below. The CI helper supplied the verified WebKit library. The frozen install and `pnpm check` passed lint, both builds, 66 compiler tests, 20 other Node tests and the strict NodeNext and Bundler consumers. Chromium 141.0.7390.37 passed 206 tests. Firefox 142.0.1 and WebKit 26.0 passed 205 each and skipped the Chromium-only forced-colors case. The inventory comparison passed. The framework-free consumer reproduced 177 distribution files and exercised all 24 standalone entries and 38 controller contracts.

## Form and table fixes in 0.8.2

Standalone files from `pnpm build` on Node 24.22.3. Each row includes its own shared code. The unchanged minified stylesheet and automatic interactions still use 7,891 and 7,823 gzip bytes respectively.

| File | Bytes | gzip bytes | gzip change from 0.8.1 |
|---|---:|---:|---:|
| netbaui-form.min.js | 15,666 | 6,429 | +59 |
| netbaui-data-form.min.js | 17,913 | 7,211 | +56 |
| netbaui-data.min.js | 35,708 | 13,629 | +101 |
| netbaui-pages.min.js | 57,008 | 21,344 | +161 |

On Apple M4 and Chromium 141, the 21-round `benchmark:review` medians were 0.5 ms to page through 100,000 local rows and 1.4 ms to load 500 fields. The 775-cycle cleanup probe ended with 27 DOM nodes and zero tracked JS event listeners. In a separate Node run of `node --expose-gc scripts/review/date-filter.mjs`, the median time to filter 100,000 dates changed from 2.67 ms in 0.8.1 to 2.79 ms in 0.8.2. These single-host observations include normal run-to-run variation.

### Linux verification

The Rocky Linux 10.3 x64 test host ran an isolated Ubuntu 24.04 environment using the Playwright 1.56.1 Noble image layers, Node 24.22.3 and pnpm 12.4.1. WebKit required an additional `libjxl.so.0.8` in the test environment (conda-forge libjxl 0.8.2, linux-64 build h5b01ea3_2). The library and its consumers have no dependency on this test setup.

After `pnpm install --frozen-lockfile`, an unmodified `pnpm check` passed lint, both builds, 66 compiler tests, 19 Node tests and 616 browser cases without retries. Chromium 141.0.7390.37 passed 206 cases. Firefox 142.0.1 and WebKit 26.0 each passed 205 and skipped the Chromium-only forced-colors check. The seven new cases ran on all three engines. The 100 distribution files and 69 compiled example files matched the macOS build byte for byte. The `review:api` inventory matched the checked-in JSON and `review:consumer` verified 24 standalone entries and 38 controllers.

## Cursor pagination in 0.8.1

Run `pnpm build` with Node 24.22.3. Measurements cover complete minified standalone files, including shared code. The data and pages bundles each include Pagination. Cursor history retains tokens only, with no row cache or new runtime dependency.

| File | Bytes | gzip bytes | gzip change from 0.8.0 |
|---|---:|---:|---:|
| netbaui-pagination.min.js | 5,901 | 2,713 | +341 |
| netbaui-data.min.js | 35,516 | 13,528 | +748 |
| netbaui-pages.min.js | 56,633 | 21,183 | +742 |
| netbaui.min.css | 39,543 | 7,891 | +5 |
| netbaui.min.js | 21,094 | 7,823 | 0 |

See the [0.8.0 integration review](phase-8-console-integration.md) for previous sizes and application measurements. See the [0.7.2 lifecycle review](phase-7.2-review.md) for preceding measurements and the [0.7.1 stability review](phase-7.1-stability.md) for earlier query, pagination, compiler and distribution results.

## Phase 6.1 measurements

The left value is the clean 0.6.0 working tree at `0ece37c`. The right value is 0.6.1. See the [engineering review](phase-6.1-review.md) for test results, limitations and ownership.

## Reproduce

Run from the 0.6.1 candidate repository at `b5ac003` with Node 24.22.3, pnpm 12.4.1 and Playwright 1.56.1 browser binaries installed. The original measurement used a filesystem snapshot taken before editing. The checkout was clean, so this archive recreates its tracked input. For a dirty baseline, copy the actual working files and existing output into a separate directory before changing anything.

```sh
pnpm install --frozen-lockfile
pnpm lint
pnpm build
node --test tests/*.test.mjs
node node_modules/@playwright/test/cli.js test --project=chromium --project=webkit --output=test-results/verified61 --reporter=list
node node_modules/@playwright/test/cli.js test --project=firefox --reporter=list
base=$(mktemp -d)
git archive 0ece37c4521d3e27652c72f0f49f76ab6149e2e9 | tar -xf - -C "$base"
ln -s "$PWD/node_modules" "$base/node_modules"
(cd "$base" && node scripts/build.mjs)
for tool in benchmark profile inventory
do
  node "scripts/review/$tool.mjs" "$base" test-results/review61/before
  node "scripts/review/$tool.mjs" . test-results/review61/after
done
node scripts/review/consumer.mjs "$base"
node scripts/review/consumer.mjs
cmp docs/public-api.json test-results/review61/after/public-api.json
for shot in test-results/review61/before/*.png
do
  cmp "$shot" "test-results/review61/after/$(basename "$shot")"
done
```

Use a compatible Linux host for the Firefox command if necessary. Build before individual checks. The short commands `pnpm benchmark:review`, `pnpm review:profile`, `pnpm review:api` and `pnpm review:consumer` use the current tree. The first three produce `performance.json` with individual samples plus screenshots, `profile.json` with per-file costs, browser resources and build durations, and `public-api.json` under `test-results/review`. Keep the temporary baseline until comparison is complete. The profile command rebuilds dist in its input tree and expects a current build. The consumer check builds again in a fresh temporary directory, deletes the copied source, compares every output and serves an isolated page. Ports 4218–4220 are loopback only.

## Cost model

Headless Chromium 141.0.7390.37 ran locally on macOS 27.3.1 arm64, Apple M4, 10 cores, 16 GiB. Both trees used ES2022 browser ESM, esbuild 0.25.12 and Lightning CSS 1.30.2. Sizes are bytes, Node zlib defaults for gzip and Brotli. The two runs used the same machine, inputs and browser, sequentially. Nine timed rebuilds after a warm-up include process startup and compression, excluding pnpm startup. Median 587 → 563 ms, observed range 585–589 → 561–564 ms. The first separate baseline shell build took 606 ms.

- Direct measures readable entry source only. HTTP sums distinct observed encoded bodies once per URL with no compression or cache, checked against disk. CSS is the minified stylesheet. Other rows count JS only. Agri covers all eight routes, including example JS. Add the CSS row separately. HTML, headers, network timing, repeated page visits and assets outside the listed types are excluded.
- Bundles are independent esbuild projections retaining each entry’s exports. Agri combines dashboard, directory, detail and settings, including their imports. These projections differ from the shipped standalone families. Incremental is gzip of combined entry plus exported `core/dom.js` minus gzip of that shared export alone. It is sensitive to minifier and compressor context.
- The whole distribution includes mutually exclusive alternatives and repeated code in portable standalone files. The raw sum was 932,958 → 942,234 bytes for 96 → 100 files. Individually gzipped totals were 290,575 → 293,829, Brotli 255,632 → 258,281. Typical usage loads one stylesheet and selected modules.

### Browser transfer and projected bundles

| Profile | Entry | Requests | HTTP | Readable | Min | Min gzip | Min Brotli | Incremental gzip |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| css | 46422 → 46319 | 1 → 1 | 39606 → 39521 | 46422 → 46319 | 39606 → 39521 | 7895 → 7886 | 7058 → 7047 | 7895 → 7886 |
| interactions | 657 → 657 | 19 → 19 | 39913 → 40010 | 37501 → 37598 | 20904 → 20941 | 7742 → 7753 | 6944 → 6957 | 6832 → 6828 |
| dialogToast | 4018 → 4018 | 5 → 5 | 14236 → 14333 | 13447 → 13544 | 7519 → 7556 | 3182 → 3196 | 2822 → 2835 | 2306 → 2303 |
| pagination | 5866 → 5866 | 3 → 3 | 13377 → 13574 | 8450 → 8547 | 4685 → 4722 | 2230 → 2247 | 2016 → 2041 | 1666 → 1669 |
| table | 14281 → 13997 | 13 → 14 | 58682 → 59132 | 56970 → 57268 | 31525 → 31664 | 12115 → 12165 | 11033 → 11105 | 11201 → 11229 |
| form | 14215 → 14369 | 5 → 6 | 32544 → 33332 | 30354 → 31018 | 14860 → 15086 | 6139 → 6228 | 5595 → 5645 | 5549 → 5621 |
| data-form | 1544 → 1544 | 7 → 8 | 36391 → 37179 | 34150 → 34814 | 17107 → 17334 | 6915 → 7007 | 6258 → 6345 | 6330 → 6408 |
| select | 156 → 157 | 7 → 9 | 32714 → 33264 | 28249 → 28714 | 15210 → 15367 | 6148 → 6202 | 5550 → 5628 | 5332 → 5365 |
| tree | 9016 → 9800 | 7 → 4 | 31418 → 18620 | 14811 → 15608 | 7530 → 7972 | 3339 → 3505 | 2997 → 3135 | 2819 → 2968 |
| date-picker | 169 → 170 | 8 → 9 | 30526 → 28284 | 22180 → 22305 | 12270 → 12307 | 5272 → 5292 | 4800 → 4777 | 4437 → 4437 |
| upload | 167 → 168 | 7 → 4 | 28253 → 14655 | 12547 → 12645 | 6777 → 6814 | 2988 → 3008 | 2650 → 2669 | 2448 → 2450 |
| app-layout | 4971 → 4971 | 5 → 5 | 14476 → 14573 | 13530 → 13627 | 7542 → 7579 | 3126 → 3140 | 2800 → 2810 | 2263 → 2261 |
| list-page | 689 → 689 | 16 → 17 | 62300 → 62750 | 60343 → 60641 | 33380 → 33519 | 12777 → 12828 | 11616 → 11685 | 11868 → 11902 |
| agri | 9982 → 9869 | 49 → 50 | 157761 → 158628 | 152465 → 153149 | 85409 → 85700 | 32021 → 32204 | 28391 → 28451 | 31088 → 31252 |

### Shipped standalone files

Each cell gives raw / gzip / Brotli bytes. Readable and minified files are independently compressed.

| File | Readable 0.6.0 | Readable 0.6.1 | Min 0.6.0 | Min 0.6.1 |
|---|---:|---:|---:|---:|
| netbaui-calendar.js | 24464 / 7301 / 6411 | 24588 / 7336 / 6434 | 13457 / 5681 / 5126 | 13494 / 5693 / 5149 |
| netbaui-data-form.js | 34143 / 8782 / 7749 | 34806 / 8920 / 7872 | 17107 / 6915 / 6258 | 17334 / 7007 / 6345 |
| netbaui-data.js | 56977 / 15487 / 13634 | 57274 / 15561 / 13691 | 31548 / 12122 / 11082 | 31687 / 12172 / 11068 |
| netbaui-files.js | 23784 / 6613 / 5829 | 24033 / 6700 / 5896 | 12954 / 5277 / 4774 | 13056 / 5310 / 4790 |
| netbaui-form.js | 30349 / 7848 / 6909 | 31012 / 7978 / 7019 | 14860 / 6139 / 5595 | 15086 / 6228 / 5645 |
| netbaui-hierarchy.js | 35659 / 9510 / 8396 | 36639 / 9783 / 8601 | 18943 / 7472 / 6764 | 19458 / 7671 / 6955 |
| netbaui-layout.js | 27729 / 7761 / 6849 | 28003 / 7829 / 6906 | 15814 / 6140 / 5550 | 15979 / 6191 / 5594 |
| netbaui-pages.js | 97660 / 25368 / 22015 | 98286 / 25547 / 22180 | 52417 / 19640 / 17846 | 52654 / 19763 / 17945 |
| netbaui-pagination.js | 8447 / 2925 / 2571 | 8544 / 2955 / 2615 | 4685 / 2230 / 2016 | 4722 / 2247 / 2041 |
| netbaui-repeat.js | 6338 / 2131 / 1859 | 6435 / 2162 / 1881 | 3654 / 1653 / 1464 | 3691 / 1669 / 1478 |
| netbaui-reset.css | 214 / 171 / 126 | 214 / 171 / 126 | 163 / 148 / 101 | 163 / 148 / 101 |
| netbaui-selection.js | 28435 / 8053 / 7083 | 28898 / 8164 / 7179 | 15340 / 6206 / 5644 | 15497 / 6256 / 5671 |
| netbaui.css | 46422 / 8345 / 7304 | 46319 / 8334 / 7287 | 39606 / 7895 / 7058 | 39521 / 7886 / 7047 |
| netbaui.js | 37557 / 9791 / 8623 | 37654 / 9812 / 8649 | 20939 / 7762 / 6956 | 20976 / 7772 / 6969 |

## Latency

Viewport 1280 × 900. Three warm-ups per dataset, 21 retained samples. Median and nearest-rank p95 in milliseconds (sorted positions 11 and 20). Zero means below clock resolution. Each UI step includes synchronous work and a forced layout read, with no frame presentation guarantee. Table init measures setup and first DOM creation before forced layout. First layout is the additional flush. CPU rows call the local processor alone. Form validation awaits completion. No simulated network delays.

Interaction values cover ten cycles or one ten-message queue and clear. Tables use deterministic Sensor names, numeric readings and boolean status, 20 rendered rows, reversed replacement data and search for Sensor 1. Forms alternate required text and numeric inputs. Options use sequential device names and a Device 1 prefix-like substring search. Trees have one root per 100 nodes and 99 children per root, one expanded branch for checking. Navigation uses a single lazy group. Page operations use 100 rows, four cards and one editable field.

| Scenario / size / operation | Median 0.6.0 | Median 0.6.1 | p95 0.6.0 | p95 0.6.1 |
|---|---:|---:|---:|---:|
| Interaction/10/dialog | 0.9 | 0.9 | 1 | 1.1 |
| Interaction/10/dropdown | 0.9 | 0.9 | 1.2 | 1.1 |
| Interaction/10/tooltip | 0.5 | 0.5 | 1 | 0.9 |
| Interaction/10/notifications | 0.1 | 0.1 | 0.2 | 0.2 |
| Table/1000/init | 0.2 | 0.2 | 0.3 | 0.3 |
| Table/1000/first layout | 0.5 | 0.5 | 0.6 | 0.6 |
| Table/1000/page | 0.5 | 0.5 | 0.6 | 0.6 |
| Table/1000/select | 0 | 0.1 | 0.1 | 0.2 |
| Table/1000/replace | 0.5 | 0.5 | 0.6 | 0.6 |
| Table/1000/value sort CPU | 0.1 | 0.1 | 0.1 | 0.2 |
| Table/1000/name sort CPU | 0.5 | 0.4 | 0.5 | 0.5 |
| Table/1000/search CPU | 0.1 | 0 | 0.1 | 0.2 |
| Table/1000/filter CPU | 0 | 0 | 0.1 | 0.1 |
| Table/1000/destroy | 0 | 0 | 0.2 | 0.1 |
| Table/10000/init | 0.4 | 0.4 | 0.7 | 0.5 |
| Table/10000/first layout | 0.5 | 0.5 | 0.6 | 0.6 |
| Table/10000/page | 0.5 | 0.5 | 0.6 | 0.6 |
| Table/10000/select | 0.1 | 0 | 0.1 | 0.1 |
| Table/10000/replace | 0.8 | 0.7 | 0.8 | 0.8 |
| Table/10000/value sort CPU | 1.2 | 1.2 | 1.3 | 1.3 |
| Table/10000/name sort CPU | 6.2 | 6.3 | 6.4 | 6.4 |
| Table/10000/search CPU | 0.3 | 0.3 | 0.4 | 0.4 |
| Table/10000/filter CPU | 0.1 | 0.2 | 0.2 | 0.3 |
| Table/10000/destroy | 0.1 | 0 | 0.1 | 0.1 |
| Table/100000/init | 2.9 | 2.8 | 3 | 2.9 |
| Table/100000/first layout | 0.6 | 0.6 | 0.7 | 0.8 |
| Table/100000/page | 0.5 | 0.5 | 0.6 | 0.6 |
| Table/100000/select | 0.1 | 0.1 | 0.2 | 0.1 |
| Table/100000/replace | 3.1 | 3.1 | 3.3 | 3.3 |
| Table/100000/value sort CPU | 15.7 | 16 | 16.4 | 16.5 |
| Table/100000/name sort CPU | 80.8 | 81.5 | 82.8 | 84 |
| Table/100000/search CPU | 2.9 | 2.9 | 3.4 | 3.2 |
| Table/100000/filter CPU | 1.2 | 1.2 | 1.5 | 1.4 |
| Table/100000/destroy | 0.1 | 0.1 | 0.2 | 0.2 |
| Form/10/init | 0 | 0 | 0 | 0.1 |
| Form/10/load | 0 | 0 | 0.1 | 0.1 |
| Form/10/read | 0 | 0 | 0 | 0 |
| Form/10/edit | 0 | 0 | 0.1 | 0.1 |
| Form/10/dirty | 0 | 0 | 0 | 0 |
| Form/10/validate | 0 | 0 | 0.1 | 0.1 |
| Form/10/reset | 0.1 | 0 | 0.1 | 0.1 |
| Form/10/destroy | 0 | 0 | 0.1 | 0 |
| Form/100/init | 0 | 0.1 | 0.2 | 0.1 |
| Form/100/load | 0.3 | 0.3 | 0.4 | 0.4 |
| Form/100/read | 0 | 0 | 0.1 | 0.1 |
| Form/100/edit | 0 | 0 | 0.1 | 0.1 |
| Form/100/dirty | 0 | 0 | 0.1 | 0.1 |
| Form/100/validate | 0.1 | 0.1 | 0.2 | 0.2 |
| Form/100/reset | 0.3 | 0.3 | 0.4 | 0.4 |
| Form/100/destroy | 0 | 0 | 0 | 0 |
| Form/500/init | 0.2 | 0.2 | 0.3 | 0.3 |
| Form/500/load | 1.5 | 1.5 | 1.6 | 2.4 |
| Form/500/read | 0.2 | 0.1 | 0.6 | 0.6 |
| Form/500/edit | 0.1 | 0.1 | 0.2 | 0.2 |
| Form/500/dirty | 0 | 0.1 | 0.1 | 0.1 |
| Form/500/validate | 0.6 | 0.6 | 0.7 | 0.7 |
| Form/500/reset | 1.6 | 1.6 | 2.4 | 1.7 |
| Form/500/destroy | 0 | 0 | 0.1 | 0 |
| Select/100/init | 0.1 | 0.1 | 0.1 | 0.1 |
| Select/100/open | 0.5 | 0.4 | 0.5 | 0.5 |
| Select/100/search | 0.1 | 0.1 | 0.2 | 0.2 |
| Select/100/select | 0.1 | 0.1 | 0.1 | 0.1 |
| Select/100/update | 0 | 0 | 0.1 | 0.1 |
| Select/100/destroy | 0.1 | 0.1 | 0.2 | 0.1 |
| Select/1000/init | 0.1 | 0.1 | 0.2 | 0.2 |
| Select/1000/open | 0.5 | 0.5 | 0.6 | 0.6 |
| Select/1000/search | 0.4 | 0.4 | 0.4 | 0.5 |
| Select/1000/select | 0.1 | 0.1 | 0.2 | 0.2 |
| Select/1000/update | 0 | 0 | 0.1 | 0.1 |
| Select/1000/destroy | 0.1 | 0.1 | 0.2 | 0.1 |
| Select/10000/init | 0.3 | 0.3 | 0.4 | 0.4 |
| Select/10000/open | 0.6 | 0.5 | 0.7 | 0.6 |
| Select/10000/search | 0.6 | 0.4 | 1.8 | 0.4 |
| Select/10000/select | 0.1 | 0.1 | 0.2 | 0.2 |
| Select/10000/update | 0.3 | 0.3 | 1 | 0.4 |
| Select/10000/destroy | 0.1 | 0.1 | 0.1 | 0.2 |
| Tree/1000/init | 0.2 | 0.2 | 0.2 | 0.4 |
| Tree/1000/expand | 1 | 1.1 | 1.1 | 1.2 |
| Tree/1000/check | 1.2 | 0.1 | 1.5 | 0.1 |
| Tree/1000/collapse | 0.2 | 0.2 | 0.3 | 0.3 |
| Tree/1000/search | 0.2 | 0.2 | 0.2 | 0.3 |
| Tree/1000/replace | 0.3 | 0.2 | 0.4 | 0.3 |
| Tree/10000/init | 1.9 | 1.8 | 2.1 | 2.3 |
| Tree/10000/expand | 2 | 2 | 2.1 | 2.2 |
| Tree/10000/check | 2.2 | 0.1 | 2.7 | 0.2 |
| Tree/10000/collapse | 1.2 | 1.2 | 2.2 | 1.8 |
| Tree/10000/search | 0.4 | 0.4 | 0.5 | 0.5 |
| Tree/10000/replace | 2.4 | 1.8 | 2.7 | 2.1 |
| Navigation/100/init | 0.1 | 0.1 | 0.2 | 0.2 |
| Navigation/100/expand | 0.5 | 0.5 | 0.6 | 0.6 |
| Navigation/100/100 active | 0.2 | 0.2 | 0.3 | 0.3 |
| Navigation/100/replace | 0.6 | 0.6 | 0.9 | 0.7 |
| Navigation/100/sidebar | 0.5 | 0.5 | 0.6 | 0.6 |
| Navigation/1000/init | 0.8 | 0.8 | 1 | 1 |
| Navigation/1000/expand | 5 | 5.1 | 5.2 | 5.3 |
| Navigation/1000/100 active | 0.3 | 0.3 | 0.4 | 0.4 |
| Navigation/1000/replace | 6 | 6.2 | 6.3 | 7.3 |
| Navigation/1000/sidebar | 4.2 | 4.2 | 5.1 | 4.6 |
| Page/1/dashboard | 0.1 | 0.1 | 0.2 | 0.2 |
| Page/1/metric | 0 | 0 | 0.1 | 0.1 |
| Page/1/list | 0.6 | 0.5 | 0.8 | 0.6 |
| Page/1/detail | 0 | 0 | 0.1 | 0.1 |
| Page/1/form | 0 | 0 | 0 | 0 |
| Page/1/destroy | 0 | 0.1 | 0.1 | 0.1 |

## Interpretation and memory

The visible tree rows survive ordinary selection. The 10,000-node check includes 199 visible rows. It measured 2.2 → 0.1 ms in both the initial and final comparison. Full replacements avoid copying every old key. Select stops after a page plus one matching result. A rare or absent match can still scan all options. The 10,000-option search median was 0.6 → 0.4 ms in both comparisons.

Some values went up. Final 100k numeric and text sort medians increased by 0.3 and 0.7 ms. An earlier comparison showed 16.0 → 15.7 and 82.3 → 80.8 ms with identical processor code. Navigation replacement at 1,000 links was 6.0 → 6.2 ms (earlier 6.1 → 6.1). Form population at 500 fields had a higher p95 of 2.4 vs 1.6 ms (earlier 1.7 on both). These repeats do not establish a consistent slowdown or a processing speedup. No timing budget is enforced. Readable module transfers can gain requests even when bytes fall. In particular the split handle adds one request to Table or Form, while the low-level registry guard adds bytes to all standalone families. Hierarchy trades additional bundled checks for fewer DOM changes and correct provider replacement.

The separate Chromium DevTools Protocol probe reloads the page, exercises Tree, Dashboard, Select and Menu 25 times each, then performs three groups of 250 cycles each. It waits a frame and requests garbage collection at each checkpoint. All eight samples reported one document, 27 nodes and zero JS event listeners.

| Cycles per component | Used heap 0.6.0 (B) | Used heap 0.6.1 (B) |
|---:|---:|---:|
|25|1,210,880|1,222,136|
|275|1,233,412|1,244,128|
|525|1,316,556|1,329,108|
|775|1,316,800|1,329,744|

The candidate ended 12,944 bytes higher. The last increments were 244 and 636 bytes respectively. Engine caches, compiled code and GC timing can affect this counter. These observations cannot establish a leak or prove its absence. Independent lifecycle tests count owned resources, including the specific object URL failure described in the review.
