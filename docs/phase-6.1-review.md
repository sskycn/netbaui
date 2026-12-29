# Phase 6.1 engineering review

NetbaUI 0.6.1 covers all six implemented phases. The initial checkout was clean on local main at `0ece37c4521d3e27652c72f0f49f76ab6149e2e9`, four commits ahead of its tracking branch. Before editing, the working tree and its built distribution were copied to a separate directory with the same locked tools. Installation, lint, build, Node checks and browser tests succeeded. No release or remote repository changes were made.

See the [API index](public-api.md), [machine inventory and adjacency lists](public-api.json) and [full measurements with commands](performance.md). The historical opening of AGENTS.md describes when the guide was introduced. Its architecture and verification requirements remain applicable.

## Scope and graph

| Measure | 0.6.0 | 0.6.1 |
|---|---:|---:|
| Authored src files / lines / bytes | 96 / 6,416 / 259,849 | 100 / 6,498 / 262,668 |
| CSS files / lines / bytes | 27 / 1,138 / 46,440 | 27 / 1,138 / 46,341 |
| JS files / lines / bytes | 69 / 5,278 / 213,409 | 73 / 5,360 / 216,327 |
| Relative JS edges / cycles | 162 / 0 | 176 / 0 |
| Direct production / development dependencies | 0 / 3 | 0 / 3 |
| Package export keys / distinct high-level names | 34 / 40 | 34 / 40 |
| CSS patterns / JS components | 28 / 38 | 28 / 38 |
| User-facing instance / static method slots | 283 / 24 | 283 / 24 |
| CSS classes / custom properties / foundation tokens | 157 / 73 / 49 | 157 / 73 / 49 |
| Discovered data attributes | 41 | 41 |
| Example files / bytes | 91 / 245,168 | 91 / 245,055 |
| Test files / bytes | 10 / 173,854 | 11 / 186,987 |
| Generated files / bytes | 96 / 932,958 | 100 / 942,234 |

Line counts use newline characters. Generated files, scripts, tests, documentation and examples are excluded from src. The report tools are development-only. The inventory counts 16 original CSS components, four layout primitives, static form layout and seven application patterns. The 38 JS entries comprise 12 interactions, two data controls, three form tools, twelve advanced controls, five layout controls and four page helpers. `init` and `bindings` bring named high-level exports to 40. Method slots count repetitions across instances, excluding 20 adapter-only `own` and `sync` slots. Static methods include helper properties on functions. Declarative bindings separately expose scan and destroy. The catalog maps feature families, including patterns without factories. It does not infer separate components from every modifier.

### Boundaries and state

- Core CSS imports foundation, layout and component rules. Reset stays independent. Low-specificity scope selectors, native attributes and semantic custom properties allow nested themes, branding and density. Viewport rules support HTML fallback. Container queries adapt cards and forms to actual space. The sidebar also observes its host for embedded layouts. Retain different breakpoints for these purposes. No external CSS resources or important declarations were found.
- ES modules import downward into DOM utilities, overlay state and local algorithms. Page helpers build on layouts, Table and Form. Table composes Pagination and optional action menus. Date inputs share calendar arithmetic. Tree, TreeSelect and Cascader share a forest model. ImageUpload owns both the upload queue and gallery. Drawer intentionally shares Dialog identity. Acyclic relative imports were checked by traversing each source module. Distribution tests at this revision also used esbuild input graphs. No page import was needed in a lower layer.
- Module-local WeakMaps associate hosts with controllers. Live overlays share a stack, scroll locks and outside handling. Notification lanes own queued items. Pending confirmations support destroyAll. Declarative roots use weak references. Ordinary imports perform no document scan. The automatic entry explicitly calls init. Shared identities require the same modular graph. Copying several standalone bundles creates independent registries.
- Keep native input, change, reset and submit semantics. Use explicit destroy for owned listeners, timers, observers and child controllers. Removal observers are restricted to active UI. The detached-method wrapper is justified for Table and Form because public methods can outlive their original hosts. Neither a global event bus nor a shared request manager was introduced.

## Findings

Paths in this table are relative to src unless otherwise indicated. Tests named stability are in `tests/stability.spec.mjs`. The first targeted Chromium run against 0.6.0 had one passing compatibility test and six failing regressions, covering F1–F6. The later gallery and rejected Select checks were added during follow-up inspection.

