# NetbaUI 0.7.1 stability review

The clean local main at `487f064916f0d617a78724bd529741d85c3a184f` already included the [compiler optimizations](compiler-review-0.7.1.md) and version bump after the published review point `4edef63`. Both sides of this comparison use that compiler architecture. No new public API, browser dependency, event type or initialization step was added.

## Reproductions and fixes

| Priority | Reproduction on the baseline | Cause and change |
| --- | --- | --- |
| P0 | With A, B, C and one row per page, throw while filtering for A, then recover and request page 2. B was visible. | A failed assignment left the old ordered list in place. Invalidate before callbacks and only store a successful current result. The retry shows A, page 1 of 1. |
| P0 | Call `setPage(2)` inside `nb:searchchange` while searching for A. A nested query could reuse the previous result. A render callback could also replace a newer DOM. | Check the operation generation around user code and before committing selection, pager, results and notifications. Each render owns its cleanup list and retires superseded fragments. |
| P0 | Compile a nested page using Windows relative paths. A CSS reference contained `..%5C_netba%5C`. | Native separators reached URL encoding. Normalize relative names once at the filesystem boundary, then use slash-separated logical keys for dependencies, resources, entries, manifests and output ownership. |
| P1 | Filter a range spanning `2025-02-29`. A nonexistent date matched. | Only bounds checked calendar validity. Bounds and standard row filters now share a strict Gregorian check for four-digit years including 0000, without per-row Date construction. |

Only page and page-size changes reuse successful local processing. A changed search, filter, sort, source or dataset, reset, refresh and destruction retire the cache. A current failure clears the result and rows. A superseded failure cannot discard a newer cache or signal an error. Events stay synchronous. Nested queries can supersede an earlier operation during event dispatch, processing or rendering. A 10,000-row test counts zero extra predicates or comparisons over 100 page moves and a size change, with 102 value calls for visible cells.

Date ranges remain inclusive. Invalid bounds throw, invalid rows fail to match, and custom predicates still control matching. See [data contracts](data.md). Module specifiers retain relative prefixes, queries and fragments. Graphs with suffixed relative imports keep native modules to preserve identity. POSIX filenames retain literal backslashes as data. See [compiler settings](compiler.md).

## Validation

| Suite | Baseline | Candidate |
| --- | ---: | ---: |
| Compiler | 61 passed | 65 passed |
| Other Node tests | 16 passed | 18 passed |
| Playwright across three engines | 424 passed, 2 skipped | 496 passed, 2 skipped |

The first baseline run had one transient WebKit contrast failure. It passed unchanged on rerun. Setting the existing reduced-motion preference before first paint avoided sampling a transition in ten consecutive WebKit repeats. Thresholds and assertions are unchanged. Forced colors remains Chromium-only.

The 24 new browser cases cover failures, nested callbacks, remote races, destruction, selection and pagination. Two Node tests cover dates including a 400-year cycle, also run under UTC, Asia/Shanghai and America/Los_Angeles. Four compiler tests exercise drive and UNC simulation, nested URLs, preview responses, ES imports, shared chunks and single-file output. Fixtures compare clean and incremental manifests and bytes with empty, root, `/console/` and `/team/netba/` bases.

Chromium 141.0.7390.37 and WebKit 26.0 ran on macOS 27.3.1. Local Firefox timed out at launch, so Firefox 142.0.1 ran on Rocky Linux 10.3 x64 with Node 22.18.0. Both hosts passed the compiler suite and generated identical example files. An additional 51 browser comparisons passed across engines, including seven viewport widths. Windows coverage uses `node:path.win32` simulation only. Native Windows file watching, filesystem behavior and legacy state migration remain unverified.

## Paired measurements

Apple M4, 10 cores, 16 GiB, Node 24.22.3, pnpm 12.4.1 and Playwright 1.56.1. Values are milliseconds, medians of three run medians after warm-up unless indicated. These numbers describe this machine and dataset.

