# NetbaUI 0.8.2 API index

The [machine inventory](public-api.json) maps every package entry, module export, class, custom property, discovered data hook, dependency and listener site. Per-component records include top-level options, events, returns, ownership, errors, examples, tests and built size. Configuration and semantic groupings are curated. Names and sizes are checked against production files. Nested record, callback and field schemas live in the linked guides. Hook families can overlap. Internal selectors and controller adapter hooks are included for auditing and are not promises of new extension points.

## Choose the smallest entry

- Link `dist/netbaui.min.css` or import `@netba/ui` in a CSS-aware build. Reset is separate. No script is required for the 16 base components, four layout primitives or static form and application patterns.
- With native ESM, preserve relative paths under `dist`. In a package resolver replace the initial dot in the entry column with `@netba/ui`. `./components/*` also exposes each controller. Import from `./core` for explicit interactions. Use `init(root)` for declarative descendants, then `scan()` for added content and `destroy()` for teardown. `./auto` initializes the document and exports `bindings`. Avoid initializing the same host through separate standalone bundles.
- Use one connected element or a matching selector. By default the same factory returns the existing instance. Apply updates on the handle. Destroy owned instances when unmounting, including registered form controls through their owning form. Page compositions destroy children they create and borrow supplied instances. Temporary messages use `dismiss`, loading uses `hide` and `confirm` settles a promise.
- A disabled native field is excluded from submission. Multi-value controls keep typed IDs for getters and serialize strings through native form entries. User choices fire input before change. Setting a value programmatically is distinct from user interaction. Cancelable `nb:before…` events can veto a transition. Invalid hosts and malformed options can throw. A rejected operation, an ignored action and validation failure have component-specific results.

```html
<link rel="stylesheet" href="/dist/netbaui.min.css">
<label>Device <select class="nb-select" id="device"><option>Monitor</option></select></label>
<table class="nb-table" id="farms"></table>
<script type="module">
  import { createSelect } from '/dist/components/select.js';
  import { createTable } from '/dist/components/table.js';
  const devices = createSelect('#device', { searchable: true });
  const farms = createTable('#farms', {
    data: [{ name: 'Hill', active: false }], search: true,
    columns: [{ field: 'name', searchable: true }, { field: 'active', filter: 'boolean' }]
  });
  // If removing this view, call farms.destroy() and devices.destroy() first.
</script>
```

A table paginates by default. `pagination: true` keeps defaults, `pagination: { pageSize: 20 }` configures them. `clearFilters()` preserves the search term. Use `refresh()` to repeat a query and `setData(rows)` to change datasets. A form’s `setValues` patches fields, `load` replaces the record and its baseline, `reset` restores it and `accept` accepts current values. Await lazy loading or validation before relying on completion. Independent permission checks are the default for `createTree(host, { nodes, checkable: true })`. Cascade is opt-in.

## Components

Each table links to the component guide. The last column shows the measured standalone minified gzip projection in bytes for JS entries. CSS-only markup shares the 7,891-byte gzip core stylesheet. `own` and `sync` are reserved adapter hooks, omitted from the user-facing method lists. See the inventory for all 303 observed method slots, including these 20 hooks.

### Native markup

