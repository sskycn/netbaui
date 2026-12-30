# NetbaUI Studio

[简体中文](dev-studio.zh-CN.md) · [Blank App Shell](app-shell.md#start-with-a-blank-workbench) · [Native compiler](compiler-rust.md)

Studio is a local editor included with `netbaui dev` and `netbaui-rs dev`. Use it to adjust project styles, generate operation pages from a file or URL, and update the pages when the API changes.

```sh
netbaui init my-app --template shell
cd my-app
netbaui dev
```

For an existing project run just the last command. From a source checkout, run `pnpm build`, `pnpm netbaui init my-app --template shell` and `pnpm netbaui dev --config my-app/netbaui.config.json`.

Open the **NetbaUI Studio** URL printed in the terminal. Each session gets a separate loopback port. The other URL serves the application using the configured host, port and base. Studio leaves the preview HTML untouched. Add [`--reload`](workflow.md#local-development-and-delivery) to refresh the development page automatically. Run `netbaui dev --no-studio` for application preview alone, or `netbaui watch` to rebuild without either server. Stop with Ctrl+C.

For batch generation and CI checks, use [`netbaui openapi`](openapi-cli.md). The editor and CLI share `.netbaui/studio.json`. Reload Studio after writing changes from the command line.

## Visual workbench

Choose **可视化工作台** from Studio or a running project in the launcher. The workbench loads at `/workbench` on the Studio port. **工具** opens the existing theme, OpenAPI, CRUD and static page editors. Use the project button to return to the launcher when working in a multi-project session.

### Build a home page

1. Choose **新建**, enter `pages/home.html` relative to your configured source directory and select **空白页面**. Use **响应式首页** to start with all five sections. To work on an existing home page, open it in **页面** and review its contents before editing.
2. Drag **导航栏**, **图文区域**, **卡片列表**, **联系表单** and **页脚** onto the canvas. Drop on an edge to reorder or in the middle of a container to nest. To append a section, click **根节点** then the component. The DOM tree accepts the same gestures. Use **预览示例** to inspect the default source. Components with an optional JS controller show a module example. Inserting those examples adds the native host. Integrate the controller and its cleanup in your module when needed.
3. Double-click a leaf to edit text. Select an element to edit properties, reuse a Class or choose normal flow, Flex or Grid. The style inspector adds reusable class rules in the page head. **生效范围** selects the base, 900 px or 600 px breakpoint. Existing inline styles retain their priority. Use the source editor for arbitrary CSS, fragments without a head, event handlers and dynamic templates.
4. Check desktop, tablet, phone or a custom viewport. **分屏** synchronizes the editor and static canvas. The canvas approximates component markup, loads local linked CSS and supported raster images, and never runs project scripts. **预览** hides editing overlays. **运行** opens the saved development build on its own origin for testing scripts, layouts, themes and form behavior. Supply your own form handling before deployment.
5. **保存** stages all changed tabs, checks the candidate build, then shows the original and proposed files. Confirm to write and rebuild. **构建** performs a full development build of saved files. Use `netbaui-rs build --max-compress` in the project for optimized distribution. The editor, component catalog and selection markers stay out of the site.

Use Ctrl or Command with S to review, Z to undo, Shift+Z to redo and C/V to copy and paste elements. Escape selects the parent, Enter selects the first child, Alt+Up/Down reorders siblings and Delete removes an element. The toolbar and inspector provide equivalent buttons. Drag the side dividers or focus a divider and use the arrow keys.

### Source and draft safety

**文件** filters by path and supports creating, copying, moving and renaming source files and directories. Edit HTML, NBHTML, CSS, JS and TS under the configured source root. Managed documents stay read-only. Moves preserve source contents and leave import paths unchanged. A broken reference detected by the staged build blocks publication. The editor rejects hidden paths, links, overwrites during creation and directory transfers containing unsupported files. Limits include 4 MiB per text file, 16 MiB per review request, 48 open tabs and 5,000 canvas nodes.

The editor patches verified byte ranges in the current source. Comments, dynamic expressions and unsupported constructs can restrict structural edits. Use **源码** to edit them directly. Save the project before closing the tab or stopping the server. Browser session storage can recover unsaved tabs on reload at the same address, subject to the browser's storage limit. Layout preferences use local storage. Keep secrets out of project source. Focus, refresh and save check for external changes. **比较与合并** lets you reload or edit a merged draft for another review. Disk contents are checked again at apply time.

## Manage local projects

Run `netbaui-rs studio DIRECTORY` with an existing, trusted workspace directory. Open the printed **NetbaUI Projects** URL. The launcher lists immediate child directories containing `netbaui.config.json`. Names start with a letter or digit and contain only letters, digits, `-` and `_` (128 UTF-8 bytes maximum). Symbolic links are excluded. **创建项目** uses `init` and requires a new directory. **启动** starts the same development tools as `dev --reload`. Each editor opens in a separate tab. Keep the tab open to retain its unsaved draft. Refreshing the manager leaves those tabs running.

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
