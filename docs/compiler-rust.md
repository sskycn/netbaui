# NetbaUI Rust compiler

[简体中文](compiler-rust.zh-CN.md) · [Project configuration](compiler.md) · [Component reference](compiler-components.md)

The [native CLI](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/compiler/rust/src/main.rs) builds both the NetbaUI distribution and sites that use it. SWC handles HTML, CSS, JavaScript and TypeScript. The NetbaUI compiler expands components, resolves dependencies and publishes static files. Neither production build needs Node.js. The browser uses HTML, CSS and native ES modules without a runtime loader.

## Install the native compiler

Use an archive for the OS and CPU of the **build host**, including when cross-compiling a Rust application. To produce one from a NetbaUI checkout, install the locked development tools, Rust 1.100.0 via rustup and tar. Run `pnpm pack:compiler`. This creates `artifacts/netbaui-rs-<version>-<platform>-<arch>.tar.gz` and a sibling `.sha256` file. CI retains macOS, Linux x64 and Windows x64 archives and per-host file manifests for seven days.

Keep the 0.13.0 SWC compiler, UI assets and optional Node wrapper together. The wrapper checks the executable's release and bridge protocol before use. If it reports `NB5003`, install a matching build or remove a stale `NETBAUI_RS` override and restart Node. Store private `.tgz` packages in separate platform directories because their filenames match.

On Windows x64, place one archive and checksum in a directory and run PowerShell from that directory.

```powershell
$archive = Get-Item netbaui-rs-*-win32-x64.tar.gz
$sha = (Get-Content "$($archive.FullName).sha256").Split(' ')[0]
if ((Get-FileHash $archive).Hash -ne $sha) { throw 'Archive digest mismatch' }
tar -xzf $archive.FullName
Set-Location netbaui-rs-*-win32-x64/example
$env:NETBAUI_RS = (Resolve-Path ../netbaui-rs.exe).Path
& $env:NETBAUI_RS build --manifest
```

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

## Upgrade a generated project offline

