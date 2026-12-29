# NetbaUI seven-stage review and consumer verification

[简体中文](audit-0.12.0.zh-CN.md) · [Fleetdesk](../examples/applications/fleetdesk/README.md) · [Architecture and workflow](workflow.md)

For later work see the [initial follow-up](workflow-progress.md) and the [26 follow-up checks, scope and results](workflow-increments.md).

The review starts at main `45b9629` fetched on 2026-12-29. It covers implementation, tests and the unmodified 0.12.0 kit. The second version column includes the fixes tested with the same consumer. The older workflow matrix describes `afda3e2`.

| Version | Done | Partial | Missing |
| --- | ---: | ---: | ---: |
| 0.12.0 | 32 | 27 | 6 |
| 0.13.0 | 37 | 23 | 5 |

Each of the 65 checks covers a specific scope. Done requires implementation and a verification path. Partial indicates limited coverage or an unverified step. Missing indicates no usable entry point. The four † items are additional probes, optional for release. Counts do not measure percentage completion. Rust source paths are relative to `compiler/rust/`. UI and test paths are repository-relative.

## 1. Engineering

`package.json` · `src/netbaui.css` · `compiler/rust/Cargo.toml` · `src/{main,lib,media}.rs` · `src/project/{config,output}.rs` · `tests/output.test.mjs`

| ID | Check | 0.12.0 | 0.13.0 | Original behavior and limits |
| --- | --- | --- | --- | --- |
| 1.1 | Module ownership | Done | Done | Independent UI under src. One Rust workspace gates project tooling behind the project feature. |
| 1.2 | Duplication and dependency review | Partial | Partial | Shared config, paths and generation. Static blocks still have JS and Rust representations. Multiple transitive versions need review before removal. |
| 1.3 | Project conventions | Done | Done | One configuration reader supplies directories, base and overrides to CLI and Studio. Route and API files are versioned separately. |
| 1.4 | Asset ownership | Done | Done | Output collision checks, symlink checks, Studio digests and rollback protect user files. |
| 1.5 | Diagnostics | Partial | Partial | Compiler diagnostics carry locations and codes. Parser, server, editor and batch errors have different envelopes. |
| 1.6 | One CLI | Done | Done | The native dispatcher serves 14 commands, with an optional Node bridge. Production builds run with an empty PATH. |
| 1.7 | Standalone UI | Done | Done | CSS root entry, 38 individually available controllers and optional state modules. No framework runtime. |

## 2. Pages and templates

`src/compose.rs · src/components/` · `src/project/{mod,assets,ssr}.rs` · `src/project/ssr/syntax.rs` · `src/serve/{ssr,release}.rs` · `compiler/rust/tests/{project,serve}.test.mjs`

| ID | Check | 0.12.0 | 0.13.0 | Original behavior and limits |
| --- | --- | --- | --- | --- |
| 2.1 | HTML compatibility | Done | Done | Distinct HTML and template entries share a site with output collision checks. |
| 2.2 | YAML metadata | Partial | **Done** | Six fixed string keys. The original parser rejects the App Shell section parameter. |
| 2.3 | Layouts and slots | Done | Done | Composed layouts, defaults, named slots, parameters, cycle checks and template sections. |
| 2.4 | Components and parameters | Done | Done | Local fragments via nb-use and 35 built-in mappings. Fleetdesk reuses one metric card four times. |
| 2.5 | Conditional and loop syntax | Done | Done | Scoped if, else, foreach, empty and null fallback expressions. |
| 2.6 | Template binding | Partial | Partial | Escaped text and restricted model paths. No arbitrary attribute, script or style interpolation. |
| 2.7 | Static routing and navigation | Done | Done | Source-relative links, subdirectory mounts, queries, fragments, menus and index pages. |
| 2.8 | Dynamic routing | Partial | **Done** | Private parameterized GET routes work. Original release checks miss links to hidden previews. |
| 2.9 | Error documents | Partial | Partial | Five statuses in serve, custom 404 in dev. External hosts need routing configuration. |
| 2.10 | SSG | Done | Done | Local build models participate in invalidation. The guide runs with no JS. |
| 2.11 | SSR | Done | Done | Default or explicit SSR uses a v2 render plan and private v1 routes with escaping, status and timeout tests. |
| 2.12 | CSR and mixed rendering | Done | Done | Explicit CSR validates a browser entry. Mixed-mode tests cover all three modes. The dashboard itself uses HTML and TS. |
| 2.13 | No forced runtime | Done | Done | No hydration requirement. The guide, handover preview and error page transfer zero script bytes. |

