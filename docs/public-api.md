# NetbaUI 0.6.1 API index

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

Each table links to the component guide. The last column shows the measured standalone minified gzip projection in bytes for JS entries. CSS-only markup shares the 7,886-byte gzip core stylesheet. `own` and `sync` are reserved adapter hooks, omitted from the user-facing method lists. See the inventory for all 303 observed method slots, including these 20 hooks.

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
| [`dialog`](interactions.md) | Native dialog surface | `./components/dialog` | init, open, close, toggle / open, close, toggle, destroy | 1910 |
| [`drawer`](interactions.md) | Native dialog surface | `./components/drawer` | init, open, close, toggle / open, close, toggle, destroy | 1919 |
| [`popover`](interactions.md) | Anchored panel | `./components/popover` | init / open, close, toggle, destroy | 2899 |
| [`dropdown`](interactions.md) | Anchored panel | `./components/dropdown` | init / open, close, toggle, destroy | 3301 |
| [`tooltip`](interactions.md) | Supplementary text | `./components/tooltip` | init / show, hide, destroy | 2803 |
| [`tabs`](interactions.md) | Panel navigation | `./components/tabs` | init / select, destroy | 1646 |
| [`collapse`](interactions.md) | Native details | `./components/collapse` | init / open, close, toggle, destroy | 467 |
| [`accordion`](interactions.md) | Native details | `./components/accordion` | init / open, close, toggle, destroy | 850 |
| [`toast`](interactions.md) | Bounded messages | `./components/toast` | success, error, warning, info, clear / dismiss | 1672 |
| [`notification`](interactions.md) | Bounded messages | `./components/notification` | show, clear / dismiss | 1627 |
| [`confirm`](interactions.md) | Decision dialog | `./components/confirm` | destroyAll | 2433 |
| [`loading`](interactions.md) | Busy indicator | `./components/loading` | show, clear / hide | 939 |

### Data

| Export or pattern | Purpose | Entry | Factory helpers / instance methods | gzip |
|---|---|---|---|---:|
| [`createPagination`](data.md) | Page controls | `./pagination` | getState, update, setPage, setPageSize, destroy | 2247 |
| [`createTable`](data.md) | Local or remote DataTable | `./table` | getState, refresh, setData, setDataSource, setPage, setPageSize, setSearch, setFilter, clearFilters, setSort, clearSort, setColumnVisible, getSelectedKeys, getSelectedRows, clearSelection, reset, destroy | 12165 |

### Forms

| Export or pattern | Purpose | Entry | Factory helpers / instance methods | gzip |
|---|---|---|---|---:|
| [`createForm`](forms.md) | Enhance native form | `./form` | getValue, getValues, getChangedValues, getFormData, setValue, setValues, load, reset, clear, accept, isDirty, isSubmitting, isValidating, getState, validate, validateField, getErrors, getFormErrors, setErrors, clearErrors, submit, cancelSubmit, refreshFields, destroy | 6228 |
| [`createDataForm`](forms.md) | Generate native form | `./data-form` | getValue, getValues, getChangedValues, getFormData, setValue, setValues, load, reset, clear, accept, isDirty, isSubmitting, isValidating, getState, validate, validateField, getErrors, getFormErrors, setErrors, clearErrors, submit, cancelSubmit, refreshFields, destroy | 7007 |
| [`createRepeat`](forms.md) | Repeat field groups | `./repeat` | add, remove, clear, load, getValues, destroy | 1669 |

### Advanced controls

