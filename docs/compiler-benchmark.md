# Production compiler benchmark

See the [0.10.0 release comparison](swc-validation.md) for the two-host measurements, package checks and application regressions.

This benchmark compares the Rust project compiler at `7d95e3b` (NetbaUI 0.9.1) and the SWC compiler with NetbaUI 0.10.0 on the same machine. Each revision supplies its matching UI distribution. The new binary includes the Cargo embedding command. The measurements cover static site builds with identical sources and `maxCompress`, `manifest` and `precompress` enabled.

## Release results

Measured on an Apple M4 with macOS 27.3.1 arm64, Rust 1.100.0, Node 24.22.3 and Chromium 141.0.7390.37. Each pair gives the baseline followed by the SWC build. The stripped native CLI changed from 28,746,112 to 15,983,376 bytes (44.4% smaller). The CLI size excludes the UI distribution.

| Site | Files | Raw bytes | Brotli bytes | Gzip level 9 bytes | New native Gzip bytes |
| --- | ---: | ---: | ---: | ---: | ---: |
| Examples | 41 → 43 | 144,377 → 154,027 | 46,674 → 49,568 | 53,903 → 57,172 | 57,233 |
| Static | 33 → 33 | 32,822 → 20,391 | 9,566 → 7,364 | 12,689 → 9,993 | 10,058 |
| Mixed | 86 → 63 | 77,330 → 76,903 | 23,482 → 21,348 | 29,541 → 25,793 | 25,877 |

### Chromium transfers

| Visit | Response bytes | Requests |
| --- | ---: | ---: |
| Example lookup | 7,292 → 2,597 | 2 → 2 |
| Example dialogs and tabs | 14,582 → 14,609 | 9 → 11 |
| Example searchable select | 15,062 → 14,861 | 9 → 8 |
| Agri dashboard | 15,939 → 15,751 | 15 → 15 |
| Agri farms after dashboard | 12,928 → 13,876 | 8 → 10 |
| Agri first five pages combined | 38,314 → 38,772 | 32 → 32 |
| Agri dashboard revisit | 997 → 998 | 1 → 1 |
| Static first page | 3,777 → 1,554 | 2 → 2 |
| Static second page | 187 → 186 | 1 → 1 |
| Mixed first page | 9,560 → 9,433 | 7 → 6 |
| Mixed first lazy click | 52 → 50 | 1 → 1 |
| Mixed second page | 708 → 564 | 4 → 3 |
| Mixed second lazy click | 0 → 0 | 0 → 0 |
| Static page in mixed site, cold | 7,238 → 1,553 | 2 → 2 |
| Static page after two interactive pages | 187 → 1,553 | 1 → 2 |
| Mixed first page revisit | 327 → 336 | 1 → 1 |

Agri visits the dashboard, farms, devices, farm detail and settings in order. The revisit is separate. The browser checks matched across 20 visits, including 20 accessibility snapshots, 20 initial screenshots and three additional dark compact screenshots.

### Native builds

| Site | Clean (ms) | Clean without precompression (ms) | One edit (ms) | Peak RSS (MiB) |
| --- | ---: | ---: | ---: | ---: |
| Examples | 278.02 → 285.13 | 27.20 → 40.72 | 6.75 → 6.26 | 70.44 → 57.58 |
| Static | 110.64 → 72.06 | 12.19 → 12.81 | 4.17 → 3.31 | 55.42 → 44.78 |
| Mixed | 220.93 → 175.77 | 24.55 → 20.50 | 4.69 → 4.01 | 65.50 → 51.59 |

### One setting at a time

Each column reports the new compiler’s whole-site Brotli bytes. The four alternatives each change one production setting. The effects overlap and cannot be added together.

| Site | Production | Readable HTML | Full CSS | Shared CSS | Separate JS modules |
| --- | ---: | ---: | ---: | ---: | ---: |
| Examples | 49,568 | 49,475 | 47,177 | 47,209 | 53,591 |
| Static | 7,364 | 7,313 | 13,059 | 7,364 | 7,364 |
| Mixed | 21,348 | 21,363 | 19,946 | 19,984 | 24,898 |

