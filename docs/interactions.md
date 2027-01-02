# Native interactions

[简体中文](interactions.zh-CN.md)

Load the core CSS first. Serve JavaScript over HTTP with a JavaScript MIME type. The [showcase](../examples/showcase/index.html#dialog) runs every component. The snippets below assume a module script and assets under `/dist/`.

## Choose one entry strategy

| Entry | What happens on import |
| --- | --- |
| `netbaui.js` or `netbaui.min.js` | Self-contained ESM. Calls `init(document)` once when evaluated. Exports all APIs and the resulting `bindings` controller. |
| `netbaui-core.js` | Re-exports all APIs and `init`. No scanning, listeners or DOM writes on import. Keep `declarative.js`, `core/` and `components/` alongside it. |
| `components/dialog.js` etc. | Named component export only. Loads its actual dependencies. No auto-initialization. Keep relative paths intact. |

The package equivalents are `@netba/ui/auto`, `@netba/ui/core` and `@netba/ui/components/dialog`. The package root still points to CSS. Core and individual modules share registries via identical module URLs. Each standalone bundle has private copies. Use only one standalone URL per page and import imperative helpers from that same URL. Do not mix it with the modular tree, source files or a second bundle.

```js
import { dialog, init } from '/dist/netbaui-core.js';
import { toast } from '/dist/components/toast.js';

const bindings = init(document);
const report = dialog.init('#report');
report.open();
toast.info('Preview ready', { scope: '#report' });
// When the view is removed
report.destroy();
toast.clear();
bindings.destroy();
```

## Binding and lifecycle

- Pass a connected HTML element or a document selector. An invalid selector throws a native SyntaxError. Missing, detached or incompatible initialization targets and malformed options throw TypeError. Invalid durations, message limits, status or message placement throw RangeError. Durations are milliseconds from 0 through 2147483647. Unknown keys are ignored. Confirm rejects invalid requests.
- `init(root = document)` returns the same controller for the same live root. Use a document or connected element. Clicks for dialog, drawer and collapse triggers are delegated. Their targets must belong to that root. Use `type="button"` for action triggers inside forms.
- The initial scan binds `data-nb-toggle="dropdown"`, `data-nb-toggle="popover"`, `data-nb-tooltip`, `data-nb-tabs` and `data-nb-accordion`. Give triggers unique `data-nb-target` selectors. Call `bindings.scan(insertedElement)` for new markup. Invalid markup logs a warning and is skipped. There is no background scan. Avoid overlapping roots.
- Each `component.init(host, options)` returns one instance per host. First configuration wins. Use `destroy()` and reinitialize to change options or rebuild lists of tabs, menu items or disclosures. Repeated destruction is safe. A repeated transition, invalid index, disabled selection, prevented request or operation on a destroyed instance returns false. A completed state change returns true. Native details keep their current open state.
- `bindings.destroy()` removes delegation and destroys instances acquired through that controller, including reused ones. Call `init` again to restart. Destroy independent instances before removing a view. Removal observers exist only during active work. They clean up detached overlays, indicators and message containers. Explicitly clear imperative feedback and pending confirmations during application teardown.
- No option string is HTML. Put rich content in the original panel markup. Only trusted application code should supply selectors, markup and callbacks. No script expressions are evaluated from attributes.

## Event contract

Custom events bubble from the element listed below. Only names beginning with `nb:before` are cancelable. Call `event.preventDefault()` synchronously. No event is emitted for an unchanged state. Destruction forces cleanup without requesting permission.

| Target | Events and timing | Detail |
| --- | --- | --- |
| Dialog, drawer, menu or popover panel | `nb:beforeopen` before showing, `nb:open` after showing, `nb:beforeclose` before a library close, `nb:close` after release | `trigger` and `source`. Dialog close also includes `returnValue`. |
| Tabs root | `nb:beforechange` before selection and `nb:change` after ARIA and visibility updates | Zero-based `index`, `previous`, destination button `trigger`, `source` |
| Tooltip trigger | `nb:show` after insertion and `nb:hide` after removal | `trigger` |
| Visible toast or notification | `nb:show` on mount and `nb:hide` before removal | `status` |
| Busy host | `nb:show` after first acquisition and `nb:hide` after last release | `overlay` on show, empty on hide |
| Each details element | Browser `toggle`, possibly coalesced, non-bubbling and non-cancelable | Read the element's `open` property |

Sources include `api`, `trigger`, `button`, `backdrop`, `cancel`, `native`, `destroy`, `parent`, `outside`, `escape`, `up`, `down`, `select`, `tab`, `click` and `keyboard` as applicable. Modal Escape uses native cancel. Native `close()` and successful `method="dialog"` submission already changed the state when the queued close event arrives. They bypass `nb:beforeclose`. Intercept the form's submit event for validation. Native direct show notifications depend on browser toggle support. Prefer the library methods to get the complete sequence.

## Overlay rules

Place panels next to their trigger for live theme and density inheritance. Top-layer rendering preserves DOM ancestry. For separate containers the library copies differing NetbaUI variables from the trigger at open time unless the panel supplies its own theme or density. Supply `scope` for generated messages and confirmations. The default host is the body. For feedback inside a modal, use that dialog as scope.

The last active overlay handles Escape. Pointer presses outside the top floating panel and its trigger request dismissal. Native modal dialogs handle inertness and focus confinement. The last modal releases the document scroll lock. Close returns focus to an available trigger, except for outside dismissal, teardown and normal focus traversal where applicable.

Floating panels use native manual popovers where available and fixed positioning otherwise. The same geometry calculation handles collision flipping, clamping, visual viewport changes and RTL across engines. It supports `top`, `bottom`, `left`, `right`, `bottom-start`, `bottom-end`, `top-start` and `top-end`. Logical alignment follows the trigger. Resize, scroll and intersection observations run only while shown. There is no continuous tracking of CSS animations. A transformed or clipping ancestor can constrain the fixed fallback. Use an unclipped host in those browsers.

## Component reference

Use the named exports below from the chosen entry. For the snippets, the following import provides every name.

```js
import {
  dialog, drawer, dropdown, popover, tooltip, tabs, collapse, accordion,
  toast, notification, confirm, loading
} from '/dist/netbaui-core.js';
```

### Dialog

Use a labelled native dialog for a focused task. A declarative trigger can also open it.

```html
<button type="button" data-nb-toggle="dialog" data-nb-target="#report">Open</button>
<dialog id="report" class="nb-dialog" aria-label="Report">
  <form method="dialog"><button value="done">Done</button></form>
</dialog>
```
```js
const report = dialog.init('#report', { modal: true, backdrop: false });
report.open();
```

Defaults are modal and no backdrop dismissal. Markup equivalents are `data-nb-modal="false"` and `data-nb-backdrop="true"`. Add `.nb-dialog-sm` or `.nb-dialog-lg` for alternate sizes. Instance methods are `open(invoker?)`, `close()`, `toggle(invoker?)` and `destroy()`. Shortcuts are `dialog.open(target, options?)`, `dialog.close(target)` and `dialog.toggle(target, options?)`. Use autofocus, Tab and Escape. A `data-nb-close` button requests closure without submitting. See overlay events and the native submission exception above.

### Drawer

A drawer is a dialog aligned to an edge. It shares Dialog options, methods, keyboard handling, events and disposal. Set `data-nb-placement` on the dialog to `start`, `end` (default), `top` or `bottom`. Override `--nb-drawer-width` or `--nb-drawer-height`. Use a single scrolling body between optional header and footer.

```html
<button data-nb-toggle="drawer" data-nb-target="#filters">Filters</button>
<dialog id="filters" class="nb-drawer" data-nb-placement="start" aria-labelledby="ft">
  <h2 id="ft" class="nb-drawer-header">Filters</h2>
  <div class="nb-drawer-body">No active filters</div>
  <div class="nb-drawer-footer"><button data-nb-close>Close</button></div>
</dialog>
```
```js
drawer.init('#filters').open();
```

### Dropdown

Use a button and a single level of actions. Retain native select for form values.

```html
<button id="more" data-nb-toggle="dropdown" data-nb-target="#menu">More</button>
<div class="nb-dropdown" hidden id="menu">
  <button role="menuitem">Copy</button>
  <hr class="nb-divider">
  <button role="menuitem" disabled>Remove</button>
</div>
```
```js
const actions = dropdown.init('#more', { target: '#menu', placement: 'bottom-end' });
actions.open();
```

The host is the trigger. Supply `target` as a panel or selector, or use the trigger's data attribute. One trigger owns one panel. Placement defaults to bottom-start and can use `data-nb-placement`. Call `open()`, `close()`, `toggle()` and `destroy()`. Observe overlay events on the menu and native clicks on items. Up/Down wrap, Home/End jump, Enter/Space activate and Escape returns focus. Tab leaves. Disabled items are skipped. Keep at least one enabled item.

### Popover

Use an interactive panel without menu roles. Its options, ownership, overlay events and methods match Dropdown. Give the group a name, put it after the trigger in Tab order and use Escape, an outside press or an explicit close button. It has no focus trap. Canceling native beforetoggle during opening leaves the trigger collapsed and suppresses nb:open.

```html
<button id="options" data-nb-toggle="popover" data-nb-target="#choices">Options</button>
<div class="nb-popover" id="choices" hidden role="group" aria-label="Options">
  <label><input type="checkbox"> Show totals</label>
  <button data-nb-close>Done</button>
</div>
```
```js
popover.init('#options', { placement: 'top' }).toggle();
```

### Tooltip

Give a focusable trigger a supplementary text description. Avoid essential text and interactive content. Hover or focus shows the description, Escape dismisses it and leaving both the target and hint hides it. Existing description IDs are restored. Listen for show/hide on the trigger.

```html
<button id="hint" data-nb-tooltip="Includes archived items">Count</button>
```
```js
const hint = tooltip.init('#hint', { text: 'Includes archived items', placement: 'top', showDelay: 300, hideDelay: 120 });
hint.show();
```

These are the default delays and placement. Text may come from the attribute. Use `show()` or `hide()` immediately and `destroy()` to clear pending timers and owned markup.

### Tabs

Use tab buttons referencing unique panel IDs without a leading hash. Leave panels visible until initialization succeeds. Provide a name for the tab list.

```html
<div class="nb-tabs" id="views" data-nb-tabs>
  <div data-nb-tablist aria-label="View">
    <button type="button" data-nb-tab="a">Daily</button>
    <button type="button" data-nb-tab="b">Weekly</button>
  </div>
  <div id="a">Today</div><div id="b">This week</div>
</div>
```
```js
const views = tabs.init('#views', { initial: 0, orientation: 'horizontal', activation: 'auto' });
views.select(1);
```

The initial index defaults to the selected enabled tab or the first enabled tab. Read `index` and call `select(index)` or `destroy()`. Arrow keys follow orientation and text direction. Home/End jump. Manual activation waits for Enter or Space. Use `data-nb-orientation="vertical"` and `data-nb-activation="manual"` for alternate behavior. Listen for the change pair on the root. Reinitialize after structural edits.

### Collapse

Use one native disclosure, optionally open by default. Summary supports Enter and Space. Listen for native toggle on details.

```html
<details class="nb-collapse" id="notes" open><summary>Notes</summary><p>Draft</p></details>
```
```js
collapse.init('#notes').toggle();
```

No options. Call `open()`, `close()`, `toggle()` or `destroy()`. External buttons may use `data-nb-toggle="collapse"` and a target selector. Destruction keeps the user's open state.

### Accordion

Use direct details children. Native summary keyboard behavior and toggle events remain intact. The library assigns a unique native group name when supported, otherwise it closes siblings on toggle.

```html
<div class="nb-accordion" data-nb-accordion id="faq">
  <details open><summary>When?</summary><p>Today</p></details>
  <details><summary>Where?</summary><p>Online</p></details>
</div>
```
```js
const faq = accordion.init('#faq', { multiple: false });
faq.open(1);
```

Single-open is the default. Use `multiple: true` or `data-nb-multiple` for independent sections. Methods take zero-based indices for `open`, `close` and `toggle`. Call `destroy()` to restore prior grouping. Without JavaScript the original details work according to their HTML names.

### Toast

Use a short, nonessential status message. The imperative API creates the live region and a focusable dismiss button.

```html
<button id="save">Save</button>
```
```js
document.querySelector('#save').addEventListener('click', () => toast.success('Saved', { duration: 4000 }));
```

Use `toast.success`, `error`, `warning` or `info` with text and optional settings. Duration defaults to 4000, zero persists. Use `placement` (top-end by default, also top-start, bottom-start or bottom-end), `scope` (body by default) and `max` (1–10, default 3). The first message sets the visible limit for a shared scope and corner until empty. At most 12 wait there. The oldest waiting item drops first. Hover and focus pause timeouts. Call the returned `dismiss()` or `toast.clear()`. Show/hide events apply to visible messages only. No focus is taken.

### Notification

Use a persistent status with an optional action. It shares Toast placement, queue, show/hide events, hover and keyboard behavior. Tab to the action or dismiss button and activate with Enter or Space. Provide status in text as well as color.

```html
<button id="notify">Check export</button>
```
```js
document.querySelector('#notify').addEventListener('click', () => notification.show({
  title: 'Export ready', description: '12 reports', status: 'success',
  action: { label: 'Review', run: () => toast.info('12 reports') }
}));
```

Status accepts info (default), success, warning or error. Duration defaults to zero. The action dismisses before invoking its callback. Use the returned `dismiss()` or `notification.clear()`. No persistence beyond the document.

### Confirm

Ask a binary question with a temporary native modal. The default focus is Cancel. Escape, cancellation, removal and teardown resolve false. Accept resolves true. Concurrent requests use distinct dialogs. Listen for Dialog events on a containing scope. The native form submission exception applies.

```html
<button id="delete">Remove draft</button>
```
```js
const trigger = document.querySelector('#delete');
trigger.addEventListener('click', async () => {
  const accepted = await confirm({ trigger, title: 'Remove draft?', message: 'Local change only.',
    confirmText: 'Remove', cancelText: 'Cancel', variant: 'danger' });
  if (accepted) toast.success('Removed');
});
```

Defaults are title and confirmText “Confirm”, empty message, cancelText “Cancel”, variant “primary”, scope document body and trigger active element. Use a container outside other forms. `confirm.destroyAll()` settles pending requests. The native global is untouched.

### Loading

Use a container or button for busy feedback. A plain span works for inline loading. It sets aria-busy, preserves content, and temporarily disables native buttons.

```html
<button id="refresh">Refresh</button>
```
```js
const state = loading.show('#refresh', { text: 'Loading…', overlay: false });
try {
  await document.fonts.ready;
} finally {
  state.hide();
}
```

The first operation sets text and overlay until the last independent handle calls `hide()`. The example shows defaults. Use `loading.clear(target)` to release all handles. The host emits show/hide at the boundaries. A visual overlay does not disable container descendants or trap focus. Provide a separate status announcement if needed. CSS handles motion and respects reduced motion.
