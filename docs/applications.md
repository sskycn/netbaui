# Application layouts and pages

Build ordinary HTML pages with native links and optional ES modules. Applications supply navigation policy, authorized items, records, validation rules and persistence. The library does not read history, intercept links by default, store preferences or fetch page content.

See the [App Shell guide](app-shell.md) ([简体中文](app-shell.zh-CN.md)) for a runnable administration console, shared layout, navigation rules and a minimal three-page example.

## Start a management application

1. Build with `pnpm build`. Copy `dist/netbaui.min.css` and the two minified bundles below into a static directory. Save this example there as `index.html` and serve the directory over HTTP. With scripts disabled the site name and navigation remain readable.
2. Add sibling HTML documents. Give each page a title, one main landmark, a skip link, real relative destinations and the appropriate current item. Use the same layout markup in server output or build-time includes.
3. Set scoped theme, density and brand tokens. Try a keyboard, a narrow containing element and a wide screen before adding data.
4. For a larger application use independent entries for the controls actually needed. Keep the modular tree intact to share registries. See [costs and distribution](layout-performance.md).

```html
<!doctype html>
<html lang="en" data-nb-theme="system">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Site directory</title>
<link rel="stylesheet" href="netbaui.min.css">
<body class="nb-body" style="margin:0">
<a class="nb-skip" href="#main">Skip to content</a>
<div class="nb-app">
  <header class="nb-app-header">
    <button class="nb-button" data-nb-sidebar-toggle>Menu</button>
    <strong class="nb-brand">Operations</strong>
  </header>
  <aside class="nb-sidebar">
    <nav class="nb-menu" aria-label="Primary">
      <a class="nb-menu-item" href="./" aria-current="page">Sites</a>
    </nav>
  </aside>
  <main class="nb-app-content nb-page" id="main" tabindex="-1">
    <h1 class="nb-heading">Sites</h1>
    <div id="records">North field</div>
  </main>
</div>
<script type="module">
  import { createAppLayout } from './netbaui-layout.min.js';
  import { createListPage } from './netbaui-pages.min.js';
  createAppLayout('.nb-app');
  const host = document.querySelector('#records');
  host.replaceChildren();
  createListPage(host, {
    table: {
      columns: [{ field: 'name', title: 'Name' }],
      data: [{ name: 'North field' }],
      search: {}
    }
  });
</script>
</body>
</html>
```

## Choosing entries

Every constructor accepts a connected element or selector and an options object. Import `createMenu` from `@netba/ui/menu` or `./dist/components/menu.js`, for example. Within a single module graph, repeating a constructor on the same host returns its existing handle. Call `destroy()` before reconfiguration or removing the host. Repeated disposal is safe. Bundle alternatives are `netbaui-layout[.min].js` and `netbaui-pages[.min].js`. Avoid binding the same control through multiple standalone bundles.

| Entry | Function | Host and ownership |
| --- | --- | --- |
| app-layout | createAppLayout | Enhances .nb-app, owns its observer, temporary drawer, expansion button and any generated toggle. Returns the same sidebar to its marker and restores toggle attributes. |
| menu | createMenu | Enhances a nav or supplies its children. Restores original child nodes, disclosure visibility and active attributes. |
| breadcrumb | createBreadcrumb | Supplies an ordered list in a nav and a default label. Restores original content and label. |
| master-detail | createMasterDetail | Updates attributes on .nb-master-detail and binds the optional back button. Restores selection and busy attributes. |
| split-pane | createSplitPane | Inserts one separator between two existing children, releases pointer capture, disconnects the observer and restores sizing, orientation and the first pane ID. |
| list-page | createListPage | Adds a card and owns a new table and its controls, or borrows a table instance in place. |
| detail-page | createDetailPage | Owns generated cards and description lists. |
| form-page | createFormPage | Owns its footer and any form or enhanced instance created by the helper. Leaves an existing form element and caller-supplied instance intact. |
| dashboard | createDashboard | Owns only its metric grid and common page elements. |

Common page helpers add `.nb-page` if absent, a heading and optional page actions. They leave existing children in place. `title`, `description`, `heading: 2` (default 1), `actions`, `before` and `after` are optional. The two slots accept text or a single DOM element. Attached slot elements move back to their original positions on destruction. Use distinct elements and one page helper per host. Page teardown removes generated markup and listeners. Callers own any widgets mounted inside their custom nodes and must destroy them before replacement. Pass trusted DOM only. Plain strings are text, including formatter results.

An action is `{ label, variant, onClick, disabled }` for buttons or `{ label, href, target }` for navigation. Use existing button variants such as `primary`. Buttons receive native clicks. Supply separate accessible text for icon-only actions.

## Shell, header and sidebar

See the [layout reference](layout.md) for CSS-only modes. Use a direct `.nb-sidebar`, `.nb-app-header` and `.nb-app-content` as applicable. A button outside the sidebar with `data-nb-sidebar-toggle` serves both mobile and desktop. Use `type="button"` inside a form. A toggle is generated if necessary.

