# Layout and page measurements · 0.6.0

These measurements use the historical toolchain. For current sizes, follow the [native build instructions](development.md#native-library-build).

## Distribution

The 0.6.0 build at `0ece37c` produced 96 files consisting of 4 CSS assets, 24 standalone ESM files and 68 modular JavaScript files. Keep relative paths for modular imports. Files can be served with CSS and JavaScript MIME types by an ordinary HTTP server or embedded in a Rust binary. No runtime packages are required.

- CSS pairs (readable and .min) are netbaui and netbaui-reset.
- Standalone JS pairs are netbaui and netbaui-{data,pagination,form,data-form,repeat,selection,hierarchy,calendar,files,layout,pages}.
- Modular output mirrors all source JS except auto.js. New files are `netbaui-layout-core.js`, `netbaui-pages-core.js`, `layouts/link.js`, `layouts/page.js` and the nine `components/*.js` entries below. See the [API guide](applications.md).

Bytes measured with esbuild, Lightning CSS and Node default gzip and Brotli. Each bundle includes its own transitive dependencies.

| Bundle | Readable | gzip | Brotli | Minified | gzip | Brotli |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| CSS | 46,422 | 8,345 | 7,304 | 39,606 | 7,895 | 7,058 |
| Layout and navigation | 27,729 | 7,761 | 6,849 | 15,814 | 6,140 | 5,550 |
| Pages with DataTable and forms | 97,660 | 25,368 | 22,015 | 52,417 | 19,640 | 17,846 |

The 0.5.0 minified CSS gzip baseline was 5,950 bytes. Incremental CSS is 1,945 bytes against a 10 KiB goal. Layout including Drawer costs 6,140 bytes against 12 KiB. A single minified bundle of existing Table, Form and DataForm exports is 47,621 bytes, 17,916 gzip and 16,353 Brotli. Subtracting this equivalent shared baseline from the full pages bundle gives 4,796 bytes, **1,724 gzip** and 1,493 Brotli against the incremental 15 KiB gzip goal. This subtraction estimates incremental cost in a combined build. Loading the standalone pages script costs its full size even if other standalone bundles are present.

| Single entry with dependencies | Minified | gzip | Brotli |
| --- | ---: | ---: | ---: |
| app-layout | 7542 | 3126 | 2800 |
| menu | 5413 | 2340 | 2087 |
| breadcrumb | 1745 | 880 | 747 |
| master-detail | 1308 | 713 | 605 |
| split-pane | 3747 | 1868 | 1667 |
| list-page | 33380 | 12777 | 11616 |
| detail-page | 3027 | 1458 | 1262 |
| form-page | 19622 | 7890 | 7139 |
| dashboard | 3362 | 1594 | 1401 |

These single entries were bundled in memory. Their sizes overlap. Modular files are readable and do not each include shared code.

## Benchmark

Run `pnpm benchmark:layout` on loopback port 4201. Measured with Apple M4, macOS arm64, Node 24.22.3, pnpm 12.4.1, Chromium 141.0.7390.37 and Playwright 1.56.1. At 1280 × 900 each result is the median in milliseconds for a complete batch after two warmups and nine measured runs. Each batch reads layout before stopping the timer. Collapse and resizing force layout after each change. Data is deterministic and local. Results exclude network, human input and frame presentation.

| Operation | Count | Median ms |
| --- | ---: | ---: |
| Shell initialization | 1 | 0.3 |
| Collapse and expand | 20 pairs | 2.1 |
| Flat menu initialization | 20 / 100 / 1000 | 1.1 / 3.2 / 8.0 |
| One collapsed group | 1000 links, zero links mounted | 1.5 |
| Active changes | 100 | 0.3 |
| Replace menu | 100 items | 2.1 |
| Detail / dashboard / form / list initialization | 1 each | 1.5 / 0.7 / 1.0 / 1.1 |
| Mount and destroy detail | 100 cycles | 2.9 |
| Resize split | 100 changes | 3.7 |

## Verification and limits

A clean build reproduced all 96 files byte for byte. The two test hosts matched all 196 distribution, example, browser test, configuration and server files by SHA-256. An isolated consumer loaded exactly one HTML page, one stylesheet and two standalone scripts in Chromium and WebKit. The CSS checks covered 27 files. All 14 Node tests passed, including import graph assertions.

| Engine | Phase 6 | Previous suites | Skips |
| --- | ---: | ---: | ---: |
| Chromium 141, macOS | 22 | 101 | 0 |
| WebKit 26.0, macOS | 22 | 100 | 1 |
| Firefox 142, Rocky Linux 10 x86_64 | 22 | 100 | 1 |

The original Chromium-specific forced-color test skips the other engines. Browser tests visited both demos at 320, 360, 390, 768, 1024, 1280, 1440 and 1920 CSS pixels. Representative dashboard and list screenshots were visually reviewed, including dark themes and Chinese labels. Tests included keyboard operation, CSS zoom, enlarged text, dialog focus, scroll restoration, CRUD, native fallback, form ownership, stale data and pointer cancellation. Chromium also ran at visual viewport scale 1.5 in the isolated consumer.

Each engine ran 250 rounds of four controllers. Instrumented observers, listeners, overlay nodes and scroll locks returned to baseline. This bounds observed resource use and cannot establish the absence of all leaks. Real touch hardware, assistive technology, browser UI zoom controls and production services were not tested. Large expanded menu groups render all their items. The demos use fictional local records, per-tab theme and Agri farm storage, and no login service.
