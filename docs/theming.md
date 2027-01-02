# Themes and density

[简体中文](theming.zh-CN.md)

The default is light with normal spacing. Use `data-nb-theme="light"`, `"dark"` or `"system"` on the document or a section. System mode follows changes in `prefers-color-scheme`. CSS resolves `light-dark()` using the nearest scheme, including inside nested themes. Native inputs follow the same scheme.

The stylesheet leaves page painting to the host. Apply `.nb-body` for body typography and set the desired background. Cards paint their own surfaces.

```html
<html lang="en" data-nb-theme="system">
  <title>Theme example</title>
  <link rel="stylesheet" href="netbaui.css">
  <body class="nb-body" style="background:var(--nb-color-bg)">
    <section class="nb-card nb-card-body" data-nb-theme="dark" data-nb-density="compact">
      <button class="nb-button nb-button-primary">Refresh</button>
      <div class="nb-card nb-card-body" data-nb-theme="light">
        <label class="nb-field">Name<input class="nb-input"></label>
      </div>
    </section>
  </body>
</html>
```

The inner field remains compact. Set `data-nb-density="normal"` on its wrapper to restore normal spacing. Change either attribute without rebuilding CSS.

| Density | Small / medium / large | Table cell | Card section |
| --- | --- | --- | --- |
| compact | 26 / 30 / 36 | 6 | 12 |
| normal | 30 / 36 / 44 | 12 | 20 |
| comfortable | 36 / 44 / 50 | 16 | 24 |

Sizes in px at default scale correspond to `--nb-control-height-sm`, `--nb-control-height-md`, `--nb-control-height-lg`, `--nb-cell-padding` and `--nb-panel-padding`. These rem values scale with the root font. Multiline content may need more space.

## Brand overrides

Load overrides after the library. Provide accessible colors for both schemes and test hover, active and focus states. This example uses the [Agri palette](../examples/agri/agri.css) on a single subtree.

```css
.farm {
  --nb-color-primary: light-dark(#13744c, #7be3ae);
  --nb-color-primary-hover: light-dark(#0b603e, #a4f2c8);
  --nb-color-primary-active: light-dark(#064b31, #67cf97);
  --nb-color-focus: light-dark(#086546, #7be3ae);
}
```

A single solid color will persist through nested schemes. If the contrast polarity changes, override `--nb-color-on-primary` as well. For a strict CSP, keep all rules in your own stylesheet.
