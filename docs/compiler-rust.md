# Rust HTML compiler for NetbaUI

**Use the native archive to build static sites or embed a site in a Rust application.** The [Rust library](../compiler/rust/src/lib.rs) implements the HTML part of [the Node compiler](compiler.md), including [all 35 mappings](../compiler/tests/mappings.json). The latest local comparison used `@netba/ui` 0.10.0. [简体中文](compiler-rust.zh-CN.md)

## Install the native compiler

Use an archive for the OS and CPU of the **build host**, including when cross-compiling a Rust application. To produce one from a NetbaUI checkout, install the locked development tools, Rust 1.100.0 via rustup and tar. Run `pnpm pack:compiler`. This creates `artifacts/netbaui-rs-<version>-<platform>-<arch>.tar.gz` and a sibling `.sha256` file. The browser package stays separate. CI also retains the Linux x64 archive.

From a directory containing one archive and its checksum, verify the archive, then try the included project. On macOS use `shasum -a 256 -c` in place of `sha256sum -c`.

```sh
sha256sum -c netbaui-rs-*.tar.gz.sha256
tar -xzf netbaui-rs-*.tar.gz
cd netbaui-rs-*/example
export NETBAUI_RS="$PWD/../netbaui-rs"
"$NETBAUI_RS" check
"$NETBAUI_RS" build --manifest --max-compress
```

Keep the executable and `ui/` directory together. The native build needs neither Node nor Cargo on the consumer's machine. Ship the site under `dist/`. A Linux build may depend on host system libraries. Validate the archive on your build machines.

## Embed a site in a Rust application

In the extracted example, run `cargo run --locked --offline -- index.html`. The [build script](../compiler/examples/cargo/build.rs) invokes `netbaui-rs embed --config netbaui.config.json`, inheriting Cargo's `OUT_DIR`. It reads `NETBAUI_RS` or looks up `netbaui-rs` on `PATH`. Copy the build script, configuration and `web/` tree to your crate. No additional Cargo dependency is needed.

```rust
mod site {
    include!(concat!(env!("OUT_DIR"), "/netbaui.rs"));
}

fn main() {
    let page = site::get("index.html").expect("missing page");
    println!("{} ({} bytes)", page.content_type, page.bytes.len());
}
```

`embed` overrides the configured output directory with `OUT_DIR/netbaui-site` and rejects `--out-dir`. Reserve that directory, its adjacent build state and `OUT_DIR/netbaui.rs` for the compiler. Cargo tracks the compiler, existing config, source tree, UI metadata and UI files. Use an explicit config to track its changes from the first build. A failing compilation fails the Cargo build and preserves the last successful table.

`site::ASSETS` contains the public originals in Rust string order. `site::get` takes a decoded path relative to the site root, with no leading slash, query or fragment. It returns `None` for unknown names. Generated build metadata and compressed variants have no separate entries. Each `Asset` exposes `path`, `content_type`, `bytes` and optional `brotli` bytes. Unknown media types use `application/octet-stream`. The application handles base paths, index routing and errors. Select Brotli only when accepted and available, keep the original media type, set `Content-Encoding: br` on compressed responses and `Vary: Accept-Encoding` on negotiated responses. Including both representations increases binary size. Disable `precompress` to embed only the originals.

## Use the library

Add the local crate to your Cargo manifest. Adjust the path relative to the consuming package. Use `[build-dependencies]` when calling it from `build.rs`.

```toml
[dependencies]
netbaui-compiler = { path = "../netbaui/compiler/rust" }
```

```rust
use netbaui_compiler::{Diagnostic, HtmlOptions, compile_html};

fn main() -> Result<(), Diagnostic> {
    let page = compile_html("<nb-button>Save</nb-button>", &HtmlOptions::default())?;
    assert_eq!(page.html, r#"<button type="button" class="nb-button">Save</button>"#);
    Ok(())
}
```

The entry string can be a document or a fragment. `cwd` defaults to the current directory. Set it to your source root and set `filename` to the entry's relative path (default `index.html`) for local references and diagnostics. The entry can be in memory. Included files must exist. Each call owns its cache, IDs and exports.

