# Development and distribution

Run commands from the repository root. Rust builds the library and compiles sites. The browser loads plain CSS, JavaScript and static assets.

[Netba Studio](https://github.com/sskycn/NetbaStudio) is installed separately. Use `netbastudio dev` for visual editing. The framework can build and preview with `netbaui-rs dev` alone. To keep old scripts, set `NETBASTUDIO_BIN` to the absolute executable path or install it beside netbaui-rs with matching ui/ assets. The CLI can then forward dev, studio, openapi, upgrade, content and publish. Use `dev --no-studio` for preview only. See the [Rust SDK](sdk.md).

Use [Studio's visual editor](https://github.com/sskycn/NetbaStudio/blob/main/docs/dev-studio.md#edit-a-batch-visually) or [`netbastudio openapi`](https://github.com/sskycn/NetbaStudio/blob/main/docs/openapi-cli.md) ([中文指南](https://github.com/sskycn/NetbaStudio/blob/main/docs/openapi-cli.zh-CN.md)) for batch generation, menu integration and incremental sync. The [example batch](openapi-example/netbaui.openapi.json) combines [OpenAPI](openapi-example/projects.yaml) and [Swagger](openapi-example/teams.json). Check for pending changes in CI with `netbastudio openapi --check --json`.

Use [`netbaui serve`](serve-cli.md) ([中文指南](serve-cli.zh-CN.md)) after `build --manifest` to serve a read-only release. The [example](serve-example/) includes two pages and a local JSON data source for testing SSR. Run `pnpm exec playwright test tests/serve.spec.mjs` after building to check native navigation and progressive enhancement.

The [SSR template guide](ssr-templates.md) ([简体中文](ssr-templates.zh-CN.md)) covers Razor-style expressions, control flow, YAML Front Matter and release validation. Run the [farm example](serve-cli.md#run-from-the-source-checkout) to compare the static preview and rendered pages.

## Native library build

Use Rustup and the pinned Rust toolchain. These commands require no Node.js installation.

```sh
rustup toolchain install 1.100.0 --profile minimal
cargo +1.100.0 build --locked --release --manifest-path compiler/rust/Cargo.toml --features project --bin netbaui-rs
compiler/rust/target/release/netbaui-rs dist
compiler/rust/target/release/netbaui-rs build --ui-root . --config compiler/examples/netbaui.config.json
```

The `dist` command reads this checkout’s `src/` tree. It emits readable and minified CSS and standalone ESM, preserves the modular ESM tree and writes TypeScript declarations. It reports raw, Gzip and Brotli bytes per standalone file, with the original size as fallback for ineffective compression. The shared utility estimate is computed in memory. Project builds can write precompressed assets as described in the [compiler guide](compiler-rust.md).

After editing UI CSS, rebuild the executable as well as the distribution. Site compilation selects styles from modules embedded by Cargo. Keep the executable and UI files from the same revision.

## Development tools

For tests, packaging and the optional Node API, use Node.js 22 or 24 and the pnpm version pinned in `package.json`. `pnpm build` prepares the native release binary, copies it into `compiler/bin/<platform>-<arch>/` and invokes `dist`. Set `NETBAUI_RS` to the absolute path of an existing compatible executable to skip Cargo. Build the private package separately on each supported host platform. The [npm release workflow](npm.md) assembles the verified host packages into one public archive.

| Command | Result |
| --- | --- |
| `pnpm install --frozen-lockfile` | Install the locked development tools |
| `pnpm exec playwright install chromium firefox webkit` | Download the browser engines for the current platform |
| `pnpm build` | Generate four CSS files, twenty-four standalone ESM files, modular ESM and their declarations, then report runtime sizes |
| `pnpm pack:compiler` | Build and test a [native host archive](compiler-rust.md#install-the-native-compiler) with Rust 1.100.0 and tar |
| `pnpm test:compiler:project` | Test the Rust project builder, standalone CLI, preview server and offline Cargo embedding |
| `pnpm dev` | Build the UI and both App Shell examples once, then serve all examples on loopback port 4173. Set PORT to change it |
| `pnpm dev:shell` | After the UI build, preview the [blank workbench](app-shell.md#start-with-a-blank-workbench) on port 4179 |
| `pnpm build:shell` | Compile the blank workbench to `examples/applications/shell/site/` |
| `pnpm dev:admin` | After the UI build, preview the [administration console](app-shell.md#run-the-console) on port 4178 |
| `pnpm build:admin` | Compile the nine-page console to `examples/applications/console/site/` |
| `pnpm lint` | Parse source CSS, check naming and prohibited resources and resolve imports |
| `pnpm test` | Build both distributions, run compiler and UI Node checks and start Playwright with temporary servers on ports 4186 and 4187 |
| `pnpm review:api` | Inventory modules and contracts after building |
| `pnpm review:consumer` | Check a fresh build, standalone entries and controller methods in Chromium |
| `pnpm review:profile` | Collect source, build, transfer and compression measurements |
| `pnpm benchmark:review` | Run the [cross-family benchmarks](performance.md) and capture screenshots |
| `pnpm typecheck` | Pack the private archive, verify relative links in every shipped Markdown file and check strict consumers in a temporary directory |
| `pnpm check` | Run lint, the complete test pipeline and the packed type checks |

Run `pnpm build` after changing library CSS, JavaScript or embedded template sources. The showcase server has no watcher. Before running Playwright directly, run `pnpm build:compiler` for the [optional compiler](compiler.md), `pnpm build:shell` for the blank workbench and `pnpm build:admin` for the console. Port 4187 serves the compiler examples. Port 4186 serves the App Shell and other UI examples. Run `pnpm exec playwright test --project=firefox` to isolate one engine after building. Other project names are `chromium` and `webkit`. Browser binaries need compatible host libraries. An engine startup failure leaves its tests unverified.

If WebKit navigation repeatedly times out after many contexts on macOS, check whether the server even received a request. On the [follow-up test host](workflow-increments.md#regression-checks), a title-only page also stopped reaching the server on the 64th context in one browser process. After the builds above, run all shards independently with the original timeouts. Compare their combined `--list` output with the full project when changing the grouping. Keep the output directories separate to preserve failure evidence.

```sh
for i in 1 2 3 4 5 6 7 8; do
  pnpm exec playwright test --project=webkit --shard="$i/8" --workers=1 \
    --retries=0 --output="test-results/webkit-$i" || exit 1
done
```

Use `pnpm benchmark` for the Chromium [data benchmark](data-performance.md). It starts its own loopback server on port 4198 and closes it on exit.

## Continuous integration

[GitHub Actions](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/.github/workflows/ci.yml) runs on pull requests, pushes to main and manual dispatch. It builds the release binary with Rust 1.100.0 and exercises both distribution and site compilation with an empty `PATH`. Development checks use Node 24, the package manager from `package.json`, a frozen install and the Linux Playwright image matching `@playwright/test`. Keep the image and dependency versions aligned. The workflow has read-only repository permissions. Failure diagnostics under `test-results/` are retained for seven days.

The Rust job checks formatting, Clippy, compiler parity and an offline Cargo consumer. It unpacks the release archive, checks its digest, runs the example and retains the Linux x64 archive and checksum for seven days. A separate job runs the generated full, per-page, shared and maximum-compression sites in all three engines.

The Playwright 1.56.1 Noble container supplies JPEG XL 0.7 while its WebKit binary links to 0.8. The [CI helper](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/.github/scripts/webkit-noble.sh) verifies a pinned conda-forge archive and extracts only the required shared library inside the disposable x64 container. Recheck this step when upgrading Playwright.

To reproduce with the three browsers installed, run `pnpm check`, then `pnpm review:api`, `cmp docs/public-api.json test-results/review/public-api.json`, `cmp docs/public-api.md test-results/review/public-api.md` and `pnpm review:consumer`. The last command rebuilds into an empty directory, checks reproducibility and exercises static assets in Chromium. The type tests check package resolution outside this checkout, including invalid calls that must stay rejected.

The Windows x64 job builds the MSVC executable on a native Windows runner. It checks the standalone archive, runs the CLI and HTML bridge from an offline private package installation, and builds the embedded Cargo example offline. The native and private packages are retained for seven days. For a local comparison, run [the package check](swc-validation.md#repeat-the-package-check) outside the application.

The macOS job exercises the Node and native watchers, including simultaneous atomic saves during startup, renames, config replacement and shutdown. Each host packs the UI before and after building the compiler, shell and admin examples. The two SHA-256 digests must agree. Run `node scripts/check-release.mjs` after `pnpm build` in a fresh checkout to repeat this check. Packing verifies the host binary and compares the entire distribution with a clean build. If stale files are present, use a clean checkout. The check leaves existing files in place.

The release comparison downloads both archives and their checksums into separate `artifacts/platforms/native-compiler-<platform>-<arch>/` directories. Run `node scripts/compare-releases.mjs` with those directories populated to check that each host ships the same executable in both archives and that all other paths and file hashes agree across hosts. CI retains the per-host manifests with the version, revision and archive hashes for seven days.

Keep the protocol identifier in `compiler/src/native.mjs` and `compiler/rust/src/main.rs` in sync when the JSON bridge changes. The UI version comes from `package.json`. On macOS, the internal Node watcher compares source metadata around the first build on each new source root. It queues a full refresh if files changed during startup or an editor reports only a retired temporary name.

See the [0.13.0 review and upgrade](audit-0.12.0.md) for Fleetdesk and the new generated bindings. Set `FLEETDESK_KIT` to an absolute path to an extracted binary to test the original 0.12.0 kit with `pnpm exec playwright test tests/fleetdesk.spec.mjs` or `pnpm benchmark:workflow`. The native CLI runs with an empty PATH. The test harness and browser run separately.

See the [0.12.0 upgrade checklist](workflow.md#upgrading-to-0120) for matching tools, renderer versions, Studio ownership and rollback. CI runs `pnpm benchmark:workflow` to check Chromium transfer and script-free delivery against native analysis. Timing samples are observations on that runner.

When changing a public contract, update the component declaration next to its source, the relevant guide, the inventory catalog and the [consumer fixture](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/tests/types/consumer.mts). For a release, update the package version, README headings, API index, compiler archive example and [change history](../CHANGELOG.md). Include compatibility and any migration steps in the same version entry. Build, regenerate the inventory with `pnpm review:api`, review the diff and copy both generated `public-api.json` and `public-api.md` from `test-results/review/` to `docs/`. The Markdown size column and JSON projections both use the native linker with Node’s default gzip settings for this inventory.

## Source and distribution

- `dist/` is generated by `pnpm build` and is not tracked in Git. Build it after a fresh checkout before using the distribution assets or examples.
- `src/netbaui.css` is the core entry point. Edit its imported files and regenerate `dist/`. The reset stays separate. The native builder reads the ordered imports with SWC and emits both versions from the combined stylesheet. Playwright is test-only.
- Serve either readable or minified core CSS as `text/css` over HTTP. A Rust application can embed the same file with `include_bytes!` and return its bytes with that content type. Consumers need no Node.js process.
- The local package exports `@netba/ui/styles.css`, `@netba/ui/reset.css`, `@netba/ui/dist/*` and `@netba/ui/src/*`. Link it from a neighboring project with `pnpm add link:../netbaui` after building. The reset intentionally affects unclassed elements. Load it only with host approval.
- For modular use, keep the source directory structure and load the foundation followed by the required files. These paths illustrate direct use from the repository root.

```html
<link rel="stylesheet" href="src/foundation.css">
<link rel="stylesheet" href="src/components/button.css">
<button type="button" class="nb-button nb-button-primary">Save</button>
```

The foundation includes tokens, themes, typography and common states. Controls share `controls.css`. Labels and help use `field.css`. Tags, badges and alerts share `status.css`. Layouts share `layouts/layout.css`. The remaining components use files named after the component.

Interactive CSS is grouped into `modal.css`, `floating.css`, `disclosure.css` and `feedback.css` under `src/components/`. Include button and layout styles for generated confirmations and messages. The full stylesheet includes all four groups. The existing reset stays optional.

## JavaScript architecture

- `src/components/*.js` owns the twelve interaction APIs and the optional data, form and advanced input entries. Drawer reuses Dialog, Confirm builds on Dialog, and Toast and Notification share a bounded scheduler. Collapse and Accordion keep native details.
- `src/core/dom.js` provides host validation, snapshots, WeakMap association and native events. `overlay.js` manages dismissal and scroll ownership. `floating.js` and `position.js` place anchored panels. `messages.js` owns live regions and queues. These internal modules have no public stability guarantee.
- `src/declarative.js` provides explicit root binding, delegation, subtree scanning and teardown. It holds weak references to instances and prunes collected references. Explicit destruction releases resources deterministically. No document observer runs by default.
- `src/netbaui-core.js` exports the public API without scanning. The build copies this entry and its module graph unchanged into `dist/`. Keep their relative paths. Import a single component to limit network requests. The all-API entry loads the full module graph in a browser.
- `src/auto.js` adds document initialization. The NetbaUI linker produces readable and minified ES2022 browser modules for this entry. Copy **one** of `netbaui.js` or `netbaui.min.js` and a stylesheet for standalone use. No other script is required. Each standalone bundle has its own registry. Use [one entry strategy per page](interactions.md). [TypeScript declarations](typescript.md) are used only by development tools.
- Serve JavaScript as `text/javascript`, including when embedding files in Rust with `include_bytes!`. Preserve module paths when embedding the modular tree. Use HTTP for module examples. The original static HTML and CSS examples also work from disk.
- SWC and the linker run only during compilation. No third-party runtime modules ship.

Target modern browsers with ES modules, WeakRef, FinalizationRegistry, abortable listeners, native dialog, ResizeObserver and IntersectionObserver. Manual popovers use the native top layer when present. Fixed positioning covers browsers without popovers. One placement calculation keeps RTL, viewport clamping and collision behavior consistent across engines. Native details grouping has a toggle fallback.

## Phase 5 modules

The [advanced input guide](advanced-inputs.md) describes the twelve independent component entries and their form adapters. Family entries live in `src/netbaui-{selection,hierarchy,calendar,files}-core.js`. Shared helpers in `src/advanced/` reuse the existing DOM registry, floating positioning and dialog lifecycle. The build generates four independent standalone bundle pairs alongside the modular tree and includes `src/components/advanced.css` in the main stylesheet.

Run `pnpm benchmark:inputs` on loopback port 4200 to reproduce the [measurements and distribution report](input-performance.md). Run `node --test tests/calendar.test.mjs` for pure calendar arithmetic. Rebuild before `pnpm exec playwright test tests/advanced.spec.mjs`. Test providers stay local, and the generated sample files contain fictional data.

## Phase 4 modules

The [form guide](forms.md) describes the independent `@netba/ui/form`, `@netba/ui/data-form` and `@netba/ui/repeat` entries. The controllers live under `src/components/`. Helpers under `src/form/` cover fields and conditions, validation, error presentation and optional rendering. The build preserves these paths and provides readable and minified standalone `netbaui-form`, `netbaui-data-form` and `netbaui-repeat` scripts. The full stylesheet includes `src/components/form.css`. No new auto-initialization or declaration generation is required.

Use `pnpm benchmark:forms` for [sizes and benchmark methodology](form-performance.md). It serves only on loopback port 4199. After building, run `pnpm exec playwright test tests/forms.spec.mjs` for the focused suite. When splitting engines across hosts, verify the same assets, tests and configuration on both. The Firefox host needs browser-readable fonts including Chinese glyphs for visual review.

## Phase 3 modules

The package root remains CSS. The new `@netba/ui/table` and `@netba/ui/pagination` exports map to `dist/components/table.js` and `dist/components/pagination.js`. The data controller uses `src/data/query.js` for validation and snapshots, `local.js` for processing, `view.js` for semantic rendering and `controls.js` for search, filters and visibility. Styles live in `src/components/data.css`. The build copies these modules and separately bundles the data and pagination entries. The automatic interaction entry remains unchanged. See [data usage](data.md) and [0.3.0 output sizes](data-performance.md).

## Phase 2 build measurements

These historical results use Node.js 24.22.3 and default synchronous gzip and Brotli settings. Use the [native library build](#native-library-build) for current sizes. Rows are separate measurements. The shared code is already included in the standalone scripts.

| Version and input | Bytes | gzip | Brotli |
| --- | ---: | ---: | ---: |
| 0.1.0 netbaui.css | 14,849 | 3,234 | 2,796 |
| 0.1.0 netbaui.min.css | 12,876 | 3,064 | 2,693 |
| 0.2.0 netbaui.css | 23,206 | 4,548 | 3,941 |
| 0.2.0 netbaui.min.css | 20,034 | 4,315 | 3,827 |
| Both netbaui-reset.css | 214 | 171 | 126 |
| Both netbaui-reset.min.css | 163 | 148 | 101 |
| 0.2.0 netbaui.js | 37,557 | 9,791 | 8,623 |
| 0.2.0 netbaui.min.js | 20,939 | 7,762 | 6,956 |
| 0.2.0 shared utilities | 16,867 | 5,069 | 4,430 |
| 0.2.0 shared utilities minified | 9,666 | 4,055 | 3,620 |

The shared measurement bundles all exports from the five `src/core/*.js` files in memory as one transfer. It excludes the component and declarative layers. It does not measure the small `netbaui-core.js` re-export file alone. Full JS includes automatic binding and all twelve interactions. Full CSS excludes the reset. The four interaction styles add 1,251 bytes to minified gzip CSS (+40.8%). The reset is unchanged. Minified gzip measurements fall within the engineering targets of 5 KiB shared JS, 25 KiB full JS and 25 KiB full CSS.

## Review

Run `node scripts/review/packing.mjs BASELINE_KIT CANDIDATE_KIT` from this checkout with unpacked native kits. The [packing review](packing-review.md) explains the edit, restart, peak memory and transfer measurements. Use `scripts/review/restart.mjs` for comparisons that require identical output across both kits.

The browser suites use production files at 360, 768, 1280 and 1920 CSS pixels. The native suite disables page JavaScript except for showcase controls. The interaction and lifecycle suites enable it. Chromium alone emulates forced colors and 2× visual viewport scaling. Inspect the screenshots under `test-results/` for clipping, contrast, focus, wrapping, alignment, stacking and table overflow. Each run replaces its own results.

The [lifecycle test](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/tests/lifecycle.spec.mjs) instruments 1,000 dialog, loading and pending tooltip cycles, 100 anchored popovers and toasts, then 12 concurrent confirmations. It checks callback counts, unsettled work, DOM balance, handlers, timers, animation frames, observers and scroll restoration. This measures resource ownership, without proving heap reachability or OS accessibility behavior.

Keep the [accessibility checklist](accessibility.md), [showcase](../examples/showcase/index.html), API guides and both READMEs in sync. Run `pnpm typecheck` to check the packed public declarations independently.

## Phase 1 verification

The 0.1.0 clean build matched the four distribution files byte for byte. Both Node checks passed. Browser runs used matching CSS files across hosts.

| Engine | Host | Passed | Not applicable |
| --- | --- | ---: | ---: |
| Chromium 141 | macOS | 11 | 0 |
| WebKit 26.0 | macOS | 10 | 1 |
| Firefox 142 | Linux | 10 | 1 |

The two exclusions are the Chromium-only forced-colors test. Firefox could not start on the development Mac, so its suite ran separately on Linux. Chromium also opened all five pages directly from disk with page JavaScript disabled, retained focus at 2× emulated visual zoom and loaded the standalone foundation and button modules. These checks do not certify other browser versions, hardware devices or screen readers.

## Phase 2 verification

A second build into an empty directory matched all 25 files byte for byte. The CSS check and three Node tests passed. Playwright 1.56.1 ran the same 25 assets and three browser spec files on both hosts, verified by SHA-256. Local Firefox timed out during launch, so the Firefox results below come from Linux.

| Engine | Host | Phase 1 passed | Interactions and lifecycle passed | Skipped | Instrumented loop |
| --- | --- | ---: | ---: | ---: | ---: |
| Chromium 141 | macOS | 11 | 23 | 0 | 150.7 ms |
| WebKit 26.0 | macOS | 10 | 23 | 1 | 164.0 ms |
| Firefox 142 | Linux | 10 | 23 | 1 | 337.0 ms |

The skips are the Chromium-only forced colors check. Timings are single observations of the 1,000-cycle loop with instrumentation, excluding the concurrent confirmations. They vary by host and load. Each run observed 1,000 open and close events apiece, 12 canceled confirmations, no extra DOM nodes, no remaining modal or scroll lock and zero tracked listeners, timers, frames and observers after teardown.

The layout tests check all four widths before and after dismissal. Representative Chromium screenshots were reviewed for the farm menu, user drawer, settings confirmation and showcase popover. Native screen reader output, physical touch devices and browser toolbar zoom remain manual verification tasks.

## Phase 6 modules

The [application guide](applications.md) includes a static consumer and a management workflow. CSS lives in `src/layouts/application.css` and `src/layouts/pages.css`. The two ESM barrels `src/netbaui-layout-core.js` and `src/netbaui-pages-core.js` are optional. The automatic entry remains unchanged. Run `pnpm benchmark:layout` for the [distribution and performance measurements](layout-performance.md), including single-entry costs. Rebuild before `pnpm exec playwright test tests/layout.spec.mjs`.

The example apps share shell.js, demo.css, records.js, dashboard.js, directory.js and settings.js. Agri adds farm CRUD in directory.js and record views in detail.js. Atlas adds organizations.js and static auth and result layouts. Each page keeps its own landmark HTML and normal fallback links so navigation works before enhancement. Repeated shell markup, menu paths and page metadata are candidates for optional build-time includes. No client router is involved.