Install [Netba Studio](https://github.com/sskycn/NetbaStudio) for offline upgrades.

Run the candidate kit in a trusted project copy. Keep the previous kit, a source backup and the last verified release. Stop other writers. Use the same `--config FILE` for every step when the project has a custom configuration path.

```sh
netbastudio upgrade --json
netbastudio upgrade --write --expect "$PLAN_HASH" --json
netbastudio upgrade --check
netbaui-rs test
```

The first command reads the saved version 1 Studio mappings, regenerates API pages in staging and reports file names and digests. Review the proposed changes. Set `PLAN_HASH` to the exact `planHash` from this preview. A project with no saved API pages gets a normal project check. No contract, application endpoint or installer is fetched. To change the contract use [OpenAPI sync](https://github.com/sskycn/NetbaStudio/blob/main/docs/openapi-cli.md) separately. `--check` exits 0 for clean, 2 for pending changes and 1 on error.

Only generated outputs and `.netbaui/studio.json` are eligible. Conflicts, missing project-owned entries, unsafe paths and stale plans stop the write. A failed final check attempts to restore the preceding contents and reports concurrent edits. Retain the `backup` ID from the write report. Keep `.netbaui/upgrades/` private and exclude it from commits and deployments. The snapshot contains prior project settings and changed generated source, with a 4 MiB limit for the entire serialized snapshot. Staging accepts up to 128 MiB of regular source files. Keep an independent backup for interruptions or disk failures.

```sh
netbastudio upgrade --rollback "$BACKUP_ID" --json
netbastudio upgrade --rollback "$BACKUP_ID" --write --expect "$RESTORE_HASH"
```

Use the candidate kit and the **new** rollback `planHash` for `RESTORE_HASH`. Restoration checks the snapshot digest, current settings and each affected file. It restores the previous bytes, removes unchanged files created by this upgrade and retains the snapshot for inspection. Resolve any drift manually. Recheck the restored project using the prior kit. The command leaves the installed compiler, deployment and handwritten adapters in place. See the [historical kit tests](workflow-increments.md).

## Build a project without Node

From a NetbaUI source checkout, build the executable, prepare the UI distribution, then compile the example site.

```sh
rustup toolchain install 1.100.0 --profile minimal
cargo +1.100.0 build --locked --release --manifest-path compiler/rust/Cargo.toml --features project --bin netbaui-rs
compiler/rust/target/release/netbaui-rs dist
compiler/rust/target/release/netbaui-rs build --ui-root . --config compiler/examples/netbaui.config.json --manifest --out-dir ../../test-results/rust-site
```

- `dist` reads the checkout's `src/` and writes CSS, standalone bundles, modular ES files and TypeScript declarations to `dist/`. The default report measures original, Brotli and Gzip bytes. `dist --manifest` prints a JSON map of this build's CSS and JS paths relative to `dist/` and their SHA-256 digests. The host archive includes only the runtime files from that map. The compiler embeds the UI stylesheet modules in [import order](../src/netbaui.css) for project builds. Rebuild the binary and run `dist` again after changing these sources.
- For standalone use, copy the executable and place `package.json` and `dist/` from the same revision under a sibling `ui/` directory. Alternatively, pass `--ui-root DIR` pointing to the directory that contains both. The compiler checks the UI version shown by `--version` and reads local exports.
- The optional [npm packaging workflow](development.md) also prepares the platform executable. The JavaScript API calls Rust. You can deploy only the site's output to a static server or embed it in another binary.

### Start a project and preview edits

With the standalone executable on your path, start in an empty directory.

```sh
netbaui-rs init
netbaui-rs dev --base /demo/
```

`init` creates `netbaui.config.json` and `src/pages/index.html`. It refuses to replace an existing config or `src`. Visit [the preview](http://127.0.0.1:4177/demo/), edit the page, then refresh after a successful build. By default `dev` serves regular output files with caching disabled. Use [`dev --reload`](workflow.md#local-development-and-delivery) to refresh linked styles and reload other changes. Use it only for local development. Restart it to change `--host` or `--port`.

Create a [blank App Shell](app-shell.md#start-with-a-blank-workbench) with `netbaui-rs init my-app --template shell`, then run `cd my-app` and `netbaui-rs dev`. For the [nine-page console](app-shell.md#create-an-admin-project), use `netbaui-rs init my-admin --template admin`. Omit the directory argument to initialize the current directory. The executable embeds the sources and `APP-SHELL.md` guide for both shell templates. Use `--template workshop` for a smaller SSG and CSR example. The matching UI distribution is needed for checking, previewing and building.

[Netba Studio](https://github.com/sskycn/NetbaStudio) is installed separately. Use `netbastudio dev` for visual editing. The framework can build and preview with `netbaui-rs dev` alone. To keep old scripts, set `NETBASTUDIO_BIN` to the absolute executable path or install it beside netbaui-rs with matching ui/ assets. The CLI can then forward dev, studio, openapi, upgrade, content and publish. Use `dev --no-studio` for preview only. See the [Rust SDK](sdk.md).

Run [`netbastudio openapi api.yaml --menu`](https://github.com/sskycn/NetbaStudio/blob/main/docs/openapi-cli.md) to preview batch page generation without starting a server. Add `--write` to sync or `--check --json` to check for drift in CI. The native CLI handles local files and HTTP(S) URLs without Node.js.

After `netbaui-rs build --manifest`, run [`netbaui-rs serve`](serve-cli.md) to serve the published files without a watcher or Studio. Add `--ssr netbaui.ssr.json` to render [`.nbhtml` templates](ssr-templates.md) on demand. The server can run from a deployment directory with the executable and release files alone. Keep the optional route file outside the web root.

`watch` rebuilds without starting a server. Both commands follow source and configuration changes. After a build error, fix the input and save again. Press Ctrl+C to stop before writing to the same output directory from another process.

```sh
netbaui-rs check
netbaui-rs analyze
netbaui-rs build --manifest --analyze
netbaui-rs build --analyze --json > build-report.json
netbaui-rs compile src/pages/index.html -o preview/index.html
```

`check` and `analyze` validate the output plan and file ownership without publishing. `analyze` also reports dependencies, component use, script-free pages and sizes. `build` discovers `.html`, `.htm` and `.nbhtml` pages under `src/pages/` and preserves their directory structure in `dist/`. Use `compile` for one static entry with its dependencies. Use `build` for templates and sites with cross-page links. SSR templates require an explicit `base` and a manifest. See [per-page rendering](workflow.md#per-page-rendering-and-navigation) for SSG and CSR.

`build --analyze` publishes the site and prints a summary. It recomputes the plan even on an unchanged restart so decisions are available. Use ordinary `build` to measure restart speed. Keep redirected reports outside the source and output directories. The flag leaves the public manifest format unchanged.

With `--json` the normal report gains `transfer` (each page including lazy assets) and `analysis`. The latter contains the following fields.

- `dependencies` combines page inputs and local asset edges. Script keys use resolved JS paths after type stripping. `css` maps final sheets to their pages.
- `decisions` gives a subject, action and reason for component specialization, fallbacks, private names, CSS, inline trials and preloads. `constants` counts substituted expressions and `privateNames` counts mapped names.
- `cache.hitRate` is the fraction of resource lookups reused within this build. `restoredEncodings` counts pairs recovered from disk separately. `stagesMs` records elapsed time from discovery through publication, including encoding trials in the phases that request them.
- `scriptBytesSaved` compares unique transformed module inputs before linking with final JS bytes. `encodingBytesSaved` compares actual published variants with their uncompressed files. For a before/after comparison use [matched kits and identical inputs](graph-packing.md).

`--config` and `--ui-root` are relative to the invocation directory. Project paths such as `src`, `outDir`, the single input and `-o` are relative to the config directory. `pages`, `layouts`, `components`, `assets` and paths in `extra` are relative to `src`. Keep the source and output trees separate.

### Minimize transfer size

| Defaults | HTML | CSS | JS | Minify | Precompress |
| --- | --- | --- | --- | --- | --- |
| `dev`, `watch`, `embed`, `Project::open` | `readable` | `full` | `modules` | No | No |
| `--optimize` | `compact` | `shared` | `modules` | Yes | No |
| `--max-compress` | `minimal` | `shared` | `shared` | Yes | Yes |

`build`, `check`, `analyze`, `compile` and `Project::production` select `maxCompress: true` when neither `optimize` nor `maxCompress` is set. Setting either key explicitly, even to `false`, disables that implicit choice. CLI flags override the corresponding JSON keys. Presets fill only missing fields. For example, `--no-minify` alone leaves the HTML mode, sharing and precompression settings in place.

```sh
netbaui-rs build --no-precompress
netbaui-rs build --no-max-compress --no-optimize --out-dir readable
netbaui-rs dev --max-compress
```

- With maximum compression, minification and **minimal HTML**, the [SWC writer](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/compiler/rust/src/project/markup.rs) uses the expanded tree, shortens eligible markup and optimizes eligible inline scripts and styles. It avoids blanket whitespace collapse. Templates, preformatted text, foreign content, event handlers, CSP metadata, nonce or integrity attributes and tight byte limits can select the compatibility writer. For CSP hashes supplied by HTTP headers, compute them from the final output. Treat source HTML as trusted.
- The compiler preserves **public names** including authored IDs outside an explicit private prefix, public `nb-` classes, `--nb-` variables, entry exports and application property names. It can shorten generated IDs and their references on an isolated static page when author code cannot observe them.
- Pages without interactions, scripts, option modules or explicitly requested JS can ship **zero JS**. When automatic bindings are enabled, pages with the same interaction plan can share one initializer. `manual: true` leaves initialization to the application.

### Choose a stylesheet strategy

In 0.13.0 static pages with local stylesheets qualify for automatic CSS grouping. IDs observable from linked styles stay intact. Scripts and event attributes still require conservative analysis. See [cold visit measurements](audit-0.12.0.md#measured-cold-visits).

`--css-mode full` uses the distribution stylesheet. `page` selects modules by class family and component actions, sharing a file for identical selections. `shared` combines selections across pages. A single-file build limits the selection to its entry.

With maximum compression and no explicit `cssMode`, the [packer](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/compiler/rust/src/project/pack.rs) compares one cold load per page and one tour that reuses cached assets. It scores the Brotli and Gzip response sizes, using fast Gzip estimates when precompression is disabled. It can give static pages a smaller sheet and exclude their private classes from the interactive sheet. If the extra sheet would cost more than the estimated cold savings, the packer also considers a compact union. Ties favor sharing. Specify `--css-mode shared` to force one union and disable automatic controller analysis.

The [controller analysis](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/compiler/rust/src/project/controllers.rs) uses the existing module trees in shared JS mode. It accepts a narrow subset of local module setup code, including named controller imports, literal data, simple render callbacks and direct calls on known DOM elements. It follows `className`, `setAttribute("class", …)` and `classList` operations through string constants, concatenation, conditional branches and template literals. Each expression is limited to 32 alternatives of at most 4,096 UTF-8 bytes. An unknown class, spread argument or oversized expansion retains the regular stylesheet. It checks the compiled-in UI module digests and stylesheet against the installed distribution. The class inventory includes states that only appear after interaction. All public custom properties survive on controller pages. External or inline scripts, untracked DOM writes, unrecognized callbacks, modified UI modules and unsupported module graphs retain the regular fallback. Rebuild the CLI after changing reviewed UI sources and check their class construction before extending the inventory.

The [selector](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/compiler/rust/src/project/styles.rs) otherwise falls back to full CSS for dynamic markup, scripts and unknown class families. If you know **all** runtime classes, declare the additional groups in JSON, for example `"styles": ["advanced", "data"]`. Unknown static families still force the full sheet. Maximum compression can remove impossible selectors and unused token dependencies when every page using a selected sheet has a known static class set. Check interactive states and themes when changing these declarations.

In mixed sites using automatic CSS grouping, declared `styles` remain on the regular sheet. The packer can still isolate verified script-free pages using their markup alone. Explicit `cssMode` selections and declared groups on a static-only site keep their existing behavior.

### Share JavaScript across pages

Use external `<script type="module" src="…">` entries, explicit relative imports with extensions and the documented `@netba/ui/<entry>` exports. Static imports, re-exports and literal `import()` calls contribute graph edges. Lazy imports remain lazy. Application scripts can import generated page options via `@netba/options`. Use `modules` for explicit UI entries and `extra` for additional source files, including runtime paths the compiler cannot infer. These options request output without adding script tags.

SWC strips types and type-only imports before analyzing `.ts` and `.mts` dependencies. For example, add `<script type="module" src="../scripts/app.ts"></script>` to `src/pages/index.html` and create the following files.

```ts
// src/scripts/app.ts
import { label } from "./label.mts";
document.title = label;

// src/scripts/label.mts
export const label: string = "Plots";
```

The public entry becomes `scripts/app.js`. Resolved TypeScript imports use JavaScript URLs. Conflicting outputs such as `app.ts` and `app.js` are rejected. Run type checking separately. The compiler targets browser ES modules and provides no general npm resolver, CommonJS conversion or framework loader.

`--js-mode modules` preserves individual module paths after URL and TypeScript conversion. In `shared` mode the [linker](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/compiler/rust/src/project/chunks.rs) combines compatible modules based on which entries need them and their evaluation order. SWC can fold constants, inline functions, remove dead code and shorten internal bindings over multiple passes. After dead code elimination, the linker checks the surviving dynamic imports in the optimized tree. It omits unreachable private chunks and keeps their source dependencies for incremental invalidation. Private chunks use content hashes. Deploy them alongside the public entries.

In minified builds, private helpers with inert initializers can share a chunk when exactly the same pages load them through different entries. Every lazy entry is also treated as a separate visit. The linker rechecks the observable evaluation order of each entry, keeps entry namespaces separate and invalidates the plan if a page changes its set of entries.

When several entries import two adjacent private chunks and the second already starts by importing the first, the second can forward the first chunk's live bindings. The linker limits the number of extra specifiers to keep the shared file small. It can also reuse the final SWC local names in a private export list and update downstream imports before emission. Single-export helpers retain a stable short alias. Public and lazy entry namespaces keep their original names.

If the linker cannot preserve module behavior, it keeps module boundaries. In minified builds, URL-sensitive and integrity-protected modules keep their paths along with their importers. Their dependencies become exposed entries. The linker retries remaining connected groups separately. The readable build keeps its existing module layout on fallback. Examples include cyclic static imports, `import.meta`, top-level `await`, computed imports and URL-sensitive references. Computed paths still require explicit assets.

Maximum compression can add `<link rel="modulepreload">` to the end of an explicit HTML head. For simple local module entries it follows static imports only, ranking private shared chunks of at least 2 KiB by estimated transfer cost and choosing up to four. Dynamic imports keep their demand-loaded behavior. Pages with generated initializers, import maps, existing module hints, protected or customized scripts, and `.nbhtml` templates skip this optimization. To keep manual control, supply your own module hints or use `--js-mode modules`. Measure first paint as well as load time on the target network.

For a shared, minified `createFormPage` entry using an existing HTML form, the linker can omit the schema renderer. Every caller must use inspectable literal options without `form.fields` and the reviewed UI modules must be private to that use. An exposed factory, opaque form options or a second consumer of the renderer can keep the general implementation. Standalone component imports still support both modes.

### Feature and name optimization

The shared minifier checks SWC bindings, direct calls, handle methods and one level of Table factory forwarding to a named imported function. It can inspect generated options and nested list tables. It combines requirements across consumers of each shared implementation. A lazy namespace, escaped handle or unknown options keep the affected component. A call to `setDataSource` preserves mode switching, while unused selection and toolbar paths can still disappear. Unknown columns retain sorting and filters. Native forms keep browser validation even when no custom rules are present. Local Selects can omit remote lookups. Standalone public entries retain the complete API.

The compiler checks reviewed UI inputs by digest first. For Table, Form, Select, choices and form-page, equivalent SWC trees can also pass after comment or whitespace edits. Changed executable code, unreviewed dependencies and failed setup matches retain the relevant implementation. Rebuild the CLI after changing reviewed source and test the fallback as well as the optimized path.

Across acyclic modules, the linker tracks primitive constants through named re-exports, arithmetic, comparisons, templates, conditional expressions and earlier initializers. It accepts finite numbers within the safe integer magnitude except negative zero, and strings up to 128 UTF-8 bytes. It can read own primitive properties, dense array indices and object destructuring from non-escaping constants. Writes, aliases, unknown keys, accessors, public objects and observable iteration prevent those substitutions. It substitutes earlier modules only and drops a private leaf request only when its initializers are inert and no binding is still read.

Declare `data-nb-private="local-"` on the HTML element of each participating standards-mode page. Choose a lowercase prefix ending in a hyphen outside `nb-`. Reserve it for private classes, IDs and CSS variables. Keep externally addressed fragments public. Maximum compression with automatic styles and shared JS builds one map per prefix across local sheets and simple module scripts. It updates labels, ARIA references, resolved fragments, selectors and `var()` references inside `@media`, `@supports` and `@layer`.

Scripts may use literal `document.getElementById`, `querySelector` or `querySelectorAll` calls, simple class and ID selectors, local constant results and literal `classList` operations. Public links into a group, unmarked asset consumers, protected markup, CSS attribute selectors, imports, templates and unknown scripts can prevent rewriting. Treat the group as closed to external code. An unrelated prefix can still qualify.

```html
<!doctype html>
<html data-nb-private="local-">
<head><title>Search</title><link rel="stylesheet" href="../search.css"></head>
<body><label for="local-query">Search</label><input class="local-field" id="local-query"></body>
</html>
```

In `src/search.css` use `.local-field { --local-accent: #235; color: var(--local-accent) }`. Keep the document in `src/pages/index.html`. Other pages sharing this sheet must declare the same prefix.

### Static assets and HTTP delivery

Relative HTML resource URLs resolve from the file that declares them, including layouts and fragments. The compiler follows supported `srcset` candidates, linked CSS `@import` and `url()` references, images and fonts. It also follows `<link imagesrcset>`, `<object data>` and relative asset literals such as `new URL("../images/icon.png", import.meta.url)` in ES modules. Queries and fragments survive. This requires the global `URL` constructor, a non-script resource with an extension and the exact module base. List computed URLs and worker entry files in `extra` when they cannot be discovered statically. External and root-relative URLs remain external to the graph.

Supported relative imports in inline `<script type="module">` blocks and references in `<style>` blocks and `style` attributes also resolve from the file that declares them. A CSP `<meta>` tag, a `nonce` or an `integrity` attribute disables inline dependency rewriting for the whole page. In that case, write URLs relative to the published page and list files reachable only through these references in `extra`. Local modules and stylesheets with `integrity` retain their original bytes across consumers. Use browser-ready files for these references.

Maximum compression can reuse identical images in static HTML when their URL is unobservable. Responsive images, links, dynamic markup and URL-sensitive references can prevent rewriting. SVG files keep their directory so relative references still resolve. A CSS URL, explicit download, responsive candidate or module reference keeps its own file, even when another page could inline it. A stylesheet that observes `src` or uses `attr()` protects image URLs on its pages. Before publication the compiler checks resolved page links, mandatory resources, script roots and planned files. A missing required output fails the build before installation.

For raster packing, the compiler reads PNG chunk headers up to the first image data, GIF frame descriptors and sub-block lengths, the WebP container header and the AVIF file type box. It caches the decision by content and media type across watched edits. Unrecognized headers and known animated images stay external. The detector does not decode or validate the complete image.

Set `"inlineAssets": true` in JSON only when the server's CSP permits `data:` images. By default the compiler keeps image files separate. The option allows it to consider unshared, self-contained raster images up to 4 KiB on eligible static pages. It compares the compressed HTML before and after inlining against the bytes and estimated request overhead saved. When the whole group loses, it tries at most four individual images, smallest first. The model charges 96 bytes per extra request per encoding and discounts external resources on repeat visits. JS grouping still depends on shared reachability and evaluation order. These bounded trials do not search all possible layouts.

`--precompress` starts with Brotli quality 11. It also tries quality 10 for inputs up to 2 KiB, streaming inputs from 64 KiB and highly repetitive data. Short inputs can use a second literal context model and files up to 512 bytes also try quality 4. Gzip compares levels 9 and 7 for inputs from 2 KiB to below 64 KiB and uses level 9 elsewhere. The compiler keeps the smallest result it tried for each encoding. Individual files can grow or shrink across compiler versions.

The compiler writes a `.br` or `.gz` sibling only if that encoding saves bytes. Eligible files include HTML, CSS, JS, JSON, SVG, text, XML, web manifests and Wasm. Use `--no-precompress` when the server handles encoding or to reduce build time and disk use. In that case the packer compares plans with a fast Gzip estimate and writes no encoded variants.

On a multicore host the compiler can use one extra thread for independent JS chunks or a large batch of uncached encodings. JS dependencies receive their final URLs before the compiler processes their consumers. Inputs below 64 KiB can overlap encoding of small files up to 8 KiB on the second worker. Larger encoders run one at a time to limit peak memory. Small sites and single-core hosts can run the same passes sequentially.

A new process can also reuse complete Brotli and Gzip pairs from the previous multi-page build. The optional `encoder` field in the existing ownership file fingerprints the target, locked dependencies and encoder implementation. Reuse requires the same owner and source content hash, two matching output hashes, and a bounded decode of both files equal to the new input. The compiler still checks every published destination for conflicts. Old or missing records trigger fresh compression. Single-document builds and `--no-precompress` bypass this cache. The cache stores no syntax trees, model data or additional files on disk.

The cost model weights Gzip and Brotli equally and estimates 96 bytes per extra HTTP exchange. It charges split sheets for another cache miss during a cross-page visit. Image inlining compares two initial views and a repeat with a cached external image. These are planning assumptions, independent of actual server headers.

### Verify a publication

```sh
netbaui-rs build --manifest
netbaui-rs check --deep --manifest --json
```

Use the same project, UI distribution and build options. This read-only command bypasses restart reuse, builds a fresh plan, compares managed files byte for byte and decodes each published encoding. It checks the output list against the ownership journal when present. It parses the verified final HTML, inline styles and scripts, CSS and JS again and checks static edges against page manifests. The command also works without a public manifest. Unknown runtime paths, external origins and server responses need separate tests. Missing or mismatched output fails without repairing or deleting it. Ordinary `check` still works before a first build. Rust callers can use `Project::production(options)?.verify()?`.

### Reuse a dependency graph after a restart

Cache hits stream file digests through a shared 64 KiB buffer. Publication also compares previous bytes in chunks. Empty files, appended data, truncation and a changed last byte are checked. Parsing, linking, generating a new asset and reading a public manifest can still require the complete file.

A successful multi-page build without warnings can record a private `graph` in the existing output journal. It tracks page dependencies, linked module edges, input fingerprints and output hashes. With `--manifest` the page index lives in the verified public build manifest. Otherwise the index remains private. The journal contains no additional application scripts, model values or parsed trees.

Imports of `@netba/options` also record a digest of the original script. Each page keeps its own resolved options. Adding a conflicting consumer or changing its source still forces validation. The [packing benchmark](packing-review.md) includes a site with these contextual imports.

Run `netbaui-rs build --json` twice. An empty `rebuilt` list on the second run means the compiler verified the same configuration, compiler build, discovered entries, source files, UI inputs and managed outputs. It re-reads and hashes files even when timestamps match. A page change can still reuse linked JavaScript if the ordered module inputs and loading groups match. A changed compiler, incompatible graph, untracked contextual dependency or missing file falls back to compilation and the existing ownership checks.

`check` and `analyze` can reuse verified results. `test` always reconstructs the tree and source locations. Single-file compilation bypasses the graph. Development sessions keep their own in-memory graph. Keep the journal private and pair it with its output directory. To force a clean comparison, build into a fresh sibling directory.

An incremental project reuses encoded bytes and their digests by source content. It keeps up to 16 replaced results totaling at most 64 KiB for one additional successful incremental build. With precompression disabled, it reuses the Gzip size estimates for unchanged candidates. On Unix the project verifies UI inputs outside the source tree, including the full stylesheet. It checks each regular file and resolves shared parent directories once per edit. It rereads content whenever a snapshot changes or the filesystem cannot reliably distinguish edits.

The compiler rereads the ownership file on every publication. It can reuse the validated order and collision checks for an unchanged set of names when the ownership bytes still match. Each output path is inspected, and replacements and removals still require verification of the old bytes. On macOS and Linux the compiler can install a new site by renaming the staged directory into an absent destination. Small edits that replace only existing files can use temporary files beside the output directory and atomically exchange each one with its destination. The original files remain available for rollback. Other filesystems use the existing staged renames. The ownership file is installed last.

Rust tools that only need a final report can call `project.build_once(BuildRequest::Full)`. This consumes the project and releases temporary trees before final precompression. The CLI uses this path for one-shot commands. Keep using `project.build(request)` when subsequent edits should reuse the graph.

- Deploy originals and variants together. Keep the original URL and MIME type. Negotiate `Accept-Encoding`, send `Content-Encoding: br` or `Content-Encoding: gzip` for encoded responses and `Vary: Accept-Encoding` for all variants. Use the original as a fallback when the client accepts identity encoding.
- Revalidate stable URLs such as HTML, entry scripts, shared styles and initializers. Initializer names may identify a binding plan even when linked bytes change. Reserve immutable caching for final content-addressed files.
- `--manifest` emits `netbaui-manifest.json` with per-page dependencies and asset reasons, file hashes and sizes. `files` and `totals` count originals once. `brotli` and `gzip` list smaller alternatives when present. Totals exclude the manifest itself. Reachable assets include lazy dependencies, so measure actual navigation, requests and caching in a browser.

## Embed a site in a Rust application

In the extracted example, run `cargo run --locked --offline -- index.html`. The [build script](../compiler/examples/cargo/build.rs) invokes `netbaui-rs embed --config netbaui.config.json`, inheriting Cargo's `OUT_DIR`. It reads `NETBAUI_RS` or looks up `netbaui-rs` on `PATH`. Copy the build script, configuration and `web/` tree to your crate. No additional Cargo dependency is needed.

`embed` uses the defaults from `Project::open`. The example explicitly enables `optimize` and `precompress` in JSON. To select maximum compression for a release, add `--max-compress` to the build script's `embed` invocation or set `"maxCompress": true` in the project's configuration. Cargo's `--release` flag alone leaves the site preset unchanged.

```rust
mod site {
    include!(concat!(env!("OUT_DIR"), "/netbaui.rs"));
}

fn main() {
    let page = site::get("index.html").expect("missing page");
    println!("{} ({} bytes)", page.content_type, page.bytes.len());
    for (name, variant) in [("br", page.brotli), ("gzip", page.gzip)] {
        if let Some(bytes) = variant {
            println!("{name} ({} bytes)", bytes.len());
        }
    }
}
```

`embed` overrides the configured output directory with `OUT_DIR/netbaui-site` and rejects `--out-dir`. Reserve that directory, its adjacent build state and `OUT_DIR/netbaui.rs` for the compiler. Cargo tracks the compiler, existing config, source tree, UI metadata and UI files. Use an explicit config to track its changes from the first build. A failing compilation fails the Cargo build and preserves the last successful table.

`site::ASSETS` contains the public originals in Rust string order. `site::get` takes a decoded path relative to the site root, with no leading slash, query or fragment. It returns `None` for unknown names. Generated build metadata and compressed variants have no separate entries. Each `Asset` exposes `path`, `content_type`, `bytes` and independently optional `brotli` and `gzip` bytes. Unknown media types use `application/octet-stream`. The application handles base paths, index routing, content negotiation and errors. Use an available encoding accepted by the client as described under HTTP delivery above. Extra representations increase binary size. Disable `precompress` to embed only the originals.

## Use the library

Add the [crate](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/compiler/rust/src/lib.rs) to a sibling Rust application. Adjust the path as needed. Use `[build-dependencies]` when calling it from `build.rs`.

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

`compile_html` accepts a document or fragment in memory. It returns HTML, actions, ordered option pairs and warnings without injecting assets, executing scripts or writing files. Set `cwd` and `filename` to resolve includes and locate diagnostics. The defaults are the current directory and `index.html`. Included files must exist. Lines and UTF-16 columns start at one. The default limits are 32 levels and 8 MiB. Strict checking and `HtmlMode::Readable` are the defaults. With `strict: false`, unknown components survive with warnings.

### Incremental Rust builds

Add `features = ["project"]` to the dependency for the [project API](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/compiler/rust/src/project/mod.rs). Run this example with the NetbaUI checkout as the working directory after preparing `dist/`.

```rust
use netbaui_compiler::{BuildRequest, Diagnostic, Project, ProjectOptions};

fn main() -> Result<(), Diagnostic> {
    let mut options = ProjectOptions {
        config: Some("compiler/examples/netbaui.config.json".into()),
        ui_root: Some(".".into()),
        ..Default::default()
    };
    options.overrides.insert("outDir".into(), "../../test-results/rust-api".into());
    let mut project = Project::production(options)?;
    project.build(BuildRequest::Full)?;
    let report = project.build(BuildRequest::Changed(vec!["layouts/navigation.html".into()]))?;
    println!("{:?}", report.rebuilt);
    Ok(())
}
```

Keep the `Project` alive. Report all changes since the last successful publication relative to `src`, including both sides of a rename. Use `BuildRequest::Full` for incomplete change lists and `BuildRequest::Check` for read-only validation. `Project::config()` exposes the latest valid paths and preview settings.

For a custom Rust server, find the `SsrTemplate` by HTML output path in `report.manifest.ssr` under `templates`. Call `template.verify(path, &preview_bytes)` once on the uncompressed preview. Reuse the returned `RenderPlan` and call `plan.render(&model)` with a `serde_json::Value` object per request. It returns `Some(Vec<u8>)` for a complete document or `None` for invalid data or a rendering limit. The host owns routing, data access and response headers.

The project discovers entries, follows reverse dependencies and shares parsed layouts and fragments within a build. Incremental calls can reuse unchanged pages, UI transformations, selected CSS, linked modules and compressed bytes. A page change or removal can still affect shared files. Failed publications retain pending changes for retry.

Use one writer per output directory. Publication verifies ownership, stages changes and attempts rollback if installation fails. Preserve the state file beside the output directory, for example `.dist.netbaui-state.json`. Keep it outside the deployed site. The compiler refuses conflicting or modified managed files and leaves unrelated files alone.

## Verification

Run `pnpm test:compiler:rust` for the core and compatibility fixtures and `pnpm test:compiler:project` for the native project API, CLI and output tests. Follow the [development guide](development.md) for browser checks and the [benchmark guide](compiler-benchmark.md) for measurements. The test and packaging tools use Node.js.
