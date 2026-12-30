# Asset packing and form round trips

[简体中文](packing-review.zh-CN.md) · [Raw build samples and executable hashes](packing-review.json)

The largest improvement on an existing site was restart time. The 11-page compiler example uses page-local `@netba/options`. Omitting the source digest for those imports prevented a restart hit even with unchanged inputs. Recording the digest reduced that median by 84.9%. Cold builds and steady-state edits on both existing sites remained close to baseline.

## Method

The control was the native 0.13.0 kit at `b5f3083`. The candidate was built from this change with Rust 1.100.0 on an Apple M4, macOS arm64. Both used their own UI files with identical project sources. The comparison used the six-page generated Fleetdesk project from the control kit, `compiler/examples/src` including Agri, and a separate one-button fixture with a conditional template literal and `classList.toggle`. The fixture isolates class analysis. It does not represent a typical site.

```sh
node scripts/review/packing.mjs /path/to/control-kit /path/to/candidate-kit
```

Use unpacked directories containing `netbaui-rs` and `ui/`. The script alternates execution order with two warm-ups and ten measured samples per side. Clean runs remove the temporary publication and its journal before launching the CLI. Restart runs launch a new process over an unchanged publication. Edit runs use the same live Rust project through the Node bridge, change one title or label and check the rebuilt entry. After the edit series, every file including the manifest and encodings must match an independent clean publication by path and SHA-256. Peak RSS is the median of separate clean builds using `/usr/bin/time` on macOS or GNU time on Linux. All measurements use production defaults with a manifest.

## Results

Each cell shows control → candidate. Time is in milliseconds and resident memory is in MiB.

| Site | Clean | Restart | One edit | Peak RSS |
| --- | ---: | ---: | ---: | ---: |
| Fleetdesk | 99.712 → 99.773 | 4.730 → 4.782 | 3.086 → 3.005 | 23.102 → 23.211 |
| Examples | 128.060 → 129.054 | 47.046 → 7.125 | 5.518 → 5.529 | 24.016 → 24.016 |
| Finite classes | 28.451 → 12.429 | 2.977 → 2.936 | 1.769 → 1.837 | 15.422 → 15.172 |

Bytes count each unique manifest file once. Gzip and Brotli include identity fallback. The script verifies each original and decompresses each variant before comparing its content. Fleetdesk kept three script-free pages and the example site kept four.

| Site | Original | Gzip | Brotli |
| --- | ---: | ---: | ---: |
| Fleetdesk | 119,219 → 119,146 | 41,108 → 41,095 | 35,258 → 35,253 |
| Examples | 143,750 → 142,540 | 53,533 → 53,179 | 46,426 → 46,131 |
| Finite classes | 40,129 → 5,270 | 8,125 → 1,877 | 7,211 → 1,540 |

## Browser costs and limits

Chromium 141.0.7390.37 used five fresh contexts per Fleetdesk page on loopback with `FLEETDESK_KIT=/path/to/kit/netbaui-rs pnpm benchmark:workflow`. The orders page used seven requests and 29,026 → 29,017 response body bytes, with load medians of 23.3 → 23.5 ms and script time of 7.19 → 7.18 ms. The device page used 28,962 → 28,952 bytes and 23.8 → 24.1 ms. The three static pages ran zero script. These local differences provide no evidence of a general page-load speedup.

The [API inventory](public-api.md) shows the cost of duplicate choices, compact enabled slots and stronger pending-submit checks. Standalone `createForm` grew from 15,504 to 16,605 minified bytes, Gzip 6,095 → 6,481 and Brotli 5,530 → 5,895. `createRepeat` grew from 1,585 to 1,830 Brotli bytes. `createTable` fell from 11,741 to 11,738. A verified native form page can omit schema rendering. Dynamic options, modified UI sources or another schema consumer retain the complete path.

The existing `scripts/benchmark-forms.mjs` test ran against each distribution in Chromium. For 500 text and number fields, the median of nine batches of 20 operations was 0.345 → 0.340 ms per patch, 0.090 → 0.085 ms per read, 0.295 → 0.295 ms per replacement and 0.510 → 0.495 ms per validation. Small variations, including a 0.109 MiB RSS increase on Fleetdesk, are observations from one machine. They are unsuitable as universal performance thresholds.
