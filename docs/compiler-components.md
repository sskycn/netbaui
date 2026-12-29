# Compiler mappings

[Compiler guide](compiler.md) · [Native controls](components.md) · [Interactions](interactions.md) · [Data](data.md) · [Forms](forms.md) · [Advanced inputs](advanced-inputs.md) · [Applications](applications.md)

The table below uses the [golden examples](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/compiler/tests/mappings.json) tested against `compileHTML`. The project builder adds the stylesheet and any module references. All classes use the existing NetbaUI CSS. Events, themes, custom properties, keyboard behavior and instance cleanup follow the linked native APIs. There is no custom element registration.

## Ownership

All mapped elements accept `id class title style lang dir hidden inert tabindex role accesskey autofocus draggable translate spellcheck contenteditable`, `aria-*` and `data-*`. See the table for additional attributes. For other attributes write the native element. Unknown properties on mapped elements are errors. Classes merge in generated then caller order with duplicates removed. Caller styles follow generated declarations. Native booleans are enabled by presence. Omit false attributes. Explicit `"false"` on mapped boolean properties produces a diagnostic. Ordinary HTML retains browser semantics. ARIA string values such as `aria-expanded="false"` remain strings.

- **Controls.** Buttons default to `type="button"`. Use `submit` or `reset` explicitly. Variants are `primary secondary outline ghost danger`. Tags and badges support `primary success warning danger info`. Alerts accept the latter four statuses. Use a suitable live role only for dynamic messages. Button, input, textarea, select and dialog sizes are `sm md lg`. The medium size uses the base class.
- **Fields.** A label targets the actual input, select or textarea. Supply a label or another accessible name. Help and error messages extend `aria-describedby`. Errors set `aria-invalid="true"`. Checks and switches can wrap the input in its label. Use native options, including `selected`, inside selects. Provide textarea content as text. Inputs, checks, radios, switches and dividers are empty with explicit end tags. Use native form methods, constraints and submission.
- **Layout.** A grid takes a positive column count or `auto`. Grid, stack and flex gaps select spacing tokens 1 through 6. `fluid` expands a container. `sticky` marks an application header. Menu and breadcrumb labels default to Navigation and Breadcrumb. Use real links and provide `aria-current` as appropriate. Only `enhance` on app and menu requests `createAppLayout` or `createMenu`. A plain shell needs no script.
- **Regions.** Card, dialog, drawer and page header consume `title` as heading content. Alternatively supply `header`. Use default content and `footer`, or `actions` for the page header. Empty regions generate no wrapper. A modal needs a heading, `aria-label` or `aria-labelledby`. Drawer placement accepts `start end top bottom`. Modal `open` is the native initial state. Use a trigger for modal behavior.
- **Triggers.** `open="edit"` or `open="#edit"` on a button targets a dialog, drawer, dropdown, popover or collapse by simple ID. Use `close` within a modal. The compiler validates target associations, adds native data attributes and imports the matching interaction. The panel alone receives no controller. Use one trigger per dropdown or popover. Provide `role="menuitem"` for dropdown choices. Tooltip requires `text`. Floating placement accepts `top bottom left right bottom-start bottom-end top-start top-end`.
- **Tabs and disclosure.** Provide one or more `nb-tab` children with `title`, optional panel `id`, `disabled` and at most one enabled `selected`. The first enabled tab is the default. Activation accepts `auto manual` and orientation accepts `horizontal vertical`. The tab list label defaults to Tabs. Accordion expects direct details or collapses and supports `multiple`. A collapse requires `title`. Standalone details use native summary behavior. Tabs, tooltips and accordions request their named modules.
- **Data.** Table requires unique `nb-column field="…"` children. Column titles default to the field. `sortable` and `searchable` are flags. `row-key` and `pagination` become data options. A searchable select exports `{ searchable: true }`. Use explicit IDs to name options. Replace non-ASCII-identifier characters with underscores, prefix a leading digit with an underscore and append `Options`. Conflicting exports fail. The application imports the data and calls `createTable` or `createSelect`. A native form maps directly to `form`. Other page adapters, trees, date pickers, uploads, messages and callback-driven features use their existing JavaScript APIs.

## Verified inputs and output

The two structural child tags `nb-column` and `nb-tab` are valid only inside their owning components. Composition uses `nb-layout`, `nb-include`, `nb-use` and `nb-slot`. These six tags are separate from the 35 mappings.