Use `HtmlMode::Compact` in `html_mode` to compact eligible attributes. Readable output and strict checking are the defaults. With `strict: false`, unknown components survive with warnings. `manual: true` allows application-managed native bindings. `CompiledHtml` includes HTML, ordered actions, ordered option pairs and warnings. Serde writes the pairs as an object keyed by export name. Errors are returned as `Diagnostic` with one-based line and UTF-16 column.

`compile_html` needs no Node installation and writes no files. Supply your own CSS and initialization, or use the project API below for automatic injection and file output.

## Build a project without Node

The optional `project` feature provides the [Rust CLI](../compiler/rust/src/main.rs) and [project API](../compiler/rust/src/project/mod.rs). Enable it on the path dependency with `features = ["project"]`. The locked project toolchain uses Rust 1.100.0. The HTML-only library has no CSS or JavaScript toolchain dependency.

Prepare the UI distribution once in the NetbaUI checkout. The example commands assume rustup, Node 24 and the repository's pnpm version on the packaging machine.

```sh
pnpm install --frozen-lockfile
pnpm build
cargo +1.100.0 build --locked --release --manifest-path compiler/rust/Cargo.toml --features project
compiler/rust/target/release/netbaui-rs build --ui-root . --config compiler/examples/netbaui.config.json --out-dir ../../test-results/rust-site
```

For standalone use, copy `compiler/rust/target/release/netbaui-rs` and place the matching `package.json` and `dist/` under a sibling `ui/` directory. The consumer needs only these files and its project sources. Alternatively pass `--ui-root DIR` relative to the invocation directory. The binary reads its UI version from the repository’s `package.json` at build time. The supplied UI directory must match that version and contain the modular exports. The executable neither downloads resources nor searches npm packages.

From the consumer project root, with the executable on your path, run the following commands. An explicit configuration file sets the base directory for input and output paths.

```sh
netbaui-rs check
netbaui-rs analyze
netbaui-rs build --manifest --minify
netbaui-rs compile src/pages/index.html -o preview/index.html
```

- `check` and `analyze` validate the same in-memory plan and output ownership without writing. `analyze` adds dependency, component and byte totals. The manifest excludes its own size.
- `build` discovers pages. `compile` takes one HTML input and preserves other owned outputs. Both support the three HTML and CSS modes, both JS modes, `assetMode` auto or full, `manual`, `modules`, `extra`, `base` and the existing file ownership format. Use separate output directories for comparisons.
- `--optimize` defaults to compact HTML, minification and shared CSS. Explicit config and command line settings override the preset. JavaScript stays modular unless you opt into shared chunks.

### Minimize transfer size

```sh
netbaui-rs analyze --max-compress
netbaui-rs build --max-compress --manifest
netbaui-rs dev --max-compress
```

The Rust-only `--max-compress` preset enables minification, minimal HTML, shared CSS, shared ES modules and Brotli precompression. It also compacts the optional manifest. Explicit mode and boolean settings take precedence. Use `--no-max-compress` to disable the preset. The JSON equivalents are `maxCompress`, `htmlMode` and `precompress`. Prefer CLI flags when sharing a configuration with Node.

- `--html-mode minimal` or `HtmlMode::Minimal` shortens attribute and entity spellings and omits selected optional end tags. It preserves whitespace, comments, templates, and inline script and style text. Serve UTF-8. Size limits still apply before shortening.
- Minified initializers combine consecutive operations only for identical components and targets. An ID range must match every original ID. Each lookup and call runs in document order. Minified shared builds use Rolldown's experimental on-demand wrapping under strict execution order, omit optimizer annotations and shorten private chunk names.
- `--precompress` also works independently. The project-only Rust `brotli` encoder (9.1.3 in the lockfile, BSD-3-Clause AND MIT) tries qualities 9, 10 and 11, including 11 without literal context modeling. It keeps a `.br` sibling only when smaller for HTML, CSS, JS, SVG, JSON, text, XML, web manifests and Wasm. Incremental builds reuse results by content digest. This costs build time and disk space. Use `--max-compress --no-precompress` for a smaller directory or when the server handles compression.

