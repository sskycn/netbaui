# CSS components

[简体中文](components.zh-CN.md)

For Dialog, Drawer, Dropdown, Popover, Tooltip, Tabs, Collapse, Accordion, Toast, Notification, Confirm and Loading see [Native interactions](interactions.md).

All 16 CSS components work with the [four layout primitives](layout.md). Use native attributes, properties and events such as `input`, `change`, `click` and `submit`. The CSS examples below require no initialization or cleanup. Run `pnpm build` and load the generated `dist/netbaui.css` first. The [showcase](../examples/showcase/index.html) contains live examples with expandable markup.

## Typography, links and dividers

Use `.nb-body` for default typography. Choose a heading element by document structure and size it with `.nb-heading`, optionally adding `.nb-heading-lg` or `.nb-heading-sm`. Secondary and muted text share an accessible color. Muted text also restores normal weight. Use tabular figures for changing numbers.

```html
<h1 class="nb-heading nb-heading-lg">Inventory</h1>
<p class="nb-body">Available <span class="nb-number">128</span></p>
<p class="nb-secondary">Location <code class="nb-code">A-01</code></p>
<small class="nb-muted nb-small">Updated today</small>
<hr class="nb-divider">
<div class="nb-flex">
  <a class="nb-link" href="#stock">View stock</a>
  <span class="nb-divider nb-divider-vertical" aria-hidden="true"></span>
  <span id="stock">In stock</span>
</div>
```

Use a real link for navigation. Hover, active and keyboard focus styles are built in. The horizontal rule separates content. A decorative vertical divider stretches inside a row.

## Button

Use a native button. The default is neutral. Add one of `.nb-button-primary`, `.nb-button-secondary`, `.nb-button-outline`, `.nb-button-ghost` or `.nb-button-danger`. Add `.nb-button-sm` or `.nb-button-lg` for a nonmedium size. Use `.nb-button-block` for full width or `.nb-button-icon` for a square icon with an accessible name. Native `disabled` suppresses activation. Set the type explicitly inside forms.

```html
<button class="nb-button nb-button-primary" type="submit">Save</button>
<button class="nb-button nb-button-icon" type="button" aria-label="Add item">+</button>
```

## Input, textarea, select and form field

Use `.nb-input` for text, password, email, number and search. Use `.nb-textarea` for resizable text and `.nb-select` for native choices. Each base class accepts a matching size modifier such as `.nb-input-sm`, `.nb-input-lg`, `.nb-textarea-sm`, `.nb-textarea-lg`, `.nb-select-sm` or `.nb-select-lg`. Textarea rows and native multi-selects determine their own content height.

```html
<div class="nb-field">
  <label class="nb-label" for="email">Email <span class="nb-required" aria-hidden="true">*</span></label>
  <input class="nb-input" type="email" id="email" required aria-describedby="hint error"
         value="alex@" aria-invalid="true">
  <span class="nb-help" id="hint">Required for delivery.</span>
  <span class="nb-error" id="error">Enter a complete email address.</span>
</div>
<label class="nb-field">Notes<textarea class="nb-textarea" rows="3"></textarea></label>
<label class="nb-field">Region<select class="nb-select"><option>North</option></select></label>
```

The field groups a label, control and messages. Native `required` enforces entry. `:user-invalid` and `aria-invalid="true"` style errors. The latter communicates a known error without changing native validity. The host must remove stale errors and update associations. See the [form](../examples/forms/index.html) for CSS-based validation feedback. Prefer `readonly` on text fields that must remain focusable and submit their values. Disabled fields are excluded from submission.

## Checkbox, radio and switch

Use associated labels. A shared radio name creates an exclusive group. Give switches a stable label and use checkbox checkedness as their state. Only a host can set `input.indeterminate = true` for a mixed checkbox. This property does not change its submitted value.

```html
<label class="nb-label"><input type="checkbox" class="nb-checkbox" checked> Include details</label>
<fieldset class="nb-field">
  <legend class="nb-label">Schedule</legend>
  <label class="nb-label"><input type="radio" class="nb-radio" name="interval" value="day" checked> Daily</label>
  <label class="nb-label"><input type="radio" class="nb-radio" name="interval" value="week"> Weekly</label>
</fieldset>
<label class="nb-label"><input type="checkbox" class="nb-switch" role="switch"> Notifications</label>
```

