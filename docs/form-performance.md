# Form measurements · 0.4.0

These measurements use the historical toolchain. For current sizes, follow the [native build instructions](development.md#native-library-build).

## Distribution

The table records bytes from the 0.4.0 build at `ccdc48d` with esbuild and Lightning CSS, with default synchronous gzip and Brotli in Node 24.22.3. Each browser bundle includes its transitive dependencies. The data form bundle already includes the enhancer. These are separate delivery options.

| dist file | Readable | gzip | Brotli | Minified | gzip | Brotli |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| netbaui-form.js | 27,872 | 7,363 | 6,478 | 13,733 | 5,745 | 5,199 |
| netbaui-data-form.js | 31,666 | 8,299 | 7,317 | 15,981 | 6,519 | 5,905 |
| netbaui-repeat.js | 6,338 | 2,131 | 1,859 | 3,654 | 1,653 | 1,464 |
| netbaui.css | 28,059 | 5,358 | 4,685 | 24,113 | 5,070 | 4,512 |
| netbaui-reset.css | 214 | 171 | 126 | 163 | 148 | 101 |
| netbaui.js | 37,557 | 9,791 | 8,623 | 20,939 | 7,762 | 6,956 |
| netbaui-data.js | 56,977 | 15,487 | 13,634 | 31,548 | 12,122 | 11,082 |
| netbaui-pagination.js | 8,447 | 2,925 | 2,571 | 4,685 | 2,230 | 2,016 |

The minified enhancer and complete generator meet the respective 12 KiB and 8 KiB gzip goals. The difference is 774 gzip bytes. The minified stylesheet adds 161 gzip bytes over [0.3.0](data-performance.md). The interaction, data and pagination scripts retain their previous sizes. The production dependency count is zero.

## Browser benchmark

`pnpm benchmark:forms` starts a loopback server on port 4199. Measurements below used macOS arm64, Apple M4, Chromium 141.0.7390.37 and Playwright 1.56.1. Times in milliseconds per form are medians of nine sequential batches of 20 connected forms after two warmups. Each alternates required numeric and text inputs. A full patch assigns ascending values, load replaces them with descending values, validation checks native constraints, dirty detection scans a pristine form and reset follows a one-field edit. Initialization includes field discovery. Destruction includes listener teardown.

| Fields | Discover | Init | setValues | getValues | load | validate | isDirty | reset | destroy |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 0.005 | 0.020 | 0.010 | 0.005 | 0.010 | 0.015 | <0.005 | 0.010 | 0.005 |
| 50 | 0.010 | 0.030 | 0.040 | 0.015 | 0.035 | 0.070 | 0.005 | 0.035 | <0.005 |
| 100 | 0.020 | 0.045 | 0.080 | 0.020 | 0.060 | 0.115 | 0.005 | 0.060 | 0.005 |
| 500 | 0.080 | 0.155 | 0.365 | 0.105 | 0.290 | 0.525 | 0.040 | 0.285 | 0.005 |

Timers include awaited API work. No paint or forced layout, remote requests, generator rendering or asynchronous application validators are included. Values displayed as zero by the browser fall below the observed batch resolution. Results depend on host load and JIT warmup.

## Verification

A build into an empty directory matched all 48 files byte for byte. The CSS check covered 24 files. Ten Node tests passed. SHA-256 matched across hosts for 98 files including distribution, examples, browser tests, configuration and the static server.

| Browser | Host | Forms | Earlier suites | Skipped |
| --- | --- | ---: | ---: | ---: |
| Chromium 141 | macOS | 21 | 52 | 0 |
| WebKit 26.0 | macOS | 21 | 51 | 1 |
| Firefox 142 | Linux | 21 | 51 | 1 |

The earlier forced-colors test runs only in Chromium. Each engine ran a 1,000-cycle form stress test, with no remaining tracked active document listeners or debounce timers. The test also checked detached teardown, pending submission abortion, untouched consumer markup and fresh initialization. These observations cannot exclude all memory leaks.

Each example was checked at 360, 768, 1280 and 1920 CSS pixels. Screenshot review covered the Chinese editor, scoped compact mode, dark mode, long errors, drawer and dialog. It led to tighter drawer spacing and corrected record selector wrapping. The Linux test environment required accessible Latin and Chinese fonts. Physical keyboards, touch devices, actual IME software and screen readers remain manual checks.
