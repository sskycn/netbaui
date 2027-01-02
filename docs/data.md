# Native data components

[简体中文](data.zh-CN.md)

Use Pagination for navigation alone. Enhance a native table with DataTable for local or caller-supplied pages. No script scans for `.nb-table`. A CSS-only table keeps its own behavior. See the [working examples](../examples/showcase/index.html#data-table), [Chinese quick start](../README.zh-CN.md) and [measurements](data-performance.md).

## Entry points

Run `pnpm build`. Serve files over HTTP with CSS and JavaScript MIME types. The package root remains CSS. The automatic interaction bundle includes neither data component.

| Use | Package | Native ESM under dist |
| --- | --- | --- |
| Only Pagination | `@netba/ui/pagination` | `components/pagination.js` |
| DataTable | `@netba/ui/table` | `components/table.js` |
| Both, self-contained | `@netba/ui/dist/netbaui-data.min.js` | `netbaui-data.js` or `netbaui-data.min.js` |
| Only Pagination, self-contained | `@netba/ui/dist/netbaui-pagination.min.js` | `netbaui-pagination.js` or `netbaui-pagination.min.js` |

Copy the modular tree with its relative paths intact. The modular entries share the interaction modules in the same tree. Prefer them when combining table menus with application dialogs. Each standalone bundle owns separate instances and overlay state. Keep one implementation per host. The showcase keeps its independent data examples separate from the interaction demos. No package publication is required.

## Restore a query

Pass `initialQuery` to `createTable` or inside the `table` options of `createListPage`. A remote table sends the criteria together on its first load. Calling individual setters after mounting can start intermediate requests. The application parses and validates the URL.

```js
const table = createTable('#equipment', {
  columns: [
    { field: 'name', searchable: true, sortable: true },
    { field: 'active', filter: 'boolean' }
  ],
  search: true, toolbar: true,
  pagination: { page: 2, pageSize: 20 },
  initialQuery: {
    search: 'pump', filters: { active: false },
    sort: { field: 'name', direction: 'desc' }
  },
  dataSource: loadEquipment
})
```

Each criterion is optional. Search text is trimmed. Pass typed values matching the column filters. Unknown filters, invalid values and invalid sorts throw before mounting. Page and size still belong to pagination. Reset clears search, filters and sort. The initial values are consumed once.

## Minimal static page

Serve this alongside the minified stylesheet and data bundle.

```html
<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Equipment</title>
<link rel="stylesheet" href="netbaui.min.css">
<body class="nb-body">
<table id="equipment"><caption>Equipment</caption></table>
<script type="module">
  import { createTable } from './netbaui-data.min.js';
  const table = createTable('#equipment', {
    rowKey: 'id', search: true, toolbar: { columns: true },
    columns: [
      { field: 'name', title: 'Item', searchable: true },
      { field: 'count', title: 'Count', sortable: true, align: 'end' }
    ],
    data: [{ id: 1, name: 'Sensors', count: 24 }, { id: 2, name: 'Cables', count: 0 }],
    pagination: { pageSize: 20 }
  });
</script>
</body>
</html>
```

## Pagination

```html
<nav id="pages" aria-label="Equipment pages"></nav>
```

```js
import { createPagination } from '/dist/components/pagination.js';
const pages = createPagination('#pages', {
  page: 1, pageSize: 20, total: 1236, pageSizes: [10, 20, 50, 100], jump: true,
  onChange({ page, pageSize }) { console.log(page, pageSize); }
});
pages.update({ total: 97, page: 2 }, { silent: true });
```

- Use an empty nav or a block container. A container receives a nav. The original children and owned attributes return on `destroy()`. Supply a connected element or a selector. Repeated creation returns the existing instance and keeps the first options.
- Defaults are page 1, size 20, total 0, the choices above and no jump. Set `pageSizes: []` to omit the selector. Page sizes must be positive safe integers. Total must be a non-negative safe integer. Integer pages clamp to the available range. Zero records gives page 1, range 0–0, disabled direction controls and disabled jump.
- `getState()` returns frozen `{ page, pageSize, total, pageCount }`. Use `setPage(n)`, `setPageSize(n)` or `update({ page?, pageSize?, total? }, { silent? })`. Changing size starts on page 1 unless a page is supplied. These return a boolean indicating change. A decreased total clamps the page. Sync with `silent: true` to suppress notifications. Use `destroy()` before removal.
- After rendering, a changed size emits `nb:pagesizechange`. Otherwise a changed page emits `nb:pagechange`. Only one fires, followed by `onChange`. A total-only update without a page change stays silent. Detail and callback receive the frozen state plus `source` equal to `user` or `api`. Callbacks own their asynchronous work.
- Native buttons support Tab, Enter and Space. Jump commits on Enter or change. The current page uses aria-current. At most five numbered buttons plus four direction buttons are rendered. Labels follow the locale configuration below.

### Standalone cursor controls

Use the same nav with `createPagination('#pages', { mode: 'cursor', hasNext: true, onChange })`. The caller owns requests and tokens. Both availability flags default to false. Call `pages.update({ hasPrevious, hasNext })` when a response arrives. These boolean updates do not emit events. Disable both during a request.

The frozen state contains `mode`, `pageSize`, `hasPrevious` and `hasNext`. Clicking or activating a direction emits `nb:pagechange` with this state, `source` and `direction` equal to `'previous'` or `'next'`. The same detail goes to `onChange`. A size change clears both flags by default and emits `nb:pagesizechange`. Only the two text buttons and optional size selector appear. Override `labels.previous`, `labels.next` and `labels.pageSize`. Numeric options and jump are ignored. `setPage()` returns false.

## Table configuration and ownership

Pass a connected HTMLTableElement or its selector. Supply a nonempty columns array, exactly one of `data` and `dataSource`, and a stable `rowKey` whenever selection is enabled. A key is a field name or getter returning a nonblank string or safe integer. Numeric 0 and string "0" are distinct. Target errors and invalid configuration throw TypeError, invalid numeric ranges throw RangeError and malformed selectors raise the native SyntaxError. Duplicate fields, invalid local keys and duplicate keys are rejected. Remote uniqueness is checked on each returned page.

- `caption` overrides the original caption text. Otherwise the table uses that text, its aria-label or the table label. Supply an informative name. Use `rowNumbers: true` for one-based result positions and `sticky: true, maxHeight: '28rem'` to pin the header inside a scroll region.
- `pagination` defaults to numbered pages and accepts page, pageSize, pageSizes and jump. For remote data see [cursor pagination](#cursor-pagination). Pagination is enabled by default. Local `pagination: false` renders all matching rows. Use it only for small datasets. Remote mode requires pagination.
- The component retains the original table and temporarily replaces its contents. A surrounding .nb-table-scroll with no other element children is reused. Otherwise one is created. Original nodes, including their event handlers, return on destruction. Do not replace managed descendants manually.
- Use theme, density and brand overrides on a containing element so controls and menus inherit them. Styling comes from the existing table and controls plus `src/components/data.css`. The toolbar and pager wrap. The focusable table region scrolls independently. No grid role, cell navigation model or automatic mobile card layout is added.

## Columns and processing

Each `field` is a unique literal property name. Set `title` to override the heading. Use a getter for nested data. Options include CSS `width` and `minWidth`, logical `align` (start, center, end), `visible` (default true), `searchable`, `sortable`, `filter`, `value(row)`, `format(value, row)`, `render(value, row, onCleanup)` and `compare(a, b, rowA, rowB)`.

```js
const columns = [
  { field: 'owner', title: 'Owner', value: r => r.owner?.name, searchable: true },
  { field: 'area', title: 'Area', width: '9rem', align: 'end', sortable: true,
    filter: { type: 'number' }, format: n => n == null ? '—' : n + ' ha' },
  { field: 'active', title: 'Status', filter: 'boolean',
    render(value, row, onCleanup) {
      const badge = document.createElement('span');
      badge.className = 'nb-tag';
      badge.textContent = value ? 'Active' : 'Inactive';
      return badge;
    } }
];
```

Rendering prefers render, then format, then default text with Intl.NumberFormat for numeric values and the missing label for nullish values. Use format for exact precision, dates, units and localized booleans. Ordinary strings go through textContent. Only explicit render callbacks may return a trusted DOM node. Create a fresh node per cell. Register resource disposal synchronously with `onCleanup(() => operation.abort())` if needed. Cleanup runs on row replacement, visibility changes, empty-state replacement and destruction. Keep getters, comparators and render callbacks synchronous and free of table mutations.

Local mode retains the caller's array and row references. Processing never writes to them. Search, filter, stable sort and pagination run in that order. Total counts matches before paging. Only the active page creates rows. Navigation reuses the processed order. Changes to the dataset or criteria, reset and refresh invalidate that order before synchronous notifications. A failed local query shows an error row and discards its order. The next page or size change recomputes the query and clamps the page to the result. Call refresh after editing caller data, including after changing row count. Replace the dataset explicitly when its identity changes.

- Search examines only fields marked searchable, including hidden fields. It compares underlying values using a trimmed literal substring, case-insensitively by default. Enable the input with `search: true` or `search: { enabled: true, placeholder: 'Find', debounce: 250, caseSensitive: true }`. Default delay is 250 ms. Enter commits a finished composition. An empty string clears search. With no searchable fields a nonempty local search has no matches.
- Sortable header buttons cycle ascending, descending and unsorted. The active th exposes aria-sort. Default comparisons handle numbers, booleans, Date instances and Intl.Collator text. Use a consistent value type per column. Null and undefined stay last in either direction. Equal values keep their original order. Clearing sort restores source order.
- Use `filter: 'text'`, `'boolean'`, `'number'` or `'date'` for standard filters. These are equivalent to the existing object form such as `filter: { type: 'boolean' }`. Use the object form for a predicate or a `select` with options. Controls commit on change. Exact select choices use `options: [{ label: 'Active', value: true }]`. Values may be strings, finite numbers or booleans. Empty select strings, false and 0 remain distinct. Clear with null or undefined. Text filters trim and clear on blank input. All filters combine with AND.
- Range values use `{ min, max }` with either endpoint optional and inclusive. Omit both to clear. Bounds must be ordered finite numbers or valid Gregorian dates in exact YYYY-MM-DD format. Date filters use 0001-01-01 through 9999-12-31 so both bounds round-trip through native inputs. Starting in 0.8.2, year 0000 is invalid. Invalid bounds throw `RangeError` before any change. Standard filters ignore rows with invalid dates or non-string values. Comparison uses no timezone conversion. An optional `filter.predicate(value, wanted, row)` overrides the local test after input validation.
- Display formatting never changes search, filter or sort values. Locale controls number formatting and text comparison. The application defines equivalent remote semantics.

## Selection, actions and toolbar

Use `selection: 'single'` for native radios, `'multiple'` for checkboxes or omit for no selection. The object form is `{ mode: 'multiple', disabled: row => row.locked, crossPage: true }`. The header checkbox includes enabled rows on this page only and reports indeterminate state. By default a query change clears selection. A refresh reconciles loaded keys. Cross-page selection keeps keys across paging, search, filters and sort. Local selected rows come from the full dataset in source order. Remote selected rows include only those loaded now. The caller must ensure keys are unique across pages. Unloaded keys cannot be revalidated until loaded or explicitly cleared.

After changing local data in place, call `refresh()` to discard selected rows that disappeared or became disabled, including off-page and filtered rows. Selection radios share a private group per table and do not submit with an enclosing form. Use `getSelectedKeys()` to populate an application-owned named control when submitting the selection.

```js
const actions = [
  { label: 'View', ariaLabel: row => 'View ' + row.name, onClick: row => console.log(row.id) },
  { label: 'Archive', variant: 'danger', visible: row => !row.archived,
    disabled: row => row.locked, onClick: row => console.log('Requested', row.id) }
];
```

Each available action uses a native button in a [Dropdown](interactions.md#dropdown). The handler receives the current row and menu button. The application controls any confirmation, mutation, error handling and refresh. ariaLabel accepts text or a function. Variants include ghost, primary, secondary, danger and outline. When a focused row control disappears, focus returns to the scroll region.

Configured search, filters and selection controls appear automatically. Activate the refresh button with `toolbar: true`. Use `toolbar: { refresh: false, columns: true, content: myElement }` for column choices and a custom element containing application controls. The element moves into the toolbar and returns to its original position on destruction. Its handlers remain caller-owned. The selected-count button clears the selection. At least one data column must remain visible. Hidden columns keep their order, sort, search and filters. Use getState for caller-managed persistence.

## Remote source

The following module expects a table with id records and a provider supplied by the application. No transport is built in.

```js
import { createTable } from '/dist/components/table.js';

export function mount(list) {
  return createTable('#records', {
    rowKey: 'id', search: true,
    columns: [{ field: 'name', title: 'Name', searchable: true, sortable: true }],
    dataSource: async (query, { signal }) => {
      const result = await list(query, { signal });
      return { rows: result.items, total: result.total };
    }
  });
}
```

The provider receives a frozen `{ page: 1, pageSize: 20, search: '', filters: {}, sort: null }` by default. A sort is `{ field, direction: 'asc' | 'desc' }`. Always return a rows array for the requested page and a non-negative safe integer total after matching. Fill valid pages up to the size or remaining count. An empty dataset returns zero and an empty array. Remote results are displayed in supplied order with no second filtering or sorting pass.

Each query or refresh invalidates the preceding generation and aborts its signal. Late successes and errors cannot replace newer rows or clear their loading state. A provider that ignores the signal can still run until it settles. For an invalidated last page the table requests the last valid page once. A second invalid page becomes an error. Use setDataSource even when reusing a provider for a different dataset. It removes previous records, cancels work and clears selection. The [remote demo](../examples/data/remote/index.html) simulates all requests in memory.

Initial setup starts loading immediately. Remote queries replace rows with a loading or refreshing message and set aria-busy. Successful results lead to ready, empty or noResults. Use `renderEmpty(state, query, onCleanup)` to supply text or a fresh node. Errors including thrown exceptions, rejected requests and invalid results produce a controlled error row with `labels.error`. Raw failures are never displayed. Retry invokes refresh unless `retry: false`. Log provider failures in the application if needed.

## Cursor pagination

Use the same options with `createTable` or under `table` in [ListPage](applications.md). This static example simulates a forward-only provider with two batches. The application owns the URL and can restore all criteria in the first load.

```html
<link rel="stylesheet" href="/dist/netbaui.min.css">
<main id="list"></main>
<script type="module">
  import { createListPage } from '/dist/netbaui-pages.min.js';
  const host = document.querySelector('#list');
  const params = new URL(location.href).searchParams;
  const sizes = [10, 20, 50, 100];
  const size = Number(params.get('size'));
  host.addEventListener('nb:load', ({ detail }) => {
    const url = new URL(location.href);
    if (detail.cursor === undefined) url.searchParams.delete('cursor');
    else url.searchParams.set('cursor', detail.cursor);
    url.searchParams.set('size', detail.pageSize);
    history.replaceState(history.state, '', url);
  });
  const list = createListPage(host, { title: 'Equipment', table: {
    columns: [{ field: 'name', title: 'Item' }],
    pagination: { mode: 'cursor', cursor: params.get('cursor'),
      pageSize: sizes.includes(size) ? size : 10, pageSizes: sizes },
    async dataSource({ cursor }, { signal }) {
      signal.throwIfAborted();
      if (cursor === 'batch/B') return { rows: [{ name: 'Cable' }] };
      return { rows: [{ name: 'Sensor' }], nextCursor: 'batch/B' };
    }
  } });
  // Call list.destroy() when removing this view.
</script>
```

- `dataSource(query, { signal })` receives a frozen `{ cursor, pageSize, search, filters, sort }`. Omit `initialQuery.cursor` to inherit `pagination.cursor`. Supplying the property overrides that position, including `null`, `undefined` and `''`, which start at the first batch with an undefined cursor. Tokens are opaque strings, including any whitespace. Pass tokens unchanged and use URLSearchParams for URL encoding.
- Return `{ rows, nextCursor?, previousCursor? }`. Short and empty batches are valid. More than pageSize rows, invalid keys or non-string tokens other than nullish values produce the regular retry UI. No total is required. Omitting nextCursor disables Next even for a full batch.
- Previous uses the service's previousCursor when available, otherwise the last successfully visited cursor. History holds one token per forward step, including the initial undefined position. A restored position has no local history. A forward-only service cannot navigate earlier than that position after a reload.
- Search, filter, sort, size changes, reset and data source replacement restart without a cursor. Refresh repeats the current position. Retry repeats the failed target. Only the latest successfully rendered move updates history. Both directions are disabled during loading and errors. Destroy aborts the request and discards history.
- `getState()` and events keep `mode: 'remote'` and include cursor, hasPrevious, hasNext and available previousCursor and nextCursor in place of page and total. A true hasPrevious with an undefined previousCursor leads to the first batch. Use `nb:load` for a committed URL snapshot. `nb:querychange` describes the requested position and can precede a failure.
- Row numbers and the announced record count describe the current batch. Numbered navigation is unavailable, `setPage()` returns false and local data (including `setData()`) throws. Recreate the table to switch pagination modes.

## Methods and events

| Instance method | Effect |
| --- | --- |
| getState() | Frozen query plus status, total or cursor navigation, mode, selectedKeys and visibleColumns |
| setData(rows), setDataSource(fn) | Switch to local or remote, clear selection and query, restore configured size and page 1, retain visibility |
| refresh() | Reprocess local rows or request the current remote query |
| setPage(n), setPageSize(n) | Clamp to available pages when known. Size changes restart at 1 |
| setSearch(text), setFilter(field, value), clearFilters() | Change criteria and return to 1. Clearing filters keeps search |
| setSort(field, direction), clearSort() | Single field asc or desc, or original order. Return to 1 |
| setColumnVisible(field, boolean) | Change visible cells and headings without requesting data |
| getSelectedKeys(), getSelectedRows() | Frozen arrays. Objects in selected rows remain caller-owned |
| clearSelection() | Clear keys and update controls |
| reset() | Clear selection, search, filters and sorting, restore original visibility and size, load page 1 |
| destroy() | Abort current work, remove generated controls, stop observers and timers, release data, restore host |

Initialization is idempotent. Local DOM changes happen synchronously. Load-producing methods return a Promise of true after success or false for handled errors and superseded results. A no-op returns false directly. Invalid arguments can throw synchronously. Visibility and selection changes return booleans. Destroy is safe to repeat. Call it before removing the host. Old handles return false after destroy. Recreate to change column definitions.

Table events bubble from the table and cannot be canceled. Frozen detail is the state snapshot plus source (api, user or correction). Listen before creation to observe the first synchronous load. A new query started synchronously in a listener or cell callback supersedes pending work. Earlier results and exceptions cannot replace the newer rows or emit a second completion. Keep render and comparison callbacks free of recurring query changes.

- A changed query emits its specific event (nb:pagechange, nb:pagesizechange, nb:searchchange, nb:filterchange or nb:sortchange), then nb:querychange before processing. The size event includes the page reset. Dataset replacement, reset and page correction emit just nb:querychange for the query. Total and status during a local query event may still describe the previous result.
- nb:selectionchange and nb:columnchange follow successful control updates. Selection cleared by a query is reported before the query event.
- If a cell callback throws during a visibility change, the table keeps the requested columns, releases partial cells, shows the error row and emits `nb:error`. The setter returns false and skips `nb:columnchange`. The toggle itself makes no request. Hide the offending column or correct its callback, then retry or call `refresh()` to repeat the current query. Cursor navigation stays disabled until a successful load.
- nb:load follows successful rendering, including empty results. nb:error follows controlled failure. Initial load and explicit refresh do not emit a query change. Repeating an unchanged criterion produces no duplicate request.

## Labels and accessibility

Override labels by key. Pagination uses pagination, first, previous, next, last, page, total (range separator), pageSize and jump. Table adds table, records, number, search, clear, refresh, columns, actions, selected, clearSelection, select, selectPage, all, yes, no, from, to, range, missing, loading, refreshing, empty, noResults, error and retry. Supply localized titles, options, row action text and captions. See [accessibility checks](accessibility.md) for keyboard and manual review.

This version supports single-column sorting, one-level actions, numbered pages and remote cursors. It has no virtual scrolling, automatic refresh, backend storage, cross-page row cache or selection of all remote records.
