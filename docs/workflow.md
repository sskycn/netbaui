# NetbaUI development workflow

[简体中文](workflow.zh-CN.md) · [Native CLI](compiler-rust.md) · [API index](public-api.md)

The [26 follow-up checks, scope and results](workflow-increments.md) cover cross-process builds, handwritten pages, pagination and static deployment.

NetbaUI is a Rust and native Web toolkit for creating, designing, integrating, optimizing, testing and shipping front ends. A project can use just CSS, add individual browser modules, or use the native toolchain. The application supplies its API, access policy and business logic.

Read the [0.12.0 review and 0.13.0 verification](audit-0.12.0.md) for the historical checklist, measured costs and open work.

## Historical baseline and acceptance checklist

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

- UI (`src/`) owns browser CSS, optional ESM and declarations. The package root resolves to CSS. No CLI, framework, fetch or application state is required by the root.
- Compiler paths below refer to the [NetbaCLI workspace](https://github.com/sskycn/netbacli).
- Compiler core (`compiler/rust/src/lib.rs`) uses SWC HTML parsing, composition (`compiler/rust/src/compose.rs`) and component expansion (`compiler/rust/src/components/`). The default Rust feature set has no HTTP server or JS linker.
- Project (`compiler/rust/src/project/mod.rs`) adds configuration, the source graph and publication. The bundler is the existing assets, transform, chunks, styles, pack, compression and output modules. Only successful builds replace the graph. Ownership checks guard files in the output tree.
- Renderer (`compiler/rust/src/project/ssr/`) validates typed operations against packed HTML. Serve (`src/ui/serve/`) verifies a release without requiring sources or installed UI assets. The private route file belongs outside the output directory.
- [Netba Studio](https://github.com/sskycn/NetbaStudio) owns the local editor and interactive review. The CLI owns OpenAPI generation and staging. It consumes the [public SDK](sdk.md). Application preview and the editor use different listeners.
- [Netba CLI](https://github.com/sskycn/netbacli) provides all commands. Keep `netba` and its matching `ui/` directory together on PATH. Use `netba ui dev` for preview and `netba studio dev` with the separately installed Studio host for visual editing. The npm package ships browser assets and a programmatic Node adapter without a CLI.

Use a single [project configuration](compiler.md#cli-and-configuration). Keep page entries, reusable layouts, local components, scripts and assets under the source root. Keep generated files separate from project-owned entry modules. Always publish to a separate output directory. Studio metadata and private routes are independent of public site assets.

## Baseline measurements

On macOS arm64 the native production analyzer on `compiler/examples/netbaui.config.json` counted 11 pages, four script-free, 143,756 identity bytes, 46,428 with Brotli and 53,673 with Gzip including fallback. These are unique site files excluding the manifest, not bytes for a single navigation.

## Project reports

Use `netba ui check --json`, `test --json`, `analyze --json`, `build --json` or `compile src/pages/index.html --json`. Success writes one JSON object with `manifest`, `rebuilt` and `warnings` on stdout. Project failure writes `{"error":{…}}` and exits 1. Read `code`, `severity`, `file`, one-based `line` and UTF-16 `column`, and `message` for diagnostics. Argument errors still go to stderr. Check and analyze leave the output directory untouched. The CLI adapter forwards these options. OpenAPI retains its own sync report.

The compiler and server share configuration loading, CLI overrides and base validation. Studio takes its directories from the same configuration snapshot as the project. Dev and release decode one URL segment at a time and use the same directory indexes. The Rust workspace keeps the Brotli dependency and its streaming comparison in the encoding crate. Run `node ../netbacli/scripts/test-ui.mjs .` to include its tests.

## Per-page rendering and navigation

Copy [the workshop](workflow-example/) into an empty directory. Run `netba ui build` and `netba ui serve`. Open the printed URL. The [schedule](workflow-example/src/pages/index.nbhtml) uses a build-time model, the [counter](workflow-example/src/pages/counter.nbhtml) loads one browser module, and [404](workflow-example/src/pages/errors/404.html) is plain HTML.

| Front Matter | Data and output |
| --- | --- |
| `render: ssg` | Read an optional `model: ../data/sessions.json` relative to the page. The model must be a JSON object under src, within maxBytes, without symlinks. Default to an empty object. Evaluate escaped expressions, conditions and loops during the build. The JSON is a dependency, only rendered values reach HTML. Never put sensitive fields in public content |
| `render: ssr` or omitted on .nbhtml | Use the [private route file](serve-cli.md) for named parameters, allowed query keys and one upstream GET per request. Set base and manifest. Only these pages get public render plans. Static hosting shows the preview |
| `render: csr` | Supply a static shell with a module script and src. Use static Page fields in the shell. The caller's JS or TS module owns browser data and DOM updates. No automatic hydration |
| .html or .htm | Retain existing HTML and component behavior |

Use `title`, `lang`, `section` and `description` with `@Page.title` in text and `{{nb:description}}` in a layout attribute. Existing slots, local components, native navigation and [expression limits](ssr-templates.md) apply. Link to a static template using its source name or output .html path. For a dynamic route link to its public URL under the mount point, as in the [farm guide](serve-example/src/pages/index.html). Routes and upstream URLs stay outside Front Matter.

For custom errors set a nonempty base such as `/` so asset links work at any depth. Add static pages under `pages/errors/` named `404.html`, `403.html`, `502.html`, `503.html` or `504.html`. Dev displays the 404 for missing files. Serve uses the corresponding published file for missing paths and upstream errors, preserving status and no-store. Configure equivalent mappings on third-party static hosts. Keep output outside source control.

The initial workshop measured 1,405 HTML bytes and 1,021 JS bytes with the optional state module in production. The schedule and error document load no scripts. Changing an SSG model invalidates only its consumers. A model-only change reuses the compiled template and renders again. When the JSON also appears as a linked asset, that page goes through asset compilation too. Consecutive consumers can share the last parsed model within a build. No parsed data survives the build. Invalid JSON, missing fields or a render limit fail the build before publication. The manifest adds an optional `render` on pages with an explicit mode. Existing .nbhtml defaults and SSR plan version 2 are unchanged. Rebuild and serve mixed sites with the same updated CLI.

## Optional state and requests

Use a native event to announce an action. Share a local value when several controls need the same current state. See the [counter](workflow-example/src/scripts/counter.ts) for a complete example. Neither module runs on import.

- Import `createState` from `@netba/ui/state`. Read the initial value with `get()`. `set(value)` returns false for an Object.is match. Replace objects to signal a change. `subscribe(callback, { signal })` listens to subsequent changes synchronously and returns an unsubscribe function. The options and signal are optional. Abort the signal on unmount or call the returned function. `destroy()` releases subscribers and the current value. Further use throws. Repeated destruction is safe.
- Import `createResource` from `@netba/ui/resource`. Supply an asynchronous loader accepting a key and `{ signal }`. `read(key)` returns a promise. Same-key pending calls share it. A new key aborts the previous read. Forward the signal to your adapter. An adapter that ignores cancellation can delay the rejected promise, but its result cannot replace newer data. Handle rejection, including AbortError. A failed request can be retried immediately.
- `get()` and `subscribe()` expose idle, loading, ready with data or error with the exception. Only the most recent successful key can be reused. Set `{ maxAge: 30000 }` for 30 seconds. The default is zero. Compare keys by identity. `clear()` cancels work and resets to idle. `destroy()` cancels and releases the view. Scope resources to one owner, clear on access changes, and keep credentials and sensitive data out of state. No persistence or global store is involved.
- Bind plain text with textContent, use a labelled output or role=status and keep form validation and pagination in the [form](forms.md) and [table](data.md) controllers. The modules add no styles, attributes or keyboard handling.

```js
import { createResource } from '@netba/ui/resource';

export function connect(output, load) {
  const data = createResource(load, { maxAge: 30000 });
  data.subscribe(view => {
    output.textContent = view.status === 'ready' ? String(view.data) : view.status;
  });
  return data;
}
```

[OpenAPI generation](https://github.com/sskycn/NetbaStudio/blob/main/docs/openapi-cli.md) writes a type-only sibling for each page. For example, import `Row` and `Operations` with `import type { Row, Operations } from './generated/projects.types.js'`. Use `Operations['createProject']['body']` or `Operations['listProjects']['query']`. The result describes the mapped rows or detail fields after the adapter unwraps the response. Mutations have an unknown result. Types cover the supported flat fields, enum values, nullable values and required properties. Runtime validation remains necessary. The type files follow the same manual-edit conflict checks and stay out of production.

## Per-page transfer and incremental work

Run `netba ui analyze --json`. Each `transfer` entry counts one HTML file plus distinct manifest asset URLs. The identity, brotli and gzip columns count body bytes including fallback. Lazy modules and explicit extras count even if a visitor skips them. External traffic, headers, dynamic API responses and the private SSR configuration are excluded. The report measures the static preview for an SSR page. No analysis code is shipped.

On macOS arm64, Rust 1.100.0, `pnpm benchmark:compiler:rust` changed one model in a 200-page SSG project in **1.30 ms** median over five edits, down from **9.51 ms** before reusing packed template output. The benchmark compares the resulting manifest to a clean build. Cached HTML requires both an unchanged dependency node and an identical packed hash, including rewritten CSS and chunk URLs. The graph retains at most maxBytes of additional template output per generation. Single-use builds retain none.

Run `pnpm build` and `pnpm benchmark:workflow` in the checkout. Chromium 141.0.7390.37 on loopback measured these medians across five fresh browser contexts. The script checks measured encoded body bytes against the Brotli report.

| Page | Requests | Body bytes | JS bytes | Load event end | 1,000 synthetic clicks |
| --- | ---: | ---: | ---: | ---: | ---: |
| Schedule | 2 | 768 | 0 | 3.9 ms | — |
| Counter | 3 | 7,687 | 443 | 5.3 ms | 1.6 ms |

These observations depend on hardware, caching and network conditions. The click loop includes synchronous dispatch and text changes, excluding paint. Use deployment measurements for performance budgets.

## Local development and delivery

With the extracted native tool on PATH, run these commands from a writable directory. Stop the development server with Ctrl+C before running the checks.

```sh
netba ui init site --template workshop
cd site
netba ui dev --reload
netba ui check
netba ui test --json
netba ui analyze
netba ui build --manifest
netba ui preview --check
netba ui release site-v1
netba ui preview --out-dir site-v1
```

Open the printed /workshop/ URL. The default dev response uses the built files unchanged. With `--reload`, the development server adds an external module only to HTML responses. Each visible page sends its current revision with a long-poll GET. The server answers on a relevant successful publication or after a 20-second lease. A stale revision gets an immediate reply, so a missed edit is picked up on reconnect. Plain revision requests still return immediately. Each page follows its own HTML and published assets, including shared files and transitive imports. Editing only a linked destination leaves the current page and form input intact. CSS-only changes stage replacements for enabled same-origin stylesheets. The old set stays active until all replacements load. A failed or timed-out replacement keeps the old revision and retries after 500 ms. Other changes to the page reload the document. Invalid builds keep the last good revision. The script stops on page hide. Reserve `_netbaui/reload.js` and `_netbaui/revision` under the base while using this option. A restrictive project CSP may block the script or its requests. Restart when changing the listener and open the new URL after changing the base.

`test` performs the production check without publishing. For SSG it checks the final HTML after model substitution, including only the branches and loop iterations that produced markup. Repeated findings point to one source location in the original page, layout or component. SSR checks all potential branches because the request data is unknown. CSR checks the static shell without executing scripts. The checks inspect expanded HTML for missing language, title, mobile viewport, image alternatives, likely unnamed buttons, fields and links, and obsolete elements. In JSON mode read `warnings` even on exit 1. NB7001–NB7007 and NB7101 make this command fail. Ordinary `check` stays compatible. These heuristics cannot validate JavaScript-generated markup, resolve every accessible name, assess contrast or guarantee browser support. Exercise keyboard paths, screen readers and real target engines.

`test` also flags exposed frames without a title or accessible name (NB7009) and empty disclosure summaries without a name (NB7010). The structural checks skip hidden subtrees for these rules. `check` and `build` keep their existing behavior.

`preview` is an alias for the read-only [serve command](serve-cli.md). `release DIRECTORY` builds from source with a manifest into temporary storage under an existing parent, verifies it with the same loader, then installs it at a **new** path relative to the configuration. It leaves dist and earlier releases alone. Do not pass --out-dir, --no-manifest or listener flags to release. It performs no upload. Run test first in CI and select a new directory for each version.

- For static hosting, deploy public assets with the configured base and [encoding negotiation](compiler-rust.md#static-assets-and-http-delivery). Keep the manifest private. Ensure error documents retain their status.
- For standalone SSR, use `netba ui release site-v1 --ssr netbaui.ssr.json`, then `netba ui serve --out-dir site-v1 --ssr netbaui.ssr.json`. Keep the manifest with the site for the loader. Keep routes and the origin variable private. Verification checks settings and files without calling the upstream. Exercise a real route before switching traffic.
- For a Rust host, use [Cargo embed](compiler-rust.md#embed-a-site-in-a-rust-application). The [optional NetbaServer example](../compiler/examples/cargo/netbaserver.rs) implements a host module over the generated table. Use the example build.rs, web/ and configuration in a host crate with NetbaServer 0.1, bytes 1 and http 1. Copy the module to src/website.rs, declare `mod website;`, call `registry.register(website::Website)?;` before planning and set the instance module to website with an HTTP or HTTPS endpoint. The sample serves GET and HEAD at the configured `base` (default `/`) and exact ASCII paths. It uses `site::BASE` and `site::select_encoding` from a matching compiler. It negotiates available precompressed assets, sets `Vary: Accept-Encoding` and returns 406 when no representation is acceptable. No URL outside the mount is served. The host owns policy and API routes. For dynamic rendering, point the private SSR origin at the application's HTTP endpoint.

On the same macOS host with PATH empty and an explicit tool path, five warm executions of the three-page workshop after one warmup measured 44.87 ms median for check, 45.01 ms for test, 44.88 ms for build with a manifest and 47.49 ms for a new verified release. These times include process startup.

## Upgrading to 0.12.0

1. Keep the previous release, its matching compiler and a source snapshot. Save hand edits first. The UI package is private. Verify the archive checksum and extract it in a fresh directory. Keep the executable beside its ui/ folder. Use the same version for the optional Node package and CI. Check `netba ui --version` and the NETBA_BIN override before rebuilding.
2. Keep native HTML, existing CSS classes, controller imports and project settings. The independent state and resource modules are opt-in. Standard templates still default to SSR. Projects using the earlier data-nb-ssr placeholders must [migrate to .nbhtml](ssr-templates.md). Keep route files private. Rebuild with an explicit base and manifest for SSR.
3. Rust consumers constructing PageRecord literals must add `render: None`. Manifest readers should accept the optional render field. The render plan stays at v2, private routes at v1 and the Node bridge at protocol 1 with a matching package version. A mismatched tool, UI or release must be replaced or rebuilt. Do not edit version strings in the manifest.
4. Upgrade all Studio and CI clients before sharing new editor metadata. Run `netba studio openapi --batch netbaui.openapi.json` to review a configured batch. Check new generated declarations and existing local edits before adding --write. Resolve any ownership conflict in the source project. Keep hand-authored adapters and pages outside generated files. Use --check in CI after review.
5. Run check, test and analyze. Release to a new path, preview it and exercise routes and API calls. Keep the old tool, source and output as a set for rollback. Inspect the [API inventory](public-api.md) before adopting internal wildcard paths or changing controller lifecycles. Changes to supported entry points require compatibility tests, inventory review and migration notes.

The optional host example was checked on loopback with NetbaServer 0.1 at `4c4c414` and its pinned NetbaRuntime at `7769724`. GET / and HEAD /index.html returned 200, a missing path returned 404 and POST / returned 405. No external service configuration was changed.

## 0.12.0 verification record

The following checks used macOS arm64, Rust 1.100.0 and Node 24.22.3 for contributor scripts. Repeat the checks on each target host before distributing its archive.

| Stage | Evidence |
| --- | --- |
| Engineering | Both Rust feature sets passed. 701 compatibility cases matched in exact and minimal modes. The 11-page baseline matched byte for byte, including encoded files. Only the manifest version changed. |
| Pages | The mixed-mode fixture exercised a shared prefix, dynamic data, script-free HTML, escaping and HTTP errors. The workshop navigated from a zero-script page to one client entry. |
| Data | State reentrancy, cancellation, caching, errors, teardown and ownership checks passed. Generated and packaged types were checked with TypeScript. |
| Studio | Drag, keyboard reorder, responsive preview, source edits, history and managed-file conflicts were exercised in Chromium and WebKit. |
| Optimization | The incremental fixture matched a clean build. Chromium encoded lengths matched the per-page report above. |
| Delivery | An extracted archive with empty PATH generated all project variants. The packaged workshop passed test, release and preview verification. Invalid private routes left no release. Offline Cargo embedding and the optional host smoke test passed. |
| Compatibility | The old 0.11.1 shell rebuilt and verified on 0.12.0. Version mismatches were rejected. NodeNext and Bundler consumers passed. The clean consumer reproduced 181 files, 24 standalone entries and 38 controller contracts. |

See [development checks](development.md) for commands. The [second performance review](native-performance.md) covers Chromium and WebKit on macOS and Firefox on Linux. Static diagnostics and browser automation do not certify screen-reader or hardware compatibility.

## NetbaServer

To repeat the optional host integration test, use a source checkout, the same contributor tools as the Rust tests, an extracted native package and a local NetbaServer 0.1 checkout with its Cargo dependencies available. From the NetbaUI repository root run the following command.

```sh
NETBA_BIN=/path/to/netba node scripts/review/netbaserver.mjs /path/to/netbaserver
```

The script uses the checkout's current example adapter with the specified compiler. It creates a temporary Cargo project, embeds Fleetdesk, checks response lengths on the wire and runs the standalone renderer against a loopback NetbaServer API fixture. No production endpoints are used. When upgrading an existing host, copy the updated `example/netbaserver.rs` and rebuild it. The runtime needs the same byte view for HEAD and GET to compute the correct length.
