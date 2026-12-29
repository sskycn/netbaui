# Getting started and documentation map

[简体中文](getting-started.zh-CN.md) · [Project README](../README.md)

NetbaUI provides CSS for native HTML, optional JavaScript controllers, and an optional compiler. Choose the parts your application needs. The UI library does not require the compiler or a framework at runtime. The examples below use a source checkout. For registry installation, see [npm releases](npm.md).

## Build and preview

From the repository root, install the development tools and build the distribution. The documented development setup uses Node.js 22 or 24, pnpm 12.4.1 and Rust 1.100.0 via Rustup. See [development and distribution](development.md) for the native-only build and other requirements.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm dev
```

Open the [showcase](http://127.0.0.1:4173/examples/showcase/). `pnpm dev` also builds the shell and admin examples before starting a local server; it does not watch UI source changes. Rebuild after changing the library. For a standalone native compiler installation, see the [native compiler guide](compiler-rust.md#install-the-native-compiler).

## A framework-free page

After building, create a directory for the page and copy the whole generated `dist/` directory into it. Save the following as `index.html` next to `dist/` and serve the directory over HTTP, for example with `python3 -m http.server 8000`. Open `http://localhost:8000/`. The modular imports need the distribution tree and its relative paths, not just the two component files.

```html
<!doctype html>
<html lang="en" data-nb-theme="system">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Equipment</title>
  <link rel="stylesheet" href="./dist/netbaui.min.css">
</head>
<body class="nb-body">
  <main class="nb-stack">
    <h1>Equipment</h1>
    <form id="search" class="nb-form">
      <label class="nb-field">Search term
        <input class="nb-input" name="term" required>
      </label>
      <button class="nb-button nb-button-primary">Show term</button>
      <output aria-live="polite"></output>
    </form>
    <table id="equipment"><caption>Equipment inventory</caption></table>
  </main>
  <script type="module">
    import { createForm } from './dist/components/form.js';
    import { createTable } from './dist/components/table.js';

    const table = createTable('#equipment', {
      rowKey: 'id',
      columns: [
        { field: 'name', title: 'Item' },
        { field: 'count', title: 'Quantity', sortable: true }
      ],
      data: [{ id: 1, name: 'Sensors', count: 24 }, { id: 2, name: 'Gateways', count: 3 }]
    });
    const form = createForm('#search', {
      onSubmit(values) {
        document.querySelector('#search output').textContent = values.term;
      }
    });

    // When removing this view, call form.destroy() and table.destroy().
  </script>
</body>
</html>
```

Submit a term to display it, and activate the Quantity heading to sort the table. The form and table are independent: this example does not filter the rows. The application owns its data and any network requests. Without JavaScript, the native form remains usable; the generated table rows require the table controller.

## Choose an entry and manage its lifetime

| Need | Entry | Initialization |
| --- | --- | --- |
| Styles only | `dist/netbaui.min.css` | Add classes to semantic HTML; the reset is separate and optional. |
| Declarative interactions | `dist/netbaui.min.js` | Loads as an ES module and calls `init(document)` once. |
| Explicit interaction setup | `dist/netbaui-core.js` or `dist/components/dialog.js` | Import and initialize explicitly. |
| Forms, tables and advanced controls | `dist/components/form.js`, `table.js`, etc. | Import the needed controller and call its constructor. |

With a linked package, use `@netba/ui/styles.css`, `@netba/ui/auto`, `@netba/ui/core`, or a component subpath such as `@netba/ui/table`. The package root is CSS. The automatic interaction entry does not initialize tables, forms or advanced controls. Keep the modular tree intact and avoid mixing an interaction standalone bundle with the modular interaction tree on the same page: their registries and overlay state are separate. See [entry strategies](interactions.md#choose-one-entry-strategy) and [data entries](data.md#entry-points).

For a mounted view, keep its controller handles and call `destroy()` before removing its hosts. Declarative bindings do not continuously scan new markup: call `bindings.scan(element)` after inserting a subtree and `bindings.destroy()` on teardown. The first initialization of a host retains its options; destroy and recreate it when its configuration needs a fresh initialization. Applications remain responsible for their own listeners and asynchronous work.

## Themes, accessibility and data

Set `data-nb-theme="light"`, `"dark"` or `"system"` and `data-nb-density="compact"`, `"normal"` or `"comfortable"` on the document or a section. Override `--nb-` properties in a stylesheet loaded after NetbaUI. The default theme is light and the default density is normal. See [themes](theming.md) and [design tokens](design-tokens.md).

Use native labels, buttons, links and table captions, and preserve keyboard access and visible focus. Test color contrast, error feedback and assistive technology in the consuming application. See the [accessibility guide](accessibility.md).

For a remote table, the application supplies `dataSource(query, { signal })` and returns `{ rows, total }` for page-based pagination. Forward the signal to requests, handle errors in the application and avoid embedding service endpoints in shared components. Cursor pagination has a different response contract. See [data components](data.md) for both modes and [forms](forms.md) for validation and value handling.

## Find the right guide

| Task | Documentation |
| --- | --- |
| Native styles and layouts | [CSS components](components.md), [layout](layout.md), [themes](theming.md), [tokens](design-tokens.md) |
| Dialogs, menus and other interactions | [Interactions and lifecycle](interactions.md) |
| Tables, pagination and forms | [Data components](data.md), [forms](forms.md), [advanced inputs](advanced-inputs.md) |
| Application layouts and examples | [Application pages](applications.md), [App Shell](app-shell.md), [showcase](../examples/showcase/index.html) |
| Public API and types | [API index](public-api.md), [TypeScript](typescript.md) |
| Build a project or use Studio | [Workflow](workflow.md), [compiler](compiler.md), [Studio](dev-studio.md), [OpenAPI CLI](openapi-cli.md) |
| Deliver or render a site | [Native compiler](compiler-rust.md), [serve CLI](serve-cli.md), [SSR templates](ssr-templates.md) |
| Contribute and verify | [Development commands](development.md), [accessibility](accessibility.md), [performance](performance.md), [changelog](../CHANGELOG.md) |

## Troubleshooting

- **A file returns 404 or a module import fails:** run `pnpm build`, check paths and filename case, and serve the complete modular `dist/` tree over HTTP with JavaScript MIME types.
- **A styled component has no behavior:** CSS alone does not initialize a controller. Choose the appropriate entry and initialize the component; see its guide for required host markup.
- **New declarative markup does nothing:** scan the inserted subtree with the existing bindings controller. Avoid overlapping binding roots.
- **An option change has no effect:** repeated initialization returns the existing instance with its original options. Use a documented update method where available, or destroy and recreate the controller.
- **A linked package import fails:** build the checkout first, link it from the consumer, and import JavaScript using a documented subpath. CSS imports require a CSS-aware bundler, or a stylesheet link in HTML.