## 3. Data and interaction

`src/{state,resource}.js` · `src/components/{data-form,table,pagination}.js` · `src/dev/studio/{generate.rs,resource.js,lookups.js}` · `tests/state.test.mjs` · `compiler/rust/tests/openapi.test.mjs`

| ID | Check | 0.12.0 | 0.13.0 | Original behavior and limits |
| --- | --- | --- | --- | --- |
| 3.1 | Local reactive state | Done | Done | Per-instance subscriptions, identity comparisons, unsubscribe and disposal. |
| 3.2 | Events and communication | Done | Done | Native events, cancellation, callbacks and cleanup with AbortSignal. |
| 3.3 | Transport independence | Done | Done | Caller-owned adapter with local or HTTP data. No NetbaServer dependency. |
| 3.4 | Interactive binding | Partial | Partial | Tables, forms, field mapping and subscriptions work. Plain DOM updates remain application code. |
| 3.5 | Submission and validation | Done | Done | Native constraints, field errors, duplicate prevention, PATCH changes and cancellation. |
| 3.6 | Paging and filters | Partial | **Done** | Local and remote pagination. Generated lists lack a reset and can retain obsolete required-query notices. |
| 3.7 | Caching and failures | Done | Done | Shared pending reads, optional single-key reuse, cancellation, retries and per-page dictionary caching. |
| 3.8 | OpenAPI and types | Partial | Partial | Local and remote OpenAPI 3.0, 3.1 and Swagger 2. Row and Operations cover a subset of schemas. |
| 3.9 | Request generation | Partial | **Done** | Transport calls are embedded inside the page startup function in the original kit. |
| 3.10 † | Standalone generated requests | Missing | **Done** | No independently importable typed request module. Verify paths and inputs without a DOM or table imports. |
| 3.11 | Business pages | Done | Done | Generated lists, details, create, edit, delete and confirmation actions for flat resources. Two resources and 11 operations exercised. |

## 4. Studio

`src/dev/studio/{mod.rs,store.rs,pages.js,studio.js,designer.js,preview.js,theme.js}` · `tests/studio*.spec.mjs`

| ID | Check | 0.12.0 | 0.13.0 | Original behavior and limits |
| --- | --- | --- | --- | --- |
| 4.1 | Project management | Partial | Partial | A dev session opens one configured workspace and reads its metadata. |
| 4.2 | Project creation and switching in Studio | Missing | Missing | No multi-workspace picker. A future implementation must isolate drafts and explicitly scope directory access. |
| 4.3 | Page management | Partial | Partial | Managed pages are selectable. No complete output inventory or reference-aware rename and removal. |
| 4.4 | Palette and layout | Partial | Partial | Five block types in stack or grid layouts. No full catalog or nested composition. |
| 4.5 | Properties and themes | Partial | Partial | Block text, columns, fields, actions, colors, typography and density. No general component inspector. |
| 4.6 | Drag, undo and redo | Partial | Partial | Static editor supports pointer and keyboard changes with 60 history steps. No shared history for themes or actions. |
| 4.7 | Responsive live preview | Done | Done | Width controls and live previews. Studio code stays outside production sites. |
| 4.8 | Source editing | Partial | Partial | Restricted one-line block projection, with external editing and live refresh for handwritten files. |
| 4.9 † | Lossless import of handwritten pages | Missing | Missing | No general round trip for arbitrary markup and scripts. Unknown fragments would need byte-preserving tests. |
| 4.10 | Data sources and mock preview | Done | Done | Document import, mapping, dictionaries and mock preview without production writes. |
| 4.11 | Event configuration | Partial | Partial | Action buttons, confirmations and refresh rules. Other coordination needs application JS. |
| 4.12 | Handwritten code protection | Done | Done | Starter files, managed files and menu patches have distinct ownership, diff review and rollback. |

## 5. Compiler and assets

`src/project/{styles,transform,chunks,pack,compression,controllers}.rs` · `compiler/rust/tests/packing.test.mjs` · `scripts/review/workflow.mjs`

