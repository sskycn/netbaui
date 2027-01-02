# Advanced inputs

[简体中文](advanced-inputs.zh-CN.md)

Destroy the controller before replacing the host. Release any saved methods and references to generated targets. A call through an obsolete handle can return false. Recreate the controller to read new values. Pass the supplied abort signal to remote providers. Multiple selections keep standard option rows mounted, while custom renderers can redraw them.

Use the original [CSS controls](components.md) for ordinary inputs. Enhance only connected elements that need additional behavior. The package root is still CSS. The twelve constructors below provide fourteen capabilities. Multiple and remote selection are options on the same select.

| Package entry under `@netba/ui/` | Export | Host | Value |
| --- | --- | --- | --- |
| `select` | `createSelect` | select | ID or null, or ID array |
| `auto-complete` | `createAutoComplete` | text, search, email, url or tel input | text, including empty string |
| `tree` | `createTree` | empty container | ID or null, or ID array |
| `tree-select` | `createTreeSelect` | select | ID or null, or ID array |
| `cascader` | `createCascader` | select | ordered ID path |
| `date-picker` | `createDatePicker` | date input | date or null |
| `date-range-picker` | `createDateRangePicker` | start date input and named end date input | start/end record or null |
| `time-picker` | `createTimePicker` | time input | time or null |
| `date-time-picker` | `createDateTimePicker` | datetime-local input | local wall time or null |
| `upload` | `createUpload` | file input | File or null, or File array |
| `image-upload` | `createImageUpload` | file input | same local file types |
| `image-preview` | `createImagePreview` | trigger button | gallery, no field |

For static use, import from `./dist/components/<entry>.js` and keep the module tree intact. Alternatively use one [standalone bundle per family](input-performance.md). Keep related components on a single module graph when sharing overlay stacks. Use the full stylesheet or load the foundation, button, field, control, status, layout, floating, modal and advanced styles. No global scan runs.

## Selection

```html
<link rel="stylesheet" href="./dist/netbaui.min.css">
<form id="station" class="nb-form">
  <div class="nb-field">
    <label for="site" class="nb-label">Site</label>
    <select class="nb-select" id="site" name="site" required>
      <option value="">Choose a site</option>
      <option value="0">Orchard</option>
      <option value="1">Hill</option>
    </select>
  </div>
  <button class="nb-button">Save</button>
  <output></output>
</form>
<script type="module">
  import { createSelect } from './dist/components/select.js';
  import { createForm } from './dist/components/form.js';
  const site = createSelect('#site', { searchable: true, clearable: true });
  const form = createForm('#station', {
    controls: { site },
    onSubmit(values) {
      document.querySelector('output').textContent = values.site;
    }
  });
</script>
```

Native options and optgroups work without configuration. Alternatively supply `options` containing `{ value, label, disabled?, ...metadata }` or groups `{ label, disabled?, options }`. Use `getValue(item)` and `getLabel(item)` for different data shapes. A `render(item)` callback can return text or a trusted, newly created DOM node. Ordinary strings always render as text. Keep option renderers non-interactive.

Use nonempty string IDs for large identifiers. Explicit safe integers retain their numeric type. The first option with a given serialized string wins, including collisions between `0` and `"0"`. The empty string is the placeholder. Browser submission always uses strings. The named select mirrors committed choices in selection order, with no duplicate name on the search field. The original option nodes return on teardown. Keep real fallback options in the HTML for use without JavaScript.

- Set `value`, `placeholder`, `searchable` and `clearable` as needed. Local results start at 50 options and allow loading more. `open()`, `close()` and `focus()` control interaction.
- Set `multiple: true` or use a multiple select. Use `maxSelections` for the interactive limit and `maxTags` to collapse overflow. Programmatic assignments can restore records above the interaction limit. Click a tag removal button or press Backspace in an empty search to remove the last enabled choice. User clear preserves disabled selections. API `clear()` clears all. A disabled selected option can appear in typed output while the native submission omits it.
- `update({ searchable, clearable, listLabel, pageSize, maxResults })` updates the interaction and next search. A remote provider always enables search. Recreate Select or TreeSelect to change `multiple`. Contradictory mode patches throw before changing data. TreeSelect derives its checks from `multiple`.
- `update({ options })` retains selected IDs and prior labels for missing rows. Changing `context` or the provider clears the old search, results and selection. Supply new options and a new value with the update when needed.
- AutoComplete keeps its input name, autocomplete attribute and arbitrary free text. Selecting a suggestion writes its label. Search pauses during IME composition. Arrow keys move the active option, Enter commits it and Escape dismisses. Select search text never becomes an ID.

