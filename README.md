# NetbaUI 0.1.0

[简体中文](README.zh-CN.md) · [Component showcase](examples/showcase/index.html)

Phase 1 provides 16 native HTML components and four layout primitives for dashboards, management applications and websites. The library ships only CSS. It has no JavaScript, runtime dependencies, external fonts, required reset, framework or server dependency. The local package is private and unpublished.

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

## Use a local package

After building, run `pnpm add link:../netbaui` in a sibling project. With a CSS-aware bundler, import `@netba/ui/styles.css`. The optional global reset is `@netba/ui/reset.css` and should load first. For smaller selections see [source modules](docs/development.md).

## Develop and verify

Use Node.js 22 or 24 and pnpm 12.4.1. Browser tests require Playwright browser binaries and their host libraries.

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium firefox webkit
pnpm build
pnpm dev
```

Open [the local showcase](http://127.0.0.1:4173/examples/showcase/). Rebuild after CSS edits and refresh. Run `pnpm lint` for CSS checks, `pnpm test` for the build and automated suites, or `pnpm check` for both. See [development and distribution](docs/development.md) for file sizes and individual browser commands.

## Explore

- [Components](docs/components.md) · [Layout](docs/layout.md) · [Design tokens](docs/design-tokens.md) · [Accessibility](docs/accessibility.md)
- [Minimal](examples/minimal/index.html) · [Form](examples/forms/index.html) · [Dashboard](examples/dashboard/index.html) · [Agri](examples/agri/index.html)

Target modern Chromium, Firefox and WebKit with `light-dark()`, `color-mix()` and `:user-invalid`. Examples also use `:has()`. Native controls vary by platform. Use accessible names, visible focus and explicit error messages. Screen reader and device checks remain the host application's responsibility.

Examples are static and use fictional data. Filters operate on sample rows. Farm search offers native suggestions. Forms do not persist changes. Only the showcase uses optional JavaScript for theme, density and navigation. There is no compiler or dynamic data grid.
