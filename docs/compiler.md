# Optional native component compiler

Use this build tool when shared HTML layouts, repeated controls or generated accessibility references save maintenance work. Direct consumers can keep using the [native distribution](../README.md) as before. There is no compiler import, renderer, hydration step, client router or mandatory script in the UI package.

[Mappings and native output](compiler-components.md) · [Production benchmarks](compiler-benchmark.md) · [中文配置指南](compiler-optimization.zh-CN.md) · [Example sources](../compiler/examples/src/)

The [Rust compiler](compiler-rust.md) ([中文说明](compiler-rust.zh-CN.md)) uses SWC and the NetbaUI project packer for all 35 mappings. The [native build](compiler-rust.md#build-a-project-without-node) produces both the UI distribution and sites without Node.js. It also supports [embedding in Cargo](compiler-rust.md#embed-a-site-in-a-rust-application). The tutorial below uses the optional Node wrapper around that same executable.

For a published version, use `npm install -D @netba/ui` and `npx netbaui --version`. See [npm platform support](npm.md).

## Install from a private archive

Use Rustup with Rust 1.100.0, Node 24 and pnpm 12.4.1. Build the UI first in a clean checkout.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm pack --pack-destination ../
```

Package the executable for the consumer's build OS and CPU. Install the matching private archive as a development dependency in a separate application. The wrapper uses the bundled binary or the path in `NETBAUI_RS`. Browser imports work across platforms.

```sh
pnpm add -D --save-exact ../netba-ui-0.13.0.tgz
pnpm exec netbaui init
pnpm exec netbaui check
pnpm exec netbaui build
pnpm exec netbaui watch
```

Initialize only a new project. Commit the versioned archive or use a controlled artifact store, then commit the lockfile. Deploy just the application output. Use a new archive path for a changed candidate so dependency integrity is checked again.

For a [blank App Shell](app-shell.md#start-with-a-blank-workbench), use `pnpm exec netbaui init --template shell` in place of the plain `init` step above. Use `--template admin` for the [nine-page console](app-shell.md#create-an-admin-project). Both templates are built into the executable. Rebuild older private archives to include them.

## Build a two-page site

Start in a checkout with Node 24 and the pinned pnpm. The checkout provides the native assets in its own `dist/`. Use a separate directory for your project.

```sh
pnpm install --frozen-lockfile
pnpm build
cli="$PWD/compiler/src/cli.mjs"
mkdir field-guide
cd field-guide
node "$cli" init
mkdir src/layouts src/components
```

Keep the generated `netbaui.config.json`. Create `src/layouts/base.html` with a static title, a shared navigation fragment and two slots.

```html
<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>{{nb:title}}</title></head>
<body class="nb-body">
  <nb-include src="./nav.html"></nb-include>
  <main class="nb-container"><h1>{{nb:title}}</h1><nb-slot></nb-slot></main>
  <footer><nb-slot name="foot">Field guide</nb-slot></footer>
</body>
</html>
```

Create `src/layouts/nav.html`. Links point to the source pages from this fragment.

```html
<nb-menu label="Guide">
  <a class="nb-menu-item" href="../pages/index.html">Home</a>
  <a class="nb-menu-item" href="../pages/about.html">About</a>
</nb-menu>
```

Create `src/components/plot.html`.

```html
<nb-card title="{{nb:name}}">
  <nb-slot></nb-slot>
  <nb-slot name="footer">Available</nb-slot>
</nb-card>
```

Replace the starter `src/pages/index.html`.

```html
<nb-layout src="../layouts/base.html" title="Plots">
  <nb-use src="../components/plot.html" name="North">
    <p>12 ha</p>
    <nb-slot name="footer"><nb-tag>Tea</nb-tag></nb-slot>
  </nb-use>
  <nb-slot name="foot">Updated in June</nb-slot>
</nb-layout>
```

Add `src/pages/about.html` with an existing NetbaUI interaction.

```html
<nb-layout src="../layouts/base.html" title="About">
  <nb-button open="info">More</nb-button>
  <nb-dialog id="info" title="About this guide">
    <p>All plots are fictional.</p>
    <nb-button close>Done</nb-button>
  </nb-dialog>
</nb-layout>
```

Check, build, inspect and serve. Run the following commands from `field-guide/` in the same shell.

```sh
node "$cli" check
node "$cli" build
node "$cli" analyze
cat dist/index.html dist/about.html
node "$cli" dev
```

Open [Home](http://127.0.0.1:4177/), follow About, open the dialog and press Escape. Refresh after edits. Stop with Ctrl+C. To serve independently, point any ordinary static HTTP server at `field-guide/dist/`, for example `python3 -m http.server 8080 --bind 127.0.0.1 --directory dist`. Home loads a stylesheet only. About loads an interaction module. Production builds can share its generated path under `_netba/`. Development builds use `about.init.js` by default.

From the NetbaUI root, `pnpm build:compiler` builds the larger examples. Run `pnpm netbaui dev --config compiler/examples/netbaui.config.json`. Try [the lookup form](http://127.0.0.1:4177/), [handwritten controls](http://127.0.0.1:4177/native.html), [the static guide](http://127.0.0.1:4177/static/), [interactions](http://127.0.0.1:4177/interactive.html), [searchable selection](http://127.0.0.1:4177/select.html) and [Agri](http://127.0.0.1:4177/agri/). Agri uses fictional data and stores demonstration preferences in session storage. Copy the entire site, including sibling assets used by nested pages.

## CLI and configuration

Invoke `node "$cli"` in the project or `pnpm netbaui` in the checkout. A successful one-shot command exits 0. Invalid arguments, compilation and file errors exit 1. A watcher reports build errors and stays available for corrections.

| Command | Behavior |
| --- | --- |
| `init [directory] [--template minimal\|shell\|admin\|workshop]` | Create editable sources for a single page (default), a blank workbench, the complete console or a [mixed-mode site](workflow.md). See [App Shell setup](app-shell.md#create-an-admin-project) for directory and conflict handling. |
| `compile src/index.html -o dist/index.html` | Compile one document or fragment with its assets. Use a separate destination from a multi-page build. |
| `build` | Discover `.html`, `.htm` and `.nbhtml` entries under `pages` recursively and publish a complete project. |
| `check` | Validate the graph, generation and file ownership in memory. |
| `test` | Check the production plan and [static page diagnostics](workflow.md#local-development-and-delivery). Use `--json` for reports from test, check, compile, build and analyze. |
| `release DIRECTORY` | Build with a manifest, verify, then install a new directory. Add `--ssr FILE` for private route checks. |
| `analyze` | Perform the same checks and print expansion counts, shared types, per-page dependencies, asset reasons, script-free pages and bytes. |
| `watch` | Build, then watch the source tree. |
| `dev` | Watch and serve the output tree. Only `dev --reload` injects the refresh module. [Studio](https://github.com/sskycn/NetbaStudio/blob/main/docs/dev-studio.md) runs separately on a loopback port when installed and configured via NETBASTUDIO_BIN. Use `dev --no-studio` to disable it. |
| [`openapi`](https://github.com/sskycn/NetbaStudio/blob/main/docs/openapi-cli.md) | Requires Netba Studio. Preview pages and requests from local files or URLs. Add `--menu` for navigation, `--write` to apply, or `--check --json` in CI. Checks exit with 0 when clean, 2 for pending changes and 1 on error. |
| [`serve`](serve-cli.md) | Serve a completed `build --manifest` release. The alias `preview` accepts the same options. Use `--ssr FILE` to render templates with application data on selected routes. Add `--check` to validate without opening a port. |
| `--help`, `--version` | Display usage or the checkout version. |

Production commands use [maximum compression](#production-options) automatically. The development defaults below can be overridden by `netbaui.config.json` or a file selected with `--config FILE`. CLI flags take precedence. Project and CLI paths resolve from the JSON directory, or the working directory without a config. For an unconfigured single file outside `src`, its parent becomes the source root. Choose disjoint input and output trees.

```json
{
  "src": "src", "outDir": "dist", "pages": "pages",
  "layouts": "layouts", "components": "components", "assets": "assets",
  "base": "", "assetMode": "auto", "minify": false, "manual": false,
  "optimize": false, "htmlMode": "readable", "cssMode": "full", "jsMode": "modules", "styles": [],
  "maxCompress": false, "precompress": false, "inlineAssets": false,
  "strict": true, "manifest": false, "modules": [], "extra": [],
  "depth": 32, "maxBytes": 8388608, "host": "127.0.0.1", "port": 4177
}
```

`pages` resolves under `src`. The other source directory names describe the project organization and are checked for containment. They do not add search paths or trigger copying. Keep fragments outside the entry directory. Use `--src`, `--out-dir`, `--pages`, `--base /guide/`, `--asset-mode auto|full`, `--host` or `--port`. Boolean flags `--minify`, `--manual`, `--manifest` and `--strict` support `--no-…` overrides. Configure lists and limits in JSON. The config is data only.

## Composition and parsing

- Use [`.nbhtml` templates](ssr-templates.md) for request data, conditions and lists. See [SSG and CSR](workflow.md#per-page-rendering-and-navigation) for explicit static rendering modes. For SSR, set an explicit `base` and enable the manifest. The project compiler emits static `.html` previews and records the rendering steps in the manifest. Keep each output path unique. Templates retain explicit closing tags around dynamic regions. Single-file `compile` accepts static HTML only.
- A static page can be a document, fragment or a single `nb-layout` calling a full document. `nb-include` inserts a fragment in the caller's scope. `nb-use` creates a local scope with string parameters from its attributes other than `src`. Files resolve relative to the declaring file, must be regular local HTML under `src` and cannot use symlinks. No remote loading, computed paths or cycles.
- A direct `nb-slot name="…"` supplies content. Other children supply the default slot. Explicit default and direct content conflict. Outlets in the receiving file consume each name once, use fallback children when absent and reject duplicate or unconsumed inputs. Named outlets directly inside a card, modal or page header also select its structural region. Caller content keeps its original source paths. Use a plain wrapper if a nested built-in region needs independent ownership.
- `{{nb:name}}` uses a lowercase letter followed by lowercase letters, digits, underscores or hyphens. Values become text or attribute data in the AST, with HTML escaping on serialization. They cannot create markup. Static parameters cannot contain executable expressions or interpolate handler, style, script or directive paths. In ordinary HTML, `@` expressions pass through as text. Use trusted project sources and validate application URLs and data separately. This compiler preserves native code. Sanitize untrusted content separately.
- SWC parses HTML, decodes entities and supplies source locations. Expect normalized line endings and implied elements. Quoting and boolean attribute spelling depend on the selected HTML mode. Close every `nb-*` element, even `nb-input`. Native void elements retain HTML behavior. Use native cells and options in table and select contexts. Avoid nested forms, interactive children of buttons and block output inside paragraphs.
- Readable output retains comments, script and style text, SVG and whitespace according to HTML semantics. Use escaped examples in `pre` and `code`. Literal component children there are serialized as text. Native `textarea` is text. Native `template` contents stay inert and are outside asset analysis. Raw component tags in inert templates or SVG are rejected. Use a separate HTML conformance checker for general validation.
- Explicit IDs are reserved before generation. Deterministic `nb-N` IDs skip reserved values. On an isolated static page, maximum compression may shorten compiler-owned IDs and all generated associations. Generated associations include labels, help, errors, modal titles, triggers and tab panels. Use explicit IDs for stable external references across edits. Full strict documents reject dangling labels and supported ARIA references. Fragments warn about external references.

## Asset and initialization rules

The compiler inserts the selected UI stylesheet before author styles. Fragments get a leading link and any initialization script. Use `compileHTML` below for bare markup. Keep the normal reset opt-in. Full CSS includes all dynamic classes.

- `auto` emits direct imports for recognized interactions with an external ESM initializer. Multiple controls share the same native modules and instance registries. `full` uses `declarative.js` and `init(document)` for the supported declarative behaviors. Enhanced menus and application shells use their explicit factories. Pure static pages receive no initializer in either mode.
- `manual` suppresses generated initialization. Use it if the application already owns initialization or teardown. Do not also load an automatic bundle or run a second declarative scan. Generated bindings target a document lifetime. For replaceable subtrees use manual factories and their `destroy()` methods.
- `modules: ["select", "components/dialog"]` includes extra library entries for dynamic controls. `extra: ["assets/logo.svg", "scripts/lazy.js"]` includes project files relative to `src`. Inclusion alone does not execute a module. Add your own imports or markup.
- Local `href`, `src`, `srcset` and `poster` resolve at the declaring file. Entry links are remapped into the page tree. Asset paths mirror their position under `src`. Use forward slashes in references. On Windows the compiler converts native path separators when assigning logical names to sources, dependencies, manifests and outputs. URL encoding applies once per path segment. Queries and fragments survive. Empty base uses relative URLs. A configured prefix changes HTML references. Native imports and CSS resources remain relative to their files. Absolute web paths, URL schemes, fragment-only links and extensionless navigation routes are left to the application. No downloads. Use `base` in place of an HTML base element.
- SWC follows CSS `@import`, `url()`, image sets, static module imports, re-exports and literal dynamic imports. Use explicit relative filenames, `@netba/ui/…` modular entries or `@netba/options`. A module script can target `.js`, `.mjs`, `.ts` or `.mts`. TypeScript inputs become `.js` after type stripping. Check types separately.
- Inline module and CSS references resolve from the declaring fragment. Pages with CSP metadata, nonce or integrity attributes retain caller-managed inline content. For local resources marked with `integrity`, provide browser-ready files. TypeScript or package rewrites there would change the protected bytes. Supply explicit files for classic script dependencies, computed URLs, inert templates and server-generated paths.
- `@netba/options` references the current page's `*.options.js`. Use a dedicated entry script per such page to avoid conflicting rewrites of one shared file. Tables and searchable selects generate serializable options only. The application supplies data, validation, formatting, network calls, persistence and callbacks. See [farms.js](../compiler/examples/src/scripts/farms.js) and [select.js](../compiler/examples/src/scripts/select.js).

## Operation and diagnostics

`--manifest` writes `netbaui-manifest.json` with relative entries, dependencies, linked pages, components, interactions, file reasons, lengths and SHA-256 hashes. Totals count each resource once and exclude the report itself. The private sibling `.dist.netbaui-state.json` records output ownership even when the public report is disabled. Keep it with the build workspace. Deploy only public files.

The watcher debounces native recursive file events for 90 ms, serializes builds and queues edits that arrive during a build. It reuses pristine parsed trees, copies each before expansion and tracks HTML and transitive asset dependencies. A page edit does not re-expand its referrers. Removing an entry rechecks incoming links. New entries, renames and obsolete owned files are reconciled at publish time. A project build accepts a case-only page filename change after verifying the retired output. Two live names differing only in case still conflict. Use a project build for renames, since a single-file compile preserves unrelated outputs. Failed edits remain pending. The configuration file is also polled every 100 ms to catch atomic replacements. Changed settings reset the graph. Restart to rebind a host or port or after rebuilding the checkout’s UI distribution.

Edit application sources directly. Generated files can be replaced on rebuild, and manual changes to a tracked file will block publication until resolved. The compiler checks every destination, rejects collisions and edited outputs, stages changes beside the output and restores backups on ordinary publish errors. It only removes obsolete files whose saved hash still matches. A single-file compile retains other outputs. Use a dedicated destination per project, one writer at a time. There is no transaction across a machine crash or protection against concurrent filesystem mutation. After deliberately changing owned files, preserve your changes and build to a fresh directory.

Source diagnostics include a relative location, severity, code, excerpt and expansion chain where available. For example, `components/plot.html:2:3 error NB1003 Provide title on <nb-tab>` identifies the fragment to correct. Project-wide errors can use a project location.

| Codes | How to correct the issue |
| --- | --- |
| NB1001 | Correct the component name. Non-strict mode preserves unknown names with a warning. |
| NB1002–NB1004 | Check attributes, required values, explicit closing tags and permitted nesting. |
| NB2001–NB2003 | Supply missing files, break cycles or correct local paths and module names. |
| NB2004 | Reduce expansion. Each page has a source and output byte limit, a parameter expansion limit, 10,000 file visits, 200 HTML nesting levels per source and configurable include depth up to 128. |
| NB2005 | Check module or stylesheet syntax. |
| NB3001–NB3002 | Resolve duplicate IDs or export names, target types and dangling references. |
| NB4001–NB4003 | Supply missing parameters, correct slot ownership or move values out of executable contexts. |
| NB5001–NB5002 | Resolve ownership conflicts, path overlap or invalid configuration. |
| NB7001–NB7005 | Check the document language, title, viewport, image alternatives and button names in that order. |
| NB7006 | Provide an explicit or wrapping label, aria label, labelledby reference or title for the control. Placeholder and option text do not count. |
| NB7007 | Give a link with an href visible text or an accessible name. |
| NB7008 | During SSR release verification, add a public route for the linked template preview or change the link to a public URL. |
| NB7009 | Give an exposed iframe a title or an accessible name. |
| NB7010 | Give the first visible summary of a disclosure text or an accessible name. |
| NB7101 | Replace obsolete elements with standard HTML and CSS. |
| NB5003 | Install the Node package and compiler from the same build. Check or unset `NETBAUI_RS`, then restart the Node process. |

For automation, import `compileHTML(source, {cwd, filename})` or `project({cwd, config})` from `compiler/src/index.mjs`. The former returns `html`, `actions`, `options` and `warnings` without asset injection. The latter returns a configured builder. Await `build()` for a complete build, `build({check:true})` for validation or `build({changes:["pages/index.html"]})` with all changed source-relative names for incremental work. Results include `rebuilt`, `manifest` and `warnings`. Include both old and new names for moves. If the change set is uncertain, call `build()`. Await each build before starting another. Use `stats()` for graph counts. Call `dispose()` when finished to release builder caches. A disposed builder cannot be reused.

## Deployment and dependencies

Serve HTML as UTF-8, CSS as `text/css` and JS modules as `text/javascript` over HTTP. Preserve the tree and the configured base. For Rust applications, use the [Cargo adapter](compiler-rust.md#embed-a-site-in-a-rust-application) to include the actual output paths and encodings. For static hosts, negotiate Brotli and Gzip using the [deployment guide](compiler-rust.md#static-assets-and-http-delivery). Only site assets belong in the public directory.

## Production options

Shared JS uses `_netba/c/<hash>.js` when minified and `_netba/chunks/chunk-<hash>.js` otherwise. The hash is the first 12 lowercase hexadecimal digits of SHA-256 over the emitted bytes. A static host can cache these filenames as immutable when the deployment preserves them and keeps older chunks available to open pages. Revalidate stable entry scripts, styles and HTML. Do not apply this rule to every file in the directory.

Maximum compression can add [module preload hints](compiler-rust.md#share-javascript-across-pages) for large static imports of local entry modules. Lazy imports stay on demand.

Start with `pnpm build` in the checkout. Test in an independent destination.

```sh
pnpm netbaui build --config compiler/examples/netbaui.config.json --optimize --js-mode shared --out-dir "$PWD/test-results/optimized"
pnpm netbaui analyze --config compiler/examples/netbaui.config.json --optimize --css-mode page --out-dir "$PWD/test-results/by-page"
```

The CLI commands `build`, `compile`, `check` and `analyze` default to maximum compression when neither preset key is present. The Rust API offers `Project::production` for those defaults. The Node builder, `Project::open`, Cargo embedding, `dev` and `watch` retain development defaults unless configured. Either preset key, including an explicit false value, selects the caller's policy. CLI flags override their JSON counterparts and presets supply only missing fields.

| Option | Choices and impact |
| --- | --- |
| `--max-compress` | Enable minification, minimal HTML, shared JS, adaptive shared CSS and precompression. Use `--no-max-compress` to opt out. |
| `--optimize` | Enable minification, compact HTML and shared CSS. Leave JS modular unless explicitly changed. |
| `--html-mode` | `readable` preserves explicit markup. `compact` shortens safe attributes. `minimal` can omit optional tags. SWC optimizes eligible inline code, comments, simple SVG and attributes under maximum compression. |
| `--css-mode` | `full` loads the distribution. `shared` forces one union. `page` shares identical module selections. Without an explicit mode, maximum compression can extract a smaller static sheet when estimated cold visits justify the extra cached file. |
| `--js-mode` | `modules` retains files. `shared` combines compatible modules in evaluation order. The linker preserves public entry names, live bindings and lazy imports. Private chunks use content hashes. |
| `--precompress` | Write smaller Brotli and Gzip variants. With `--no-precompress` the packer uses fast Gzip estimates for size decisions. |
| `inlineAssets` in JSON | Set to `true` only when CSP allows image data URLs. Eligible unique raster images up to 4 KiB are inlined when estimated transfer costs fall. |

CSS selection follows the [UI stylesheet](../src/netbaui.css) in cascade order. For sheets used only by statically known pages, maximum compression can prune impossible selectors and unreachable custom properties, including transitive references and fallbacks. Application styles and reusable distribution styles keep their selectors. Public classes, token names, authored IDs, JS property names and entry exports remain stable.

Scripts, event attributes, native templates, recognized templating in class names and explicit JS entries trigger a conservative full fallback. An unrecognized NetbaUI class family also forces full CSS. To take responsibility for dynamic classes, set a nonempty JSON `styles` list such as `["advanced","data","feedback"]` covering **all** modules needed by your application code. The list supplements detected classes and overrides the script/template fallback. For arbitrary runtime content, use full CSS. The accepted names are `foundation layout button link divider controls field card status table modal floating disclosure feedback data form advanced application pages`. Inspect the selected sets or fallback in `analyze`. Rebuild the checkout before using changed UI sources.

For shared JS, use explicit relative imports. Graphs containing non-`.js` output paths, cycles, top-level `await`, `import.meta` or local imports with query or fragment suffixes stay modular. Keep `modules` for order-sensitive side effects or code that depends on original module locations. Register dynamic entry points with `extra` or `modules`. Pure static pages still get no generated script. See [the benchmark](compiler-benchmark.md) for measured trade-offs.

Local `<link rel="modulepreload">` and module scripts resolve to the same output URL, including when the source is TypeScript. Multiple URLs for the same entry in one document, such as `app.js?one` and `app.js?two`, keep the graph modular. Each entry runs separately while a shared dependency initializes once. A single versioned script URL on each page can still be linked. Readable JavaScript with a UTF-8 BOM keeps its original byte order mark when local imports are rewritten.
