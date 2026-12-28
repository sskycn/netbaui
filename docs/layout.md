# Layout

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