| Input | Additional accepted attributes | Native HTML |
| --- | --- | --- |
| `<nb-button variant="primary">Save</nb-button>` | `type variant size open close block disabled name value form formmethod formaction formnovalidate formtarget formenctype` | `<button type="button" class="nb-button nb-button-primary">Save</button>` |
| `<nb-input label="Farm" required></nb-input>` | `label help error name disabled required form autocomplete type value size placeholder readonly min max step minlength maxlength checked multiple accept pattern list inputmode capture` | `<div class="nb-field"><label class="nb-label" for="nb-1">Farm</label><input class="nb-input" required="" id="nb-1"></div>` |
| `<nb-textarea rows="2">Notes</nb-textarea>` | `label help error name disabled required form autocomplete size placeholder readonly minlength maxlength rows cols wrap` | `<textarea class="nb-textarea" rows="2">Notes</textarea>` |
| `<nb-select><option selected>Tea</option></nb-select>` | `label help error name disabled required form autocomplete size multiple searchable` | `<select class="nb-select"><option selected="">Tea</option></select>` |
| `<nb-checkbox label="Active" checked></nb-checkbox>` | `label help error name disabled required form autocomplete value checked` | `<label class="nb-label" for="nb-1"><input type="checkbox" class="nb-checkbox" checked="" id="nb-1"> Active</label>` |
| `<nb-radio name="group" label="Tea"></nb-radio>` | `label help error name disabled required form autocomplete value checked` | `<label class="nb-label" for="nb-1"><input type="radio" class="nb-radio" name="group" id="nb-1"> Tea</label>` |
| `<nb-switch label="Alerts"></nb-switch>` | `label help error name disabled required form autocomplete value checked` | `<label class="nb-label" for="nb-1"><input type="checkbox" role="switch" class="nb-switch" id="nb-1"> Alerts</label>` |
| `<nb-card title="Plot">A<nb-slot name="footer">42</nb-slot></nb-card>` | — | `<section class="nb-card"><header class="nb-card-header">Plot</header><div class="nb-card-body">A</div><footer class="nb-card-footer">42</footer></section>` |
| `<nb-tag variant="success">OK</nb-tag>` | `variant` | `<span class="nb-tag nb-tag-success">OK</span>` |
| `<nb-badge>4</nb-badge>` | `variant dot` | `<span class="nb-badge">4</span>` |
| `<nb-alert role="status" variant="info">Saved</nb-alert>` | `variant` | `<div class="nb-alert nb-alert-info" role="status">Saved</div>` |
| `<nb-divider></nb-divider>` | `vertical` | `<hr class="nb-divider">` |
| `<nb-container fluid>Farm</nb-container>` | `fluid` | `<div class="nb-container nb-container-fluid">Farm</div>` |
| `<nb-grid columns="2" gap="3">Plot</nb-grid>` | `columns gap` | `<div style="--nb-grid-columns:2;--nb-gap:var(--nb-space-3)" class="nb-grid">Plot</div>` |
| `<nb-flex>X</nb-flex>` | `gap` | `<div class="nb-flex">X</div>` |
| `<nb-stack>Y</nb-stack>` | `gap` | `<div class="nb-stack">Y</div>` |
| `<nb-dialog title="Edit"><nb-button close>Done</nb-button></nb-dialog>` | `size backdrop open` | `<dialog class="nb-dialog" aria-labelledby="nb-1" id="nb-2"><h2 class="nb-heading" id="nb-1">Edit</h2><button type="button" data-nb-close="" class="nb-button">Done</button></dialog>` |
| `<nb-drawer title="Filter" placement="start">Filters</nb-drawer>` | `placement backdrop open` | `<dialog class="nb-drawer" aria-labelledby="nb-1" data-nb-placement="start" id="nb-2"><h2 class="nb-heading nb-drawer-header" id="nb-1">Filter</h2><div class="nb-drawer-body">Filters</div></dialog>` |
| `<nb-dropdown id="items"><a href="/">Home</a></nb-dropdown>` | `label placement` | `<div hidden="" class="nb-dropdown" id="items"><a href="/">Home</a></div>` |
| `<nb-popover label="Plot">North</nb-popover>` | `label placement` | `<div hidden="" aria-label="Plot" class="nb-popover" id="nb-1">North</div>` |
| `<nb-tooltip text="Help">?</nb-tooltip>` | `text placement disabled` | `<button type="button" data-nb-tooltip="Help" class="nb-button" id="nb-1">?</button>` |
| `<nb-tabs><nb-tab title="A">Panel</nb-tab></nb-tabs>` | `label activation orientation` | `<div data-nb-tabs="" class="nb-tabs" id="nb-3"><div data-nb-tablist="" role="tablist" aria-label="Tabs"><button type="button" data-nb-tab="nb-1" role="tab" aria-controls="nb-1" aria-selected="true" id="nb-2">A</button></div><div role="tabpanel" id="nb-1" aria-labelledby="nb-2">Panel</div></div>` |
| `<nb-collapse title="A">Panel</nb-collapse>` | `open name` | `<details class="nb-collapse"><summary>A</summary>Panel</details>` |
| `<nb-accordion><nb-collapse title="A">Panel</nb-collapse></nb-accordion>` | `multiple` | `<div data-nb-accordion="" class="nb-accordion" id="nb-1"><details class="nb-collapse"><summary>A</summary>Panel</details></div>` |
| `<nb-app enhance>Site</nb-app>` | `enhance` | `<div class="nb-app" id="nb-1">Site</div>` |
| `<nb-header sticky>Menu</nb-header>` | `sticky` | `<header data-nb-sticky="" class="nb-app-header">Menu</header>` |
| `<nb-sidebar>Nav</nb-sidebar>` | — | `<aside class="nb-sidebar">Nav</aside>` |
| `<nb-menu label="Site"><a href="/">Home</a></nb-menu>` | `label enhance` | `<nav aria-label="Site" class="nb-menu"><a href="/">Home</a></nav>` |
| `<nb-breadcrumb>Farm</nb-breadcrumb>` | `label` | `<nav aria-label="Breadcrumb" class="nb-breadcrumb">Farm</nav>` |
| `<nb-page-header title="Farm"><nb-slot name="actions">New</nb-slot></nb-page-header>` | — | `<header class="nb-page-header"><h1 class="nb-heading">Farm</h1><div class="nb-actions">New</div></header>` |
| `<nb-form method="post"><nb-input name="farm" label="Farm"></nb-input></nb-form>` | `action name method enctype novalidate autocomplete target` | `<form class="nb-form" method="post"><div class="nb-field"><label class="nb-label" for="nb-1">Farm</label><input class="nb-input" name="farm" id="nb-1"></div></form>` |
| `<nb-table id="farms" caption="Farms"><nb-column field="area" sortable></nb-column></nb-table>` | `row-key pagination caption` | `<table class="nb-table" id="farms"><caption>Farms</caption><thead><tr><th scope="col">area</th></tr></thead><tbody></tbody></table>` |
| `<nb-link href="/">Home</nb-link>` | `href target rel download` | `<a class="nb-link" href="/">Home</a>` |
| `<nb-main>Content</nb-main>` | — | `<main class="nb-app-content">Content</main>` |
| `<nb-footer>End</nb-footer>` | — | `<footer class="nb-app-footer">End</footer>` |

