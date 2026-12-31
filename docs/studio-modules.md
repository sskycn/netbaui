# Studio business modules

[简体中文](studio-modules.zh-CN.md) · [Studio](dev-studio.md) · [ERP integration](../examples/applications/erp/README.md)

## Start with an existing page

Open **应用 → 业务模块**, enter a lowercase identifier and title, then expand **归属、依赖和菜单**. Collect a page to include its data and boot files. Add the source paths for components, layouts, flows, assets and scripts owned by this module. Leave common sources unassigned. Pick a menu page, a group, optional comma-separated dependencies and visible roles. Review the change and build. A project without `src/modules.json` continues to work unchanged.

The version 1 manifest records ownership and module versions. JS, TS, HTML, CSS and page controllers remain the sources of behavior. A module can contain several pages. The editor combines explicit dependencies with the compiler's static reference index and reports cycles, missing files, duplicate owners and unresolved modules. Inspect the module controller summary for state, sources and actions. Computed paths and binary dependencies need manual review. A new page has its own entry point. Use ES module imports for shared code and dynamic imports for deferred features. The manifest does not add a router or a loader to production.

Rename an identifier to change dependency references. Moving ownership to a different module keeps the physical path. A physical move in the file tree also updates a canonical manifest in the reviewed transaction and detaches the moved file from automatic upgrades. Unassign before deleting. **生成菜单片段** writes `layouts/modules.html`. Include that fragment in a layout and supply the session adapter to reveal allowed links. Roles only affect menu visibility. The server must check every access.

## Templates and source review

Choose **从模板创建**, supply a same-origin endpoint, array path and comma-separated fields. Review the generated page and controller. Reopen the data panel to adapt requests, validation, labels and events. For the example inventory suppliers endpoint use `/api/suppliers`, `data.items` and `id,name`. Configure server paging separately if a list is incomplete.

| Template | Default contract |
| --- | --- |
| CRUD | First column is the key. POST the other fields, PATCH or DELETE the item path. |
| Master and detail | Enter a document number, item, quantity and price field. Submit the number with `lines`. The host validates all amounts. |
| Approval | Submit key, version, mode and note to the list endpoint. |
| Tree | First two columns are key and parent key. |
| Roles | PATCH the selected item with its key, new role and previous role. |
| Dashboard | Sum numeric columns after the first on the supplied collection. Use an aggregate endpoint for paged data. |

A portable module keeps owned files in matching directories such as `pages/vendors/`. Copying preserves relative references within this structure. Export includes reachable local text dependencies. Import the required modules at the indicated versions first. Only import trusted sources, with a 3 MiB package limit. Review shared files and literal absolute URLs separately. A newer import checks the last generated digest. A conflicting handwritten file or omitted original file blocks replacement. Roll back through project history or Git.

## Editing business components

Extract a selection containing IDs and data bindings. The editor writes the component HTML and a `.html.bindings.json` companion for the selected controller slice, expressions, parameters and supported styles. A new instance creates its own mapped names by default. Choose an existing source to share an input or a two-way binding. Use `nb:` events and `$event` for outputs. Cross-page insertion uses a single undo command. Static nested components and referenced text modules can travel with a component version. Check external selectors, complex styles, binary assets and handwritten listeners separately. A source component upgrade cannot silently rewrite existing instance controllers.

For remote paging map a position query parameter to a state and choose zero or one as the first position. Changing another query input resets the position. The server should return the actual position with the corresponding rows, including after deletion. A matching response field can correct the controls without fetching the same page again. For shared flows a supplied argument becomes `$result`. The last step result remains available to the caller. Each extra calculation can override rounding and precision independently of display formatting.

The optional detail editor supports tab-separated paste into editable columns, composite keys such as `sku,batch` and individual lookup snapshots. **行增量** is for an independent submit-only array. Direct callers can use `detailRows(table,{columns,incremental:true},onPatch,signal)`. Valid edits in one turn coalesce. Apply `removed` indices in order, then `changes` by index, then `length`. Treat row values as immutable. `snapshot()` returns the current rows on demand. Check `reportValidity()` before submission and abort on teardown. Legacy callbacks still receive full arrays.

## Project extensions

Use direct imports from `@netba/ui/dist/data/scope.js` and `@netba/ui/dist/data/extensions.js`. Each application owns a scope. Create children for modules, pages and instances. Use an explicit parent reference to share state, events or cached resources. A child signal removes its subscriptions. Invalidate a resource to cancel an in-flight read and clear its cached value. Destroy the root on disposal. Scopes are in-memory only. For other windows send invalidations and reload through the authorized host.

```js
import {createScope} from '@netba/ui/dist/data/scope.js';
import {createExtensions} from '@netba/ui/dist/data/extensions.js';

const app = createScope('erp');
const page = app.child('catalog').child('edit');
const tools = createExtensions({signal: page.signal});
tools.install([{
  api: 1, kind: 'validator', name: 'positive',
  setup() {
    return {value: n => Number.isSafeInteger(n) && n > 0};
  }
}]);
const check = tools.get('validator','positive');
app.on('saved', id => page.state('id',null).set(id), page.signal);
if (check(42)) app.emit('saved',42);
app.destroy();
```

The registry accepts trusted `component`, `source`, `editor`, `validator`, `expression`, `step` and `template` functions. Synchronous `setup` receives a signal and a getter for declared `needs` such as `['source/stock']`. Return a function as `value` and optionally a synchronous `dispose`. Setup failures cancel the current batch. Cleanup runs in reverse dependency order. Catch invocation failures in the consuming action. The registry is local to the importing code. It does not evaluate configuration or install scripts in Studio. See [the ERP overview](../examples/applications/erp/overview.js) for a component with a cache and an adapter.