```js
import { createAppLayout } from '@netba/ui/app-layout';
const shell = createAppLayout('#app', {
  collapsed: false, collapsible: true, mobileDrawer: true,
  backdrop: true, label: 'Navigation', closeLabel: 'Close navigation'
});
shell.collapse();
const saved = shell.getState();
shell.expand();
```

`getState()` returns a frozen snapshot with `collapsed`, `mobile` and `open`. Restore the desktop preference explicitly via `collapsed` at construction. `collapse()` and `expand()` change the desktop preference. `toggle()` operates on the current mode. Without a sidebar these actions return false. At shell widths below 1024 CSS pixels the same sidebar moves into a start-aligned modal drawer. `openMobileMenu()` and `closeMobileMenu()` are explicit. Disable `mobileDrawer` for normal flow. Desktop collapse leaves an accessible expansion button and removes the hidden contents from keyboard navigation. No content region is rebuilt.

The drawer reuses [Dialog](interactions.md), including focus restoration, background blocking, scroll locking, Escape, explicit close and configurable backdrop dismissal. Returning to desktop releases the modal even if still open. Keep toggle buttons visible when enabled.

## Navigation and breadcrumbs

```html
<nav class="nb-menu" id="nav" aria-label="Primary">
  <a class="nb-menu-item" data-nb-id="home" href="./">Home</a>
</nav>
<nav class="nb-breadcrumb" id="trail" aria-label="Breadcrumb">
  <ol><li><a class="nb-link" href="./">Home</a></li><li aria-current="page">Sites</li></ol>
</nav>
```

```js
import { createMenu, createBreadcrumb } from './dist/netbaui-layout.min.js';
const menu = createMenu('#nav', {
  active: 'sites', accordion: true,
  items: [
    { id: 'home', label: 'Home', href: './' },
    { id: 'manage', label: 'Manage', children: [
      { id: 'sites', label: 'Sites', href: './sites.html', badge: 3 }
    ] }
  ]
});
const crumbs = createBreadcrumb('#trail', { items: menu.getPath('sites') });
```

Without `items`, menu uses existing `.nb-menu-item` markup. IDs fall back from `data-nb-id` to element ID to literal href. For existing groups use a button with `aria-expanded` and `aria-controls` pointing to a following `.nb-menu-group` with corresponding visibility. Keep fallback links reachable without scripting.

Generated items accept a unique nonempty string or safe integer ID, label, optional disabled state, badge and text or trusted cloned icon. Numeric IDs and string IDs are distinct. Use `children` for disclosure buttons, `href` for links, `{ type: 'heading', label }` or `{ type: 'separator' }` for decoration. Duplicate IDs, repeated item objects, invalid arrays and nesting beyond 64 levels throw. Child DOM is created on first expansion. `expanded` accepts initial group IDs. Accordion mode closes siblings at the same level.

`setActive(id)` expands the path, marks ancestors and applies `aria-current="page"` to a destination. `clearActive()`, `getActive()`, `getPath(id)`, `expand(id)`, `collapse(id)` and `setItems(items)` are explicit. Replacement preserves a still-valid active ID. A breadcrumb accepts independent records via `setItems(items)`. The last item is current. Ancestors without href are plain text. Set `--nb-separator: "›"` on the breadcrumb to change separators.

Generated anchors resolve against `document.baseURI` and must resolve to HTTP or HTTPS. Relative, query, fragment and protocol-relative references retain their spelling. Unsupported protocols and empty URLs throw. Supply trusted origin policy in the application. A generated `target: '_blank'` adds `noopener noreferrer`. Existing markup stays the author's responsibility.

There is no URL matching. The application supplies active IDs for each page or on history changes. `onNavigate(item, event)` receives unmodified primary clicks and keyboard activation before browser navigation. Only call `event.preventDefault()` if handling it. Modified clicks, downloads, other targets and context menus keep browser behavior. The item is an immutable navigation record with id, label, href and target. No page fetching or history changes occur.

## List and form workflow

This complete local example requires the core CSS and the pages bundle. The [Agri directory](../examples/applications/directory.js) extends it with detail links, edits in a dialog, confirmation and deletion.

```html
<link rel="stylesheet" href="./dist/netbaui.min.css">
<main class="nb-stack">
  <div id="list"></div>
  <div id="editor"></div>
</main>
<script type="module">
  import { createListPage, createFormPage } from './dist/netbaui-pages.min.js';
  let rows = [{ id: 1, name: 'North' }];
  let current = null;
  const list = createListPage('#list', {
    title: 'Sites',
    actions: [{ label: 'New', variant: 'primary', onClick: () => edit(null) }],
    table: {
      rowKey: 'id', data: rows, pagination: { pageSize: 10 },
      search: {}, toolbar: { refresh: true },
      columns: [{ title: 'Site', field: 'name', searchable: true }],
      actions: [{ label: 'Edit', onClick: edit }]
    }
  });
  const editor = createFormPage('#editor', {
    title: 'Site editor', heading: 2, sticky: true,
    onCancel(form) { if (!form.isDirty() || window.confirm('Discard changes?')) form.reset(); },
    form: {
      fields: [{ name: 'name', label: 'Name', required: true }],
      onSubmit(values) {
        const saved = { ...values, id: current?.id ?? rows.length + 1 };
        rows = current ? rows.map(row => row === current ? saved : row) : [...rows, saved];
        current = saved;
        list.table.setData(rows);
      }
    }
  });
  function edit(row) {
    if (editor.isDirty() && !window.confirm('Discard changes?')) return;
    current = row;
    editor.load(row ?? {});
  }
</script>
```