| ID | Check | 0.12.0 | 0.13.0 | Original behavior and limits |
| --- | --- | --- | --- | --- |
| 5.1 | Native build | Done | Done | Rust, SWC and the project packer own production transformation. Node is optional for consumers. |
| 5.2 | Graph coverage | Partial | Partial | Markup, styles, JS, TS, image and font URLs and literal dynamic imports. Runtime-computed paths are outside static discovery. |
| 5.3 | Demand generation and tree shaking | Partial | Partial | Removes provably unused definitions while protecting side effects. Cycles and URL-sensitive code have conservative fallbacks. |
| 5.4 | Deduplication and splitting | Partial | Partial | Shared chunks and measured CSS decisions. Local stylesheet links could prevent the smaller static group. |
| 5.5 | Compression and hashes | Done | Done | Smaller variants, content negotiation and per-file integrity. Stable public paths coexist with hashed chunks. |
| 5.6 | Incremental builds | Done | Done | Long-lived project graphs reuse work and compare edits, deletions and recovery against clean builds. |
| 5.7 † | Cross-process build cache | Missing | Missing | On-disk ownership metadata does not persist transformed graphs. Measure cold benefits and invalidation before adding one. |
| 5.8 | Measured performance | Done | Done | Per-page estimates, cold browser loads, interaction and compile benchmarks. No field percentile guarantees. |

## 6. Development and delivery

`src/init.rs` · `src/dev/{mod,preview}.rs` · `src/project/audit.rs` · `src/serve/` · `compiler/examples/cargo/netbaserver.rs` · `tests/dev-reload.spec.mjs`

| ID | Check | 0.12.0 | 0.13.0 | Original behavior and limits |
| --- | --- | --- | --- | --- |
| 6.1 | Starters and development server | Done | Done | Minimal, shell, admin and workshop starters, watching, live preview and last-good output. |
| 6.2 | Hot updates | Partial | Partial | CSS swaps and full reloads for other changes. No stateful JS hot replacement. |
| 6.3 | Source location | Partial | Partial | Source files, lines and columns in build diagnostics. No production source map pipeline. |
| 6.4 | Page and accessibility checks | Partial | Partial | Structural diagnostics and limited obsolete tags. The original misses unnamed fields and links. No exhaustive compatibility assessment. |
| 6.5 | Resource and performance reporting | Done | Done | Analyze reports dependencies and sizes. Browser timings require a separate measurement. |
| 6.6 | Local release workflow | Done | Done | Integrated creation, development, testing, build, analysis, preview, staging and serving. |
| 6.7 | Static and standalone SSR | Done | Done | Static hosting and native SSR work without build tools on the serving host. |
| 6.8 | NetbaServer | Partial | Partial | Optional static hosting at the root. The old adapter reported a zero length for HEAD. Verified the updated adapter and a separate SSR process using a real host as its origin. No in-process SSR adapter or automated deployment. |
| 6.9 † | Remote publishing | Missing | Missing | No built-in upload or traffic switch. Deployment requires a chosen host and rollback process. |

## 7. Stability

`.github/workflows/ci.yml` · `docs/public-api.json` · `compiler/rust/tests/compat.mjs` · `scripts/{check-types,pack-compiler,compare-releases}.mjs` · `scripts/review/{consumer,inventory}.mjs`

| ID | Check | 0.12.0 | 0.13.0 | Original behavior and limits |
| --- | --- | --- | --- | --- |
| 7.1 | Regression infrastructure | Done | Done | Rust and Node integration tests, three Playwright engines and CI for UI, compiler, server and Studio. |
| 7.2 | Performance gates | Partial | Partial | Transfer budgets and cold/warm checks. The original lacks this full consumer regression and device or constrained-network coverage. |
| 7.3 | Documentation and examples | Partial | Partial | Bilingual guides, API inventory, declarations, samples and migration notes with incomplete parity. |
| 7.4 | API stability | Partial | Partial | Version checks, declarations, inventory and sync guards exist. Private pre-1.0 status gives no long-term compatibility guarantee. |
| 7.5 | Automated migration and stable distribution | Missing | Missing | No universal migration command, public installer or 1.0 support cycle. Define supported releases and verify upgrades and rollback. |

## Consumer evidence

