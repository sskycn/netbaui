# Compiler measurements · 0.7.0

Historical measurements for 0.7.0. Use commit `4edef63` to repeat the commands below. See the [0.7.1 review](compiler-review-0.7.1.md) for a comparison of both revisions and the [production benchmark](compiler-benchmark.md) for the current native compiler.

Run `pnpm build` and `pnpm benchmark:compiler`. The [benchmark](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/compiler/benchmark.mjs) uses temporary directories, a shared HTML layout, two nested header and brand includes, and three instances of a custom card with a labelled input per page. The last row uses 50 instances. Each entry has a stable number. Production CSS is shared. The benchmark needs no network or browser.

The machine used macOS 27.3.1, Apple M4 arm64, 10 CPU cores, 16 GiB of memory, Node 24.22.3 and pnpm 12.4.1. Values are medians of five runs in one process. Each full run starts with a fresh compiler and empty output. The OS file cache can be warm. Timings include discovery, generation, hashing and publication. They exclude Node startup, source writes, explicit garbage collection and final equivalence checks. The public manifest was off. Each final incremental file and its manifest matched a clean build.

| Pages | Cards per page | Full ms | Edit one page ms | Edit layout ms | Retained heap MiB | HTML bytes |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 3 | 2.17 | 1.53 | 1.48 | 0.07 | 859 |
| 10 | 3 | 7.95 | 2.05 | 6.90 | 0.11 | 8,590 |
| 100 | 3 | 51.44 | 6.45 | 56.52 | 0.86 | 85,990 |
| 1,000 | 3 | 432.00 | 46.42 | 503.14 | 8.25 | 860,890 |
| 1 | 50 | 5.20 | 4.69 | 3.48 | 0.31 | 11,422 |

Add 39,521 bytes of CSS and zero JS to each row. Heap is the post-GC V8 heap delta after a full run with the builder retained. Small deltas are noisy and exclude external buffers. Peak process RSS across all cases was 229,552 KiB. The single-page edit expands exactly one page but still scans entries and checks existing output hashes. A layout edit invalidates all pages and must verify and replace existing files. It can take longer than a new build.

## Production site

Run `pnpm build:compiler` and `pnpm netbaui analyze --config compiler/examples/netbaui.config.json`. These are uncompressed file bytes after minification. For each group take the union of page HTML paths and asset keys, then sum the corresponding manifest file lengths once. Generated JS is a subset of JS, including initializer and options files. Different groups share resources.

| Group | Files | HTML | CSS | JS | Generated JS | SVG | Total |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Compiled lookup | 2 | 697 | 39,521 | 0 | 0 | 0 | 40,218 |
| Handwritten lookup through the same pipeline | 2 | 757 | 39,521 | 0 | 0 | 0 | 40,278 |
| Static guide, two pages | 3 | 1,630 | 39,521 | 0 | 0 | 0 | 41,151 |
| Interactive page | 14 | 3,013 | 39,521 | 16,869 | 1,031 | 0 | 59,403 |
| Searchable select | 13 | 755 | 39,521 | 18,816 | 50 | 0 | 59,092 |
| Agri, five pages | 51 | 10,391 | 40,451 | 69,192 | 771 | 271 | 120,305 |
| Entire site, eleven pages | 68 | 17,243 | 40,451 | 86,531 | 1,852 | 271 | 144,496 |

The optional public report adds 28,216 bytes. This is a deployment inventory. The browser loads only referenced assets for a given page. Native interactions in auto mode share modules and the entire stylesheet is retained. The site includes 92 mapping instances across 13 component types used on more than one page plus page-specific types. Four pages need no scripts.

## Authoring and browser checks

The [handwritten lookup](../compiler/examples/src/pages/native.html) is 19 lines and 702 bytes. The [component source](../compiler/examples/src/pages/index.html) is 13 lines and 473 bytes. The [generated HTML](compiler-components.md#complete-static-lookup-example) has 13 logical lines, 12 newline characters and 697 bytes. Both inputs omit the injected stylesheet link. The outer native container is a main landmark in the handwritten example and a div in the component example. Use native main when a landmark is required. Neither implementation needs initialization code or third-party runtime dependencies.

The practical savings are automatic label references, less repeated control markup and a single point of change for shared layout. The static guide keeps 12 lines of layout and header in shared files for two pages. Agri shares 29 lines of shell and navigation across five pages. The compiler eliminates handwritten initialization for the interaction example. Data pages still require application scripts. For a single native control the tool adds a build step, syntax to learn and a full CSS bundle. Direct native usage remains useful.

The 0.7.0 run used Playwright 1.56.1, Chromium 141 and WebKit 26 on macOS, plus Firefox 142 on Rocky Linux 10.3. The compiler suite ran eight tests per engine against a static server restricted to the generated site. It compared control geometry, colors, validation, label focus and GET submission with scripting disabled. It also covered navigation, interaction events, focus restoration, select options, Agri workflows and overflow at 360, 768, 1280 and 1920 CSS pixels. The complete browser suite passed 424 tests, including the 24 compiler cases. The existing forced-colors case was skipped on Firefox and WebKit. These checks do not establish parity with every browser, screen reader or deployment environment.
