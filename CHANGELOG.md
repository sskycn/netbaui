# NetbaUI changes and compatibility

This is the release history for the private `@netba/ui` package. Each version lists relevant changes and upgrade steps. The [API index](docs/public-api.md) describes current behavior. Earlier reviews and measurements describe their own snapshots.

## Unreleased

- Breaking change for command-line users. Install [Netba CLI](https://github.com/sskycn/netbacli) and replace `netbaui` or `netbaui-rs` with `netba ui`. Use `netba studio dev` to open the editor. The Rust SDK is a library and the portable npm package no longer installs binaries. The Node adapter uses `NETBA_BIN` or PATH.

- [Native build analysis](docs/compiler-rust.md#feature-and-name-optimization) adds `build --analyze` with text and JSON output. The minified linker can isolate independent module groups, trace forwarded Table factories and propagate constants through named re-exports and static property reads.
- Pages can opt into shared private names across local CSS and simple DOM scripts. The packer ranks eager hints by transfer cost and retries individual images. See [real-site measurements and CI budgets](docs/graph-packing.md).

- The native [deep publication check](docs/compiler-rust.md#verify-a-publication) verifies final static edges, managed bytes and individual compressed variants without modifying output.
- The shared linker tracks primitive exports and direct controller handles. Closed Table, Select and Form configurations can omit unused features. Projects can explicitly [mark private identifiers](docs/compiler-rust.md#feature-and-name-optimization). See [measurements and tradeoffs](docs/feature-packing.md).
- [Form records](docs/forms.md) preserve disabled radio selections on direct replay. Obsolete submit callbacks and validators release locks without raising errors against newer data.

- The [project packer](docs/compiler-rust.md#static-assets-and-http-delivery) keeps shared URLs reachable through CSS, modules, preloads and markup. It verifies planned outputs, detects animated image formats from container structures and reuses contextual input fingerprints after restart.
- SWC tracks bounded class expressions and can omit the schema renderer for verified native form pages. See the [native build and transfer comparison](docs/packing-review.md).
- [Forms](docs/forms.md) replay compact records across disabled positions, preserve duplicate selections and reject stale asynchronous results. Tables recheck the active request after reading a remote page, before correcting the current query.

- [Offline project upgrades](docs/compiler-rust.md#upgrade-a-generated-project-offline) use saved API page mappings, reviewed hashes and local rollback snapshots. Existing projects should ignore `.netbaui/upgrades/`. Keep old native kits and project backups.
- [Studio](docs/dev-studio.md) adds nested component insertion and form properties in handwritten pages. Single and batch API designs gain drag ordering, keyboard controls and independent undo histories. Optional namespaced success events carry only the operation ID.
- Generated lists now respect positive integer page sizes from supported OpenAPI limits, enumerations and defaults. Regenerate using a matching CLI before sharing new Studio metadata. The UI library API stays unchanged.
- Restart verification and publication compare large files in bounded chunks. The existing ownership journal and content checks remain compatible.

- Multi-page builds can reuse a verified dependency graph and linked JS after restarting. This works with or without a public manifest. Keep the existing output journal private. A verified cache hit reports `rebuilt: []`. Audits still compile for accurate source locations.
- [Studio](docs/dev-studio.md) can edit handwritten entry pages in place after review. Text, component parameters, supported click targets, adjacent block moves, undo and redo share a source draft. Concurrent edits prevent a stale write. Ordinary HTML builds preserve an initial UTF-8 BOM.
- [OpenAPI lists](docs/openapi-cli.md#choose-a-list-protocol) add zero-based, offset, sequential and opaque cursor paging, plus a mapped `ListResponse` type. Review generated changes before writing. Upgrade both CLI and Studio before using the optional mapping keys. Existing configurations keep working.
- Native [static deployment](docs/serve-cli.md#deploy-static-files-over-ssh) supports a local plan, explicit SSH activation and verified rollback on a dedicated Linux host. Release creation stays local. See the [remaining checklist](docs/workflow-increments.md).

- `netbaui-rs studio DIRECTORY` creates and opens independent local projects. Static page editing adds subheadings, quotations and code. Theme edits now support undo and redo.
- Native release and preview verification accept `--json`. Studio and OpenAPI retain their previous error text and add source diagnostics.
- SSG and SSR support quoted labels on native elements. Rebuild and serve new attribute bindings with the same kit. `test` adds NB7009 and NB7010 for unnamed frames and disclosure summaries.
- OpenAPI recognizes nested response envelopes and warns about unresolved cursor mappings. Review `openapi --json` before regenerating.
- Multi-page builds can reuse verified Brotli and Gzip pairs after a restart. The NetbaServer example uses the compiled base and negotiates encodings. macOS watch filters old startup events. See the [verification record and upgrade checks](docs/workflow-progress.md).

- The native compiler limits simultaneous encoder buffers, retains compact linked inputs and compares compression candidates by size. Eligible HTML pages can preload large static imports. The [third performance review](docs/performance-round3.md) reports peak memory, transfer sizes, load time and first paint.
- Fleetdesk declares its runtime CSS groups. Automatic CSS grouping can still isolate script-free pages in mixed sites. Studio omits unused detail input settings from newly generated page modules. Existing projects need no configuration or API changes.

- The native builder overlaps independent encoding trials and staging writes. Retained builds reuse matching linked chunks and verified UI inputs. See the [second performance review](docs/native-performance.md) for timings, memory and transfer measurements.
- Visible pages using `dev --reload` now wait for a relevant publication and renew idle requests every 20 seconds. Ordinary version probes still return immediately. Production HTML is unaffected.
- Studio omits redundant control settings and pagination controls from the generated resource descriptors. Existing files keep working. Review `openapi --json` before applying a sync to obtain the smaller modules. Request adapters, types and saved field definitions keep their existing contracts.

- `test` now checks the rendered SSG document and reports each repeated issue at its original location. SSR keeps checking every branch and CSR checks the static shell. A previously missed empty name can now fail `test`.
- `dev --reload` follows each page’s published dependencies. It keeps the previous styles on a failed CSS request and retries without a further edit.
- OpenAPI indexes operation IDs and routes. Studio reviews cascading dictionary removals and blocks incompatible linked GET parameter mappings before writing. Recheck affected dictionaries in the proposed changes.
- Model-only edits reuse compiled templates. Project builds borrow cached assets, share adjacent model reads and avoid redundant ownership maps. No project configuration or release format changes are required. See the [review and measurements](docs/quality-review.md).

## 0.13.0

- The optional NetbaServer example preserves the GET length on HEAD without sending the body. Copy the updated `example/netbaserver.rs` into existing hosts and rebuild them.
- The private native kit includes Fleetdesk, a six-page operations project first built with the original 0.12.0 archive. Its source, fictional data and HTTP adapter stay out of unrelated builds.
- Front Matter accepts `section` for App Shell navigation. Local stylesheet links now allow script-free pages to use smaller UI stylesheets. Table action buttons keep the menu icon on one line.
- OpenAPI generates standalone `<slug>.requests.js` modules with TypeScript declarations. Review the first sync with the new compiler, including new files and the shared filter reset control. Studio lists compiled pages without replacing editor drafts.
- `test` checks unnamed controls and links. Verifying a private SSR release now rejects links to previews that will disappear. Existing serving behavior is unchanged. Rebuild using a matched compiler and UI. See the [audit and migration notes](docs/audit-0.12.0.md).

## 0.12.0

- [Upgrade the native tool and UI together](docs/workflow.md#upgrading-to-0120). This private release adds the workshop starter, `test`, `preview`, `release DIRECTORY`, opt-in `dev --reload` and structured project reports. The Node adapter forwards these commands.
- [Mix SSG, SSR and CSR](docs/workflow.md#per-page-rendering-and-navigation) with local build data, page descriptions and custom errors. For Rust struct literals add `render: None` to PageRecord. Incremental builds reuse verified template output. Analyze reports per-page transfer including lazy assets.
- Import [state and asynchronous resources](docs/workflow.md#optional-state-and-requests) independently. OpenAPI sync adds owned type declarations alongside request modules. Existing handwritten files are protected.
- [Compose static pages](docs/dev-studio.md#compose-a-static-page) in Studio with drag and keyboard controls, code view, undo and redo. Review the diff before applying. Keep manually maintained pages separate.


- [Studio dictionaries](docs/dev-studio.md#dictionaries-and-related-apis) map enum labels, load related GET lists and link parent and child selects across generated pages' columns, filters, details and forms. Compatible bindings survive OpenAPI sync. The generated `_lookups.js` helper loads only on pages using dictionaries.
- [Studio page design](docs/dev-studio.md#design-generated-pages) configures columns, filters, form fields and action buttons in single-page and batch previews. Sync keeps compatible settings and reports unsupported control or format changes. Upgrade the CLI locally and in CI before sharing new `.netbaui/studio.json` fields. Review the shared `resource.js` update on first sync.
- [Studio's batch editor](docs/dev-studio.md#edit-a-batch-visually) opens and creates `netbaui.openapi.json`. Review the manifest alone or sync it with generated pages, requests and missing menu links. Upgrade local and CI tools before using the new optional page fields `menu` and `menuTitle`.
- [`netbaui serve`](docs/serve-cli.md) and `netbaui-rs serve` serve manifest-listed files and optionally render selected pages with `--ssr FILE`. Use [`.nbhtml` templates](docs/ssr-templates.md) for YAML Front Matter, layouts, escaped text, conditions and loops. **Breaking change for SSR** — replace `data-nb-ssr` bindings and rebuild with an explicit `base` and `--manifest`. The server accepts v2 SSR manifests and retains v1 private route files. Ordinary HTML stays static.
- [`netbaui openapi`](docs/openapi-cli.md) and `netbaui-rs openapi` generate and sync pages, menus and request modules from multiple local or remote JSON and YAML documents. Preview by default, apply with `--write` and check for drift with `--check --json`. Studio and the CLI share the saved mappings.
- [NetbaUI Studio](docs/dev-studio.md) imports OpenAPI 3.0, 3.1 and Swagger 2.0 from HTTP(S) URLs and local JSON or YAML files. Sync a saved page and optionally other pages from the same URL. Review field, route and request changes before applying them together. Existing file mappings can switch to a URL without recreating the page.
- Upgrade the team’s CLI before sharing updated `.netbaui/studio.json` files. Older editors reject the new optional page fields. Application builds are unaffected.

## 0.11.1

- TreeSelect restores previously resolved IDs when children arrive. Disabled or ineligible nodes drop out and other unresolved IDs survive. The disabled setting now controls the native select, popup and submission together.
- Form evaluates upload conditions, dirty state and dependent rules against the final accepted files. Local tables remove disabled cross-page selections on refresh. Internal radio groups keep native keyboard navigation and stay out of surrounding forms.
- App Shell buttons and selected active options have visible keyboard focus in light, dark and forced colors. The optional [RepeatField type](docs/typescript.md#repeated-fields) checks the native field subset.
- Shared builds preserve module identity across entry URL variants. Local module preloads use the final JavaScript URL. UTF-8 byte order marks no longer shift source edits or diagnostics.
- Private archives exclude generated sites and state, include runnable compiler examples and check all packaged Markdown links. CI exercises macOS file watching and compares portable files in both archives across macOS, Linux and Windows.

**Compatibility.** Rebuild the private package and native compiler together for each build host. The public browser entry points are unchanged. Map table keys to named form fields explicitly if needed. Existing Repeat options still compile. Use native controls and static constraints for repeated rows. Multiple URLs for one entry in a document can produce more files to keep dependency initialization correct.

## 0.11.0

- `netbaui dev` and `netbaui-rs dev` now open a separate loopback listener for [NetbaUI Studio](docs/dev-studio.md). Preview themes and operations from a local OpenAPI or Swagger JSON file and review the generated source before applying. Pass `--no-studio` to serve only the application.

- The Node wrapper checks the native compiler's version and bridge protocol before running commands, creating builders or staging a binary. A mismatched pair reports `NB5003`. Rebuild both packages from the same revision and update or clear `NETBAUI_RS`. The private package and native archives have a new version to distinguish them from 0.10.0.
- The Node source watcher on macOS now reconciles atomic saves during its first build and handles rename events that name only the temporary file.
- The Windows x64 CI job builds the native executable and private package, checks the extracted distribution, runs an offline installation and embeds the example with Cargo.

- Start a [blank App Shell](docs/app-shell.md#start-with-a-blank-workbench) with `netbaui init my-app --template shell` or `netbaui-rs init my-app --template shell`. It includes responsive navigation, a theme picker and one empty workbench.
- Create an editable [admin App Shell](docs/app-shell.md#create-an-admin-project) with `netbaui init --template admin` or `netbaui-rs init --template admin`. Both accept an optional project directory. Bare `init` still creates a single page. Rebuild existing CLI packages to include the template.
- Production commands now default to maximum compression. Use `--no-max-compress` for the previous defaults or choose explicit [settings](docs/compiler.md#production-options). The Node API and development commands keep their original defaults.
- The [native build](docs/compiler-rust.md#build-a-project-without-node) uses Rust, SWC and the NetbaUI asset packer. It supports TypeScript modules, static CSS pruning, shared native modules, image reuse and Gzip alongside Brotli, including in Cargo builds.
- The optional Node wrapper uses a matching platform executable. Rebuild private archives on the target build host. No compiler peers are required. See the [paired benchmark](docs/compiler-benchmark.md) before choosing a stylesheet policy.

**Compatibility.** The browser API is unchanged. Keep each host's private tarball in its own directory, including in caches. The optional compiler is platform-specific. Hosts using long-lived caching for shared JS should recognize both [hashed chunk paths](docs/compiler.md#production-options). Revalidate HTML and stable entry URLs on each deployment.

## 0.10.0

- The [Rust compiler](docs/compiler-rust.md) can initialize, watch and preview projects, share stylesheets and ES modules across pages, reuse unchanged work and precompress static assets with Brotli.
- Run `pnpm pack:compiler` to create a separate archive for the build host. It includes the matching UI files and an offline Cargo example. The checksum is written alongside the archive. See the [application measurements](docs/performance.md#native-build-and-application-check-in-0100).
- The Rust-only [`embed` command](docs/compiler-rust.md#embed-a-site-in-a-rust-application) generates a searchable asset table in Cargo's `OUT_DIR`. No additional application or browser dependency is required.

**Compatibility.** The 0.9.1 browser modules, stylesheets, declarations and package exports are unchanged. Existing Node builds still work. Keep the native executable with the matching `ui/` directory. Use a binary for the build host even when cross-compiling. The application owns URL routing and encoding negotiation. Keep uncompressed files available for clients that need them.

## 0.9.1

- Form acceptance cancels lazy cascader writes. Visible select controls follow conditional required states. Form snapshot array types reflect the frozen values passed to callbacks.
- Tree refresh drops disabled and ineligible selections. Concurrent expansions share the result, including cancellation. Select search settings and upload constraints now follow updates.
- The Node and Rust project compilers accept case-only page renames on a project build while checking ownership and protecting edited files. The private archive includes the documentation and examples linked by both READMEs and the TypeScript guide.
- Added an explicit query type parameter to `TableOptions<Row, Query>` for separately declared providers. See [TypeScript usage](docs/typescript.md).

**Compatibility.** The 0.9.0 imports and static assets remain available. Recreate Select and TreeSelect to change `multiple`. A conflicting patch now throws before changing the selection. TreeSelect derives checks from its mode. Omit mode flags in typed patches. Copy array fields before editing a form snapshot. Upload updates replace the file queue. Review [advanced inputs](docs/advanced-inputs.md) before upgrading.

## 0.9.0

- Added [TypeScript declarations](docs/typescript.md) for the 38 controllers, declarative initialization, automatic bindings, family entries and readable and minified bundles. The private archive includes the declarations. TypeScript is a development tool.
- Added [continuous integration](docs/development.md#continuous-integration) for the frozen install, build, tests, public inventory and clean consumer. The type suite checks the actual package archive under NodeNext and Bundler resolution.
- Consolidated upgrade notes here. Older review links remain available below.

**Compatibility.** No runtime migration is needed from 0.8.2. The root still resolves to CSS. All 34 package mappings, browser modules, styles and optional compiler peers are unchanged. Copy only JavaScript and CSS to a static host. Keep the declaration tree when installing for TypeScript. Remove conflicting local ambient module stubs and check newly reported argument or return type errors. A declaration cannot verify the DOM or provider results at runtime.

## 0.8.2

- [Form patches](docs/forms.md#population-and-state) still apply synchronous values immediately. Await a lazy path before reading conditions or dirty state. Use `load` to establish a new baseline.
- [Table column changes](docs/data.md#methods-and-events) return false on render failure, release partial cells and use the error event and retry UI.
- [Date bounds](docs/data.md#columns-and-processing) accept years 0001–9999. Migrate saved year-zero bounds before restoring a query. Omit an endpoint for an open range.
- [Cursor restoration](docs/data.md#cursor-pagination) treats explicit null, undefined or an empty string as a request for the first batch. Omit the property to inherit the pagination cursor.

## 0.8.1

[Cursor pagination](docs/data.md#cursor-pagination) is opt-in for remote tables and ListPage. Numbered queries and events retain their existing shape. Standalone Pagination accepts `mode: 'cursor'` with boolean `hasPrevious` and `hasNext` flags.

## 0.8.0

[Initial queries](docs/data.md#restore-a-query) restore table criteria before the first load. Existing setters and reset behavior are unchanged. Tree groups reflect checked descendants in leaf-only cascade mode. Install the three optional build peers when using the [packaged CLI](docs/compiler.md#install-from-a-private-archive). See the [Console integration review](docs/phase-8-console-integration.md).

## 0.7.2

[Lifecycle fixes](docs/phase-7.2-review.md) cover failed setup, teardown, nested callbacks, conditional forms and native constraints. Repeated initialization on a live host still returns the current instance. Wait for incomplete setup to unwind before retrying. Discard destroyed handles.

## 0.7.1

[Compiler optimizations](docs/compiler-review-0.7.1.md) add optional compact HTML, CSS selection and shared modules. [Stability fixes](docs/phase-7.1-stability.md) cover table recovery, reentrant queries, dates and cross-platform paths. Existing entry points remain available. See 0.8.2 for the current date limits.

## 0.7.0

Added the optional [HTML compiler](docs/compiler.md) for static output. Direct HTML, CSS and ESM consumers can continue without a build tool.

## 0.6.1

[Native controls and module loading](docs/phase-6.1-review.md) received lifecycle, consistency and performance fixes. No package alias, CSS class or token changes.

## 0.6.0

Added optional [application layouts, navigation and page helpers](docs/applications.md). Pages borrow supplied instances and release children they create.

## 0.5.0

Added independent [selection, hierarchy, calendar and file controls](docs/advanced-inputs.md). Register enhanced fields with their owning form. Native fields remain usable independently.

## 0.4.0

Added [native form enhancement, field generation and repeated groups](docs/forms.md). Native submission and typed records have different value representations.

## 0.3.0

Added [Table and Pagination](docs/data.md). Explicit initialization preserves plain HTML tables and CSS-only pages.

## 0.2.0

Added [native interactions](docs/interactions.md), explicit modules and a standalone entry with automatic binding. Choose one initialization strategy per host.

## 0.1.0

Introduced the [CSS foundation](docs/design-tokens.md), [basic components](docs/components.md) and [layout primitives](docs/layout.md). The global reset is opt-in.
