# Native build and reload performance

[简体中文](native-performance.zh-CN.md) · [Workflow](workflow.md) · [First review](quality-review.md) · [Third review](performance-round3.md)

This review compares the 0.13.0 main branch at `2bff20c` with the second optimization pass. It uses the six-page Fleetdesk application, the shared compiler examples and two generated workloads. No configuration, browser dependency or public export changed.

## Profile and changes

Stage timers in a separate release build attributed about 38 ms of a 126 ms Fleetdesk build to stylesheet selection and 60 ms to final encoding. Compiling pages took 8 ms and linking scripts 18 ms. In a 1,000-page single edit, entry discovery took about 0.8 ms and output verification about 1.9 ms. The first edit in the shared examples spent about 1.1 ms validating 39 UI inputs. Editing one JS entry spent about 22 ms in the linker and minifier.

- Short linked scripts can be encoded alongside stylesheet trials. Larger modules overlap with final HTML. The builder also schedules batches of changed documents, skips previously encoded content and limits work to one extra worker. Brotli and Gzip settings are unchanged.
- Independent files can be staged in parallel. The builder still checks destination ownership, prepares rollback and publishes the state file last. It reuses directory prefixes and matching output order while checking for new entries and user edits.
- A retained build can reuse a minified chunk when its linked SWC tree, entry name and root status match. It preserves private export aliases. Chunks needing lazy import analysis still go through SWC. One-shot builds skip this extra cache. Unix builds can reuse metadata from the original UI read, subject to file identity, clock, link and path checks.
- Visible development clients hold a versioned GET until a relevant publication or a 20-second renewal. The listener holds up to 64 requests. Overflow and legacy servers fall back to delayed retries. Ordinary GET and HEAD probes stay immediate. The existing file watcher debounce is unchanged.

## Updating an existing project

Rebuilding an existing Fleetdesk checkout with the new compiler left all 46 outputs byte-identical. The size reduction below requires refreshing generated modules. Studio omits unused defaults, pagination control descriptors and redundant object spreads. Field settings, explicit zero limits, request modules and declarations remain intact. Review the plan before accepting it.

```sh
netbaui-rs openapi --json
netbaui-rs openapi --write --expect "$REVIEWED_PLAN_HASH"
netbaui-rs openapi --check
netbaui-rs build
```

Set `REVIEWED_PLAN_HASH` to the reviewed plan's `planHash`. The migration test updated only the two generated page modules and Studio tracking data. A second check was clean and the result matched a fresh project.

## Build measurements

Apple M4, macOS arm64, Rust 1.100.0 release binaries, warm OS file cache. Each version generated its own Fleetdesk modules from the same OpenAPI document. Eleven measured pairs alternated execution order after one warmup pair. The native processes had an empty PATH. CLI wall time includes process launch and `/usr/bin/time -l`. Each run used a fresh output directory.

The next seven rows use the same project through the persistent compiler bridge with `maxCompress`. Each pair starts a new process and times the first build, then sequential changes to the dashboard HTML, shell CSS, overview TypeScript, handbook JSON and shell layout, followed by an empty change list. Times include bridge I/O. The verification run compared the manifest and every output with a clean native build after each step, including Brotli and Gzip. The remaining rows use `pnpm benchmark:compiler:rust` and report the median of five process medians, each covering five builds.

