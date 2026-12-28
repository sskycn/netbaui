# Rust HTML compiler for NetbaUI

**Stage 1 is available from source.** The [Rust library](../compiler/rust/src/lib.rs) implements the HTML part of [the Node compiler](compiler.md), including [all 35 mappings](../compiler/tests/mappings.json). The latest local comparison used `@netba/ui` 0.9.0. [简体中文](compiler-rust.zh-CN.md)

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

The library needs no Node installation and writes no files. Supply your own CSS and initialize any interactions. Continue using the Node CLI for asset injection, project builds, optimization and development servers. The standalone Rust CLI and project APIs below are planned.

## Verify compatibility

Run from the checkout root with stable Rust. The second command also needs the locked Node development dependencies installed with `pnpm install --frozen-lockfile`.

```sh
cargo test --locked --manifest-path compiler/rust/Cargo.toml
pnpm test:compiler:rust
```

Rust tests check the shared fixtures byte for byte. The [differential test](../compiler/rust/tests/compat.mjs) sends identical inputs to the live Node API and a [test-only Rust driver](../compiler/rust/examples/compile_html.rs). It compares HTML, actions, option values and export order, warning and error locations, messages and include chains. The 0.9.0 run matched all 701 cases, including 184 expected errors and eight warnings. Coverage includes every component-specific attribute and all 11 example pages in readable and compact modes.

Compatibility is bounded by these tests. SWC and parse5 can recover malformed native HTML differently. Rust additionally checks the 200-level limit across composed markup and keeps parameters literal inside legacy raw text elements (`xmp`, `noembed`, `noframes`, `plaintext`). Treat input as trusted project source. Native scripts and handlers are preserved.

The parser adapter isolates the pinned SWC crates (Apache-2.0) to retain source positions and HTML recovery. Serde (MIT or Apache-2.0) supplies serialization. The JSON driver is a development target. On macOS arm64 with Rust 1.99.0 its release executable measured 1,427,840 bytes. These dependencies add no browser code. No Rust speedup has been measured.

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

## Library and planned project API

`compile_html` is implemented. `Project`, `BuildRequest` and the asset, build and CLI modules are planned.

```rust
pub fn compile_html(source: &str, options: &HtmlOptions)
    -> Result<CompiledHtml, Diagnostic>;

impl Project {
    pub fn open(options: ProjectOptions) -> Result<Self, Diagnostic>;
    pub fn build(&mut self, request: BuildRequest) -> Result<BuildReport, Diagnostic>;
}

pub enum BuildRequest {
    Full,
    Check,
    Changed(Vec<PathBuf>),
}
```

- `HtmlOptions` carries `cwd`, `filename`, `strict`, `manual`, HTML mode and expansion limits. Resolve includes under `cwd` without changing process state. This path needs neither UI assets nor an output directory. Preserve action traversal order and option export order.
- `ProjectOptions` supplies the config path, explicit overrides, UI root and optional single-file input and destination. `BuildReport` contains `manifest`, `rebuilt` and `warnings`. Changes are complete source-relative names. An empty list means no known changes. Use `Full` when uncertain.
- Exclusive access to the builder serializes builds. Each project owns its caches and drops them on release. Put signal handling, watches and preview in the CLI. Use Cargo features for `project`, `shared-js` and `dev` as those features land. HTML-only callers should be able to omit the JS and CSS toolchains.

| Rust modules | Reference | Responsibility |
| --- | --- | --- |
| `parser`, `html`, `compose` | [html.mjs](../compiler/src/html.mjs) | Parse, track origins, compose templates and serialize |
| `components` | [components.mjs](../compiler/src/components.mjs) | Validate attributes, render native elements, resolve IDs, references and actions |
| `assets`, `styles`, `chunks` | [assets.mjs](../compiler/src/assets.mjs), [styles.mjs](../compiler/src/styles.mjs), [chunks.mjs](../compiler/src/chunks.mjs) | Resolve resources, generate initializers and options, select styles and optionally split scripts |
| `project`, `paths`, `output` | [index.mjs](../compiler/src/index.mjs), [paths.mjs](../compiler/src/paths.mjs), [output.mjs](../compiler/src/output.mjs) | Configure, invalidate, plan files, verify ownership and publish |
| `main`, `dev` | [cli.mjs](../compiler/src/cli.mjs), [dev.mjs](../compiler/src/dev.mjs) | Parse arguments, format diagnostics, watch and serve |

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

The [static guide](../compiler/examples/src/pages/static/index.html) projects a link into the footer of a card from another directory. Resolve `./about.html` from the page. `compile_html` preserves `./about.html`. The Node project builder emits `about.html` in `static/index.html`. Editing the destination's body rebuilds only that page. Removing it requires rechecking incoming links.

## Planned Rust project builds

### Configuration and distribution