## Complete static lookup example

Source from the example project

```html
<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Farm lookup</title></head>
<body class="nb-body">
<nb-container>
  <h1>Farm lookup</h1>
  <nb-card title="Find a farm">
    <form class="nb-stack">
      <nb-input name="farm" label="Farm name" required></nb-input>
      <nb-button type="submit" variant="primary">Search</nb-button>
    </form>
  </nb-card>
</nb-container>
</body></html>
```

Generated by the example production configuration

```html
<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Farm lookup</title><link rel="stylesheet" href="_netba/netbaui.min.css"></head>
<body class="nb-body">
<div class="nb-container">
  <h1>Farm lookup</h1>
  <section class="nb-card"><header class="nb-card-header">Find a farm</header><div class="nb-card-body">
    <form class="nb-stack">
      <div class="nb-field"><label class="nb-label" for="nb-1">Farm name</label><input class="nb-input" name="farm" required="" id="nb-1"></div>
      <button type="submit" class="nb-button nb-button-primary">Search</button>
    </form>
  </div></section>
</div>

</body></html>
```

This page needs only the HTML file and the linked stylesheet. The native form submits a GET request.

## Resource and accessibility inventory

Each row above is covered by the [mapping fixtures](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/compiler/tests/mappings.json). The groups below give the direct stylesheet families for those same inputs. See [selection rules](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/compiler/rust/src/project/styles.rs) for dependencies and dynamic fallbacks. Names omit the `nb-` prefix. The application stylesheet and foundation are always present. Native semantics and author-provided ARIA persist in all output modes.

| Components | CSS groups | Interaction and accessible structure |
| --- | --- | --- |
| button, link, divider | button, link, divider respectively | Native type, href and separator. Only a trigger requests its target interaction. |
| input, textarea, select | controls, optional field | Label, description and error associations when supplied. Searchable select exports options for caller initialization. |
| checkbox, radio, switch | controls, optional field | Native input inside an optional label. Switch retains its role. |
| card | card | Optional header, body and footer wrap populated regions. Comment-only regions retain comments without a wrapper. |
| tag, badge, alert | status | Static text. Choose announcement semantics explicitly. |
| container, grid, flex, stack | layout | Structural divs preserve source order. |
| dialog, drawer | modal, layout for flex footer | Named native dialog with optional heading and footer. Drawer body groups content. Trigger controls the relevant native module. |
| dropdown, popover, tooltip | floating, button for tooltip | Trigger controls hidden panel. Tooltip button requests the tooltip module directly. |
| tabs, collapse, accordion | disclosure | Tabs link panels to buttons. Details retains summary. Tabs and accordion initialize directly, targeted collapse uses a trigger. |
| app, header, sidebar, menu, breadcrumb, main, footer | application | Native landmarks where applicable. Enhanced app and menu only request their factories on opt-in. |
| page-header | pages | Optional h1 and action group. |
| form | form | Native submission, constraints and reset. |
| table | table | Caption when provided, scoped column headers and tbody. Options supplied to application code. |

The [project tests](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/compiler/tests/optimization.test.mjs) cover selected styles and equivalent serialization. [Browser tests](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/tests/compiler.spec.mjs) exercise representative compositions. Browser coverage varies by component.