| Export or pattern | Purpose | Entry | Factory helpers / instance methods | gzip |
|---|---|---|---|---:|
| [`typography`](components.md) | Text and headings | `.` | .nb-body, .nb-code, .nb-heading, .nb-heading-lg, .nb-heading-sm, .nb-muted, .nb-number, .nb-secondary, .nb-small | CSS |
| [`link`](components.md) | Navigation links | `.` | .nb-link | CSS |
| [`divider`](components.md) | Section boundary | `.` | .nb-divider, .nb-divider-vertical | CSS |
| [`button`](components.md) | Native actions | `.` | .nb-button, .nb-button-block, .nb-button-danger, .nb-button-ghost, .nb-button-icon, .nb-button-lg, .nb-button-outline, .nb-button-primary, .nb-button-secondary, .nb-button-sm | CSS |
| [`field`](components.md) | Label, help and feedback | `.` | .nb-error, .nb-field, .nb-help, .nb-label, .nb-required | CSS |
| [`input`](components.md) | Text entry | `.` | .nb-input, .nb-input-lg, .nb-input-sm, .nb-input-source | CSS |
| [`textarea`](components.md) | Multiline entry | `.` | .nb-textarea, .nb-textarea-lg, .nb-textarea-sm | CSS |
| [`select-native`](components.md) | Native options | `.` | .nb-select, .nb-select-lg, .nb-select-sm | CSS |
| [`checkbox`](components.md) | Boolean or multi-value | `.` | .nb-checkbox | CSS |
| [`radio`](components.md) | Single choice | `.` | .nb-radio | CSS |
| [`switch`](components.md) | Boolean switch | `.` | .nb-switch | CSS |
| [`card`](components.md) | Grouped content | `.` | .nb-card, .nb-card-body, .nb-card-footer, .nb-card-header | CSS |
| [`tag`](components.md) | Inline label | `.` | .nb-tag, .nb-tag-danger, .nb-tag-info, .nb-tag-primary, .nb-tag-success, .nb-tag-warning | CSS |
| [`badge`](components.md) | Status or count | `.` | .nb-badge, .nb-badge-danger, .nb-badge-dot, .nb-badge-info, .nb-badge-primary, .nb-badge-success, .nb-badge-warning | CSS |
| [`alert`](components.md) | Inline feedback | `.` | .nb-alert, .nb-alert-danger, .nb-alert-info, .nb-alert-success, .nb-alert-warning | CSS |
| [`table-native`](components.md) | Tabular content | `.` | .nb-table, .nb-table-bordered, .nb-table-compact, .nb-table-scroll, .nb-table-striped | CSS |
| [`container`](layout.md) | Width constraint | `.` | .nb-container, .nb-container-fluid | CSS |
| [`grid`](layout.md) | Responsive tracks | `.` | .nb-grid, .nb-grid-auto | CSS |
| [`flex`](layout.md) | Wrapping row | `.` | .nb-flex | CSS |
| [`stack`](layout.md) | Vertical flow | `.` | .nb-stack | CSS |
| [`form-layout`](forms.md) | Native form layout | `.` | .nb-form, .nb-form-columns, .nb-form-footer, .nb-form-inline, .nb-form-summary | CSS |

### Interactions

| Export or pattern | Purpose | Entry | Factory helpers / instance methods | gzip |
|---|---|---|---|---:|
| [`dialog`](interactions.md) | Native dialog surface | `./components/dialog` | init, open, close, toggle / open, close, toggle, destroy | 1953 |
| [`drawer`](interactions.md) | Native dialog surface | `./components/drawer` | init, open, close, toggle / open, close, toggle, destroy | 1961 |
| [`popover`](interactions.md) | Anchored panel | `./components/popover` | init / open, close, toggle, destroy | 2953 |
| [`dropdown`](interactions.md) | Anchored panel | `./components/dropdown` | init / open, close, toggle, destroy | 3358 |
| [`tooltip`](interactions.md) | Supplementary text | `./components/tooltip` | init / show, hide, destroy | 2850 |
| [`tabs`](interactions.md) | Panel navigation | `./components/tabs` | init / select, destroy | 1682 |
| [`collapse`](interactions.md) | Native details | `./components/collapse` | init / open, close, toggle, destroy | 511 |
| [`accordion`](interactions.md) | Native details | `./components/accordion` | init / open, close, toggle, destroy | 890 |
| [`toast`](interactions.md) | Bounded messages | `./components/toast` | success, error, warning, info, clear / dismiss | 1673 |
| [`notification`](interactions.md) | Bounded messages | `./components/notification` | show, clear / dismiss | 1628 |
| [`confirm`](interactions.md) | Decision dialog | `./components/confirm` | destroyAll | 2474 |
| [`loading`](interactions.md) | Busy indicator | `./components/loading` | show, clear / hide | 938 |

### Data

