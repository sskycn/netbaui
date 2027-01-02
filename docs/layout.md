# Layout

[简体中文](layout.zh-CN.md)

Load the core bundle or `src/foundation.css` followed by `src/layouts/layout.css`. All four primitives use border-box sizing. Keep DOM order meaningful for reading and keyboard navigation.

| Class | Behavior and customization |
| --- | --- |
| `.nb-container` | Centered, 100% width with responsive 16–24px side padding. `--nb-container-width` defaults to 75rem. Add `.nb-container-fluid` to remove the cap. |
| `.nb-grid` | Equal columns. `--nb-grid-columns` accepts a positive integer, default 1. Collapses to one column at viewport widths up to 36rem. |
| `.nb-grid-auto` | Add to a grid for auto-fit columns based on available space. `--nb-grid-min` defaults to 14rem, capped at the container width. |
| `.nb-flex` | Row with `--nb-align: center`, `--nb-justify: start` and `--nb-wrap: wrap`. Use CSS align-items, justify-content and flex-wrap values respectively. |
| `.nb-stack` | Vertical flow with stretched items. |

Set `--nb-gap` on a grid, flex row or stack. It defaults to `var(--nb-space-4)` and inherits into nested layouts until overridden. Use auto-fit in narrow panels and wrap wide tables with `.nb-table-scroll`.

```html
<main class="nb-container">
  <div class="nb-stack">
    <div class="nb-flex" style="--nb-justify:space-between">
      <h1 class="nb-heading">Inventory</h1>
      <span class="nb-tag">3 groups</span>
    </div>
    <div class="nb-grid" style="--nb-grid-columns:3">
      <div class="nb-card nb-card-body">North</div>
      <div class="nb-card nb-card-body">South</div>
      <div class="nb-card nb-card-body">West</div>
    </div>
  </div>
</main>
```

## Application shells

Load `src/layouts/application.css` and `src/layouts/pages.css` after the foundation and components, or use the full CSS. A [minimal administration page](applications.md) and [four responsive examples](../examples/applications/patterns.html) show both static and enhanced shells.

```html
<a class="nb-skip" href="#main">Skip to content</a>
<div class="nb-app" data-nb-layout="sidebar">
  <header class="nb-app-header" data-nb-sticky>
    <strong class="nb-brand">Field office</strong>
    <div class="nb-actions"><a class="nb-link" href="settings.html">Settings</a></div>
  </header>
  <aside class="nb-sidebar">
    <strong>Directory</strong>
    <nav class="nb-menu" aria-label="Primary">
      <a class="nb-menu-item" aria-current="page" href="./">Sites</a>
    </nav>
    <small>Local example</small>
  </aside>
  <main class="nb-app-content nb-page" id="main" tabindex="-1">
    <header class="nb-page-header">
      <div><h1 class="nb-heading">Sites</h1><p class="nb-secondary">All regions</p></div>
      <div class="nb-actions"><a class="nb-button" href="new.html">Create site</a></div>
    </header>
    <form class="nb-toolbar" action="./">
      <label class="nb-field">Name<input class="nb-input" name="name"></label>
      <div class="nb-actions"><button class="nb-button">Search</button></div>
    </form>
  </main>
  <footer class="nb-app-footer">Operations</footer>
</div>
```

- Sidebar mode spans the side rail across all rows. For mixed layout omit `data-nb-layout` and keep the header and sidebar. For header layout omit the sidebar. For minimal layout keep only content. The optional footer fits all four. The default height is at least 100dvh. Set `data-nb-height="content"` for a shorter embedded layout.
- Use normal links, search, workspace controls, an account dropdown and notification buttons in header slots as needed. Include accessible names on compact controls. Header and toolbar groups wrap. `.nb-actions` aligns the final group to the inline end. Use existing Dropdown for overflow and existing Badge for counts. Use a back link, a status badge, breadcrumb and secondary actions next to a single page heading. Sticky headers opt in on wide, tall screens with `data-nb-sticky`. Leave unusually tall headers in normal flow.
- Set `--nb-header-height` (3.5rem minimum), `--nb-sidebar-width` (14rem, capped at 40% in expanded mode), `--nb-sidebar-collapsed-width` (4rem), `--nb-content-max-width` (100%), `--nb-page-padding` (1.5rem or .75rem below 40rem), `--nb-page-gap` (1rem), `--nb-menu-item-height` (control height plus .25rem, normally 40px) and `--nb-layout-background` (background token) on a shell. The sidebar nav scrolls when constrained. Preserve document scrolling elsewhere and wrap wide tables in .nb-table-scroll.
- CSS-only navigation stacks below 64rem. The optional [shell enhancement](applications.md) observes the shell itself. Desktop and wide layouts share the same rules. Use a content cap for wide monitors. `.nb-page` supplies an inline-size container for card, detail and settings reflow. Place these patterns inside a page.
- Set `data-nb-theme="system"`, `"light"` or `"dark"` and `data-nb-density="compact"`, `"normal"` or `"comfortable"` on a containing element. For branding override primary, hover, active and focus tokens using `light-dark()`. See the [green brand](../examples/applications/demo.css).

## Panels and small screens

```html
<div class="nb-page">
  <div class="nb-dashboard-grid" data-nb-panels>
    <article class="nb-card nb-card-body nb-panel-wide">
      <h2 class="nb-heading">Devices</h2>
      <ul class="nb-status-list"><li>Pump <span class="nb-badge">Online</span></li></ul>
    </article>
    <nav class="nb-card nb-card-body nb-stack" aria-label="Quick actions">
      <a class="nb-link" href="new.html">Add a device</a>
    </nav>
  </div>
  <div class="nb-settings">
    <nav class="nb-menu" aria-label="Settings"><a class="nb-menu-item" href="#alerts">Alerts</a></nav>
    <section id="alerts" class="nb-card nb-card-body">
      <h2 class="nb-heading">Alerts</h2>
      <p>Choose a destination for summaries.</p>
      <form class="nb-form">
        <label class="nb-field">Email<input class="nb-input" name="email" type="email"></label>
        <footer class="nb-form-footer"><button class="nb-button">Save</button></footer>
      </form>
    </section>
  </div>
  <div class="nb-master-detail">
    <nav data-nb-master aria-label="Sites"><a href="#site">North</a></nav>
    <div id="site">
      <button class="nb-button" data-nb-back>Back to sites</button>
      <p data-nb-empty>Select a site.</p>
      <p data-nb-loading>Loading…</p>
      <div data-nb-record>North</div>
    </div>
  </div>
  <div class="nb-split"><div>First pane</div><div>Second pane</div></div>
</div>
```

Dashboard panels use three tracks, with `.nb-panel-wide` spanning two. Panels, settings groups and master/detail stack in narrow page containers. Section links preserve independent forms and edits. Use `data-nb-reverse` on master/detail to place the list on the right. With enhancement call `select(id)` when a record is available. The back button enables a small-screen single-record view. For a static master/detail omit state attributes and the back button so both regions remain visible. Settings, auth and result patterns have no JS lifecycle.

Use `<main class="nb-auth">` around a centered form card. Add a sibling `aside` for a split introduction. The [sign-in](../examples/applications/admin/login.html), [registration](../examples/applications/admin/register.html) and [recovery](../examples/applications/admin/recover.html) previews submit no credentials. Use `.nb-result` on a main or section containing an optional icon, status, heading, description, custom content and .nb-actions. Use it for success, warning, failure, empty, no matches, denied, missing and unavailable states. HTTP status and navigation remain application decisions.