| ID and priority | Component, location and evidence | Cause and resolution | Verification, remaining limit and status |
|---|---|---|---|
| F1 P0 | Form, components/form.js replace. A late adapter made a new draft clean and reset restored the draft. | Completion only checked field presence. Track ownership by field, invalidate on replacement, same-field edits, acceptance, removal and teardown. | Stability superseded adapter and existing unrelated-field lazy resolution tests pass. Providers still own their side effects. Fixed. |
| F2 P0 | ImagePreview, components/image-preview.js move. Live blob URLs counted 1, 1, 1 when open, closed and destroyed. | Navigation could allocate while closed and update could repopulate a destroyed gallery. Guard both paths. | Stability URL probe now observes 1, 0, 0. External URLs remain caller-owned. Fixed. |
| F3 P0 | TreeSelect, Select and ImageUpload setup in components/tree-select.js, advanced/choices.js and components/image-upload.js. Invalid child data could leave a hidden field, proxy or preview. | Setup failed after DOM insertion. Restore the shell, remove owned UI and abort controller listeners on failed registration in core/dom.js. | Stability duplicate IDs, invalid selection, invalid image record and retry pass. User callbacks must undo their own mutations. Fixed for the covered failures. |
| F4 P0 | Tree and Cascader, advanced/forest.js build. New ID accessor and lazy loader produced an unexpandable root after replacement. | The index used old settings. Validate against the incoming patch before swapping. Avoid copying the complete old key set. | Stability provider switch, existing stale lazy and duplicate ID tests pass. Branch replacement still enumerates the outgoing subtree. Fixed. |
| F5 P0 | Select, advanced/choices.js assign. Delayed resolution replaced a newer option label. | Two valid request slots shared the selected map. Resolve only pending placeholders. | Stability obsolete label test and remote selection tests pass. ID semantics remain unchanged. Fixed. |
| F6 P1 | Tree, components/tree.js render. One check removed all ten visible rows in the mutation probe. | Full render rebuilt labels and handlers. Delegate clicks and update changed ARIA states and marks in place. | Zero removed rows, focus and mixed state preserved. Custom renderers and structural changes still render fully. Fixed. |
| F7 P1 | Advanced imports, advanced/shared.js. Tree and Upload each loaded seven modules including floating positioning. | Mixed helpers pulled panel dependencies into unrelated controls. Separate control, panel and select-shell modules, retaining the original re-exports. | Both now load four modules. DatePicker avoids the select shell. Bundled gzip and some request counts rise. Graph tests and transfer profiles pass. Fixed. |
| F8 P2 | Menu and Dashboard, components/menu.js setActive and dashboard.js update. Repeating the active ID wrote four attributes and one metric change caused three mutations. | Unconditional writes. Expand ancestors first and skip unchanged markup. | Mutation counts fell to zero and one respectively. Ordinary navigation still updates its path. Fixed. |
| F9 P2 | Local Select search, advanced/choices.js load. A 50-option page allocated matches across 10,000 options. | Full filter followed by slice. Stop after the first extra match. | 50, 100 and 102 row pages, case-insensitive query and timed search verified. Sparse matches can still scan the source. Fixed. |
| F10 P2 | Table and Form duplicated method forwarding. scripts/build.mjs issued 26 esbuild calls per build. | Share core/handle.js and batch independent builds into six calls without chunk splitting. | Detached methods return false, clean output identical to the corresponding ordinary build. One extra modular request. Fixed. |
| F11 P2 | components/data.css and advanced.css. Pagination applied flex and gap to a display-contents span. Empty and invalid states repeated selectors. | Remove ineffective declarations and group equivalent states with equal specificity. | CSS minified size down 85 bytes. All hooks and screenshot pairs retained. Different theme tokens remain independently adjustable. Fixed. |
| F12 P2 | data/query.js, examples/applications/directory.js. Common filters needed an object. The editor converted typed numbers again and reread submitted state. | Normalize four strings at the column boundary. Use boolean labels, typed numbers and the success event directly. | Frozen column, old object form, false/zero and Agri scenarios pass. Select still needs options. Fixed. |
| F13 P2 | tests/layout.spec.mjs waited 20 ms for the initial list response. | Replace the timer with a one-shot load event. | Page tests cover out-of-order rejection, disposal and owned vs borrowed instances. Other timing-specific debounce and transition tests retain clocks or waits. Fixed here. |

## Compatibility and asynchronous behavior

Package mappings, original ESM export sets, classes, tokens, custom properties and discovered attributes compared equal. Separate clean-build consumers loaded both readable and minified standalone families with nested imports blocked, exercised declarative open and close, and instantiated the 38 modular contracts on both versions. The CSS-only document requested zero scripts. No runtime dependency, alias removal, default change, global initialization or new business provider was required.

| Area | Evidence and retained behavior |
|---|---|
| Native markup and interactions | Native validation, submitter, keyboard, focus return, stacked overlays, scroll restoration, loading overlap, notification bounds and confirmation settlement are covered by native, interaction and lifecycle suites. |
| Table and pages | Local processing preserves source rows. Selection uses typed keys. The active page stays bounded to 20 rows in the benchmark. Remote generations reject old successes and errors even if cancellation is ignored. ListPage forwards refresh and cancels owned work. |
| Forms | FormData and typed values intentionally differ. Tests exercise zero, false, raw dirty state, IME, dependent validation, rejection, repeated submission, server errors, silent changes and record switching. Cancellation prevents an obsolete result from committing UI state. It cannot undo a server mutation. |
| Advanced controls | Independent result and label slots, per-node load identity, path revision and queue entries have different lifetimes. Tests exercise rapid queries, provider changes, lazy retries, native date serialization, calendar boundaries, late upload progress, retry, disabled controls and gallery cleanup. |
| Layout | Navigation preserves native links, history, modified clicks and focus. Tests cover responsive sidebar transitions, menu replacement, pointer cancellation, split constraints, RTL, page slot restoration and metric identity. |