| Export or pattern | Purpose | Entry | Factory helpers / instance methods | gzip |
|---|---|---|---|---:|
| [`createPagination`](data.md) | Page controls | `./pagination` | getState, update, setPage, setPageSize, destroy | 2713 |
| [`createTable`](data.md) | Local or remote DataTable | `./table` | getState, refresh, setData, setDataSource, setPage, setPageSize, setSearch, setFilter, clearFilters, setSort, clearSort, setColumnVisible, getSelectedKeys, getSelectedRows, clearSelection, reset, destroy | 13622 |

### Forms

| Export or pattern | Purpose | Entry | Factory helpers / instance methods | gzip |
|---|---|---|---|---:|
| [`createForm`](forms.md) | Enhance native form | `./form` | getValue, getValues, getChangedValues, getFormData, setValue, setValues, load, reset, clear, accept, isDirty, isSubmitting, isValidating, getState, validate, validateField, getErrors, getFormErrors, setErrors, clearErrors, submit, cancelSubmit, refreshFields, destroy | 6429 |
| [`createDataForm`](forms.md) | Generate native form | `./data-form` | getValue, getValues, getChangedValues, getFormData, setValue, setValues, load, reset, clear, accept, isDirty, isSubmitting, isValidating, getState, validate, validateField, getErrors, getFormErrors, setErrors, clearErrors, submit, cancelSubmit, refreshFields, destroy | 7211 |
| [`createRepeat`](forms.md) | Repeat field groups | `./repeat` | add, remove, clear, load, getValues, destroy | 1856 |

### Advanced controls

| Export or pattern | Purpose | Entry | Factory helpers / instance methods | gzip |
|---|---|---|---|---:|
| [`createSelect`](advanced-inputs.md) | Local, multi or remote IDs | `./select` | getValue, setValue, clear, reset, focus, setDisabled, destroy, open, close, loadMore, retry, update | 6630 |
| [`createAutoComplete`](advanced-inputs.md) | Free text suggestions | `./auto-complete` | getValue, setValue, clear, reset, focus, setDisabled, destroy, open, close, loadMore, retry, update | 6669 |
| [`createTree`](advanced-inputs.md) | Hierarchy and checks | `./tree` | getValue, getValues, setValue, setValues, expand, collapse, clear, reset, search, focus, getPath, refresh, setDisabled, update, destroy | 3994 |
| [`createTreeSelect`](advanced-inputs.md) | Hierarchical selection | `./tree-select` | getValue, setValue, clear, reset, focus, setDisabled, destroy, open, close, update | 7529 |
| [`createCascader`](advanced-inputs.md) | Progressive levels | `./cascader` | getValue, setValue, clear, reset, focus, setDisabled, destroy, update, validate | 3545 |
| [`createDatePicker`](advanced-inputs.md) | Local calendar or time | `./date-picker` | getValue, setValue, clear, reset, focus, setDisabled, destroy, validate, open, close | 5557 |
| [`createDateRangePicker`](advanced-inputs.md) | Local calendar or time | `./date-range-picker` | getValue, setValue, clear, reset, focus, setDisabled, destroy, validate, open, close | 5566 |
| [`createTimePicker`](advanced-inputs.md) | Local calendar or time | `./time-picker` | getValue, setValue, clear, reset, focus, setDisabled, destroy, validate | 1734 |
| [`createDateTimePicker`](advanced-inputs.md) | Local calendar or time | `./date-time-picker` | getValue, setValue, clear, reset, focus, setDisabled, destroy, validate | 1741 |
| [`createUpload`](advanced-inputs.md) | Local files and bounded transfers | `./upload` | getValue, setValue, clear, reset, focus, setDisabled, destroy, add, start, retry, cancel, cancelAll, remove, isPending, getFiles, getResults, update, validate | 3280 |
| [`createImageUpload`](advanced-inputs.md) | Local files and bounded transfers | `./image-upload` | getValue, setValue, clear, reset, focus, setDisabled, destroy, add, start, retry, cancel, cancelAll, remove, isPending, getFiles, getResults, update, validate, getBaseline | 5566 |
| [`createImagePreview`](advanced-inputs.md) | Image gallery | `./image-preview` | open, close, next, previous, update, destroy | 2685 |

