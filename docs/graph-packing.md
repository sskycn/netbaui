# Native linking and packing measurements

[Raw samples and executable hashes](graph-packing.json) · [Usage](compiler-rust.md#feature-and-name-optimization) · [简体中文使用说明](compiler-rust.zh-CN.md#组件功能裁剪和私有名称压缩)

The two application sites saved **1,715 bytes (4.86%)** and **2,492 bytes (5.42%)** of Brotli transfer. Both kept their file counts and all seven script-free pages. The totals count each managed site asset once, with identity fallback when compression would cost more. They describe visiting every resource, including lazy scripts.

## What changed on real pages

Fleetdesk passes its Table factory to a shared resource handler. Previously, inspecting only direct calls missed both remote tables. The linker can follow the named import into the corresponding function parameter. The handler loads remote rows and keeps pagination and actions. It never switches to local data or uses selection and toolbar options. Removing those paths reduced the shared implementation used by both Orders and Devices. Fleetdesk still needs its declared runtime CSS groups.

The 11-page examples mix generated options, an Agri list wrapper, a local Select and an existing HTML form. They share modules across entries. The combined use of Table requires local processing, pagination and search. It does not require remote loading or selection. Uncertain column definitions still keep filter and sorting controls. The Select can lose remote lookup and the form can lose schema rendering and custom rule evaluation.

Run `netbaui-rs build --manifest --analyze --json` from each application with the matching kit. Inspect `analysis.decisions` for retained features, `analysis.css` for shared stylesheets and `transfer` for per-page totals. An unchanged ordinary build can reuse its journal without repeating this analysis.

## Production comparisons

Each pair shows the baseline at `7bbeec4` followed by the candidate. The last three rows are targeted fixtures. The private name fixture already qualified for renaming in the baseline. Separate tests check multiple consumers and incremental invalidation.

| Project | Files | Raw bytes | Gzip bytes | Brotli bytes | Clean ms | Restart ms | Edit ms | Peak RSS MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Fleetdesk | 15 | 119,146 → 113,640 | 41,095 → 39,256 | 35,253 → 33,538 | 98.918 → 89.689 | 4.911 → 4.880 | 3.163 → 3.034 | 23.148 → 24.211 |
| Examples | 37 | 142,004 → 134,129 | 52,980 → 50,289 | 45,967 → 43,475 | 128.201 → 109.857 | 6.625 → 6.710 | 5.449 → 5.418 | 24.156 → 25.664 |
| Finite classes | 3 | 5,270 → 5,270 | 1,877 → 1,877 | 1,540 → 1,540 | 12.476 → 12.235 | 3.002 → 2.962 | 1.913 → 1.800 | 15.250 → 15.539 |
| Table + Form + Select | 3 | 70,156 → 59,504 | 23,238 → 19,613 | 20,913 → 17,662 | 74.528 → 67.269 | 3.551 → 3.577 | 2.032 → 2.138 | 22.688 → 22.977 |
| Private names | 3 | 461 → 461 | 298 → 298 | 227 → 227 | 7.047 → 7.005 | 2.892 → 2.933 | 1.838 → 1.897 | 11.226 → 11.438 |

Cold builds improved by 9.33% and 14.31% on this host. The changes include overlapping medium encoding jobs with short inputs. Peak RSS increased by 1.06 and 1.51 MiB. The largest absolute difference in restart or edit medians was 0.129 ms. The native macOS executable grew from 13,886,208 to 14,134,832 bytes. Browser output does not include the compiler.

Standalone files keep the complete API. Brotli sizes for the minified data, form, selection and pages distributions changed by +17, +3, −2 and +31 bytes. The [API index](public-api.md) measures single entry imports separately.

## Reproduction and CI

Use matching UI files with each native 0.13.0 executable. Measurements used macOS arm64 and Rust 1.100.0. The script alternates kit order, discards two warm-ups and takes ten samples per median. Cold runs start without output or journal. Restart starts a fresh process. Edit changes one label in a running project. Peak memory uses separate clean builds under `/usr/bin/time`.

```sh
node scripts/review/packing.mjs /path/to/baseline-kit /path/to/candidate-kit
node scripts/review/packing.mjs --ci /path/to/candidate-kit
```

The CI script in `scripts/review/packing.mjs` checks Gzip and Brotli limits for all five sites and eleven standalone JS distributions. It measures standalone assets with Node's independent encoders. The native site builds run with an empty PATH. The script checks page references, script-free routes, hashes, decompressed bytes and clean versus edited publications. It runs `check --deep` on the candidate. Broad Linux median limits for clean, restart, edit and RSS catch large regressions while allowing for shared runner noise. Use the archived samples for smaller changes.