Keep original URLs. The preview server negotiates Brotli using `Accept-Encoding`. Configure the production server to do the same over HTTPS, keep the original MIME type, send `Content-Encoding: br` for encoded responses and `Vary: Accept-Encoding` for both representations. Deploy the originals and variants together. The manifest lists variants with hashes and sizes in `brotli` when present. Its `files`, `totals` and page dependencies count originals once. `analyze` also reports the size of one copy of each asset using Brotli where available. This excludes headers, the manifest and any cache effects.

### Share JavaScript across pages

Use `netbaui-rs build --optimize --js-mode shared --manifest` or set `"jsMode": "shared"` in the project JSON. The [linker](../compiler/rust/src/project/chunks.rs) keeps public entry URLs and exports for module scripts, generated initialization and options, explicit UI modules and JavaScript in `extra`. Shared and lazy dependencies can move into `_netba/chunks/`. Deploy those files with the entries. The manifest lists the static and dynamic imports reachable from each page. A change to one page can re-link the entire graph.

The default `--js-mode modules` retains individual paths and is suitable for order-sensitive code and computed imports. Like Node, Rust keeps the whole graph modular if it contains `import.meta`, a module path without a `.js` suffix or a local import with a query or fragment. External URLs remain external. Static pages need no generated script.

### Choose a stylesheet strategy

The default `--css-mode full` copies the complete UI stylesheet from the distribution. For a static entry try `netbaui-rs build --css-mode page --minify --manifest`. Identical sets of modules share a file. For a multi-page site, `--css-mode shared` creates a single union across the current pages. Single-file compilation scopes either selection mode to its own page.

The binary embeds the UI stylesheet sources in [import order](../src/netbaui.css) at build time. Rebuild it when customizing those sources. The [selector](../compiler/rust/src/project/styles.rs) retains entire modules, tokens, themes, density and interaction states. Scripts, templates and dynamic class expressions trigger a full fallback. If you know all classes created at runtime, declare the extra groups in JSON, for example `"styles": ["advanced", "data"]`. An unknown static `nb-` class family always selects the full sheet.

### Start a project and preview edits

Run these commands in a new project directory with the standalone installation above.

```sh
netbaui-rs init
netbaui-rs dev --base /demo/
```