| Operation | Baseline | Candidate |
| --- | ---: | ---: |
| Table initialization, 100k rows | 3.0 | 3.1 |
| Search / filter | 3.5 / 1.6 | 3.6 / 1.3 |
| Numeric / text sort | 16.9 / 86.1 | 17.1 / 87.5 |
| Replace data | 3.2 | 3.2 |
| Filtered pagination including layout, per move | 0.6350 | 0.6325 |
| Refresh after predicate failure | 5.4 | 4.7 |
| Date filter, 1k / 10k / 100k rows | 0.02891 / 0.2922 / 2.966 | 0.02762 / 0.2727 / 2.713 |
| Compiler, 1,000 pages, cold / single edit / layout | 244.75 / 7.44 / 296.31 | 248.25 / 7.33 / 300.49 |

The regular browser benchmark moved from 0.5 to 0.6 ms per page. A separate 21-sample review measured 0.6 ms on both versions. Batching 40 moves per sample gave run medians of 0.625–0.663 and 0.600–0.640 ms. Both custom probes used five warm-ups and 21 samples. Date samples repeated the same filter 200, 20 and 2 times respectively. At 100k rows the observed heap delta for one filter fell from 15.67 to 1.19 MiB. The single-filter path avoids allocating an inner callback per row. Both median deltas after forced GC were zero. Heap samples cannot establish exact allocations or exclude leaks.

The separate compiler review harness ran seven paired rounds after an initial three-round comparison flagged adding an asset (+5.5%) and changing the Agri layout (+8.6%). The seven-round medians were 8.053 → 8.377 ms (+4.0%) and 5.880 → 5.950 ms (+1.2%). Replacing an asset took 7.534 → 7.314 ms. An unchanged build took 6.798 → 6.691 ms. Both versions did one read, zero writes and zero hashes when unchanged and three reads, two writes and two hashes for a single edit. Output ownership still requires metadata checks.

Over 1,000 stress iterations, final post-GC heap was 10.47 → 10.52 MiB and peak RSS was 150,720 → 150,928 KiB. Both retained 54 sources, one resource and 250 edges for 50 pages before disposal and zero tracked entries afterwards. In a separate ten-edit watch run, end-to-end median was 99.94 → 98.24 ms including event batching, with build time 7.27 → 5.72 ms.

## Distribution

Sizes in bytes. The data, pagination and page bundles include the extra consistency checks. They are alternative entry points and should not be added together.

| Output | Raw before → after | gzip | Brotli |
| --- | ---: | ---: | ---: |
| netbaui.min.css | 39,521 → 39,521 | 7,886 → 7,886 | 7,047 → 7,047 |
| netbaui.min.js | 20,976 → 20,976 | 7,772 → 7,772 | 6,969 → 6,969 |
| netbaui-data.min.js | 31,687 → 32,582 | 12,172 → 12,512 | 11,068 → 11,390 |
| netbaui-pagination.min.js | 4,722 → 4,776 | 2,247 → 2,268 | 2,041 → 2,063 |
| netbaui-pages.min.js | 52,654 → 53,537 | 19,763 → 20,135 | 17,945 → 18,266 |
| Full example site | 144,355 → 145,252 | 59,602 → 59,940 | 50,489 → 50,789 |

The 11-page inventory counts each of 68 files once, excluding the report. HTML (17,243 bytes), CSS (40,451), initializers (1,415), element count (341) and four script-free pages stayed unchanged. Total JS went from 86,390 to 87,287 bytes. An optimized shared build used 42 files and grew from 140,805 to 141,697 bytes. Site inventory differs from a single page transfer.

## Reproduction

Run the project commands in each checkout with the pinned browsers installed. To repeat the paired probes, run the final block from the candidate and point `BASE` at a separate built checkout of `487f064`. Alternate the checkout order across runs.

```sh
pnpm install --frozen-lockfile
pnpm check
pnpm review:consumer
pnpm benchmark
pnpm benchmark:compiler
pnpm benchmark:review
pnpm netbaui analyze --config compiler/examples/netbaui.config.json
```

```sh
for root in "${BASE:?set BASE to the built baseline directory}" .; do
  node --expose-gc scripts/review/date-filter.mjs "$root"
  node scripts/review/query-stability.mjs "$root"
  for mode in timing profile stress watch; do
    node --expose-gc compiler/review/measure.mjs "$root" "$mode"
  done
done
```
