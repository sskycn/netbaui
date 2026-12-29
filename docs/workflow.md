# NetbaUI development workflow

[简体中文](workflow.zh-CN.md) · [Native CLI](compiler-rust.md) · [API index](public-api.md)

NetbaUI is a Rust and native Web toolkit for creating, designing, integrating, optimizing, testing and shipping front ends. A project can use just CSS, add individual browser modules, or use the native toolchain. The application supplies its API, access policy and business logic.

## Baseline and acceptance checklist

This inventory describes main at `afda3e2`. The last column lists work to verify in order. A feature in that column is a target until linked to a verified result.

| Stage | Implemented on main | Partial or missing on main | Acceptance criteria |
| --- | --- | --- | --- |
| 1. Engineering | CSS, ESM, 38 controllers, 35 HTML mappings, Rust CLI, Node bridge and Cargo embed | Studio reads project directories again. Preview and release decode paths separately. Project CLI diagnostics are text only | One source of directory settings, consistent URL handling, machine-readable reports, unchanged default outputs and independent core |
| 2. Pages | HTML, layout and component parameters, slots, YAML title and language, Razor expressions, conditional and loop plans, static paths and private SSR routes | No build-time JSON model, explicit client shell or custom HTTP error document | Mix HTML, SSG, SSR and CSR under a prefix. Escape values, check navigation, invalidate edited data, keep server data private and script-free pages free of JS |
| 3. Data | Custom events, forms, table query and paging, cancellation, dictionary cache, generated OpenAPI adapters and CRUD views | No standalone shared state or generated request types | Opt-in state and caller-controlled data reuse, typed operations, teardown, strict type checks and no changes to handwritten adapters |
| 4. Studio | Project-local editor, page selection, themes, API sources and mapping, buttons, mock previews, review and guarded writes | No general page composition, source editing, drag controls or history | Compose a page, use a keyboard or pointer, preview multiple widths, undo and redo, review source, reject conflicting edits and exclude editor code from builds |
| 5. Optimization | SWC, cross-module linking, asset graph, adaptive CSS, shared chunks, hashes, precompression and incremental caches | Whole-site totals do not describe one page. Repeated template work needs measurement | Compare cold and warm builds, identity and compressed bytes and real browser transfers. Match clean builds and protect lazy entries |
| 6. Delivery | Three starters, watch, dev, source diagnostics, check, analyze, build, serve, standalone SSR and Cargo | No automatic browser refresh or unified page tests and release command | Exercise a native-only project from init to verified release, preview refresh, accessibility and compatibility diagnostics and backend integration instructions |
| 7. Stability | CI, compatibility fixtures, three browser engines, declarations, benchmarks and bilingual guides | No migration path or regression gate covering the combined workflow | Run the integrated regression, compare the public API, inspect the native archive and document upgrades and remaining platform checks |

## Ownership and dependencies

- [UI](../src/) owns browser CSS, optional ESM and declarations. The package root resolves to CSS. No CLI, framework, fetch or application state is required by the root.
- [Compiler core](../compiler/rust/src/lib.rs) uses SWC HTML parsing, [composition](../compiler/rust/src/compose.rs) and [component expansion](../compiler/rust/src/components/). The default Rust feature set has no HTTP server or JS linker.
- [Project](../compiler/rust/src/project/mod.rs) adds configuration, the source graph and publication. The bundler is the existing assets, transform, chunks, styles, pack, compression and output modules. Only successful builds replace the graph. Ownership checks guard files in the output tree.
- [Renderer](../compiler/rust/src/project/ssr/) validates typed operations against packed HTML. [Serve](../compiler/rust/src/serve/) verifies a release without requiring sources or installed UI assets. The private route file belongs outside the output directory.
- [Studio](../compiler/rust/src/dev/studio/) shares OpenAPI parsing, generation, staging and conflict checks with the CLI. Only the dev worker publishes edits. The loopback editor is separate from the preview listener.
- [Native CLI](../compiler/rust/src/main.rs) dispatches all production commands. The [Node adapter](../compiler/src/) forwards commands and preserves earlier programmatic interfaces. Node, pnpm, TypeScript and Playwright are contributor tools. Consumers can use the native archive alone.

Use a single [project configuration](compiler.md#cli-and-configuration). Keep page entries, reusable layouts, local components, scripts and assets under the source root. Keep generated files separate from project-owned entry modules. Always publish to a separate output directory. Studio metadata and private routes are independent of public site assets.

## Baseline measurements

On macOS arm64 the native production analyzer on `compiler/examples/netbaui.config.json` counted 11 pages, four script-free, 143,756 identity bytes, 46,428 with Brotli and 53,673 with Gzip including fallback. These are unique site files excluding the manifest, not bytes for a single navigation.

## Project reports

Use `netbaui-rs check --json`, `analyze --json`, `build --json` or `compile src/pages/index.html --json`. Success writes one JSON object with `manifest`, `rebuilt` and `warnings` on stdout. Project failure writes `{"error":{…}}` and exits 1. Read `code`, `severity`, `file`, one-based `line` and UTF-16 `column`, and `message` for diagnostics. Argument errors still go to stderr. Check and analyze leave the output directory untouched. The CLI adapter forwards these options. OpenAPI retains its own sync report.

The compiler and server share configuration loading, CLI overrides and base validation. Studio takes its directories from the same configuration snapshot as the project. Dev and release decode one URL segment at a time and use the same directory indexes. The Rust workspace keeps the Brotli dependency and its streaming comparison in the encoding crate. Run `pnpm test:compiler:project` to include its tests.