Open [the local preview](http://127.0.0.1:4177/demo/), edit `src/pages/index.html` and refresh after the next build. Press Ctrl+C to stop. Use `netbaui-rs watch` instead of `dev` when another server already serves the output.

- `init` creates the same starter page and JSON as Node without loading UI assets. It refuses an existing `src` or `netbaui.config.json`, including dangling symlinks.
- Both long-running commands build immediately, merge source events for 90 ms and check the config path every 100 ms. They observe replacements and source directory changes. Edits arriving during a build queue for the next build. Correct source errors or invalid config edits and save again. Startup requires a valid configuration and an existing source directory.
- `dev` binds to `127.0.0.1:4177` by default. Use `--host` and `--port` to override it. Restart to change the listener. The server follows `base` and `outDir` after successful builds. It serves regular files under that directory via GET and HEAD with caching disabled and no reload script. Keep private files outside the output and use this server only for local development.
- Ctrl+C or SIGTERM on Unix lets an active publication finish before exit. Stop the watcher before writing to the same output with another compiler.

### Incremental Rust builds

Keep one `Project` alive. A change list includes all edits since publication, relative to `src`, with both paths for a rename. Project builds accept a case-only filename change after checking the retired file. Simultaneous case aliases and edited destinations still fail preflight. `Project::config()` exposes the latest valid config path, source and output directories, base, host and port. The example below assumes a checkout with built UI assets and the example sources.

```rust
use netbaui_compiler::{BuildRequest, Diagnostic, Project, ProjectOptions};

fn main() -> Result<(), Diagnostic> {
    let mut options = ProjectOptions {
        config: Some("compiler/examples/netbaui.config.json".into()),
        ui_root: Some(".".into()),
        ..Default::default()
    };
    options.overrides.insert("outDir".into(), "../../test-results/rust-api".into());
    let mut project = Project::open(options)?;
    project.build(BuildRequest::Full)?;
    let report = project.build(BuildRequest::Changed(vec!["layouts/navigation.html".into()]))?;
    println!("{:?}", report.rebuilt);
    Ok(())
}
```

Files and their parent directories map to dependent pages. Navigation changes are rechecked if a destination disappears. Every request discovers entries. Pages in one build share parsed layouts and fragments with separate parameters, slots, diagnostics and dependency lists. The cache is cleared at the source byte budget or 10,000 fragments and discarded after each build.

Incremental builds reuse transformed UI resources after checking their source digests. Shared JS reuses the last successful bundle when public entries, module paths and bytes, URL eligibility and minification match. Page assets are recalculated even when a script moves between pages. Configuration or UI changes force page recompilation.

On Unix, an incremental build can reuse a previous content check for unchanged outputs. The digest, device, inode, size, ctime and mtime must match. The file must have a single link and a change timestamp strictly earlier than the published state file on the same device. Ambiguous cases and other platforms use byte checks. Full builds, checks, replacements and removals always verify existing files by content. No cached metadata is persisted. A failed publication retains pending edits for the next call. Use `Full` for uncertain change sets and only one writer per output tree.

### Project checks

Run `pnpm test:compiler:project` for the [portable CLI comparisons](../compiler/rust/tests/project.test.mjs), [incremental tests](../compiler/rust/tests/project.rs) and rollback test. After `pnpm build`, run `pnpm build:compiler:rust` followed by `NETBA_COMPILER_ROOT=test-results/rust-site pnpm exec playwright test tests/compiler.spec.mjs --output=test-results/rust-browser` to exercise the native site.

With the example configuration at UI 0.9.1, both implementations produced 11 pages, 92 component instances, four script-free pages and 68 files excluding the manifest. The tests compare page records, public entries, exact HTML and original assets, then verify each build's own SHA-256 digests and sizes. The Node → Rust → Node handoff uses a disposable directory. Tests compare selected styles after processing both outputs with the same Lightning CSS printer.

| Example output in bytes | HTML | CSS | JS | Other | Total |
| --- | ---: | ---: | ---: | ---: | ---: |
| Node | 17,243 | 40,473 | 91,981 | 271 | 149,968 |
| Rust | 17,243 | 40,473 | 90,493 | 271 | 148,480 |
| Node with `--optimize --js-mode shared` | 16,343 | 40,473 | 89,095 | 271 | 146,182 |
| Rust with `--optimize --js-mode shared` | 16,343 | 40,473 | 87,510 | 271 | 144,597 |
| Rust with `--max-compress`, originals | 16,123 | 40,473 | 87,510 | 271 | 144,377 |
| Rust with `--max-compress`, negotiated bodies | 5,498 | 7,390 | 33,606 | 180 | 46,674 |

In shared JS mode, Rust emitted 41 files including 12 chunks, down from 43 files and 14 chunks at `520e077`. Node emitted 42 files including 13 chunks. Tests execute both outputs to check live exports, module identity, evaluation order and lazy imports. In maximum compression mode the 40 smaller variants added 46,625 bytes on disk. The remaining 49-byte module uses its original bytes. Separately, 100 consecutive `<nb-tooltip text="Help">Help</nb-tooltip>` elements reduced the minified modular initializer from 4,149 to 120 bytes compared with `520e077`.

On the same site, per-page selection reduced the Rust index stylesheet from 39,543 to 17,176 bytes. Total CSS grew from 40,473 to 112,307 bytes because distinct sets repeat common rules. Shared CSS included the full sheet for the dynamic pages. With `--optimize`, the Rust site totaled 147,580 bytes.

### Reproduce the project benchmark

After `pnpm build`, run `pnpm benchmark:compiler:rust` and `pnpm benchmark:compiler` separately. The [Rust benchmark](../compiler/rust/examples/benchmark.rs) checks rebuilt page counts and compares the final incremental manifest and files with a clean build. The first fixture matches the [Node benchmark](../compiler/benchmark.mjs) with three cards on each of 1,000 pages. The second uses the 11 example pages with `--optimize --js-mode shared`.

These are five-run medians in milliseconds on one Apple M4 running macOS arm64, UI 0.9.1, Rust 1.100.0 release and Node 24.22.3. This historical comparison uses `df3a5ad` and `520e077` before Brotli support. Timings include publication and exclude process startup, fixture writes and the clean comparison. They vary with the filesystem and machine load.

| Workload | Rust before | Rust after | Node |
| --- | ---: | ---: | ---: |
| 1,000 pages, full | 258.71 | 167.78 | 245.55 |
| Edit one page | 24.41 | 3.81 | 7.59 |
| Edit the common layout | 370.77 | 276.99 | 306.85 |
| No changes | 22.67 | 3.07 | — |
| Examples, full | 19.11 | 19.00 | — |
| Edit farm page text | 11.95 | 2.37 | — |
| Edit five pages' layout | 15.23 | 3.85 | — |
| Edit the farm script | 11.80 | 8.14 | — |
| Examples, no changes | 7.91 | 1.24 | — |

Peak resident memory for the Rust benchmark process measured 38.92 MiB before and 39.06 MiB after with `/usr/bin/time -l`. The macOS arm64 release executable went from 35,793,936 to 27,633,776 bytes excluding the UI directory. Release builds strip symbols. For symbolized debugging use the development profile or set `CARGO_PROFILE_RELEASE_STRIP=none`.

## Verify compatibility

Run from the checkout root with stable Rust. The second command also needs the locked Node development dependencies installed with `pnpm install --frozen-lockfile`.

```sh
cargo test --locked --manifest-path compiler/rust/Cargo.toml
pnpm test:compiler:rust
```

Rust tests check the shared fixtures byte for byte. The [differential test](../compiler/rust/tests/compat.mjs) sends identical inputs to the live Node API and a [test-only Rust driver](../compiler/rust/examples/compile_html.rs). It compares HTML, actions, option values and export order, warning and error locations, messages and include chains. The 0.10.0 run matched all 701 cases, including 184 expected errors and eight warnings. Coverage includes every component-specific attribute and all 11 example pages in readable and compact modes.

Compatibility is bounded by these tests. SWC and parse5 can recover malformed native HTML differently. Rust additionally checks the 200-level limit across composed markup and keeps parameters literal inside legacy raw text elements (`xmp`, `noembed`, `noframes`, `plaintext`). Treat input as trusted project source. Native scripts and handlers are preserved.

The parser adapter isolates the pinned SWC crates (Apache-2.0) to retain source positions and HTML recovery. Serde (MIT or Apache-2.0) supplies serialization. The JSON driver is a development target. These dependencies add no browser code.

The same 701 inputs also run with minimal HTML. The tests compare parsed HTML trees after serialization with the same parser and keep exact checks on diagnostics, bindings and options. The project tests independently decode every example variant with Node and compare its bytes with the original.

## One page through the compiler

Consider this fragment in `pages/settings.html`.

```html
<nb-button open="edit">修改</nb-button><nb-dialog id="edit" title="设置"><nb-button close>关闭</nb-button></nb-dialog>
```

The current `compileHTML` result contains the following HTML, shown with a line break for readability.

```html
<button type="button" class="nb-button" data-nb-toggle="dialog" data-nb-target="#edit" aria-controls="edit" id="nb-2">修改</button>
<dialog class="nb-dialog" id="edit" aria-labelledby="nb-1"><h2 class="nb-heading" id="nb-1">设置</h2><button type="button" data-nb-close="" class="nb-button">关闭</button></dialog>
```

```json
{"actions":[{"kind":"dialog","id":"nb-2","target":"#edit"}],"options":{},"warnings":[]}
```

Reserve the author's `edit` first. The dialog heading gets `nb-1` during expansion. Resolve the forward reference after rendering the page, then allocate `nb-2` for the button when collecting actions. Allocating IDs on the first visit to each element would change the result.

Only the project builder injects a stylesheet and, by default, an external `settings.init.js` importing the existing dialog module. With `manual`, the application owns initialization. A page without actions or author scripts needs no script tag.

## Code organization

- The [HTML core](../compiler/rust/src/lib.rs) parses, composes, expands components, validates references and serializes.
- The [project API](../compiler/rust/src/project/mod.rs) handles configuration, entry discovery, reverse dependencies and incremental state. Each build returns `manifest`, `rebuilt` and `warnings`.
- The [asset graph](../compiler/rust/src/project/assets.rs) generates initialization and option modules and delegates CSS and ESM processing to [the transformers](../compiler/rust/src/project/transform.rs).
- The [publisher](../compiler/rust/src/project/output.rs) checks ownership and rolls back failed writes.

## HTML pipeline

### Parser decision

The core uses [SWC HTML](https://docs.rs/swc_html_parser/28.0.0/swc_html_parser/). Its document and fragment entry points and [element spans, namespaces and template content](https://docs.rs/swc_html_ast/latest/swc_html_ast/struct.Element.html) cover the basic tree requirements. The [html5ever TokenSink](https://docs.rs/html5ever/latest/html5ever/tokenizer/trait.TokenSink.html) callback provides a line number. Precise source ranges would need additional tracking.

Wrap the parser's [ParserInput](https://rustdoc.swc.rs/swc_html_parser/parser/input/trait.ParserInput.html) to record relevant start and end tokens while forwarding lexer state changes. Use a template context for fragments, scripting semantics enabled and self-closing extensions disabled. Match the current document detection rules, including reparsing after a leading comment obscures a document marker.

Compare token positions with parser diagnostics and tree locations. HTML recovery can discard a directive or move it out of a table. Match each end tag at most once. A node's span can end at its last child's end tag. Validate native forms, table and select contexts, templates and foreign namespaces before expanding. Keep the Node path if the candidate cannot reliably distinguish these cases.

| Input | Required result |
| --- | --- |
| `茶🌿<nb-input/>` | NB1004 at line 1, column 4. Keep UTF-8 byte spans internally and report one-based UTF-16 columns |
| `<nb-card><nb-card>A</nb-card>` | NB1004 on the unclosed outer card |
| `<select><nb-button>X</nb-button></select>` | NB1004 at column 9 even if the tree loses the component |
| `<table><nb-button>X</nb-button></table>` | NB1004 at column 8 even if the tree moves the component |
| `<script>const x = "<nb-button>";</script>` | Preserve the script text and collect no component or action |
| `<pre><nb-tag>A</nb-tag></pre>` | Serialize the example as escaped text |

### Rust parser experiment

An isolated probe used Rust 1.99.0 and `swc_html_parser` 28.0.0. It parsed each mapping's `source` and every HTML file under `compiler/examples/src` separately. For each `nb-*` element it consumed one matching pair of raw tags by name and byte boundaries. All 35 mapping inputs and 18 example sources matched without parser errors, with 42 and 88 start tags respectively, including composition directives. This initial experiment covered source ranges. The differential suite above checks the rendered output.

Ten additional boundary inputs exposed several cases where parser errors alone cannot determine validity.

- With the outer card left open, both nested cards ended at byte offset 29 without a parser error. Consume closing tokens from the innermost element outwards so the diagnostic identifies the outer card.
- SWC kept the button inside `select` without a diagnostic. A direct child of `table` produced `StartTagInTable`. The button inside `td` parsed cleanly. Check the parent, original position and recovery errors together.
- Components inside templates and SVG parsed cleanly, requiring separate inert-content and namespace checks. A component spelling inside a script string produced no tag.

### Composition and native output

Cache pristine parsed trees. Instantiate mutable nodes with a file identifier, span and current expansion chain. Compute excerpts on demand. Keep ordered attributes, text, comments, doctypes, namespaces and inert template content. Use node operations and context-aware escaping for all generated markup.

1. Require a sole `nb-layout` root to reference a document. Inherit scope for `nb-include` and create local parameters for `nb-use`. Consume each supplied slot once. Preserve fallback content, structural regions and the caller's origins. Reject conflicting or unused slots.
2. Substitute `{{nb:name}}` after entity decoding in permitted text and attributes. Keep executable attributes, dangerous substituted URLs and directive paths restricted. Preserve script and style bodies. Treat project markup as trusted source code. The compiler does not sanitize arbitrary pages.
3. Detect cycles on the active include stack. Count repeated visits even on cache hits. Keep the default depth of 32, maximum 128, 10,000 file visits per page and 200 levels of HTML per source. Bound cumulative input, parameter expansion and serialized HTML separately by `maxBytes`, default 8 MiB.
4. Reserve IDs, render mappings in the established order, then validate native nesting, labels, ARIA, target kinds and export collisions. Keep strict document errors, fragment warnings for external references and non-strict handling of unknown tags. Preserve NB codes, severity, relative file, line, column, excerpt and expansion chain.
5. Serialize immediately for the library call, or after resource injection for projects. Match readable mapping bytes. Compact only safe HTML attributes and preserve text spacing, leading newlines, comments, foreign content and template semantics.

The [static guide](../compiler/examples/src/pages/static/index.html) projects a link into the footer of a card from another directory. Resolve `./about.html` from the page. `compile_html` preserves `./about.html`. Both project builders emit `about.html` in `static/index.html`. Editing the destination's body rebuilds only that page. Removing it requires rechecking incoming links.

## Rust project builds

### Configuration and distribution

Follow the [existing CLI and JSON contract](compiler.md#cli-and-configuration). Resolve the effective `optimize` flag first, then apply defaults, preset, explicit JSON and explicit CLI options in order. Distinguish an omitted flag from `--no-minify`. Reject unknown keys and invalid types. Resolve project paths from the config directory and retain the unconfigured single-file root rule.

Commands default to readable HTML, full CSS and modular ESM. They exit 0 on success and 1 on failure. The manifest version identifies the UI release. A Rust application can publish from `build.rs` to a dedicated directory under `OUT_DIR`. Track the config, source tree and UI root, including additions. Embed public files with their paths and MIME types. Keep the compiler a build dependency and private state outside the served tree.

### Resource graph

- Separate filesystem paths, logical names with slash separators and encoded URLs. Resolve references from the declaring file. Decode once, validate containment and symlinks, then encode individual path segments. Preserve queries, fragments, Windows drive and UNC behavior and literal POSIX backslashes. Apply `base` to HTML references and keep internal CSS and ESM paths relative. Distinguish links from build dependencies. Never fetch external URLs.
- Generate direct imports for `assetMode=auto`. Use the existing declarative entry for `full`, retaining explicit factories for enhanced menus and application layouts. Suppress generated initialization with `manual`. Still emit `*.options.js` for tables and searchable selects. Encode data as JSON. Resolve `@netba/options` per page and reject conflicting content at one output path.
- Use [Lightning CSS](https://docs.rs/lightningcss/latest/lightningcss/) for project imports, resource analysis and minification. In `page` and `shared` modes, resolve the 19 style groups and their dependencies. Preserve the Node compiler's group bit positions for filenames and sorted group names for manifest reasons.
- Start with `jsMode=modules`. Use [Oxc](https://docs.rs/oxc_parser/latest/oxc_parser/struct.ParserReturn.html) for parsing ESM, handling static imports, re-exports and literal dynamic imports, targeting ES2022 and minifying. Rewrite parsed specifiers only. Preserve execution order and module identity. Validate `@netba/ui/…` against the export map and reject unexpected package resolution or paths outside the source roots.
- In shared mode, [Rolldown](https://docs.rs/rolldown/1.6.0/rolldown/) links the validated in-memory modules with strict entry signatures and execution order. Recompute reachable assets for every surviving page, keeping the original modules in the incremental cache. Link errors return `NB2005` before publication.

The project feature pins Rolldown 1.6.0 (MIT), its matching Oxc 0.164.0 (MIT) and Lightning CSS 1.0.0-alpha.72 (MPL-2.0). Tokio runs the asynchronous linker on a separate thread for the synchronous project API. Additional build dependencies handle JSON, ordered maps, URL encoding, SHA-256, Unicode normalization and same-filesystem staging. Rerun project comparisons and browser tests before upgrades. Browsers load the generated ES modules directly.

### Incremental builds and publication

Use the same in-memory plan and ownership checks for `build`, `compile`, `check` and `analyze`. Stop before writing or committing the candidate graph for checks and analysis. They create no output directories or state.

1. Track entries, page results, resources, reverse dependencies and navigation links in the committed graph. Key resources by root, logical name and use. Reset affected caches and rebuild fully when settings or UI inputs change. Include both names for a move.
2. Re-expand affected pages only. Recompute shared style membership from all surviving pages and reuse sheets with unchanged selections and minification settings. Sort logical filenames in the reference implementation’s UTF-16 code unit order. Preserve the manifest schema, asset reasons, byte counts and SHA-256 digests. Count each file once, excluding the public manifest.
3. Reject overlapping roots, path escapes, symlinks along output paths, normalized Unicode and case collisions, and file-directory conflicts. Preserve the sibling `.<output-name>.netbaui-state.json` with format `netbaui-1`. Refuse to overwrite unowned or edited files. Retire only obsolete outputs matching the saved digest. Preserve unrelated pages in single-file mode.
4. Stage on the same filesystem, back up and replace files, then publish the private state last. Roll back ordinary failures in reverse order. Keep failed changes pending. Commit the candidate graph only after successful publication. Require one writer per output tree. Crash recovery and concurrent filesystem mutation remain outside this guarantee.
5. The [CLI watcher](../compiler/rust/src/dev/mod.rs) uses notify (CC0-1.0) for native recursive events and ctrlc (MIT or Apache-2.0) for process signals. The [preview server](../compiler/rust/src/dev/preview.rs) uses tiny_http (MIT or Apache-2.0) to parse HTTP and stream files. These dependencies are optional with the project feature. The HTML core and browser assets remain independent of the server.

## Delivery gates

| Stage | Deliverable | Evidence before proceeding |
| --- | --- | --- |
| 0 | Node reference and parser experiment | Differential cases for documents, fragments, recovery, positions and diagnostic codes. Detect moved or discarded directives |
| 1 | `compile_html` | Share `mappings.json`. Match all 35 HTML results byte for byte, plus actions, options, warnings, composition and negative cases |
| 2 | `compile`, `build`, `check`, `analyze`, full CSS and modular JS | Build the 11 examples outside a checkout without Node, keep four script-free pages, verify paths, read-only checks, ownership and rollback |
| 3 | Incremental builds, `init`, `watch`, `dev` | Reject starter overwrites. Test edits, removal, rename, recovery and shutdown. Compare each successful incremental result with clean output from the same implementation byte for byte |
| 4 | Compact HTML, selected CSS, shared chunks and release bundle | Pass all seven commands, mode combinations, three browser engines, independent installation and a rollback rehearsal before reconsidering the default executable |

Current Node tests import JS directly. Run the same [component](../compiler/tests/compiler.test.mjs), [project](../compiler/tests/project.test.mjs) and [optimization](../compiler/tests/optimization.test.mjs) inputs through separate Node and Rust test drivers. Exchange JSON only in tests. Point `NETBA_SITE` at independently served Rust output for [browser checks](../tests/compiler.spec.mjs) covering script-free forms, keyboard input, focus, themes and responsive layouts.

Compare pages, dependencies, public entries, reachable assets and behavior across tools. Different optimizers may change bytes and chunk names. Verify each manifest against its own files and report size differences. Require reproducibility for the same tool and inputs. Compare in fresh directories first. Rehearse Node → Rust → Node ownership handoff only on a disposable copy. Retain the previous complete site and Node tool for rollback. Restore a complete site to avoid mixing module graphs.

## Measured Node baseline (0.8.2 at `070fa6a`)

Apple M4, macOS arm64, Node 24.22.3. The example config already enables minification and a public manifest. Counts exclude the manifest itself.

```sh
pnpm build
pnpm test:compiler
pnpm build:compiler
pnpm netbaui analyze --config compiler/examples/netbaui.config.json
pnpm netbaui analyze --config compiler/examples/netbaui.config.json --optimize --js-mode shared
pnpm benchmark:compiler
```

| Run | Files | HTML bytes | CSS bytes | JS bytes | Other bytes |
| --- | ---: | ---: | ---: | ---: | ---: |
| Example config | 68 | 17,243 | 40,473 | 91,777 | 271 |
| With `--optimize --js-mode shared` | 42 | 16,343 | 40,473 | 88,891 | 271 |

Both runs have 11 pages, 92 component instances and four script-free pages. The [benchmark](../compiler/benchmark.mjs) with 1,000 pages and three cards per page took 268.06 ms for a full build, 8.45 ms for one page edit and 324.57 ms for a layout edit. These are five-run medians excluding process startup. See the [paired measurements for 0.9.1](#reproduce-the-project-benchmark) for the current comparison.