| Export or pattern | Purpose | Entry | Factory helpers / instance methods | gzip |
|---|---|---|---|---:|
| [`createSelect`](advanced-inputs.md) | Local, multi or remote IDs | `./select` | getValue, setValue, clear, reset, focus, setDisabled, destroy, open, close, loadMore, retry, update | 6202 |
| [`createAutoComplete`](advanced-inputs.md) | Free text suggestions | `./auto-complete` | getValue, setValue, clear, reset, focus, setDisabled, destroy, open, close, loadMore, retry, update | 6240 |
| [`createTree`](advanced-inputs.md) | Hierarchy and checks | `./tree` | getValue, getValues, setValue, setValues, expand, collapse, clear, reset, search, focus, getPath, refresh, setDisabled, update, destroy | 3505 |
| [`createTreeSelect`](advanced-inputs.md) | Hierarchical selection | `./tree-select` | getValue, setValue, clear, reset, focus, setDisabled, destroy, open, close, update | 6905 |
| [`createCascader`](advanced-inputs.md) | Progressive levels | `./cascader` | getValue, setValue, clear, reset, focus, setDisabled, destroy, update, validate | 3160 |
| [`createDatePicker`](advanced-inputs.md) | Local calendar or time | `./date-picker` | getValue, setValue, clear, reset, focus, setDisabled, destroy, validate, open, close | 5292 |
| [`createDateRangePicker`](advanced-inputs.md) | Local calendar or time | `./date-range-picker` | getValue, setValue, clear, reset, focus, setDisabled, destroy, validate, open, close | 5301 |
| [`createTimePicker`](advanced-inputs.md) | Local calendar or time | `./time-picker` | getValue, setValue, clear, reset, focus, setDisabled, destroy, validate | 1492 |
| [`createDateTimePicker`](advanced-inputs.md) | Local calendar or time | `./date-time-picker` | getValue, setValue, clear, reset, focus, setDisabled, destroy, validate | 1499 |
| [`createUpload`](advanced-inputs.md) | Local files and bounded transfers | `./upload` | getValue, setValue, clear, reset, focus, setDisabled, destroy, add, start, retry, cancel, cancelAll, remove, isPending, getFiles, getResults, update, validate | 3008 |
| [`createImageUpload`](advanced-inputs.md) | Local files and bounded transfers | `./image-upload` | getValue, setValue, clear, reset, focus, setDisabled, destroy, add, start, retry, cancel, cancelAll, remove, isPending, getFiles, getResults, update, validate, getBaseline | 5293 |
| [`createImagePreview`](advanced-inputs.md) | Image gallery | `./image-preview` | open, close, next, previous, update, destroy | 2641 |

### Application layout

| Export or pattern | Purpose | Entry | Factory helpers / instance methods | gzip |
|---|---|---|---|---:|
| [`createAppLayout`](applications.md) | Responsive shell | `./app-layout` | collapse, expand, toggle, openMobileMenu, closeMobileMenu, getState, destroy | 3140 |
| [`createMenu`](applications.md) | Navigation and disclosure | `./menu` | setItems, setActive, clearActive, getActive, getPath, expand, collapse, destroy | 2396 |
| [`createBreadcrumb`](applications.md) | Ordered path | `./breadcrumb` | setItems, destroy | 897 |
| [`createMasterDetail`](applications.md) | Selected record presentation | `./master-detail` | select, back, getSelected, setLoading, destroy | 731 |
| [`createSplitPane`](applications.md) | Resizable regions | `./split-pane` | getSizes, setSize, reset, destroy | 1889 |
| [`header`](applications.md) | Application header | `.` | .nb-actions, .nb-app-header, .nb-brand | CSS |
| [`sidebar`](applications.md) | Side navigation | `.` | .nb-sidebar | CSS |
| [`page-header`](applications.md) | Page heading | `.` | .nb-actions, .nb-page-header | CSS |
| [`toolbar`](applications.md) | Wrapping controls | `.` | .nb-actions, .nb-toolbar | CSS |

### Page composition

| Export or pattern | Purpose | Entry | Factory helpers / instance methods | gzip |
|---|---|---|---|---:|
| [`createListPage`](applications.md) | Table composition | `./list-page` | refresh, getState, destroy | 12828 |
| [`createDetailPage`](applications.md) | Read-only descriptions | `./detail-page` | setData, destroy | 1474 |
| [`createFormPage`](applications.md) | Editing workflow | `./form-page` | load, reset, isDirty, getState, destroy | 7976 |
| [`createDashboard`](applications.md) | Metrics and statistics | `./dashboard` | update, destroy | 1654 |
| [`settings-page`](applications.md) | Anchored sections | `.` | .nb-settings | CSS |
| [`auth-layout`](applications.md) | Authentication presentation | `.` | .nb-auth | CSS |
| [`result-page`](applications.md) | Result presentation | `.` | .nb-result | CSS |