| Case | Baseline ms | Updated ms | Change |
| --- | ---: | ---: | ---: |
| Fleetdesk CLI, fresh output | 132.968 | 97.981 | -26.3% |
| Fleetdesk retained, initial | 130.632 | 95.528 | -26.9% |
| Dashboard page | 6.949 | 6.392 | -8.0% |
| Shared CSS | 8.187 | 8.157 | -0.4% |
| Dashboard TypeScript | 24.458 | 11.062 | -54.8% |
| SSG model | 3.589 | 3.583 | -0.2% |
| Shared layout | 13.694 | 9.462 | -30.9% |
| No change | 0.468 | 0.464 | -0.9% |
| 1,000 pages, full | 124.54 | 101.32 | -18.6% |
| 1,000 pages, single edit | 3.55 | 3.21 | -9.6% |
| 1,000 pages, layout | 266.34 | 241.13 | -9.5% |
| 1,000 pages, no change | 2.73 | 2.42 | -11.4% |
| 11 pages, full | 31.34 | 30.66 | -2.2% |
| 11 pages, single edit | 2.21 | 1.28 | -42.1% |
| 11 pages, layout | 2.46 | 2.47 | +0.4% |
| 11 pages, script | 22.23 | 5.97 | -73.1% |
| 11 pages, no change | 0.42 | 0.40 | -4.8% |
| 200 SSG pages, one consumer | 1.11 | 1.04 | -6.3% |
| 200 SSG pages, all consumers | 44.37 | 40.09 | -9.6% |

The extra worker and retained trees cost memory. Median peak RSS was 22.219 → 23.688 MiB for the Fleetdesk CLI and 31.781 → 35.016 MiB for the complete Rust benchmark process. The CLI executable grew from 12,823,392 to 12,873,376 bytes. Small changes in CSS, model edits, and the 11-page full and layout timings are too close to justify a speed claim.

## Transfer and live editing

The 15 unencoded Fleetdesk assets totaled 129,692 → 126,358 bytes. Brotli totaled 36,271 → 36,151 bytes and Gzip 42,321 → 42,158 bytes. These are alternative representations and exclude the manifest. Only the device and order entry modules, their encoded variants and the manifest changed. Three pages still ship zero JS.

Chromium 141.0.7390.37, loopback, five fresh contexts per page using `pnpm benchmark:workflow`. Encoded response body lengths matched the transfer report.

| Page | Body bytes | Load ms | Script ms |
| --- | ---: | ---: | ---: |
| Overview | 17,176 → 17,176 | 23.1 → 23.2 | 1.37 → 1.38 |
| Devices | 29,923 → 29,855 | 24.6 → 25.0 | 7.07 → 7.17 |
| Orders | 29,991 → 29,939 | 24.7 → 24.4 | 7.16 → 7.20 |

Run `node scripts/review/reload.mjs /path/to/before/netbaui-rs /path/to/after/netbaui-rs` in the source checkout with matching UI directories. The test writes nine CSS edits at varied intervals while a draft is present on the devices page. Median time from edit to published file was 114.01 → 119.72 ms and to computed style was **447.96 → 138.89 ms**. The gain came from notifying the browser sooner. Both runs made 18 stylesheet requests, retained the draft and avoided navigation after an unrelated edit. In 2.3 idle seconds, additional revision requests fell from three to zero. A separate test observed renewal at 20.01 seconds while a concurrent page request completed in 1.22 ms.

## Regression checks and limits

The Rust project suite checks incremental results against cold builds after entry renames, changed exports and removal or restoration of lazy imports. Other tests cover clock boundaries, hard links, staging failures, unchanged encodings, missed publications, CSS retry and legacy probes. Existing Node and Rust HTML comparisons covered 701 cases with zero differences. Type checks covered NodeNext and Bundler. The API inventory changed only to list the new development benchmark.

The native archive test extracted each macOS arm64 kit and ran project creation, checks, builds and Fleetdesk release verification with an empty PATH. The two archives measured 5,829,504 and 5,856,116 bytes. Application payload savings do not imply a smaller tool download.

Fleetdesk’s overview displays the current time. With that clock fixed and rendering settled, Chromium and WebKit screenshots matched byte for byte for the overview, devices and orders at both 375 and 1,280 CSS pixels. These 12 comparisons supplement the interactive tests. Firefox 142.0.1 on Linux x86-64 passed 268 tests and skipped one Chromium-specific forced-colors test. The macOS run recorded 534 first-attempt passes, one skip and three WebKit navigation timeouts on static examples. All three passed on retry. A separate serial WebKit run with retries disabled passed all six tests selected by those source lines.