### Application layout

| Export or pattern | Purpose | Entry | Factory helpers / instance methods | gzip |
|---|---|---|---|---:|
| [`createAppLayout`](applications.md) | Responsive shell | `./app-layout` | collapse, expand, toggle, openMobileMenu, closeMobileMenu, getState, destroy | 3181 |
| [`createMenu`](applications.md) | Navigation and disclosure | `./menu` | setItems, setActive, clearActive, getActive, getPath, expand, collapse, destroy | 2440 |
| [`createBreadcrumb`](applications.md) | Ordered path | `./breadcrumb` | setItems, destroy | 942 |
| [`createMasterDetail`](applications.md) | Selected record presentation | `./master-detail` | select, back, getSelected, setLoading, destroy | 773 |
| [`createSplitPane`](applications.md) | Resizable regions | `./split-pane` | getSizes, setSize, reset, destroy | 1942 |
| [`header`](applications.md) | Application header | `.` | .nb-actions, .nb-app-header, .nb-brand | CSS |
| [`sidebar`](applications.md) | Side navigation | `.` | .nb-sidebar | CSS |
| [`page-header`](applications.md) | Page heading | `.` | .nb-actions, .nb-page-header | CSS |
| [`toolbar`](applications.md) | Wrapping controls | `.` | .nb-actions, .nb-toolbar | CSS |

### Page composition

| Export or pattern | Purpose | Entry | Factory helpers / instance methods | gzip |
|---|---|---|---|---:|
| [`createListPage`](applications.md) | Table composition | `./list-page` | refresh, getState, destroy | 14251 |
| [`createDetailPage`](applications.md) | Read-only descriptions | `./detail-page` | setData, destroy | 1609 |
| [`createFormPage`](applications.md) | Editing workflow | `./form-page` | load, reset, isDirty, getState, destroy | 8195 |
| [`createDashboard`](applications.md) | Metrics and statistics | `./dashboard` | update, destroy | 1773 |
| [`settings-page`](applications.md) | Anchored sections | `.` | .nb-settings | CSS |
| [`auth-layout`](applications.md) | Authentication presentation | `.` | .nb-auth | CSS |
| [`result-page`](applications.md) | Result presentation | `.` | .nb-result | CSS |

## Compatibility in 0.8.2