### Remote options

```js
import { createSelect } from '@netba/ui/select';

const rows = [{ value: '001', label: 'North' }, { value: '002', label: 'South' }];
const remote = createSelect('#site', {
  value: '002', minLength: 1, debounce: 200, pageSize: 20, maxResults: 500,
  async dataSource({ search, page, pageSize }, { signal }) {
    signal.throwIfAborted();
    const matches = rows.filter(row => row.label.toLowerCase().includes(search.toLowerCase()));
    return { options: matches.slice((page - 1) * pageSize, page * pageSize), total: matches.length };
  },
  async resolveValues(ids, { signal }) {
    signal.throwIfAborted();
    return rows.filter(row => ids.includes(row.value));
  }
});
```

The same data source works for AutoComplete. One-based pages default to 20 remote items, input debounce to 200 ms and minimum length to zero. The controller retains the current query only, capped at 500 unique remote results by default, plus explicit selections. An omitted total permits another page after a full page. `loadMore()` and `retry()` also have visible buttons. A query change cancels obsolete requests and timers. Each operation checks request identity before applying success or failure. Providers may ignore an abort without overwriting newer results. Missing remote labels initially show their ID. Resolution failure leaves that fallback intact. No framework request client, authentication or persistent cache is involved.

## Tree, TreeSelect and Cascader

```html
<div id="resources"></div>
<label for="resource">Resource</label><select id="resource" name="resource"></select>
<label for="path">Path</label><select id="path" name="path" multiple></select>
<script type="module">
  import { createTree, createTreeSelect, createCascader } from './dist/netbaui-hierarchy.min.js';
  const nodes = [{ id: 'site', label: 'Site', children: [{ id: 0, label: 'Pump' }] }];
  const tree = createTree('#resources', {
    nodes, label: 'Resources', checkable: true, strategy: 'independent', expanded: ['site']
  });
  const choice = createTreeSelect('#resource', { nodes, leafOnly: true, value: 0 });
  const path = createCascader('#path', { options: nodes, value: ['site', 0] });
</script>
```

Use stable `id` or `value`, `label`, `disabled` and `children`. Accessors `getId` and `getLabel` are optional. The iterative index rejects cycles and duplicate string representations anywhere in the tree. Input nodes remain caller-owned. Only visible tree rows are mounted. An expanded level with many siblings can still be large.

`createTree` supports `multiple`, `checkable`, `value`, `expanded`, `leafOnly`, `render(node)` and `onChange(value)`. Call `getValues()` for an array even in single mode, `setValues(ids)` to replace selection, `getPath(id)` for ordered ID and label records, `expand(id)`, `collapse(id)` and `search(text)` for loaded nodes and matching ancestors. Expansion and keyboard focus are independent of selection. Arrow keys navigate, Home and End move to the extremes, Enter or Space select. A disclosure arrow expands a selectable branch.

- **Independent** is the default. A check changes only the selected ID. The authorization example makes no permission decision.
- **Cascade** uses `checkable: true, strategy: 'cascade'`. Checks propagate to loaded, enabled descendants. Disabled branches stop propagation and are excluded from parent counts. Partially checked parents expose `aria-checked="mixed"`. Newly loaded descendants do not inherit old checks. Parent states are recalculated from known children. No operation loads the full tree to infer selection.

For lazy data, provide `loadChildren(node, { signal })` returning an array or promise. With this callback, absence of `children` denotes an unloaded branch unless `leaf: true` or `hasChildren: false` is present. An empty array is a loaded leaf. Concurrent expansions await the same result per node. Cancellation resolves pending expansions to false even if the provider ignores its signal. Refresh removes selected IDs that disappeared, became disabled or no longer qualify as leaves in leaf-only mode. Collapse cancels that node's request. Retry via the failed row or `refresh(id)`. Replacement discards removed descendant jobs. `update({ context, nodes, value })` replaces the tree and cancels existing work.

For a checkable tree with `leafOnly: true` and `strategy: 'cascade'`, group rows summarize enabled children, including nested groups. All checked yields `aria-checked="true"`, some yields `mixed`. Only selected leaves appear in `getValues()`. A group can expand or collapse without toggling all children. Search preserves selections outside the results. This summary describes loaded nodes only.