## Card, tag, badge and alert

Cards support optional header, body and footer sections. Tags categorize items. Badges show counts or statuses. Add `.nb-badge-dot` alongside a visible status label. Both default to neutral. Append `-primary`, `-info`, `-success`, `-warning` or `-danger` to the base class name as a second class. Alerts default to info and accept `.nb-alert-info`, `.nb-alert-success`, `.nb-alert-warning` and `.nb-alert-danger`. Static alerts have no automatic live-region behavior.

```html
<article class="nb-card">
  <h2 class="nb-card-header nb-heading">Reports <span class="nb-badge">3</span></h2>
  <div class="nb-card-body nb-flex">
    <span class="nb-tag nb-tag-primary">Weekly</span>
    <span class="nb-badge nb-badge-dot nb-badge-success">Ready</span>
  </div>
  <div class="nb-card-footer">Updated today</div>
</article>
<p class="nb-alert nb-alert-warning">Warning — Two reports are incomplete.</p>
```

## Table

Use `.nb-table` with optional `.nb-table-bordered`, `.nb-table-striped` and `.nb-table-compact`. Body rows respond to hover. Align numeric cells and their headers with `.nb-number`. A named, focusable `.nb-table-scroll` wrapper confines horizontal overflow. Set a content-appropriate minimum table width in your own CSS when needed. For optional sorting and paging see [DataTable and Pagination](data.md). The CSS class never initializes a table.

```html
<div class="nb-table-scroll" role="region" aria-label="Inventory" tabindex="0">
  <table class="nb-table nb-table-striped">
    <caption>Inventory</caption>
    <thead><tr><th scope="col">Item</th><th scope="col" class="nb-number">Units</th></tr></thead>
    <tbody><tr><th scope="row">Sensor</th><td class="nb-number">12</td></tr></tbody>
  </table>
</div>
```

## Form layouts and enhancement

Use `.nb-form` for a single column, add `.nb-form-columns` for an adaptive grid or `.nb-form-inline` for wrapping filters. Apply `data-nb-density="compact"` on the form or its parent. Override `--nb-space-4`, `--nb-control-height-md` and theme colors in the appropriate scope. Native `readonly`, `disabled` and `hidden` attributes remain available. The optional controller uses `.nb-error` for feedback and `.nb-form-summary` for submission summaries.

See [native forms](forms.md) for the value matrix, validation, events, repeated groups, configuration, cleanup and [the live examples](../examples/showcase/index.html#form-system).

## Advanced inputs

See [advanced inputs](advanced-inputs.md) for Select, MultiSelect, RemoteSelect, AutoComplete, Tree, TreeSelect, Cascader, DatePicker, DateRangePicker, TimePicker, DateTimePicker, Upload, ImageUpload and ImagePreview. The [showcase](../examples/showcase/index.html#advanced) includes live controls and the CSS hooks.

Scope theme and density on a parent. The component stylesheet inherits `--nb-color-surface`, `--nb-color-primary`, `--nb-color-control-border`, `--nb-control-height-md`, spacing, radii and focus tokens. Override `.nb-options` and `.nb-tree` for visible list height, `.nb-calendar` for calendar width and `.nb-preview-stage img` for preview bounds. Keep the original control and its label in the document.

## Application and page components

Use [CSS layouts](layout.md) for AppLayout, Header, Sidebar, Menu, Breadcrumb, PageHeader, Toolbar, DashboardGrid, DashboardPanel, MetricCard, Statistic, Trend, StatusList, QuickActions, SettingsPage, MasterDetail, SplitPane, AuthLayout and ResultPage. The [application guide](applications.md) covers optional behaviors, the ListPage, DetailPage, FormPage and DashboardPage helpers, integration with native forms and tables, cleanup and a complete list-to-editor workflow.

Explore the [responsive patterns](../examples/applications/patterns.html), [Agri](../examples/applications/agri/index.html) and [Atlas](../examples/applications/admin/index.html). All are standalone HTML documents using local production assets.