- [Form setters](forms.md#population-and-state) still apply synchronous values immediately. Await a patch that loads a lazy path before reading conditions or dirty state. Only a record load establishes a new baseline during population.
- [Table column changes](data.md#methods-and-events) return false on render failure, release partial cells and use the existing error event and retry UI.
- [Date bounds](data.md#columns-and-processing) accept years 0001–9999. Migrate saved year-zero bounds before restoring a query. Use an omitted bound for an open range.
- [Cursor restoration](data.md#cursor-pagination) now treats an explicit null, undefined or empty string as a request for the first batch. Omit the property to use the position from pagination.

Package entry points, methods, CSS and browser dependencies are unchanged.

## Compatibility in 0.8.1

[Cursor pagination](data.md#cursor-pagination) is opt-in for remote tables and ListPage. Numbered queries and their events keep their existing shape. Standalone Pagination also accepts `mode: 'cursor'` with boolean `hasPrevious` and `hasNext` flags. No entry points or methods changed.

## Compatibility in 0.8.0

The only new controller option is [table initialQuery](data.md#restore-a-query). Existing setters, reset behavior and exports are unchanged. [Tree groups](advanced-inputs.md) now reflect checked descendants in leaf-only cascade mode. The [optional CLI](compiler.md#install-from-a-private-archive) runs during development. Browser dependencies are unchanged.

## Compatibility in 0.7.2

The 38 controller exports in the tables are the recommended explicit entry points. Two more exports support declarative use. No migration or component rename is required. Within a modular graph, a second call on a live host returns the same controller. A nested constructor for that same host and factory during incomplete setup throws. Retry after the failure unwinds. Release a view before removing its host. Discard the handle after teardown, including detached methods. Recreate it to read current state.

| Group | Example and purpose | Guidance and compatibility |
|---|---|---|
| A · common | `createTable(host, { columns, data })`, `createForm(form)`, `destroy()` | Prefer the component import. Keep default pagination and native submission formats. |
| B · occasional | `refreshFields()` after changing form markup, `scan()` after inserting declarative controls | Keep explicit discovery. Neither method observes the whole document continuously. |
| C · advanced | `dataSource(query, { signal })`, async validation, custom renderers | Add when needed. Respect cancellation and return the documented shape. Listen to an event or supply a callback for a single business effect. |
| D · overlapping | Tree `setValue(ids)` and `setValues(ids)` | Both use the same implementation. Use the plural for arrays. Getter results differ in single mode. |
| E · compatible spellings | Tree `options` / `nodes`, `selected` / `value` | Prefer `nodes` and `value`. Keep aliases and store one replacement dataset. |
| F · HTML first | `<select required>`, `<input type="date">`, `<details>` | No JS required for standard controls. Enhance for search, ranges or coordinated interaction. |
| G · reachable internals | `own`, `sync`, wildcard paths such as `dist/core/dom.js` | Reserved. Internal `addClass` helps release host classes. Restricting wildcard paths or hiding hooks would need a major-version review. |
| H · redundant internal work | Repeated field discovery in `repeat.load(rows)` and per-row filter closures | Removed internally. No public call to replace. |

`update` applies configuration, `refresh` reruns current work, `load` replaces a record and `reset` restores the baseline. `clear` empties the relevant value. `getState` reads a snapshot where supported. Use `setDisabled(boolean)` where available. No universal chaining or Promise convention applies. Await submissions and remote work. Synchronous setters and cancelable events retain their timing. Removing aliases or changing event payloads remains out of scope.

### Common tasks

Counts describe the small working patterns in [the workflow](../tests/workflow.mjs), [native integration test](../tests/workflow.spec.mjs) and [application guide](applications.md). I counts named imports, K counts supplied top-level keys, L counts JS statements written one per line after imports. A record, callback, columns and menu items are application inputs. Counts exclude their definitions, test setup and teardown. Rows extending a previous instance show incremental cost. All use public entries.

| Task | I / K / L | HTML and operation |
|---|---|---|
| Local table | 1 / 2 / 1 | table, `createTable(host, { columns, data })` |
| Remote table | 1 / 2 / 1 | table, replace `data` with `dataSource`. Pagination defaults apply. |
| Device search and filter | 0 / 0 / 2 | searchable and filterable columns, await `setSearch(text)` then `setFilter('active', true)` |
| Simple form | 1 / 0 / 1 | form with named controls, `createForm(form)` |
| Required validation | 0 / 0 / 1 | native `required`, await `api.validate()` |
| Edit record | 0 / 0 / 1 | `api.load(record)` |
| Submit with server errors | 0 / 1 / 1 | supply `onSubmit` at creation, call `setErrors(errors)` in the handler. A native submit button triggers it. |
| Enhanced select | 1 / 0 / 1 | select with options, `createSelect(host)` |
| Date range | 1 / 1 / 1 | two date inputs, `createDateRangePicker(start, { end })` |
| Nested menu | 1 / 1 / 1 | nav, `createMenu(host, { items })` |
| Upload | 1 / 1 / 2 | file input, `createUpload(input, { upload })` and `start()` after selection |
| Master/detail | 1 / 0 / 1 | `.nb-master-detail` container with two regions, `createMasterDetail(host)` |
| List | 1 / 1 / 1 | main, `createListPage(host, { table: { columns, data } })` |
| Detail | 1 / 2 / 1 | aside, `createDetailPage(host, { sections, data: record })` |
| Static admin | 0 / 0 / 0 | header, navigation, main and native controls. Add app layout only for interactive navigation. |

See the [lifecycle review](phase-7.2-review.md) for measurements and limitations.
