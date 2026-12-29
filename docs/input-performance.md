# Advanced inputs · 0.5.0 distribution and performance

These measurements use the historical toolchain. For current sizes, follow the [native build instructions](development.md#native-library-build).

## Distribution

The 0.5.0 build at `4fdf7e0` used Node 24.22.3 and pnpm 12.4.1. The 79 generated files comprise four CSS assets, twenty standalone ESM assets and 55 modular JS files. Production has zero external runtime dependencies. The stylesheet remains the package root. Use the minified standalone assets over HTTP or embed them with appropriate MIME types. No Node process is required in production.

Each family has a `dist/netbaui-<family>-core.js` modular entry, individual `dist/components/*.js` exports and readable and minified `dist/netbaui-<family>.js` and `dist/netbaui-<family>.min.js` bundles. The [component guide](advanced-inputs.md) lists every import. Keep `dist/advanced/`, `dist/core/` and the relative module structure together for modular consumption.

Sizes below are **bytes**. That build used esbuild, Lightning CSS and Node's default synchronous gzip and Brotli settings. Each standalone bundle includes all its imports, including shared positioning or dialog helpers where used. The four new scripts are optional additions relative to 0.4.0. Their incremental cost on a page using a standalone family is its full size. Combining standalone bundles duplicates some shared code. A modular consumer can share dependencies.

| Output | Readable | gzip | Brotli | Minified | gzip | Brotli | Change in minified gzip |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| netbaui-selection.js | 28,435 | 8,053 | 7,083 | 15,340 | 6,206 | 5,644 | +6,206 |
| netbaui-hierarchy.js | 35,659 | 9,510 | 8,396 | 18,943 | 7,472 | 6,764 | +7,472 |
| netbaui-calendar.js | 24,464 | 7,301 | 6,411 | 13,457 | 5,681 | 5,126 | +5,681 |
| netbaui-files.js | 23,784 | 6,613 | 5,829 | 12,954 | 5,277 | 4,774 | +5,277 |
| netbaui.css | 33,599 | 6,272 | 5,467 | 28,819 | 5,950 | 5,300 | +880 |
| netbaui-form.js | 30,349 | 7,848 | 6,909 | 14,860 | 6,139 | 5,595 | +394 |
| netbaui-data-form.js | 34,143 | 8,782 | 7,749 | 17,107 | 6,915 | 6,258 | +396 |

All four minified families meet the initial gzip targets of 15, 15, 18 and 12 KiB respectively. The existing automatic interactions, data, pagination, repeat and reset bundles retain their [previous minified gzip sizes](form-performance.md). Neither the form nor the automatic entry imports the advanced families. The source remains JavaScript with no declaration generation step.

## Deterministic benchmark

Run `pnpm benchmark:inputs`. The script starts a temporary loopback server on port 4200 and loads modular distribution entries. Host was macOS arm64 on Apple M4, Chromium 141.0.7390.37, Playwright 1.56.1. Results are median milliseconds per **whole batch** over nine measured iterations following two warmups. The script reads layout before stopping each timer. Times vary with hardware, browser and load.

| Operation | Size or repetitions | Median ms | Rendered rows |
| --- | ---: | ---: | ---: |
| Select initialize and open | 100 options | 1.1 | 50 |
| Select initialize and open | 1,000 options | 1.3 | 50 |
| Select initialize and open | 10,000 options | 1.7 | 50 |
| Tree initialize | 1,000 nodes | 1.4 | 10 |
| Tree initialize | 10,000 nodes | 3.3 | 100 |
| Tree expand and collapse a 99-child branch | 20 pairs | 9.8 | — |
| Calendar open and close | 20 pairs | 10.5 | — |
| Queue insertion through settlement | 100 files | 3.3 | — |
| Preview create, open and destroy | 20 cycles | 5.8 | — |

Option arrays and trees are prepared before timing. Tree roots each have 99 descendants. The upload adapter resolves immediately with a fictional name and uses the default concurrency of three. Preview time includes object URL creation and revocation and excludes waiting for image decode. These measurements do not predict network, GPU presentation or actual storage performance.

## Acceptance evidence

An empty-directory build matched all 79 files byte for byte. SHA-256 checks matched 146 distribution, example, browser test and configuration files across hosts. The CSS check covered 25 files. Thirteen Node tests passed.

| Engine and host | Advanced | Earlier suites | Skipped |
| --- | ---: | ---: | ---: |
| Chromium 141 on macOS | 28 | 73 | 0 |
| WebKit 26.0 on macOS | 28 | 72 | 1 |
| Firefox 142 on Linux | 28 | 72 | 1 |

Only the original Chromium-specific forced-colors case was skipped on the other two engines. Calendar tests ran under UTC, Asia/Shanghai and America/New_York including leap-year and DST boundary cases. All six examples ran at widths 360, 768, 1280 and 1920. Representative screenshots were inspected for placement, overflow, dark scoped surfaces, compact density, tags, Chinese labels, calendar navigation, images and keyboard focus.

Each engine ran 250 rounds of four component types. After 1,000 lifecycles the instrumented counters reported no extra nodes, outstanding abortable listeners, timers, observers or object URLs. All 550 deferred provider signals were aborted. This checks specific cleanup paths without proving the absence of every memory leak. Physical devices, real assistive technology and production provider behavior remain outside this run.
