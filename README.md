# NetbaUI 0.2.0

[简体中文](README.zh-CN.md) · [Component showcase](examples/showcase/index.html)

The original 16 HTML components and four layout primitives work with CSS alone. Phase 2 adds 12 optional native JavaScript interactions. No runtime dependencies, external fonts, mandatory reset, framework or special server are required. The local package is private and unpublished.

## Use a static file

Run `pnpm install --frozen-lockfile` and `pnpm build`, then copy the generated `dist/netbaui.min.css` beside this HTML file. The generated file can be used without installing dependencies in the consuming project.

```html
<!doctype html>
<html lang="en" data-nb-theme="system">
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>NetbaUI example</title>
  <link rel="stylesheet" href="netbaui.min.css">
  <body class="nb-body">
    <form class="nb-card nb-card-body nb-stack" data-nb-density="normal">
      <label class="nb-field">Search<input class="nb-input" name="q" type="search" required></label>
      <button class="nb-button nb-button-primary">Search</button>
    </form>
  </body>
</html>
```

Use `nb-` classes and override `--nb-` properties in your CSS. Choose `light` (default), `dark` or `system` with `data-nb-theme`. Choose `compact`, `normal` (default) or `comfortable` with `data-nb-density`. Both attributes can be nested independently. See [themes and branding](docs/theming.md).

## Optional declarative interactions

Copy the generated `dist/netbaui.min.js` alongside the CSS. Keep the stylesheet above, add this markup and serve the page over static HTTP. The module calls `init(document)` once.

```html
<button class="nb-button" data-nb-toggle="dialog" data-nb-target="#info">Open</button>
<dialog class="nb-dialog" id="info" aria-label="Details">
  <button class="nb-button" data-nb-close>Close</button>
</dialog>
<script type="module" src="netbaui.min.js"></script>
```

## Use a local package

After building, run `pnpm add link:../netbaui` in a sibling project. With a CSS-aware bundler, import `@netba/ui/styles.css`. The optional global reset is `@netba/ui/reset.css` and should load first. For smaller selections see [source modules](docs/development.md).

For modular usage, omit the standalone script above. Neither `@netba/ui/core` nor component imports initialize the page. For automatic setup use `@netba/ui/auto` alone. Keep standalone bundles and the modular tree on separate pages.

```js
import { init } from '@netba/ui/core';
import { dialog } from '@netba/ui/components/dialog';

const bindings = init(document);
const info = dialog.init('#info');
info.open();
export function unmount() {
  info.destroy();
  bindings.destroy();
}
```

Call `bindings.scan(element)` after inserting a subtree. Destroy instances and bindings when unmounting the view. See the [interaction guide](docs/interactions.md) for options, events, keys, errors and cleanup.

## Develop and verify

Use Node.js 22 or 24 and pnpm 12.4.1. Browser tests require Playwright browser binaries and their host libraries.

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium firefox webkit
pnpm build
pnpm dev
```

Open [the local showcase](http://127.0.0.1:4173/examples/showcase/). Rebuild after CSS or JavaScript edits and refresh. Run `pnpm lint` for CSS checks, `pnpm test` for the build and automated suites, or `pnpm check` for both. See [development and distribution](docs/development.md) for file sizes and individual browser commands.

## Explore

- [Components](docs/components.md) · [Layout](docs/layout.md) · [Design tokens](docs/design-tokens.md) · [Accessibility](docs/accessibility.md)
- [Minimal](examples/minimal/index.html) · [Form](examples/forms/index.html) · [Dashboard](examples/dashboard/index.html) · [Agri](examples/agri/index.html)
- [Interactions](examples/showcase/index.html#dialog) · [Farms](examples/farms/index.html) · [Users](examples/users/index.html) · [Settings](examples/settings/index.html)

Target modern Chromium, Firefox and WebKit with `light-dark()`, `color-mix()` and `:user-invalid`. Examples also use `:has()`. Native controls vary by platform. Use accessible names, visible focus and explicit error messages. Screen reader and device checks remain the host application's responsibility.

All examples use fictional data. Minimal, Form, Dashboard and Agri still load no scripts. The showcase and three interactive examples use local modules. Page edits last until reload.
