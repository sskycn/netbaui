# NetbaUI 0.13.0

NetbaUI is an all-in-one front-end toolkit built with Rust, HTML, CSS and native JavaScript. Create a project, design pages and components, connect APIs, debug locally and publish optimized static or server-rendered pages. The native CLI runs without Node.js. The UI library works independently.

[Getting started and documentation map](docs/getting-started.md) · [Workflow and architecture](docs/workflow.md) · [Native installation](docs/compiler-rust.md#install-the-native-compiler) · [Changes and compatibility](CHANGELOG.md) · [TypeScript guide](docs/typescript.md) · [Continuous integration](docs/development.md#continuous-integration)

With the native tool installed, run `netbaui-rs init site --template workshop`, enter the site directory and run `netbaui-rs dev --reload`. For existing projects, see [upgrading from 0.12.0](docs/audit-0.12.0.md#upgrading-from-0120).

For a complete admin project, copy `fleetdesk/` from the native archive. Run `netbaui-rs dev --reload` in the copy. The [operations console](examples/applications/fleetdesk/README.md) combines a TypeScript dashboard, generated equipment and work order pages, a static handbook and an optional SSR handover. See the [seven-stage review](docs/audit-0.12.0.md) for measured results and remaining limits.

The package includes declarations for all 38 controllers and both initialization modes. Import types from the same subpath as the JavaScript API. Existing CSS and JavaScript imports continue to work.

[简体中文](README.zh-CN.md) · [Component showcase](examples/showcase/index.html)

The original 16 HTML components and four layout primitives work with CSS alone. Add 12 optional native interactions and two independent data components, DataTable and Pagination. Enhance native forms, generate controls or add repeated groups independently. No runtime dependencies, external fonts, mandatory reset, framework or special server are required.

[API index](docs/public-api.md) · [0.6.1 review and compatibility](docs/phase-6.1-review.md) · [Measurements](docs/performance.md) · [0.7.1 stability review](docs/phase-7.1-stability.md) · [0.7.2 lifecycle and performance](docs/phase-7.2-review.md)

Standard table filters accept `filter: 'boolean'`, `'text'`, `'number'` or `'date'`. Object filters continue to work. Use an object for select choices and custom predicates.

## Optional HTML compiler

[Netba Studio](https://github.com/sskycn/NetbaStudio) is installed separately. Use `netbastudio dev` for visual editing. The framework can build and preview with `netbaui-rs dev` alone. To keep old scripts, set `NETBASTUDIO_BIN` to the absolute executable path or install it beside netbaui-rs with matching ui/ assets. The CLI can then forward dev, studio, openapi, upgrade, content and publish. Use `dev --no-studio` for preview only. See the [Rust SDK](docs/sdk.md).

Open the [visual workbench](https://github.com/sskycn/NetbaStudio/blob/main/docs/dev-studio.md#visual-workbench) to design responsive pages, edit source files and review changes before saving.

Run `netbastudio dev` and open the local [Netba Studio](https://github.com/sskycn/NetbaStudio/blob/main/docs/dev-studio.md) address printed in the terminal. Adjust themes, import OpenAPI or Swagger from a file or URL (JSON or YAML), and [design columns, filters, forms and action buttons](https://github.com/sskycn/NetbaStudio/blob/main/docs/dev-studio.md#design-generated-pages) with a simulated preview. Use [dictionaries and related APIs](https://github.com/sskycn/NetbaStudio/blob/main/docs/dev-studio.md#dictionaries-and-related-apis) for enum labels, remote options and cascading selects. Sync generated pages and requests when the API changes, then review and apply the source changes. Use `netbaui dev --no-studio` for the application preview alone.

Use the [Studio batch editor](https://github.com/sskycn/NetbaStudio/blob/main/docs/dev-studio.md#edit-a-batch-visually) to edit `netbaui.openapi.json`, select operations by resource, configure pages and menus and review incremental changes. Run [`netbastudio openapi api.yaml --menu`](https://github.com/sskycn/NetbaStudio/blob/main/docs/openapi-cli.md) to preview pages, navigation and requests. Add `--write` to apply. Use a [batch file](docs/openapi-example/netbaui.openapi.json) to select multiple sources and run `netbastudio openapi --check --json` in CI.

Use [`netbastudio upgrade`](docs/compiler-rust.md#upgrade-a-generated-project-offline) to preview offline updates to generated API pages and review a rollback before restoring files.

Run `netbaui build --manifest` and [`netbaui serve`](docs/serve-cli.md) to serve a release on `127.0.0.1:4177`. For server-side rendering, write a [`.nbhtml` template](docs/ssr-templates.md) with Razor-style expressions and optional YAML Front Matter, build with an explicit `base` and start `netbaui serve --ssr netbaui.ssr.json`. The native server returns complete HTML without a browser runtime or a Node.js process.

The [native compiler](docs/compiler-rust.md) builds static sites without Node on the consuming machine. Run `pnpm pack:compiler` in the source checkout for a host-specific archive and a [Cargo integration example](docs/compiler-rust.md#embed-a-site-in-a-rust-application).

Use [the compiler tutorial](docs/compiler.md) to generate static pages from [35 component mappings](docs/compiler-components.md), layouts, local fragments and slots. Run `pnpm build`, then `pnpm build:compiler` and `pnpm netbaui dev --config compiler/examples/netbaui.config.json`. Open the [compiled examples](http://127.0.0.1:4177/) or the [fictional Agri application](http://127.0.0.1:4177/agri/). Only the contents of `compiler/examples/site/` are needed on a static server. Direct HTML, CSS and ESM consumers can skip this tool entirely. See [measurements and trade-offs](docs/compiler-performance.md).

The [Rust and SWC build](docs/compiler-rust.md#build-a-project-without-node) prepares the UI and the site without Node.js. Production commands default to minimal HTML, adaptive CSS, shared JavaScript and Brotli/Gzip variants. See [configuration and migration](docs/compiler.md#production-options) and [measured changes in size, transfer and build time](docs/compiler-benchmark.md).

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

For a [published release](docs/npm.md), use `npm install @netba/ui`. To try a local build instead, run `pnpm add link:../netbaui` in a sibling project. With a CSS-aware bundler, import `@netba/ui/styles.css`. The optional global reset is `@netba/ui/reset.css` and should load first. For smaller selections see [source modules](docs/development.md).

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

## DataTable and Pagination

A plain `.nb-table` stays CSS-only. Serve this standalone example over HTTP alongside `netbaui.min.css` and `netbaui-data.min.js`. No automatic interaction entry is needed.

```html
<link rel="stylesheet" href="netbaui.min.css">
<table id="items"><caption>Inventory</caption></table>
<script type="module">
  import { createTable } from './netbaui-data.min.js';
  const table = createTable('#items', {
    rowKey: 'id', locale: 'en', search: true,
    columns: [
      { field: 'name', title: 'Item', searchable: true },
      { field: 'stock', title: 'Quantity', sortable: true }
    ],
    data: [{ id: 1, name: 'Sensors', stock: 24 }, { id: 2, name: 'Gateways', stock: 3 }]
  });
</script>
```

Import individually via `@netba/ui/table` and `@netba/ui/pagination`. The default page size is 20. For remote pages supply an application-owned `dataSource(query, { signal })` returning `{ rows, total }`. For [cursor pagination](docs/data.md#cursor-pagination), set `pagination: { mode: 'cursor', pageSize: 10 }` and return `{ rows, nextCursor?, previousCursor? }`. See [data components](docs/data.md) and [measurements](docs/data-performance.md). Run `pnpm benchmark` to repeat the benchmark.

- [Basic table](examples/data/basic/index.html) · [Farm directory](examples/data/agri/index.html) · [Account directory](examples/data/users/index.html) · [Simulated remote source](examples/data/remote/index.html) · [Large dataset](examples/data/large/index.html)

## Native forms

Load the stylesheet first. Import `createForm` from `@netba/ui/form` when using a linked package. The optional `@netba/ui/data-form` generator and `@netba/ui/repeat` groups have independent entries.

```html
<form id="station" class="nb-form">
  <label class="nb-field">Name<input class="nb-input" name="name" required></label>
  <button class="nb-button">Save</button>
  <output></output>
</form>
<script type="module">
  import { createForm } from './dist/components/form.js';
  createForm('#station', {
    onSubmit(values) {
      document.querySelector('#station output').textContent = values.name;
    }
  });
</script>
```

Use `getValues()` for typed output and `getFormData()` for the browser format. Patch with `setValues()`, switch records with `load()` and return to the current baseline with `reset()`. Call `destroy()` on removal. Run `pnpm benchmark:forms` to measure performance.

- [Form guide](docs/forms.md) · [Performance and verification](docs/form-performance.md)
- [Basic form](examples/form-system/basic/index.html) · [Farm editor](examples/form-system/agri/index.html) · [Team member](examples/form-system/users/index.html) · [Table CRUD](examples/form-system/crud/index.html) · [Generator](examples/form-system/generator/index.html) · [Async validation](examples/form-system/async/index.html)

## Advanced inputs and selection

Load selection, hierarchy, calendar and file components independently. Single, multiple and remote selection share `createSelect`. Register instances with the form through `controls`. File selection stays local by default. Applications supply any transfer adapter.

```html
<label for="site">Site</label>
<select class="nb-select" name="site" id="site">
  <option value="0">Orchard</option>
  <option value="1">Meadow</option>
</select>
<script type="module">
  import { createSelect } from './dist/components/select.js';
  const site = createSelect('#site', { searchable: true, clearable: true });
</script>
```

- [Components and API](docs/advanced-inputs.md) · [Distribution and performance](docs/input-performance.md) · `pnpm benchmark:inputs`
- [Selection](examples/advanced/select/index.html) · [Organization tree](examples/advanced/tree/index.html) · [Date and time](examples/advanced/calendar/index.html) · [File management](examples/advanced/files/index.html) · [Agri devices](examples/advanced/agri/index.html) · [Access assignment](examples/advanced/console/index.html)

## Application layouts and pages

Use [CSS-only layouts](docs/layout.md) with optional navigation, responsive drawers and split panes. ListPage and FormPage reuse the original table and form APIs. Choose modular entries or standalone bundles. The root package export remains CSS.

```js
import { createAppLayout } from '@netba/ui/app-layout';
const shell = createAppLayout('#app', { mobileDrawer: true });
// On unmount, call shell.destroy().
```

- [Static administration page and list-to-form tutorial](docs/applications.md) · [Distribution and benchmarks](docs/layout-performance.md) · `pnpm benchmark:layout`
- [Start with a blank App Shell](docs/app-shell.md#start-with-a-blank-workbench) using `netbaui init my-app --template shell`. It includes responsive navigation, a theme picker and one empty workbench. Preview it in a built checkout with `pnpm dev:shell`.
- [Create an admin project](docs/app-shell.md#create-an-admin-project) with `netbaui init --template admin` in a new directory. To preview the nine-page example in this checkout after `pnpm build`, run `pnpm dev:admin` and open the [device list](http://127.0.0.1:4178/devices.html).
- [Native shell](examples/applications/index.html) · [Responsive patterns](examples/applications/patterns.html) · [Agri](examples/applications/agri/index.html) · [Atlas administration](examples/applications/admin/index.html)

## Develop and verify

For the development workflow, use Rustup with Rust 1.100.0, Node.js 22 or 24 and pnpm 12.4.1. Browser tests require Playwright binaries and their host libraries.

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium firefox webkit
pnpm build
pnpm dev
```

Open [the local showcase](http://127.0.0.1:4173/examples/showcase/). Rebuild after editing source files. Run `pnpm check` for lint, builds, automated tests and strict type checks against the packed archive. See [development and distribution](docs/development.md) for individual commands.

## Explore

- [Components](docs/components.md) · [Layout](docs/layout.md) · [Design tokens](docs/design-tokens.md) · [Accessibility](docs/accessibility.md)
- [Minimal](examples/minimal/index.html) · [Form](examples/forms/index.html) · [Dashboard](examples/dashboard/index.html) · [Agri](examples/agri/index.html)
- [Interactions](examples/showcase/index.html#dialog) · [Farms](examples/farms/index.html) · [Users](examples/users/index.html) · [Settings](examples/settings/index.html)

Target modern Chromium, Firefox and WebKit with `light-dark()`, `color-mix()` and `:user-invalid`. Examples also use `:has()`. Native controls vary by platform. Use accessible names, visible focus and explicit error messages. Screen reader and device checks remain the host application's responsibility.

All examples use fictional data. Minimal, Form, Dashboard and Agri still load no scripts. The showcase, interaction, data and enhanced form examples use local modules. Page edits last until reload.
