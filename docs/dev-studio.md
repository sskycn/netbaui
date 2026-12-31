# NetbaUI Studio

[简体中文](dev-studio.zh-CN.md) · [Blank App Shell](app-shell.md#start-with-a-blank-workbench) · [Native compiler](compiler-rust.md) · [Business modules and extensions](studio-modules.md)

Studio is a local editor included with `netbaui dev` and `netbaui-rs dev`. Use it to adjust project styles, generate operation pages from a file or URL, and update the pages when the API changes.

```sh
netbaui init my-app --template shell
cd my-app
netbaui dev
```

For an existing project run just the last command. From a source checkout, run `pnpm build`, `pnpm netbaui init my-app --template shell` and `pnpm netbaui dev --config my-app/netbaui.config.json`.

Open the **NetbaUI Studio** URL printed in the terminal. Studio tries to reuse the loopback port for this source directory. A busy port forces a different origin with separate browser storage. The other URL serves the application using the configured host, port and base. Studio leaves the preview HTML untouched. Add [`--reload`](workflow.md#local-development-and-delivery) to refresh the development page automatically. Run `netbaui dev --no-studio` for application preview alone, or `netbaui watch` to rebuild without either server. Stop with Ctrl+C.

For batch generation and CI checks, use [`netbaui openapi`](openapi-cli.md). The editor and CLI share `.netbaui/studio.json`. Reload Studio after writing changes from the command line.

## Visual workbench

Choose **可视化工作台** from Studio or a running project in the launcher. The workbench loads at `/workbench` on the Studio port. **工具** opens the existing theme, OpenAPI, CRUD and static page editors. Use the project button to return to the launcher when working in a multi-project session.

### Build a home page

1. Choose **新建**, enter `pages/home.html` relative to your configured source directory and select **空白页面**. Use **响应式首页** to start with all five sections. To work on an existing home page, open it in **页面** and review its contents before editing.
2. Drag **导航栏**, **图文区域**, **卡片列表**, **联系表单** and **页脚** onto the canvas. Drop on an edge to reorder or in the middle of a container to nest. To append a section, click **根节点** then the component. The DOM tree accepts the same gestures. Use **预览示例** to inspect the default source. Interactive examples include their module import, options and cleanup. Deleting an example can also remove its generated module when it still matches exactly and has no other detected local references. Check custom scripts and external references manually.
3. Double-click a leaf to edit text. Use the right and bottom grips for width and height. Drag the controls beside the breadcrumbs for margin, padding, gap, Grid tracks and Flex settings. Hold Alt to bypass snapping. Shift-click elements for a shared style rule. The inspector supports the box model, computed values, design variables and links to matching source rules.
4. Select **生效范围** for a media query or add a maximum width. The project preference is local to the browser. Applying a property writes a normal CSS rule. Choose a state such as Hover, Focus, Active or Disabled. Clearing a value removes that declaration when its comments can be preserved. Shared classes affect every matching element. Select **新建独立类** to isolate a change.
5. **设计** and **分屏** approximate the page without running project scripts. Check horizontal overflow beside the breadcrumbs. **预览** builds all changed tabs in a temporary directory and serves the result on another loopback origin. **多屏** loads the same build in independent desktop, tablet and phone frames. Scripts can make network requests in each frame. Preview trusted projects only. **独立调试草稿** opens this build for browser developer tools until the next preview or shutdown. **运行** opens the saved app.
6. **保存** stages all changed files and checks the build. Review the differences, then confirm to write and rebuild. **构建** rebuilds the saved project. Run `netbaui-rs build --max-compress` for distribution. Workbench scripts, metadata and overlays stay outside site bundles.

### Reuse and source navigation

- In **素材**, import raster images, static SVG icons or web fonts, preview or replace files and check static references in saved source. Imports are reviewed separately under the configured assets directory. Drag an image or font onto a page element. SVG imports accept a subset of static shapes, gradients and local references. Use the normal project workflow for complex SVG. Computed URLs may not appear in reference counts.
- Select up to 32 files per import (4 MiB each, 11 MiB combined). Filtering by duplicate content compares file digests. The index checks up to 128 MiB of encoded media. The gallery caches up to 64 thumbnails. Choose **裁剪压缩**, set the crop rectangle and enter widths such as `320,640`. Review the new `-320w` and `-640w` files together. Originals are retained. **响应式** inserts a standard `srcset` and `sizes="100vw"` for matching names and formats. Adjust `sizes` for narrower containers and verify the images belong together. Encoding depends on browser support. AVIF can use an opaque AV1 key frame where WebCodecs is available. Unsupported conversions stop before review. Animated images export one frame.
- Use **提取组件** on a static subtree. Choose a path under `components/`. Name up to 32 single-line leaves, choose text, number, boolean or named slot, and optionally expose a built-in variant. Blank names retain their original text. The fragment and `nb-use` call share one undo step. **项目组件** inserts an instance in a page, a component or an existing `nb-layout`. Studio remembers suggested types and initial values in this browser origin. The compiler receives ordinary string attributes and `nb-slot` content. Fallback slot content lives in the fragment. Check the page list from the last build and matching open drafts before editing the definition.
- Select an instance and use **编辑实例** for local overrides. Use **解除关联** to inline a simple static instance. Nested calls with a plain relative source path retain their own link. Use source mode for mixed slot content, scripts, dynamic bindings and path-sensitive subtrees. Verify actual rendering in **预览**.
- Use **源码** on an element to select its range. In split view, place the caret to locate an element. Use Ctrl+Space for basic completion, **折叠** to collapse selected lines or an indented block, and Ctrl/Command+Shift+F for literal project search. Clicking a result jumps to the first match. Replace all edits the drafts, skipping managed files. Undo and redo work across the affected tabs when they are still open and no later change intervenes.
- Use Ctrl/Command+S to review, Z to undo, Shift+Z to redo and C/V to copy and paste elements. Pasting renames conflicting IDs and updates identifiable internal labels, ARIA references, anchors and component targets. Escape selects the parent, Enter selects the first child, Alt+Up/Down reorders siblings and Delete removes an element. Drag the dividers or focus one and use the arrow keys.

### Source and draft safety

**文件** manages files and directories inside the configured source root. Edit HTML, NBHTML, CSS, JS and TS. Managed documents stay read-only. Save drafts before moving or renaming. The review includes recognizable local HTML paths, template references, CSS URLs and module imports. Review computed, encoded and server-generated paths yourself. Broken builds, changed files, hidden paths, links and overwrites during creation block publication.

Studio patches verified UTF-8 ranges. The CSS editor targets simple class and ID rules in page styles and linked local stylesheets, including supported state and media rules. Use source mode for complex selectors, inline overrides, expressions and ambiguous regions. Limits include 4 MiB per file, 16 MiB per review request, 48 open tabs and 5,000 canvas nodes.

IndexedDB and `.netbaui/drafts/` independently store changed files. The latter follows the project across ports and process restarts. Keep this private local history outside version control and backups shared with others. It contains unencrypted source and merge bases. Keep credentials out of source. Clearing browser data leaves project drafts intact. To purge local records, save important work, stop all editors, clear site data and remove only the project's `.netbaui/drafts/` directory.

**草稿版本** combines local records. The project log keeps up to 12 versions per file including active branches, up to 2,048 records and 64 MiB of payloads per index. An atomic manifest switch also retains the preceding generation. A failed write or integrity check triggers a warning. Back up or save the current edit before closing. Edits still in flight can be lost on abrupt termination.

Each editor has a session ID. Same-origin windows announce revisions via BroadcastChannel. Focus, refresh and save also check the shared log and disk digests. **比较与合并** combines independent changes and lets you choose or edit each conflicting range. Very large or ambiguous changes may require reviewing a wider region. A new history branch, closing a participant or reloading it invalidates dependent commands across tabs. Saving rechecks the reviewed files under a project lock and attempts rollback on publication failure.

### Layout and diagnostics

- **精细布局** edits individual spacing edges, row and column gaps, track sizes, spans, areas, Flex sizing and alignment. Choose the drag target before pulling the matching toolbar control. Editing a single track in a fixed repeat expands the repeat. Complex expressions or variable track counts require explicit source edits. Select consecutive editable siblings for structural operations. Grouping uses a plain `div` and ungrouping requires an unadorned wrapper. Container alignment and distribution require all element children to be selected.
- **设计系统** edits supported `:root` and theme-specific declarations, reusing the matching sheet. Review its filename before changing a shared token. Theme selection previews that scope on the canvas. Choose a supported component variant, or create a project breakpoint. Breakpoint preferences stay in the browser until used in CSS.
- Click line numbers to toggle separate or nested indented regions. Up to 128 ranges per file persist locally with boundary checks. Click the folded projection or press Enter to return to the corresponding editable source. Files over 100,000 lines use the full source view.
- **页面诊断** checks the current page and a temporary project build with all drafts. Inspect duplicate IDs, unresolved references, nesting, accessibility, possible style overrides, canvas overflow, unused resources, output sizes and retention reasons. Use **定位** to inspect source and corresponding page elements. Static checks may miss computed references and runtime layout changes. Verify suggested issues before changing anything. A failed build may prevent size and optimization reports.
- After `pnpm build`, run `pnpm benchmark:studio` with Playwright Chromium installed. It exercises a 1,200-paragraph page at regular and 3× CPU throttling. Each run reports median and p95 feedback for text, title and margin changes through the next animation frame, mounted outline rows and average drag frames per second. CI checks median feedback ≤100 ms and average drag rate ≥30 fps. After flushing drafts and collecting garbage, it also checks that JS heap growth stays within 8 MiB and DOM node growth stays within 1,200 nodes for the two runs combined. The drag uses synthetic moves during a captured pointer gesture. These are lab measurements.

The extended benchmark changes a linked stylesheet and performs 300 consecutive property edits in a 33-page project with 410 cards and forms. CI checks p95 ≤100 ms, zero extra full scans during the edit loop and retained growth of at most 120 listeners, 1,200 DOM nodes and 8 MiB of JS heap per scenario. It reports project write count and time to open draft history after the last edit. Run `STUDIO_BENCH_EDITS=10800 pnpm benchmark:studio` for a longer session. Rapid edits share the 120 ms draft timer. While a write is in flight, only the latest pending file set is kept before the next sync. Grid dragging checks the actual computed track size against the available space, gaps, flex ratios and intrinsic minima. A minimum can prevent further shrinking.

**草稿版本** shows current project payload usage and active branches. At 80% of the byte or record limit the workbench warns you. Export the current file or a selected revision to a private JSON backup before cleanup. Import into the same project-relative filename and review the difference. Restoration changes the editor buffer. The backup contains source text and should be kept outside the project. Cleanup protects active branches and keeps the prior project index for recovery. A failed sync disables peer comparisons and blocks saving until the project log is available again. Review and final publication verify the server index and file versions under locks.

### Product management from a contract

1. Open **工具** and import [products.json](https://github.com/sskycn/netbaui/blob/main/tests/fixtures/products.json). In **操作按钮** enable the delete operation. In **表格列** open **数据联动**. Enter `sort` and `direction` for sorting, `id` for detail links and `deleteProduct` for batch deletion.
2. Set the image field to `image`, the POST path to `/uploads`, the multipart field to `file` and the response path to `url`. The endpoint is relative to the API base. Supply an endpoint that validates the file and returns a public URL. The sample accepts JPEG, PNG, WebP and AVIF files up to 8 MiB. Existing project adapters must forward `FormData` unchanged without setting Content-Type.
3. Review and build. Serve `/products/` together with the contract endpoints. A detail link such as `/products/?id=7` restores the dialog. Opening it normally adds a history entry. Choose **详情历史记录 → 替换当前记录** to keep the dialog in the current entry. This also avoids a navigation crash observed in Playwright WebKit on macOS after a detail reload. The API sorts the complete result set and performs search and pagination. Batch deletion checks each row after confirmation. By default it runs one delete at a time. Choose up to six workers or set **后端批量路径** for one POST with `{"ids":[1,2]}`. The batch endpoint must return an empty success or `{"failed":[2]}` with rejected IDs. Retry only explicit failures. Cancellation stops further work and cannot undo a committed write. Reconcile uncertain outcomes at the server before resubmitting. The server must enforce permissions and consistency.

The visual simulator uses fixtures. The generated site calls the project adapter in `scripts/api.js`. Studio preserves existing entry and adapter code on synchronization. Recheck operation IDs, parameter names and selected fields after a contract change. The [browser scenario](https://github.com/sskycn/netbaui/blob/main/tests/studio-data.spec.mjs) provides a reproducible mock backend for the test run.

### Bind an existing page

1. On a plain HTML page open **数据**. Add a page variable `search` with the JSON default `""`. Use **保留并继续** before switching definitions. Add an API named `items` via an imported operation, a saved CRUD group or a manual `GET /products`. Map the parameters to `{"q":"$search","page":1,"limit":10}` and extract `data.items`. **应用至源码** accepts the current definition and retained changes.
2. Select an input and choose **数据绑定** → **表单双向值** with `search`. Select an empty table, bind `items` using **数据表格** and specify `id,name,price`. Use the field picker for nested paths. Bind separate elements for loading, empty, error and retry. Text binding requires a leaf. List, options and table bindings own the target contents. Dictionary keys map exact values. A related array can supply display labels by key.
3. A derived source can filter, sort, page, project and aggregate values. Query variables use the browser URL and back/forward events. Path segments start at zero and accept negative indices. Use a rendered JSON text element for a public initial value emitted by static HTML, SSG or SSR. Escape it as text on the server. URL dispatch and server fetches remain the host's responsibility. For application state, import a named State or Resource from a project JS/TS module. The module owns its lifetime. Component variables use the containing element ID as a boundary. The editor rejects cycles.
4. In **事件动作**, configure the trigger, optional truthy condition, ordered steps and success or failure actions. Reference `$input`, `$name` or `$result.field`. Navigation supports local paths such as `./detail.html?id={id}`. A named JS/TS hook receives `{event, result, get, set, signal}` and can return a promise. A request adapter receives `{operation, method, path, query, headers, body, signal}`. GET reads share in-flight work for the same key and optionally cache the latest result. Mutations require an action. A second submission to the same source is ignored while pending.
5. **数据调试** builds unsaved files on an isolated loopback origin. The bottom panel displays up to 80 recent events, short response excerpts, state, bindings and failures. **定位** opens the target, source controller or standard CRUD adapter. Only the temporary build includes tracing and selected mocks. Normal preview can issue real requests.

Tests run in the browser with CORS, no ambient cookies and no redirects. Choose an HTTPS origin or local HTTP loopback, supply test variables and optional temporary credentials. Response previews are limited to 1 MiB and mock inputs to 256 KiB. Use synthetic data. Common secret keys are masked, but arbitrary response text can contain sensitive information. Never enter private values in the public parameter, header, state or source fields. Keep production credentials on the server.

The editable definition is the JSON literal `pageData` in a sibling module such as `index.html.data.js`. Sources alone do not add a script tag. The first binding or event links the module. The workbench groups HTML and module edits for undo and review. It preserves code outside the generated region and refuses to overwrite modified logic inside it. Use source mode for custom controllers. Standard pages require no Studio service, expression interpreter or Node.js runtime.

### Share contracts and build a stock ledger

* In **API 请求 → 项目接口与公共参数**, set a group and a shared name. Use **保留项目接口** and review the page, controller and `src/scripts/data-contracts.ts` together. The contract contains public query/header defaults and per-operation fields and types for parameters, body and row data. Other pages can select it by group. Check the field diff and potential references before saving. Studio follows SWC bindings, import aliases, re-exports and literal dependencies including open drafts. Inspect computed paths manually. Changing a method requires a new name. Put complex object validation, authentication and envelope conversion in a shared named project adapter. The default is temporary. Under **本机环境与合成样例**, explicitly save a public origin and synthetic sample per project, browser origin, profile and scene. Never save private data. Test credentials are excluded.
* The default adapter decodes JSON, text or Blob responses. Empty successes resolve to `null`. An explicit business check compares one response field with the configured scalar. Network, HTTP, parsing, business and missing-path errors are distinct. Existing project adapters are preserved. Review them separately when upgrading. Reapply the data panel to migrate an unchanged old generated controller.
* Bind an empty form to a record and select a request body model for generated controls, or keep your native controls. With write-back, successful controls replace the editable record. Carry IDs and read-only metadata separately. Form grouping respects the form owner, repeated names, radio values, checkbox groups, multi-selects and disabled controls. Passwords and file inputs stay outside these bindings. Repeat writes arrays. Under **表格内置工具**, turn off duplicate search or pagination if the source already provides it. Select a master table row into a variable and use it in a detail filter or request.
* In **计算 / 转换**, filter rows, choose primary and secondary keys and null placement, then project the price column. Use decimal strings at the API boundary and choose exact string results for money. Aggregation rounds once at the selected precision, with ties away from zero, ties to even or truncation. Count includes every row. Sum of no numbers is zero. Average and extrema then return null. Blanks are skipped and invalid numbers can raise an error. **分页前** covers all filtered rows already loaded, never unloaded server pages.
* Use a **动态路由** source called `route` with `#/orders/:id`, integer `id` and a query parameter default. Bind `$route.params.id` in a request or link to `#/orders/{selected}`. Set a title and description per pattern and show a fallback for `route.name` equal to `notFound`. Patterns match in order within one document. History restores scroll by URL. Configure host rewrites for paths without a hash.
* Updates run in dependency order, then reads and views. A debounce applies to dependent reads. Explicit refresh invalidates the Resource. Each Resource has one current key. Choose latest, ignore while running, queue or parallel per event. A hook receives `executionId` and `signal`. Check cancellation before external effects. A shared mutation source still admits only one pending submission. Debug traces show dependency edges, cache decisions, timings, state changes and binding counts. Open the binding directly from its trace.

The [inventory fixture](https://github.com/sskycn/netbaui/blob/main/tests/fixtures/inventory.mjs) exercises stock queries, purchase and sales entry, master/detail navigation and reports. The [browser tests](https://github.com/sskycn/netbaui/blob/main/tests/studio-inventory.spec.mjs) supply synthetic responses. Transaction validation, pricing and access decisions belong to the application server.

## Create and deliver an application

Run `netbaui-rs init demo --template minimal`. In that directory run `netbaui-rs dev --base / --manifest`. Open **应用** in the workbench, choose a template, select **生成并审阅**, inspect the diff and confirm. Use the default `pages` and `layouts` roots. An unrelated homepage stops creation. After first review, `src/application.json` contains public settings and generated file digests. Hand edits to generated files are preserved and reported. Check callers manually. Save open edits first. Application changes are reviewed as one staged build without opening a tab per file. Removing a route or unpublishing an article proposes deletion only for obsolete, unchanged outputs. Incoming static references, active drafts and edits to obsolete files block deletion. Move hand edits to an owned page before trying again. Copies rebase relative references inside the copied tree. Check computed links, server rewrites and application settings after manual file changes.

* **企业官网** uses a shared header, native card slots, contact form and news. Supply the form POST handler. **内容网站** adds pagination, topics, tags and client search. Change the example origin before publishing. Edit `src/content/*.md` and regenerate in Studio. Use flat `---` front matter with `title`, `slug`, ISO `date`, `description`, `category` and comma-separated `tags`. Headings, paragraphs, unordered lists, bold, code and HTTPS links are supported. Raw HTML is text. A plain CLI build consumes reviewed HTML.
* **进销存管理系统** links existing OpenAPI resources with slugs `products`, `categories` and `suppliers`. Generate them first in the API wizard. Only unchanged standalone wrappers qualify for automatic integration. Review `scripts/data-contracts.ts`. An unchanged order draft uses a stable `requestId`. The backend must deduplicate it, check stock and prices, authorize each operation and commit all lines atomically. After an uncertain write, reload in the same tab and query the receipt or retry the original snapshot. Bulk deletion can continue undispatched rows or retry definite rejections. Network failures, ambiguous receipts and interrupted in-flight writes require manual reconciliation.
* **登录与权限** is optional. The backend handles form POST login, GET session returning `{name, roles}`, POST logout, cookies, CSRF and access enforcement. A 401 redirects to login. Role filters only control presentation. Custom adapters must report session expiry. Protect private files on the server.
* **路由与布局** defines relative child paths, layout fragments, static pages, one-parameter SSG values, lazy CSR views and SSR templates. The host implements rewrites, redirects, status codes and data adapters from `application.routes.json`. The native SSR manifest supplies the render plan. **组件版本** exports independent static HTML snippets with a three-part version and checks parameters and slots before joint review. Scripts and external dependencies require manual migration.
* **构建与交付** publishes saved sources into `release-site` or `release-server` and runs a fresh deep check. Inspect analysis, warnings and ten local size records. For standalone builds add `feed.xml` and `sitemap.xml` or `application.routes.json` to `extra`. Run `netbaui-rs build` and `netbaui-rs check --deep` with matching flags, including `--manifest --base /` for SSR. Keep private settings outside `src`.

### Publishing changes

Use the nested route preview to review expanded URLs and final filenames. A dynamic pattern which intersects another page is rejected. Shared layouts wrap their children in parent order. The public site map includes concrete routes, omitting redirects, parameter patterns and error pages. Generated public pages carry canonical metadata. Keep metadata in hand-written documents under your control. Configure extra navigation links as a label followed by a page filename, one per line. For protected static or SSR routes, enforce the roles in the server manifest before serving the document.

Set `draft: true` in front matter to exclude an article. After the first generation with the current Studio, run `netbaui-rs content --json` to review changes and `netbaui-rs content --write` to regenerate the collection and build without Studio. The CLI reads top-level Markdown files in `src/content`. It checks source ownership and stages a build before replacing files. A body-only change can rebuild just one page in a running editor. A fresh CLI may compile all pages but skips writing identical files. Use Studio to regenerate the site shell or route settings. A plain `build` uses the last published HTML.

Create a fragment under **组件版本**, specify the title parameter, slot and optional button label. Bind native clicks on an instance in the data panel. Export a version before editing. Select individual consumers to fork a version beside the original and redirect their parsed static links. Leave all unchecked to upgrade in place. Compare an earlier revision in the review dialog. Fast rollback requires an unchanged file. Use an exported version for longer retention.

Bind a table to writable array state using **可编辑明细表**. Supply three distinct field names for label, positive whole quantity and non-negative decimal unit price. The fixed mode allows quantity edits and row removal while the project selects products. Each subtotal is rounded at the configured precision before summing. Keep exact prices as strings. Invalid controls block posting.

The inventory project stores documents by account and page in IndexedDB. The picker lists saved drafts, unresolved sends and conflicts after a tab closes. Writes compare revisions across tabs. The application persists the request ID and snapshot before sending. A 409 blocks retries. A receipt must match the request ID, operation, supplier and ordered product IDs, quantities and exact prices. Clearing site data removes local recovery. Browser profile access is not an authorization boundary. Do not store credentials in drafts. Use a server-owned draft store for shared devices or cross-device recovery. The generic `submission` helper accepts storage and ID callbacks. See [the SQLite host and API contract](../examples/inventory/README.md) for a runnable integration.

#### Project history and publication

In **文件 → 工程历史**, choose an operation to compare and undo its edits, moves and removals together. A prepared record is retained if generation is interrupted. Recovery checks current file hashes and dependencies, then stages the build and requires review. Completed records in `.netbaui/history` are limited to 40 operations and 64 MiB per project. Keep this private directory out of version control and deployments. Do not use it as a backup.

For a byte-for-byte rebuild with the same tools and inputs, select **下载发布配置** after delivery. Save `netbaui.release.json` next to the existing project configuration and run `netbaui-rs publish --config netbaui.release.json`. The snapshot includes the delivery directory, path prefix, compression options and selected extra files. It excludes the local listener. Download it again after changing the build settings. Keep the configuration outside the deployed directory.

Run `netbaui-rs publish --json` at the project root to refresh a Studio content collection, check the expanded route table against page outputs, build and compare a fresh compilation with the published files. Inspect `changes`, `rebuilt` and `verified`. Ordinary projects without an application model use build and deep verification. Regenerate changed application settings in Studio before publishing. Delivery from Studio refuses stale Markdown output. The command does not upload files.

#### Visual computations and event steps

* Bind separate tables to separate writable arrays. Under **自定义明细列与汇总**, add text, choice, date, boolean, integer and decimal columns. Set SKU uniqueness and quantity limits. Add a decimal `cost` after `qty` and `price` and select multiply with these two fields. Enable totals on the required columns. Wrap related controls in a form and validate it before submission. The server must recalculate amounts and enforce business constraints.
* In a computed source, select **表达式** and enter a decimal constant or `$source.field`. For example, multiply an exact inventory value by `0.001` with precision 3 to display thousands. Calculations use the shared decimal implementation. Compare values to produce a condition for visibility or actions. Preview uses available source defaults and samples.
* Set **等待非空参数** to a mapped GET parameter name such as `id` to defer a detail lookup until selection. Clearing it cancels the read and discards its previous result. Zero remains a valid ID.
* Use **步骤条件** to run a step on either outcome of a variable. **并行读取** refreshes 2–16 distinct GET sources and waits for all before continuing. Results follow selection-list order, available as `$result.0` and so on. Errors run the failure branch. Keep writes ordered and use a project TypeScript hook for custom transactions. In debug preview, choose **编辑数据源** on state, dependency and computation entries to jump to the settings. Timing instrumentation is omitted from shipped files.
* **树形表格** accepts a flat array with a unique row key and a parent key. Leave the parent empty for roots. Missing parents and cycles raise a binding error. Enter and Space toggle the first-column button. **数值指示器** sets a native meter or progress value.
* Cross-page paste rebases parsed literal references, preserving query strings, anchors and local ID remapping. Check dynamic paths, page-specific styles and external event handlers separately. Protected main content is visible on the inert design canvas. Runtime access still depends on the host.

Integer inputs are checked as exact decimals before conversion. Nested models support local references, object `allOf`, nullable values, typed arrays and item counts. Compound form controls use JSON text. Quote fractional decimals and exact amounts. A transport that already rounded a number cannot recover it. Use explicit adapters for recursive schemas and ambiguous unions.

#### Business editing

* Shift-drag in the design canvas to enclose complete elements. Shift-click adjusts the selection. The star beside a library entry pins it in this project's browser preferences. Extracting a region with static IDs carries the IDs as instance parameters and keeps label and ARIA associations. The existing page still owns the scripts, state and bindings.
* **数据** lets you choose a unique target ID directly. Under **表格内置工具** choose Chinese labels. **自定义列标题** sets per-field headings that follow column reordering. For a master table, write a row key or a complete selected record to a writable variable. Use keys for query parameters. In detail tables, an option source supplies choices by key. Use a later lookup column for price and multiply price by quantity in another column. The [purchase request guide](../examples/applications/purchasing/README.md) walks through an independent application.
* For changes to a single numeric CSS value in a plain page stylesheet, Studio can reuse the existing SWC field ranges when the unit and UTF-8 length stay the same. Changes to units, length or structure take the parser path. Protected comments still require manual review.
* The editable detail table checks the entire dataset including read-only and calculated fields. Decimal uniqueness compares exact values, preserving display scale. For lookup catalogs above 200 choices, focus or press the native selector to populate all options. Focus first when automating selection. Above 200 rows the editor mounts 48 rows at a time. Set `virtual:false` in the table configuration for irregular heights. Call the returned updater's `reportValidity()` before custom submissions. It returns a boolean and focuses the first known error. Pass an AbortSignal to `detailRows(table, config, change, signal, get)` and abort it to release the table. The optional `get(name)` reads current lookup data. Call `update.options()` when it changes.
* Under **表达式**, chain up to 16 additional operations, or reference a second computed source. Exact division and percentage default to two places with ties away from zero. Half-even and truncation toward zero are also available. A zero divisor is an error. Apply a precision to each step when required, or split computations across sources for different precisions.
* Use IF with all or any conditions, nested branches, Switch, stop, named reusable steps and custom `nb:` events. `$event` reads the event detail unless an existing source owns that name. `$result` refers to the preceding operation. A shared flow expands the execution steps only. Final steps run on normal exits, early stop and errors, and are suppressed for cancelled executions. Each branch accepts up to 32 steps, ten nesting levels and a page-wide limit of 1,024 expanded steps. Use a local TypeScript function for other logic.
* In data debugging, pause the next action and step or resume. Filter by source, target or event, then open the source, binding or event configuration. Step results include elapsed milliseconds. Slow records above 100 ms are marked. This instrumentation only runs in the temporary preview. Do not use confidential data in debugging sessions.
* When pasting across pages, review source reuse, rebinding or renaming, attached events, local modules and styles. Simple class and ID rules are copied selectively. Adding a whole stylesheet is opt-in. Read-only containers with literal `nb-use` instances allow copying. Studio verifies references before pasting. Use source mode for definitions with IDs, protected regions or nested instances. Undo also restores the companion source file. Review dynamic references, external scripts, custom hooks and complex selectors manually.

## Manage local projects

Run `netbaui-rs studio DIRECTORY` with an existing, trusted workspace directory. Open the printed **NetbaUI Projects** URL. The launcher lists immediate child directories containing `netbaui.config.json`. Names start with a letter or digit and contain only letters, digits, `-` and `_` (128 UTF-8 bytes maximum). Symbolic links are excluded. **创建项目** uses `init` and requires a new directory. **启动** starts the same development tools as `dev --reload`. Each editor opens in a separate tab. Save important drafts before stopping the project. Refreshing the manager leaves those tabs running.

Up to four projects can run at once. Source and output must stay inside their project. The launcher pins these directories and assigns independent loopback ports without editing configuration. Stop and reopen the project to change roots. Save before stopping. Ctrl+C ends all sessions. The manager has no project deletion or arbitrary directory browser. A normal `dev` session does not enable project management.

Failed editor reviews retain `error` text and include a `diagnostic` object. The page list exposes the last build failure in the same form alongside the last successful routes.

## Browse compiled pages

Choose **项目页面** to search the last successful build by title, source, path or rendering mode. The list includes handwritten and generated pages, error documents and static previews of SSR templates. Search for **零 JS** to filter script-free results. Links open a new tab. Reopen to refresh the list. Failed builds keep the last successful output with a diagnostic. Closing restores focus without replacing drafts.

## Edit a handwritten page

1. Choose **项目页面 → 编辑源码** on a trusted UTF-8 HTML, HTM or `.nbhtml` entry. The editor opens the actual file. Managed static documents retain their own editor.
2. Type in **页面源码** or select an element to edit its literal text and supported attributes. Edit existing literal parameters on `nb-use` and `nb-layout`. Identity, file references and expressions stay in the source. Insert a component before the selection, append it to the body, or use **插入到所选容器末尾** inside a literal `nb-card`, `nb-stack`, `nb-grid`, `nb-flex`, `nb-container`, `nb-dialog`, `nb-drawer` or `nb-collapse` with an explicit end tag. The palette includes text areas, selects, checkboxes and switches. Set labels, help and applicable required, disabled, checked and read-only attributes. Connect **点击事件** on `nb-button` to an existing target with a simple ID, or choose **关闭当前对话框**. The sample is inert. Only the site preview executes application scripts.
3. Drag adjacent text-only headings, paragraphs, buttons, badges, tags or alerts to swap them. Alternatively select an item and activate **上移** or **下移** with Enter. Moves stop at comments, expressions and unrecognized markup. Undo and redo share a tab-local history, up to 60 changes depending on file size.
4. Choose **审阅源码** to compile a temporary copy and inspect the proposed change. Follow the line link for an error in this file. Only **应用到项目** writes the reviewed change. An external edit invalidates the review. Copy your draft before reopening and merging manually.

The editor patches UTF-8 ranges without serializing the document tree. It preserves unedited content including the BOM, line endings, unknown markup, scripts and front matter. Edit dynamic expressions, custom behavior and unlisted elements directly in the text. New lines use the first line ending in the file. Files are limited to 4 MiB and the outline to 1,000 entries. Keep one writer per page. The source editor and its shared range helpers load on demand and stay outside site bundles.

The **清空筛选** button resets filters, dependent options and paging. Required filters clear the table until the next valid search. Field errors use visible text and native validity feedback.

## Compose a static page

In **静态页面**, choose a saved page or create one with a lowercase slug and title. Pick a vertical stack or responsive grid. Click a heading, subheading, paragraph, card, note, badge, quotation or code block to append it, or drop it at a position. Select a block with Enter or Space to edit its text. Use **上移**, **下移** or **删除** without dragging. **手机宽度** constrains the preview to 376 CSS pixels at the default font size.

**内容区 HTML** edits the same blocks, one element per line. Use the displayed tags, classes and escaped text. Invalid source keeps the previous preview and disables review. The server receives typed blocks and escapes their text. It never executes editor source. Each page holds 1–60 blocks of up to 500 characters. Undo and redo retain up to 60 local edits. Switching pages retains drafts in the open dialog and resets history. Closing discards unapplied drafts. Use a code block for literal `{{nb:…}}` examples. Those tokens are reserved for template parameters in other blocks and titles.

**审阅页面** checks a temporary build. **应用到项目** writes a standalone, script-free page at `<pages>/<slug>.html` and records its blocks and digest in `.netbaui/studio.json`. Reopen it from the same selector. Use the source editor for handwritten pages. Concurrent edits and changes to managed HTML stop synchronization. Keep custom files separate and add links in the host navigation. Upgrade all editors before saving the optional documents field. The editor module loads on demand (7,183 bytes, 2,849 with Node 24 gzip level 9) and stays out of published sites.

## Try the workflow

1. Under **接口与操作**, try the bundled members example, choose **导入文件** or use **URL 导入**. Studio recognizes JSON and YAML by content, including URLs without extensions. It accepts OpenAPI 3.0, 3.1 and Swagger 2.0 and ignores any declared server URLs.
2. Expand the page summary. Check the title, slug, API base, row key, pagination and response paths. The example reads rows from `data.items` and the count from `data.total`. The API base defaults to the current origin. Set a prefix such as `/api` separately from the static deployment path.
3. Under **页面设计 → 操作按钮**, select operations. Delete starts unchecked. Expand a row to configure the button. Use **表单字段** to edit inputs and the arrow buttons to reorder fields. Open a row menu in the preview, select **停用**, enter a reason and confirm. The footer shows the simulated request and refresh. Try empty results, a failed submission and reset. Preview requests stay in memory.
4. Under **样式与主题**, edit light and dark color pairs, review contrast warnings, and set density, typography, radius, page padding and sidebar width. Switch preview width and appearance independently. Clear **生成当前操作页面** if you only want a theme.
5. Choose **查看变更**. Expand each path to inspect the before and after text. Cancel or press Escape to keep editing. Only **应用到项目** writes the reviewed files and builds the application. The link to the generated page opens a real application. A list may immediately issue a GET via the project's adapter. The example contract supplies simulated preview data only. Provide a backend for integration.

## Design generated pages

In **接口与操作**, select a saved page or import a contract. The four sections under **页面设计** share a live preview with simulated data. Use the checkboxes, arrow buttons and per-row settings. Tab moves focus, Space toggles a checkbox and Enter opens settings.

| Section | Available settings |
| --- | --- |
| **表格列** | Set labels, visibility, order, width (48–960 px or automatic), alignment and format. Use plain text, badges, two decimal places for numbers or yes/no for booleans. A hidden row key remains available to requests. Keep at least one visible column. |
| **查询条件** | Change labels, order, visibility, placeholders and help for list filters. Pagination inputs are automatic. Required filters delay the first list request until submission. |
| **表单字段** | Choose an operation to edit input or detail fields. Change labels, order, visibility and hints. Plain strings support single-line and multiline input. Enums and booleans use selects. Hidden optional inputs are omitted from requests. Required inputs stay visible. |
| **操作按钮** | Customize the search, toolbar and row buttons. Set labels, variants, group order, confirmation text, submit text and refresh behavior as applicable. Details with no inputs or prompt load automatically. The route determines whether a row key is needed. |

Try the members example. Choose the badge format for `status`, add a placeholder to `q`, write help for the create form’s name field and choose an outline button. Open the form in the preview. **恢复字段默认值** resets an individual field’s label, visibility and presentation in place. Review the diff before applying.

In single-page mode, check an operation to generate it. To keep the mapping while hiding the trigger, expand its settings and clear **显示按钮**. The generated module omits the hidden action. Enforce authorization on the server.

In a batch, choose **指定页面与接口**, select operations and click **设计页面** before or after generation. Only this source is loaded. **保留设计** keeps the edits in the current browser tab. Escape or Cancel discards the current dialog edits. Repeat for other pages. **仅保存清单** leaves designs in memory. Use **查看变更 → 应用并同步** to write the designs and generated files together. For automatic discovery, generate first and edit the saved page in single-page mode.

### Undo edits and notify another component

Drag a field or action caption within its group, or use the up and down buttons. Each single API page and batch design dialog has a separate undo and redo history. A run of typing in one field counts as one change. A new edit clears redo. Up to 60 steps are kept in the tab, fewer for large initial designs. Opening a different page, saving a single page or closing a batch design ends that history. Project and page themes keep separate histories. The controls do not revert published files.

For a write operation, enter a **成功事件** such as `members:created`. Both parts start with a lowercase ASCII letter and can also contain digits and hyphens. The complete name has at most 80 characters. Leave it blank to omit event generation. After a successful submit the page root dispatches one bubbling `CustomEvent`. Its detail contains only `operationId`. Validation failures, failed requests, cancellation and destroying the view do not dispatch it. The mock preview records the name in the request trace. The real event is available in the generated site.

For the team example, add `<span id="saved" hidden>Saved</span>` and this listener in a project-owned entry module. Keep server authorization and any data reloads in the application.

```js
const listener = new AbortController();
document.addEventListener('members:created', event => {
  if (event.detail.operationId === 'addMember') {
    document.querySelector('#saved')?.removeAttribute('hidden');
  }
}, { signal: listener.signal });
window.addEventListener('pagehide', event => {
  if (!event.persisted) listener.abort();
});
```

### Preserve designs across API changes

Keep source selection, page mappings and menu settings in `netbaui.openapi.json`. Commit `.netbaui/studio.json` with the designs. Studio and `netbaui openapi` both read this state when synchronizing. Upgrade local and CI tools together before sharing new settings. The first sync of an existing project can update the shared `resource.js` helper.

- Operations match by ID, then method and path. Fields match by operation, location and name. Compatible labels, visibility, order, column widths, formats, placeholders, help, controls and button settings survive. Untouched labels follow the contract.
- New fields follow existing ones. Hidden inputs that become required reappear. Incompatible formats or controls revert to the schema defaults with a diagnostic. Constraints, enum choices and request paths come from the updated document.
- Renaming a field removes the old one and adds a new one. Review the design again if the operation kind or row binding changes. Method changes still require approval. Manual conflicts and stale reviews block writes. Run `netbaui openapi --check --json` for manifest-managed pages after sync.

## Dictionaries and related APIs

Use **页面设计 → 数据字典** to give raw values readable labels. A dictionary belongs to one page. Reuse it across columns, filters, detail fields and different forms. Expand a field to bind it individually, start with **从枚举创建** for enums or booleans, or choose **按接口定义** to remove a binding. **恢复字段默认值** also unbinds that field. Deleting a dictionary detaches all its references after confirmation.

Try the [contacts contract](dictionary-example/contacts.yaml) and its [batch file](dictionary-example/netbaui.openapi.json) from a checkout with dependencies installed. The sample needs no business server for the Studio preview.

```sh
pnpm build
pnpm netbaui init my-directory --template shell
cp docs/dictionary-example/* my-directory/
pnpm netbaui dev --config my-directory/netbaui.config.json
```

1. In **批量生成 → 设计页面**, expand the `status` column and choose **从枚举创建**. Change the display names for `enabled` and `disabled`. Under **绑定字段**, check the other `status` fields. The UI shows labels while requests keep the original values.
2. Choose **新建字典**, name it 地区, pick **关联接口** and select `listRegions`. The editor infers the root array, integer `id` and display field `name`. Bind the `regionId` fields.
3. Add 城市 using `listCities`. Check that the list path is `items` and the parent query parameter is `regionId`. Bind the `cityId` fields and select `regionId` as **上级字段** for each. Try changing regions in the filters and in the create form. Child selections clear down the chain. Editing a row restores matching selections in parent order.
4. Choose **保留设计 → 查看变更 → 应用并同步**. Only the contacts page needs to be in the batch. The generated page expects real GET responses such as `[{"id":0,"name":"East"}]` from `/api/regions` and `{"items":[{"id":12,"name":"Suzhou"}]}` from `/api/cities?regionId=0`.

| Source | Configuration and behavior |
| --- | --- |
| **固定选项** | Enter up to 500 nonempty values of a single type (string, integer, number or boolean) with labels. For **按上级值筛选**, enter the raw parent value as text on each item. Values must be unique per parent. Enum inputs stay within the contract. For independent fixed lists, new enum choices fall back to their raw text. |
| **关联接口** | Select a GET list from the loaded document, including resources without generated pages. Reload the document for the full list when editing a saved page. Alternatively enter a relative GET path, e.g. `/regions/{id}/cities`. Use a single path placeholder or one query parameter for a parent. Leave the list path empty for a root array. Manual response paths can use dots, e.g. `data.items` and `profile.name`. Provide one complete array with distinct typed values. There is no automatic pagination or server-side search. |

Parents belong to the same column set or the same operation and location. Keep input parents visible. A hidden output column can still supply a row value. Cycles, pagination inputs, passwords and write-only fields are excluded. Badge styling also works with mapped column labels. Unmatched values and failed lookups show raw values in cells. Selects expose loading, empty and retry states.

During sync Studio matches stable operation IDs first, then unused method and path pairs. Ambiguities require review. If a parent disappears, changes scalar type or loses a compatible binding, review the proposed removal of dependent bindings down the chain. Dictionary definitions remain available to rebind. Linked GET lists must still provide usable value and label fields. The query parameter must accept every bound parent type, including integer values for a number parameter. Unmapped required parameters, password fields and incompatible mappings block the write. Manual URLs have no contract for Studio to check.

Studio uses simulated options. The generated page uses the project's API base, `request` adapter and `can(operation)` check with the selected operation ID or `GET /path` for a manual path. Authorize each request on the server. Reads are shared by dictionary and parent within the mounted page. Closing a form releases its subscriptions. Destroying the page aborts outstanding reads and clears the in-memory cache. Never put credentials in dictionary settings.

Sync preserves compatible bindings in `.netbaui/studio.json` and reports detached bindings when a field changes type or loses its parent. Selected lists follow operation IDs, with a route fallback, and update their response paths. A missing list or incompatible value, label or query key blocks batch writes. Open **设计页面** again and repair the binding. Manual paths stay under project control.

## Edit a batch visually

Choose **批量生成** or append `#batch` to the Studio URL. Studio loads `netbaui.openapi.json` beside the project configuration, starting a draft if the file is missing. Opening the editor, selecting a source or reloading the manifest never contacts document servers.

Try two local contracts from the NetbaUI checkout after installing its dependencies.

```sh
pnpm build
pnpm netbaui init my-console --template shell
cp docs/openapi-example/* my-console/
pnpm netbaui dev --config my-console/netbaui.config.json
```

1. Pick a source under **接口来源**. Select **读取接口** for one document or **读取全部** for all. Add, remove or reorder sources. Enter project-relative paths or direct HTTP(S) URLs. Set the request prefix per source. Use a local project copy of protected documents. Batch URLs cannot contain credentials, queries or fragments.
2. Search **接口列表** by name, route, method or operation ID. A resource checkbox toggles all visible operations in its group, including deletion. **选择推荐项** adds list, detail, create and edit operations only. **自动发现列表资源** omits `pages` and follows CLI discovery rules. Choose **指定页面与接口** to select individual operations.
3. Selecting operations creates pages by resource. Alternatively, use **新建页面** before assigning operations. Pick **当前页面** to edit the title, slug, row key, collection and paging paths. Studio preserves existing `operationId` and `GET /path` selectors. Review entries marked **未匹配** after a contract change, remove stale selectors and select replacements.
4. Enable **补充菜单入口** and use the arrow buttons to order sources and pages. Disable **新增菜单入口** per page or override **菜单名称**. The sidebar shows candidate links. Generation only appends missing links. The project keeps control of existing labels, icons, grouping and order. Removing a configuration entry leaves existing files, links and saved mappings intact.
5. Expand **查看清单 JSON** to inspect the draft. **仅保存清单** validates documents and selections and previews a manifest-only write. **查看变更** rereads all sources, checks the candidate project and shows page, operation and file differences. **应用并同步** rechecks document digests, applies the manifest and generated files together and builds the application. Changes to the method, operation kind or row placement need a separate confirmation. Canceling the review leaves files untouched.

Repeat **查看变更** when the API changes. Only changed files are written. Manual conflicts and stale previews block the batch. Preview again if just a document changed. For external edits to project settings or the manifest, check your draft before choosing **重新载入**. Drafts survive tab switches within Studio. Refreshing the browser discards unsaved edits.

Studio manages the default manifest and regular files inside the project. It rejects absolute paths, parent traversal, top-level hidden directories and symlinks. Use [`netbaui openapi --batch`](openapi-cli.md) for other manifests or external files. Run `netbaui openapi --check --json` in CI. The example contracts have no backend. Generated pages can send requests to configured services when opened.

## Contract mapping

The [list protocols](openapi-cli.md#choose-a-list-protocol) apply to both editors and the CLI. Verify the page or cursor query name and response paths. The local simulation uses sample rows. Use the site preview for real requests.

| Example | Initial behavior |
| --- | --- |
| `GET /members` | Query controls, [table](data.md), empty and retry states. Read a root array or a nested collection. Page locally when server paging is unset |
| `GET /members/{id}` | Show readable detail fields in a native dialog |
| `POST /members` | Open a create form with the operation's required fields |
| `PATCH /members/{id}`, `PUT /members/{id}` | Seed available initial values from the row. PATCH sends required fields and changed optional fields. Nullable body controls support an explicit null |
| `POST /members/{id}/disable` | Encode the row key, collect a reason, ask for confirmation, accept a 204 and optionally refresh |
| `DELETE /members/{id}` | Confirm the target. The table corrects an invalid last page on refresh |

Paths group resources. Tags suggest titles. A page can have one list. Studio supports a single path parameter occupying an entire segment, scalar query parameters, flat JSON objects, enums, booleans, numeric fields, dates, email, read-only and write-only properties, local references and simple object composition with `allOf`. Request and response controls use separate schemas. Native validation complements server validation. The table cancels stale queries. Forms prevent duplicate submissions and keep drafts on errors. Closing a dialog cancels the client's wait. The server may already have received the operation.

## Import and sync a URL

1. Select **URL 导入**, enter a direct document URL such as `http://localhost:8080/v3/api-docs`, then choose **读取文档**. If you have a Swagger UI link, use the JSON or YAML address that supplies it. To try the bundled document over HTTP, append `example.json` to the current Studio URL. Choose a resource and generate the page.
2. After an API change, select a page under **项目页面** and click **同步更新**. For a local file use **重新选文件同步**. To switch to a different URL, check **用此地址同步当前项目页面** in the URL form. Saved operations identify the resource even for a customized page slug.
3. Check **接口变化** and the preview. Review methods, paths, fields, required inputs, enums, response paths, row keys and pagination. New operations require explicit selection. Under **同时更新关联页面**, select any other saved pages from this URL to review and build together.
4. Under **查看变更**, inspect generated markup, request functions and settings. Only **应用到项目** writes files. Canceling or a failed read leaves the project on disk unchanged. Studio never polls the source or fetches a saved URL on startup.

Studio matches operations by unique `operationId`, then by method and path. Fields match by location and name. Compatible label overrides, field order, visibility, page theme and API base survive a sync. New constraints take effect, including making newly required inputs visible. Reselect operations that changed kind or moved between page and row actions. If all matches disappear or the operations split across resources, reimport and review the mapping manually. A duplicate slug cannot overwrite an unrelated saved page. Missing row keys for row actions and incomplete paging mappings block generation.

The native dev server fetches the HTTP(S) document, so browser CORS access to the document server is unnecessary. It checks `ALL_PROXY`, `HTTPS_PROXY` and `HTTP_PROXY` in that order. Set `NO_PROXY` for internal document hosts before starting the CLI. Localhost names and literal loopback addresses always connect directly.

Use trusted URLs only. Studio skips redirects and sends no browser cookies or API authorization headers. For authenticated services, download the document and import the file. A URL with a query string is available only in the current editor view. Re-enter it after reopening the project. Keep secrets out of hosts, paths and document fields.

## Project ownership

Use **撤销** and **重做** under **外观设置** to review up to 60 theme edits, including presets and resets. A continuous slider or color drag counts as one change. A new edit clears redo. Switching the selected page or theme scope starts a new history. Preview-only appearance changes do not change the saved theme.

Studio can read existing file mappings. Applying a new import or sync stores extra page metadata in `.netbaui/studio.json`. Older editors reject those fields. Use the same updated CLI across the team when sharing the settings file. Ordinary builds ignore Studio settings.

A project theme links into a recognized layout or a complete standalone home document. Existing personal preferences take priority over template defaults. Load handwritten overrides after the generated stylesheet. For **当前生成页面**, color and size overrides apply to that page and the mode and density apply to the operation area. Unknown layouts get a standalone entry. Add its navigation link manually.

| Default path | Maintenance |
| --- | --- |
| `.netbaui/studio.json` | Version, theme, selected operations, fields, mapping defaults, document source and digests. URLs without query strings are saved for sync. Check whether the source can be shared before committing. Production builds work without this file |
| `src/assets/generated/theme.css`, `src/assets/generated/members.theme.css` | Project and page CSS variable overrides |
| `src/pages/members/index.html` | Project-owned after creation. Rename the entry title and existing navigation manually |
| `src/layouts/generated/members.html`, `src/scripts/generated/members.js` | Managed content, field definitions and operation settings |
| `src/scripts/generated/members.requests.js`, `members.requests.d.ts`, `members.types.d.ts` | [Standalone requests and types](openapi-cli.md#standalone-requests) |
| `src/scripts/generated/resource.js` | Shared project helper for native controls, table interaction, cancellation and cleanup |
| `src/scripts/generated/_lookups.js` | Optional helper for value labels, cascading controls and option reads. Only pages with active bindings import it |
| `src/scripts/api.js`, `src/scripts/members.js` | Created only if absent. Extend the adapter and the page here |
| `src/layouts/menu.html`, shared layout, preference script | Review optional menu and theme integration patches |

The adapter exports `request({ operation, method, path, query, body, signal })`. Return the parsed response or null for no content. Thrown errors may include an `error.fields` map of field names to validation messages. The entry's `can(operation, row)` controls visibility and is checked again on submission. Enforce authorization on the server. Generated interactions use ordinary ES modules and require JavaScript. Stop the development server before running `netbaui check` and `netbaui build`.

## Limits and safeguards

- Each UTF-8 JSON or YAML document can be up to 4 MiB. Use ordinary maps, sequences and scalars in YAML. Expand anchors, aliases and merge keys and remove explicit tags. Remote reads time out after 15 seconds. Handle external references, ambiguous unions, uploads, nested request forms and custom paging protocols in project code.
- Studio binds to `127.0.0.1` and checks the host, origin and session header. The application port has no editing endpoints. Keep credentials out of API bases, fields, enums and project settings. Studio assets, mock records, real responses and the original contract are excluded from generated pages.
- Sources must be inside the project and separate from the output and `.netbaui`. Review checks a temporary candidate project. Symlinks and special files are refused. Ordinary sources are limited to 128 MiB together, a single-page draft request to 1 MiB, a batch request to 4 MiB and each managed text file to 4 MiB.
- Only the latest review is active in a session. Changed generated files, stale settings and concurrent target edits block replacement. Merge manually or use another slug. Failed builds roll back still-owned changes while preserving the last successful publication. Deselecting operations never deletes project files.

## Build dependencies

The native CLI's optional `project` feature uses `ureq` with Rustls for bounded HTTPS requests and `saphyr-parser` for streaming YAML events. Both direct dependencies offer MIT and Apache-2.0 licensing. The importer limits nesting and event count before constructing the JSON data model. These crates stay out of the browser and the standalone HTML expansion library.

On macOS arm64 with Rust 1.100.0, the stripped CLI at `0cdae9c` grew from 12,425,648 to 12,558,096 bytes with dictionaries. The generated `resource.js` helper grew from 11,479 to 12,672 bytes (4,091 to 4,430 with gzip -9). Pages with active bindings also import `_lookups.js` at 7,485 bytes (2,631 with gzip -9), plus their own dictionary settings. The designer, YAML parser and sync client stay out of the browser application.