Follow the [existing CLI and JSON contract](compiler.md#cli-and-configuration). Resolve the effective `optimize` flag first, then apply defaults, preset, explicit JSON and explicit CLI options in order. Distinguish an omitted flag from `--no-minify`. Reject unknown keys and invalid types. Resolve project paths from the config directory and retain the unconfigured single-file root rule.

Default to readable HTML, full CSS and modular ESM. The `--optimize` preset enables minification, compact HTML and shared CSS. Shared scripts require `--js-mode shared` separately. Preserve `--help` and `--version`. One-shot commands exit 0 on success and 1 on failure. Watchers keep running after build errors.

Ship a matching UI directory beside the binary. Assemble it from the existing `pnpm build` release, the version and exports from `package.json`, the necessary CSS and modular JS tree in `dist/`, plus `src/netbaui.css` and its source imports for CSS selection. Allow an explicit UI root for development. Fail on mismatched versions, missing assets or invalid exports. Avoid network access and ambient npm resolution. The public manifest version identifies the UI release.

Once the project API is available, a Rust application could publish from `build.rs` to a dedicated directory under `OUT_DIR`. Track the config, source tree and external UI root, including additions. Embed all public files listed in the manifest and preserve paths and MIME types. Keep the compiler a build dependency and the ownership state outside the served tree.

### Resource graph

- Separate filesystem paths, logical names with slash separators and encoded URLs. Resolve references from the declaring file. Decode once, validate containment and symlinks, then encode individual path segments. Preserve queries, fragments, Windows drive and UNC behavior and literal POSIX backslashes. Apply `base` to HTML references and keep internal CSS and ESM paths relative. Distinguish links from build dependencies. Never fetch external URLs.
- Generate direct imports for `assetMode=auto`. Use the existing declarative entry for `full`, retaining explicit factories for enhanced menus and application layouts. Suppress generated initialization with `manual`. Still emit `*.options.js` for tables and searchable selects. Encode data as JSON. Resolve `@netba/options` per page and reject conflicting content at one output path.
- Start with `cssMode=full` and copy the built stylesheet. Evaluate [Lightning CSS](https://docs.rs/lightningcss/latest/lightningcss/) for project imports, resource analysis, minification and stylesheet assembly. For `page` and `shared`, select whole modules using the current 19 groups and dependencies in canonical import order. Preserve themes, density and states. Retain dynamic fallback and explicit `styles` behavior. Unknown class families always select full CSS.
- Start with `jsMode=modules`. Evaluate [Oxc](https://docs.rs/oxc_parser/latest/oxc_parser/struct.ParserReturn.html) for parsing ESM, handling static imports, re-exports and literal dynamic imports, targeting ES2022 and minifying. Rewrite parsed specifiers only. Preserve execution order and module identity. Validate `@netba/ui/…` against the export map and reject unexpected package resolution or paths outside the source roots.
- Evaluate [Rolldown](https://docs.rs/rolldown/latest/rolldown/) separately for shared chunks. Feed it only the validated in-memory graph, preserve entry URLs and recompute reachable assets per page. Retain the existing modular fallback for `import.meta`, non-`.js` modules and local imports with queries or fragments. Keep shared builds on Node until singleton behavior, ordering and public entry points pass.

These asset-processing dependencies are candidates. Pin selected versions, review licensing, maintenance, security and upgrade cost, then measure clean build time and binary size with each feature. Prefer the standard library for paths, collections and file operations. Add JSON, SHA-256, Unicode normalization and watch dependencies only where required. Keep third-party parser and bundler types private.

### Incremental builds and publication

Use the same in-memory plan and ownership checks for `build`, `compile`, `check` and `analyze`. Stop before writing or committing the candidate graph for checks and analysis. They create no output directories or state.

1. Track entries, page results, resources, reverse dependencies and navigation links in the committed graph. Key resources by root, logical name and use. Reset affected caches and rebuild fully when settings or UI inputs change. Include both names for a move.
2. Re-expand affected pages only. Recompute shared styles and chunks from all surviving page results. Sort logical filenames in the reference implementation’s UTF-16 code unit order. Preserve the manifest schema, asset reasons, byte counts and SHA-256 digests. Count each file once, excluding the public manifest.
3. Reject overlapping roots, path escapes, symlinks along output paths, normalized Unicode and case collisions, and file-directory conflicts. Preserve the sibling `.<output-name>.netbaui-state.json` with format `netbaui-1`. Refuse to overwrite unowned or edited files. Retire only obsolete outputs matching the saved digest. Preserve unrelated pages in single-file mode.
4. Stage on the same filesystem, back up and replace files, then publish the private state last. Roll back ordinary failures in reverse order. Keep failed changes pending. Commit the candidate graph only after successful publication. Require one writer per output tree. Crash recovery and concurrent filesystem mutation remain outside this guarantee.
5. Debounce source events for 90 ms in `watch` and check for config replacement every 100 ms. Queue edits during active builds and fall back to a full scan for uncertain changes. Serve only the output under `base` in `dev`, by default at `127.0.0.1:4177`, with no injected scripts. Stop watches, timers and serving on shutdown and let active publication finish.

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

Both runs have 11 pages, 92 component instances and four script-free pages. The [benchmark](../compiler/benchmark.mjs) with 1,000 pages and three cards per page took 268.06 ms for a full build, 8.45 ms for one page edit and 324.57 ms for a layout edit. These are five-run medians excluding process startup. Compare a release build of Rust on the same machine and inputs with equivalent output checks. Measure cold CLI startup, peak resident memory, tool size and unchanged writes separately. No Rust speedup has been measured.