The automatic CSS split reduced the first visit to the example lookup by 64%. It added 2,359 Brotli bytes across the example site compared with explicit shared CSS. An interactive visitor who already cached the full sheet can pay for a second stylesheet on the first static page. Use `--css-mode shared` when this pattern dominates.

The static site emitted zero JavaScript in both builds. Its CSS shrank from 17,706 to 5,467 raw bytes. The mixed site's JavaScript shrank from 12,231 to 6,065 bytes. Agri's five-page transfer grew by 458 bytes at the same request count. Clean builds with `--no-precompress` still estimate CSS costs with fast Gzip. Local timings depend on other workloads and the state of the OS file cache.

## Reproduce

Use two separate release directories. Run these commands from the new checkout on macOS or Linux with Rustup, Node 24, pnpm and `/usr/bin/time` installed. Linux needs the GNU version of `time`. The JavaScript harness starts Chromium, collects measurements and verifies compressed files. The measured project builds run the native CLI or Rust API with an empty `PATH`.

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
rustup toolchain install 1.100.0 --profile minimal
build_release() {
  cargo +1.100.0 build --locked --release --features project \
    --manifest-path compiler/rust/Cargo.toml --lib --bin netbaui-rs
}
before=$(mktemp -d)
git archive 7d95e3b | tar -xf - -C "$before"
(
  cd "$before" &&
  pnpm install --frozen-lockfile &&
  pnpm build &&
  build_release
)
build_release
compiler/rust/target/release/netbaui-rs dist
node compiler/benchmark-production/run.mjs "$before" > "$before/before.json"
node compiler/benchmark-production/run.mjs . compiler/rust/target/release \
  "$before/before.json" > "$before/after.json"
echo "$before"
```

The arguments select the UI root, release directory and optional reference JSON. The default release directory is `compiler/rust/target/release` under the given root. With a reference, different fixture hashes, browser screenshots or accessibility snapshots fail the run. Keep the browser version, fonts, display settings and host identical. The JSON includes all timing samples, input and executable hashes, per-request URLs and encodings, native compression sizes, and separate builds that change one optimization setting at a time.

## Workloads and measurements

* **Examples** uses all 11 pages under `compiler/examples/src`, including the Agri dashboard, table, dialogs and searchable select. Four pages have no scripts.
* **Static** renders 32 pages using a shared card, input, tag and button. The harness checks for zero JavaScript and verifies the input's accessible label. After each screenshot it applies the dark theme and compact density and captures a second image.
* **Mixed** renders 24 interactive pages and eight static pages. The interactive pages use a dialog, two paths to identical SVG data, per-page module entries, a shared helper and a dynamic import. The benchmark opens the dialog, dismisses it with Escape and checks the text loaded on demand.

Site totals count each manifest file once, excluding the manifest, ownership state and separate copies of compressed responses. Brotli uses the actual emitted sidecar or the original bytes. The baseline has no native Gzip, so the comparable Gzip column uses Node zlib at level 9 on both sets of files, falling back to the original when smaller. The harness decodes each emitted sidecar and compares the result with the original.

Browser measurements use headless Chromium at 1280 × 900 with reduced motion. Each journey starts in a fresh browser context. A local HTTP server serves HTML with `no-store` and other assets with a one-hour cache lifetime. It records response body bytes and actual requests, excluding HTTP headers, TLS, browser-generated favicon requests and cache hits. The mixed workload counts the click that loads the lazy module separately. The benchmark compares full-page PNGs and Playwright ARIA snapshots before interaction. This covers the listed desktop visits only.

Build times and peak resident set size (RSS) are medians of five samples. Each clean build starts a new CLI process, writes a fresh directory and includes startup, publication and the timing wrapper. The OS file cache stays warm. The second timing series disables static precompression. A small [Rust driver](../compiler/benchmark-production/incremental.rs) links against each release library and times only `Project::build(Changed)` for alternating edits to one page. The driver verifies the rebuilt entry and the restored manifest. The harness also checks that five clean production manifests match byte for byte.