1. The macOS arm64 archive SHA-256 was `d0442af8e40657695db054aa68eef2538ffa925fa765c751373af443368bb3f2`. Outside the checkout, with an empty PATH and no UI override, `init fleetdesk --template shell` created the workbench. A new OpenAPI contract produced two resource views after operation discovery, plan review and `--write --expect`. Handwritten inputs include the dashboard, metric component, layouts, handbook, handover and custom 404.
2. The original kit passed three scenarios in Chromium and WebKit in `tests/fleetdesk.spec.mjs`. They cover device and order CRUD, paging and search, errors, completion and linked deletion, storage, mobile and theme changes, escaped SSR, status codes, a real loopback HTTP adapter, Studio drafts and live edits. The HTTP fixture uses fictional data. Node runs the contributor tests only.
3. The original NB6001 for `section: home` now has a regression. A nonempty string selects the App Shell menu item. The explicit mixed rendering test remains separate from the ordinary HTML dashboard.
4. The original audit accepted unnamed controls. NB7006 and NB7007 now check expanded forms and links at their source locations. Associated labels may cross includes. Generated filters reset paging and dependent options. Required filters clear old results and wait for valid inputs. Narrow rows keep the single ellipsis intact.
5. Generated views and handwritten consumers use the same transport bindings with strict input declarations. The application validates raw responses. Studio lists the last compiled pages, searches and previews them without replacing open drafts.
6. The original handover link returned 404 only in SSR mode. An explicit `/brief.html` current-shift route coexists with `/shifts/:id`. NB7008 now checks manifest links in `release DIR --ssr FILE`, `preview --check --ssr FILE` and `serve --check --ssr FILE`. Ordinary server startup is unchanged. Test dynamic and absolute URLs separately.
7. Upgrading a copy from 0.12.0 changed eight managed files, covering state, page modules, shared helper, request bindings and declarations. Handwritten files matched byte for byte, a second sync was clean and the result matched the project in the new kit. Both versions passed testing, analysis, builds, staging and static and SSR configuration checks.
8. NetbaServer 0.1 (`4c4c414`) with its pinned NetbaRuntime (`7769724`) recomputes the response length and suppresses the HEAD payload. The old adapter cleared the body too early. With the updated adapter, both compiler versions produced a 4,420-byte GET and a HEAD declaring 4,420 bytes with no payload. Verified six static pages, CSS, JavaScript, 404, 405 and private file exclusion. A separate host instance served fixture JSON for the native SSR process under `/ops/`. Current and parameterized shifts and escaping passed. Active connections, sockets, tasks and retained I/O bytes reached zero after shutdown. See the [host check](workflow.md#netbaserver).

## Measured cold visits

Chromium 141.0.7390.37 on macOS arm64, median of five fresh contexts per page over loopback. Run `pnpm benchmark:workflow`. Set `FLEETDESK_KIT` to the absolute extracted binary path for a second Fleetdesk version. Encoded response bodies matched the analyzer's Brotli estimates including fallback. The handover is its static preview. Load is navigation loadEventEnd. Script time is CDP ScriptDuration, sampled after initial dashboard or table data appeared. Timings exclude production API latency and do not predict field percentiles.

| Page | 0.12.0 bytes | 0.13.0 bytes | New JS bytes | New load ms | New script ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| brief.html | 8,480 | 2,378 | 0 | 3.4 | 0 |
| devices/index.html | 29,641 | 29,923 | 20,842 | 24.4 | 7.03 |
| errors/404.html | 824 | 1,123 | 0 | 3.3 | 0 |
| guide.html | 8,676 | 2,574 | 0 | 3.5 | 0 |
| index.html | 17,176 | 17,176 | 7,815 | 22.8 | 1.36 |
| orders/index.html | 29,694 | 29,991 | 20,917 | 24.6 | 7.09 |

Local stylesheet links now allow a static UI group without shortening observable IDs. The handbook and handover transferred 70.3% and 72.0% fewer bytes. The shared static sheet added 299 bytes to the 404. Filters and standalone bindings added 282 bytes to devices and 297 to orders. The dashboard was unchanged. Unique site bytes with Brotli rose from 35,527 to 36,271. Existing packing budgets still apply.

## Upgrading from 0.12.0

Replace the native executable and UI together. In a project copy review `openapi`, apply `openapi --write --expect HASH` and verify `openapi --check` when using generation. Run `test`, `release` and `preview --check`. Include the private route file in both release steps for SSR. Keep the previous sources, Studio metadata, tools and release together for rollback.

The next acceptance checks in stage order are consistent error locations across interfaces, route reachability under multiple mounts, nested and cursor-based API fixtures, reversible page and project edits, cold versus persistent cache costs, production source locations and host subpath and encoding tests, then a documented support matrix with historical upgrade and rollback tests.