## Consumer cost

Counts below refer to NetbaUI functions and setup calls for the named feature, excluding data fixtures and ordinary HTML. Each owner must still destroy its handles when embedding a temporary view. Normal document navigation ends the page lifetime.

| Scenario | 0.6.0 → 0.6.1 | Decision |
|---|---|---|
| Admin login presentation | 0 → 0 JS imports | Native form and CSS. Demo submit prevention stays in preview.js. |
| Farm list | 1 → 1 ListPage call | Use a boolean filter plus labels in place of mapping two choices. Search and pagination remain Table-owned. |
| Farm create and edit | 2 → 2 setups per dialog | Keep explicit Dialog and FormPage ownership. Remove one numeric conversion and one state read per save. |
| Device selection | 1 → 1 Select call | Native options work as input. Remote selection retains separate search and ID resolution callbacks. |
| Organization tree | 1 → 1 Tree call | The generic console supplies nodes, label, expansion and current ID. |
| Independent permissions | 1 → 1 Tree call | The same import accepts checkable. No parent cascade unless requested. |
| Dashboard | 1 → 1 Dashboard call | Caller owns metrics and chart, updates an individual card by ID. |
| Admin shell | 1 import statement and 3 calls → same | The shared shell initializes layout, menu and breadcrumb once per page. |

The shared directory example went from 68 to 67 lines. Its data, persistence, routing and confirmation decisions remain application code. Fictional Agri scenarios exercise navigation, paging, searching, status filtering while retaining search, adding an invalid then valid record, feedback, zero area, details, editing, delete confirmation and refresh. The advanced Agri form switches devices and tree-selected plots. The English admin suite exercises the same shell and list across unrelated records. No external application repository is involved.

## Verification and limitations

| Suite | 0.6.0 | 0.6.1 |
|---|---:|---:|
| CSS lint | 27 files | 27 files |
| Node | 14 passed | 16 passed |
| Chromium 141.0.7390.37 | 123 passed | 134 passed |
| WebKit 26.0 | 122 passed, 1 skipped | 133 passed, 1 skipped |
| Firefox 142.0.1 | 122 passed, 1 skipped | 133 passed, 1 skipped |
| Chromium and WebKit elapsed | 53.0 s | 53.4 s |
| Firefox elapsed | 49.5 s | 50.0 s |

Playwright used three workers, 1280 × 900 defaults and JavaScript disabled unless enabled by a suite. Chromium and WebKit ran locally. Firefox ran on the trusted Rocky Linux 10.3 host with Node 22.18 and isolated browser libraries because local Firefox launch was unavailable. Both skips are the Chromium-specific forced-colors emulation, which passed in Chromium. The runner warned about NO_COLOR being ignored under FORCE_COLOR. No dedicated TypeScript or formatting command exists.

Five separate 1,000-cycle tests cover interactions, tables, forms, advanced inputs and layout. They check listener release, timers, frames, observers, requests, overlay and scroll state, DOM restoration and pending callbacks where applicable. See [the separate heap probe](performance.md#interpretation-and-memory). No heap-size cutoff is used.

Agri dashboard and admin users screenshots matched byte-for-byte in 16 Chromium pairs at widths 320, 360, 390, 768, 1024, 1280, 1440 and 1920, height 860. Dark mode was toggled at 390 and 1440. The screenshot step checks page overflow. Spot review included the 390px dark dashboard and 1024px desktop directory. Additional browser tests cover system and nested themes, custom branding, all three densities, long bilingual labels, text zoom, toolbar wrapping, table scroll, sticky controls, empty, error and loading states. This is sampled coverage. Real screen readers, physical mobile input and every browser/theme permutation remain unverified.

## Deferred work

- P2, monitor. Large local text sorting still takes about 81.5 ms at 100,000 rows. Table exposes a remote provider. Profile low-power devices and real workloads before choosing an optional off-main-thread approach. Structural tree renders and cascade reconciliation also warrant separate profiling. No default virtualization was added.
- P2, monitor. Byte growth and extra HTTP requests are detailed in the measurement report. Review real cache and compression traces before choosing release budgets. The selector inventory uses source conventions and cannot prove reachability in consumer code.
- P3, future major version only. If usage evidence warrants it, document one canonical supplied-instance option for each page, deprecate the duplicate form gradually, and provide a migration period. Consider narrowing wildcard internal imports only after an ecosystem audit. Keep the current synchronous and promise return distinctions until consumers have an explicit transition plan.
- Phase 7 priorities are assistive-technology and touch checks, low-power performance sampling, and automated comparison of package and browser contract snapshots. These are recommendations. No open reproduced P0 or P1 remains in the tested paths.