ListPage forwards `table` options to [DataTable](data.md) once. Configure filtering on columns, batch operations via `toolbar.content` and selection, pagination, labels, loading, empty, error and retry there. For a remote list without a total, pass `table.pagination: { mode: 'cursor', pageSize: 10 }` and return rows and optional cursors from `table.dataSource`. Listen for `nb:load` on the host to persist the [loaded query](data.md#cursor-pagination). Use `page.table`, `page.getState()` and `page.refresh()`. For an already mounted table pass `tableInstance`, leaving the table in its original position. The caller owns its requests and cleanup.

FormPage uses [Form](forms.md) or DataForm when `form.fields` exists. Use a form host, `formElement`, a form inside the host, or let the helper create one. For an enhanced form explicitly supply `formInstance` and its existing form element. Never reinitialize a caller-owned form by passing configuration alone. Set `data` for edit mode or call `page.load(record)` to deliberately change baseline. Await asynchronous field population. `page.form` exposes validation, field errors, submit and state. `page.isDirty()`, `page.reset()` and `page.getState()` delegate. Supply `form.onSubmit` to handle saving in JavaScript. Native submission otherwise follows the original form. `onCancel(form,event)` decides whether to discard edits. No exit guard or redirect is installed. Use `submitLabel`, `resetLabel` and `cancelLabel` or `footer: false` for your own controls. An existing submit button is reused. Sticky footer positioning yields to field focus and small screens.

## Detail, dashboard and master/detail

```js
import { createDetailPage, createDashboard } from './dist/netbaui-pages.min.js';
const page = createDetailPage('#record', {
  title: 'Site', columns: 2, placeholder: 'Unknown',
  sections: [{ title: 'Overview', fields: [
    { label: 'Name', field: 'name', span: 2 },
    { label: 'Count', get: row => row.total },
    { label: 'Online', field: 'online', format: value => value == null ? null : String(value) }
  ] }]
});
page.setData({ name: 'North', total: 0, online: false });
const dashboard = createDashboard('#metrics', {
  locale: 'en', metrics: [{ id: 'sites', label: 'Sites', loading: true }]
});
dashboard.update('sites', { loading: false, value: 12, unit: 'sites', trend: '+2', status: 'info' });
```

Detail uses description lists with one to four columns. A section can override `columns`. Fields read direct own properties or `get(record)`. `format(value, record)` can return a trusted element such as a badge. Missing, null or empty string values show the placeholder. Zero and false are retained. Use `data` to populate immediately.

Dashboard accepts `numberFormat` for Intl.NumberFormat, optional descriptions, `loadingLabel` and `emptyLabel`. Metric IDs default to indexes. `update(id, patch)` merges changes into one metric. Set loading back to false when ready. Semantic status is explicit (success, warning, danger, info), independent of trend direction. Add separate native panels and custom charts using the [CSS patterns](layout.md). Panels stay mounted. There is no polling.

Use `createMasterDetail(host, { selected, onBack })` on the markup in the layout guide. `select(id)` updates presentation, `getSelected()` reads the scalar ID and `setLoading(boolean)` controls busy presentation. `back()` calls `onBack(id)`, respecting a false return, clears selection and tries to focus the master. Keep data lookup and updates in application code. No child widgets are owned. See the [organization example](../examples/applications/organizations.js).

## Split panes and events

Enhance exactly two direct child elements with `createSplitPane('.nb-split', { ratio: .4, min: 160, minEnd: 180 })`. Horizontal places panes side by side, `direction: 'vertical'` stacks them along the block axis. Set `--nb-split-height` for vertical resizing. Use an unpadded host, put gaps and padding inside panes. The separator supports pointer capture, arrows (10px, Shift for 40px), Home and End. Horizontal direction respects RTL. `min` and `minEnd` default to 96px, `max` and `maxEnd` are unbounded. Impossible combined limits share space proportionally. `ratio` is between 0 and 1, default .5. `setSize(px)`, `getSizes()` and `reset()` expose explicit control. Below `breakpoint` (default 480px) the separator is hidden, the panes stack and sizes report zero with `stacked: true`.

All events below bubble, are noncancelable and carry frozen snapshots. User and explicit programmatic changes use the same events. Initialization and responsive recalculations are silent.

| Event | Target | Timing and detail |
| --- | --- | --- |
| nb:sidebarcollapse / nb:sidebarexpand | .nb-app | After the desktop preference changes, with collapsed, mobile and open |
| nb:paneresize | .nb-split | After a changed resize step, with start and end pixels and stacked |

The drawer retains existing native dialog component events. DataTable and Form dispatch their usual events directly. Menu updates are controlled with methods and the optional click callback.