TreeSelect composes the same tree with a searchable popup. Use `multiple` for checks or `leafOnly` to exclude parents. For a selected ID outside loaded data, supply `resolvePath(id, { signal })` returning ordered `{ id, label }` records. This supplies display metadata without loading or selecting every ancestor. Without the resolver, only loaded eligible IDs can be restored. Use `open()` and `close()` to control the popup.

Loaded nodes take precedence over delayed labels. Loading reconciles checks without firing user events. Ineligible IDs drop out and other unresolved IDs stay selected. A disabled host or `disabled: true` starts disabled. A later `setDisabled(value)` or `update({ disabled: value })` writes the native disabled property without clearing the value. Form conditions also update that property. A disabled fieldset still takes precedence. Destruction restores the original property if it still has the last value written by the controller.

Cascader uses a native select per level. `leafOnly` defaults to true. Paths are ordered arrays and appear as repeated values under the original field name in FormData. Changing an ancestor immediately clears incompatible descendants and cancels pending work. Await `setValue(path)` for paths requiring lazy loads. When a form owns the control, use [`await form.setValue(name, path)`](forms.md#population-and-state) to update dependent fields and dirty state. Replace data with `update({ context, options, value })`. Keep IDs globally unique across levels.

## Calendar and local time

```html
<label>Service <input type="date" id="service" name="service"></label>
<label>From <input type="date" id="from" name="from"></label>
<label>Until <input type="date" id="until" name="until"></label>
<label>Time <input type="time" id="time" name="time"></label>
<label>Appointment <input type="datetime-local" id="local" name="local"></label>
<script type="module">
  import { createDatePicker, createDateRangePicker, createTimePicker, createDateTimePicker }
    from './dist/netbaui-calendar.min.js';
  createDatePicker('#service', { min: '2026-01-01', max: '2026-12-31', locale: 'en-GB' });
  createDateRangePicker('#from', { end: '#until', maxDays: 31, shortcuts: ['last7Days', 'thisMonth'] });
  createTimePicker('#time', { min: '08:00', max: '18:00', step: 900 });
  createDateTimePicker('#local', { seconds: true });
</script>
```

Dates use Gregorian `YYYY-MM-DD` from 0001 through 9999. Time is `HH:mm` or `HH:mm:ss`. Local date-time joins them with `T`. Empty component values are null. Browsers can normalize zero seconds away. Step is in seconds for time controls. `seconds: true` defaults step to one. No timezone or offset is inferred. Ambiguous and nonexistent wall times remain local strings. Applications own DST and absolute timestamp decisions.

- Date inputs retain the browser editor. The additional calendar offers month/year buttons, a Today shortcut, `firstDay` from Sunday 0 to Saturday 6 (default Monday) and `locale` for Intl labels. `enhanced: false` on a single date delegates opening to native `showPicker` where available. Call it from a user gesture. Use `clearable: false` to omit Clear.
- Use `min`, `max` and `disabledDate(isoDay)` for constraints. Invalid API values return false without replacing the selection. Disabled calendar days cannot commit. Direct native edits remain visible for correction and receive custom validity errors. Application custom validity takes precedence. Arrow keys move by day/week, Home and End within a week, Page Up/Down by month, Shift plus Page Up/Down by year.
- The range popup holds a draft until Confirm. Cancel or Escape discards it. A valid range includes both endpoints, permits one day and rejects incomplete, reversed, overlong or disabled-day spans. Native editing of either input changes that field directly and can temporarily produce an invalid partial range. Use `{ start, end }` for picker assignment. Both inputs submit under their own names.
- Supply `today: '2026-06-18'` for a fixed reference. Otherwise use the local calendar day. `today` and `yesterday` select a single day. `last7Days` and `last30Days` include today. `thisMonth` and `lastMonth` cover whole calendar months. Calendar arithmetic normalizes year, month and day fields without parsing date-only strings as instants.

## Upload and images

```html
<label for="files">Attachments</label>
<input type="file" name="files" id="files" multiple>
<button type="button" id="preview">View images</button>
<script type="module">
  import { createUpload, createImagePreview } from './dist/netbaui-files.min.js';
  const queue = createUpload('#files', { maxFiles: 5, maxSize: 1048576, accept: ['image/*'] });
  const gallery = createImagePreview('#preview', { bind: false });
  document.querySelector('#preview').onclick = () => {
    gallery.update({ images: queue.getValue() });
    gallery.open();
  };
</script>
```

Upload and ImageUpload `update(patch)` replace the queue and apply the new picker constraints, transfer callback and concurrency limit. Pass the existing image metadata again if needed. Invalid concurrency throws before clearing queued files.

Selection alone performs no transfer. A native file picker provides the keyboard alternative to dropping files. Multiple mode appends accepted files. Single mode replaces the previous entry. The component uses DataTransfer to synchronize accepted local files with native submission. Equal names have independent numeric IDs. `maxSize` is in bytes, `maxFiles` limits entries and `accept` accepts MIME patterns or extensions. A synchronous `validate(file)` returns true or a message. These are client hints only. The application must validate actual content, size, authorization and storage on the server.

```js
import { createUpload } from '@netba/ui/upload';

const queue = createUpload('#files', {
  concurrency: 3, blockPending: true,
  async upload(file, { signal, onProgress }) {
    signal.throwIfAborted();
    // Local demonstration. A real adapter reports measured percentages.
    return { reference: 'demo-' + file.name };
  }
});
```

- `add(files)` accepts local File objects. `getFiles()` returns snapshots with `id`, `file`, `state` and `progress`. `start()` queues selected entries in insertion order. `autoUpload: true` starts newly added files. Existing native selections are never automatically retransmitted on initialization.
- Register the upload in Form's `controls` to evaluate conditions and rules once per accepted change after merging files. A rejected selection that leaves the list unchanged preserves dirty state and existing errors.
- States are `selected`, `queued`, `uploading`, `success`, `error` and `cancelled`. Three simultaneous adapters are allowed by default. `onProgress(percent)` accepts finite numbers in 0–100 and returns false for invalid or stale calls. Progress stays indeterminate until reported. `getResults()` includes only successfully resolved adapter results in entry order.
- `cancel(id)` and `cancelAll()` abort and invalidate work immediately. An adapter that ignores cancellation holds its physical slot until it settles. Retry via `retry(id)` after settlement. There is no automatic retry. `remove(id)`, `clear()` and `update({ context, upload })` change local state only. Remote deletion and rollback belong to the caller.
- `createImageUpload` adds lazy thumbnails and preview. `images` accepts explicit existing `{ src, alt }` metadata. Use `update({ images })` to replace context. Local file results and existing metadata stay separate. Object URLs owned by the component are revoked on removal, replacement or destruction. Caller-provided URLs stay caller-owned.
- `createImagePreview` binds a trigger unless `bind: false`. Pass `images` containing Files, Blobs or explicit source records. Use `open(index = 0)`, `next()`, `previous()`, `close()` and `update({ images })`. Left/Right, Escape and focus return use the existing Dialog behavior. Invalid images display fallback feedback. Use trusted image origins and meaningful descriptions.

## Form ownership, events and cleanup

Pass instances through `createForm(form, { controls: { site, ... } })` using each original field name. Create controls before the form. An adapter exposes `element`, `target`, `getValue()`, `setValue(value)`, optional synchronous `validate()` and `sync()`, and `destroy()`. Each adapter owns a single logical name. For a date range register the start name only, then use separate start and end strings in form records. Use `await form.load(record)` for lazy cascader paths. When switching datasets, replace the relevant component data and load a fresh form baseline together.

The form reads typed values, restores baseline IDs, tracks native changes, focuses visible targets, synchronizes conditions and destroys owned adapters. Unnamed search and level controls do not submit. Disabled fields are omitted. Browser FormData retains native strings, repeated IDs and local files. Upload results never replace File objects. Use `blockPending: true` for queued or active work or `requireSuccess: true` for any local entry without success. Read `getResults()` explicitly after validation. Reset cannot reconstruct a removed file picker selection.

Field controllers offer `getValue()`, `setValue(value)`, `clear()`, `reset()`, `focus()`, `setDisabled(boolean)` and `destroy()` where applicable. Programmatic value setters are silent. User commits dispatch bubbling native input/change on the original control. Native text edits keep browser timing. Tree selection emits bubbling `nb:selectionchange` with `{ values }`. Queue transitions emit bubbling `nb:uploadstate` with `{ id, state }`. Both custom notifications are noncancelable. Never place sensitive metadata in public labels or IDs.

Initialization is idempotent per constructor and element. Destroy before replacing a host or changing structural options. Repeated destruction is safe. Destroy standalone controls individually and use `form.destroy()` for owned fields. Dataset updates invalidate obsolete requests, including late failures. An abort does not prove termination on a remote service.

See the [selection](../examples/advanced/select/index.html), [tree](../examples/advanced/tree/index.html), [calendar](../examples/advanced/calendar/index.html), [files](../examples/advanced/files/index.html), [device](../examples/advanced/agri/index.html) and [access assignment](../examples/advanced/console/index.html) examples.
