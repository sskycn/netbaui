# App Shell for administration sites

[简体中文](app-shell.zh-CN.md) · [Native markup](layout.md#application-shells) · [Controller reference](applications.md)

Use one shared layout and a real URL for each destination. A user can open a device in another tab, refresh the detail page, edit the device and return to the filtered list. The sidebar identifies the section throughout that journey. The breadcrumb identifies the current record and task.

The shell combines existing components. Start with document navigation and ordinary links. Render the layout with plain HTML, server templates or the optional compiler. Each navigation loads a document. No new public API, router, page cache or shared application store is required.

## Start with a blank workbench

With the [CLI installed](compiler.md#install-from-a-private-archive), run the following commands from an existing parent directory. For a local package, prefix each command with `pnpm exec`. The [standalone archive](compiler-rust.md#install-the-native-compiler) supplies the same commands as `netbaui-rs`.

```sh
netbaui init my-app --template shell
cd my-app
netbaui check
netbaui dev
```

Open [the workbench](http://127.0.0.1:4177/). The [only page](../examples/applications/shell/src/pages/index.html) sets the title and active menu ID. Put your content inside its `<nb-layout>`. The [shared layout](../examples/applications/shell/src/layouts/shell.html) supplies the heading, breadcrumb, responsive sidebar and theme picker. Edit [the menu](../examples/applications/shell/src/layouts/menu.html) and follow the generated [APP-SHELL.md](../examples/applications/shell/APP-SHELL.md) to add another page. There are no sample records, accounts or business modules.

The [shell script](../examples/applications/shell/src/scripts/shell.js) saves only the theme and desktop sidebar state under a key derived from the home link's path. Blocked storage limits changes to the current document. Without JavaScript, the navigation stays visible and the theme follows the system. Stop the preview and run `netbaui build` to generate the static `dist/` site.

In a built checkout, `pnpm dev:shell` previews the [same workbench](http://127.0.0.1:4179/). Run `pnpm build:shell` before `pnpm exec playwright test tests/shell.spec.mjs`. With the 0.10.0 compiler, the HTML document, two stylesheets and one script total 55,594 bytes, 14,176 bytes with gzip or 12,543 bytes with Brotli.

## Create an admin project

For a complete nine-page console with sample data, run these commands in your application directory.

```sh
netbaui init --template admin
netbaui check
netbaui dev
```

Open [the new project](http://127.0.0.1:4177/) and edit a page under `src/pages/`. Refresh after a successful rebuild. Stop the preview before running `netbaui build` and serve the contents of `dist/` over HTTP.

To create a child directory, run `netbaui init my-admin --template admin` instead of the first command and enter `my-admin`. From a built NetbaUI checkout you can also run `pnpm netbaui init my-admin --template admin` followed by `pnpm netbaui dev --config my-admin/netbaui.config.json`. The destination's parent must exist.

Bare `init` and `--template minimal` keep the single-page starter. All three templates refuse an existing `src` or `netbaui.config.json`. Both App Shell templates also protect `APP-SHELL.md` and create `.gitignore` only when absent. They leave package files and installed dependencies alone. All template files are embedded in the CLI at build time. No template download or installation step runs during initialization.

The admin template shares the console sources below. Start with [the menu](../examples/applications/console/src/layouts/menu.html), [the layout](../examples/applications/console/src/layouts/admin.html) and the [guide's Reports example](../examples/applications/console/APP-SHELL.md). Keep `shell.js` for navigation when you replace the demo account, alerts and data in `app.js` and `store.js`.

## Run the console

Follow the [development setup](development.md) and run these commands from the repository root. The first two prepare a fresh checkout.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm dev:admin
```

Open the [dashboard](http://127.0.0.1:4178/) or [offline devices](http://127.0.0.1:4178/devices.html?state=offline). The example has a Chinese interface. Open **北区网关**, choose **编辑**, change its area, save and return to the list. The list keeps the filter, search term, sort order and page in `state`, `q`, `sort` and `page`. Create a seventh device to see pagination. Switching a device to offline creates a pending alert. Acknowledging the alert updates the header and dashboard while preserving the connection state.

The [shared layout](../examples/applications/console/src/layouts/admin.html) supplies the navigation, breadcrumb, header and one main landmark. Each [page](../examples/applications/console/src/pages) sets `title` and `section`, fills the content slot and can add `parents` and `actions`. List, detail, create and edit all use `devices`. The [shell module](../examples/applications/console/src/scripts/shell.js) initializes each controller once and releases resources when a document is discarded. The [application entry](../examples/applications/console/src/scripts/app.js) restores display preferences. The [form helper](../examples/applications/console/src/scripts/editor.js) guards unsaved page edits. Native links and page headings remain available without scripts. Records and mutations require JavaScript.

The [demo store](../examples/applications/console/src/scripts/store.js) keeps fictional records and preferences in `localStorage` under `netbaui.console.demo.v1` for this origin. Use the members and profile pages to edit demo identities. In **工作区设置**, change the workspace name, theme or density, or choose **恢复示例数据** to clear just this example. Changes from another tab require a refresh before saving. This local example has no server, sign-in, access enforcement, telemetry or real device connections. Use fictional names and identifiers only.

Run `pnpm build:admin` to generate the deployable site. Serve the contents of `examples/applications/console/site/` over HTTP, preserving relative paths, including `_netba/`. The site needs no framework, Node server or CDN. With the 0.10.0 native compiler and the [example configuration](../examples/applications/console/netbaui.config.json), the nine documents, two stylesheets and 23 modules total 167,009 bytes uncompressed, 59,501 bytes with gzip or 49,433 bytes with Brotli. These totals cover all routes. Individual pages load only the modules they import.

Run `pnpm exec playwright test tests/admin.spec.mjs` after building to exercise the [console tests](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/tests/admin.spec.mjs).

## Where controls belong

| Region | Default content | Decision rule |
| --- | --- | --- |
| Full-height sidebar | Brand, workspace, primary links, settings | Link the brand to the overview. Offer a workspace switcher only for multiple choices. Keep frequent links visible and use at most two menu levels. |
| Header above the content | Navigation toggle, breadcrumb, global tools, account | Keep actions here when they apply across pages. Opt into sticky positioning only for a predictable header height. |
| Page header | One h1, optional status and local actions | Emphasize one action such as New device or Edit. Put Save in the form. |
| Main content | List, detail, form, dashboard or settings | Keep filters, loading, empty results, errors and retry near the affected content. Let the document scroll and contain horizontal scrolling in wide tables. |

Use `data-nb-layout="sidebar"` for the default. With a few peer destinations, omit the sidebar and put links in the header. For multiple products, a full-width header can hold the product switcher above a product-specific sidebar. Standalone sign-in and recovery screens use `.nb-auth`.

The application supplies available destinations, workspaces, identity, data and access rules. On a workspace change, resolve pending edits, clear the previous workspace's records and query, then show a permitted destination. The server still enforces access.

## Navigation and return paths

| Destination | Section | Breadcrumb and action |
| --- | --- | --- |
| `devices.html?state=offline&page=2` | `devices` | Devices. Link the device name to its record. |
| `device.html?id=17&state=offline&page=2` | `devices` | Devices / North gateway. The parent link returns to the filtered second page. |
| `edit.html?id=17&state=offline&page=2` | `devices` | Devices / North gateway / Edit. Save or cancel returns to that record. Preserve input on validation failure. |

- Use stable section IDs. For dynamic menus, pass available items to `createMenu`, call `setActive(section)` and extend `menu.getPath(section)` with record and task labels for `createBreadcrumb`. Update the document title, heading and final crumb together when the record arrives. Insert names as text. For an unavailable record, use `.nb-result` and link to an accessible list or home.
- Rebuild return links from validated list parameters, with a default destination for a direct visit. A remote list can update the URL after `nb:load` and restore the first request with [initialQuery and pagination](data.md#restore-a-query). Clamp an out-of-range page when the result count changes.
- The application can carry theme, density and desktop collapse preferences across documents. Drawer visibility belongs to the current document. The application decides how to handle unsaved edits.

## Three-page example

This minimal static example covers two menu entries and a detail page. The application implements the list query and edit flow above. After [compiler setup](compiler.md), run `cli="$PWD/compiler/src/cli.mjs"` at the root of the built checkout. In a new project directory, create these five files, run `node "$cli" dev` in the same shell and open [the preview](http://127.0.0.1:4177/).

The application template defines two parameters, `title` and `section`. The default slot holds content. The optional `parents` and `actions` slots take list items and page controls respectively. Only the layout creates the main landmark and page heading.

`src/layouts/admin.html`

```html
<!doctype html>
<html lang="en" data-nb-theme="system">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{{nb:title}} · Operations</title>
</head>
<body class="nb-body" style="margin:0">
<a class="nb-skip" href="#main">Skip to content</a>
<nb-app data-nb-layout="sidebar" data-section="{{nb:section}}">
  <nb-header sticky>
    <button type="button" class="nb-button" data-nb-sidebar-toggle>Navigation</button>
    <nb-breadcrumb label="Breadcrumb">
      <ol><nb-slot name="parents"></nb-slot><li aria-current="page">{{nb:title}}</li></ol>
    </nb-breadcrumb>
  </nb-header>
  <nb-sidebar>
    <a class="nb-brand" href="../pages/index.html">Operations</a>
    <nb-menu label="Primary">
      <a class="nb-menu-item" data-nb-id="home" href="../pages/index.html">Overview</a>
      <a class="nb-menu-item" data-nb-id="devices" href="../pages/devices.html">Devices</a>
    </nb-menu>
  </nb-sidebar>
  <nb-main id="main" class="nb-page" tabindex="-1">
    <nb-page-header title="{{nb:title}}"><nb-slot name="actions"></nb-slot></nb-page-header>
    <nb-slot></nb-slot>
  </nb-main>
</nb-app>
<script type="module" src="../scripts/shell.js"></script>
</body>
</html>
```

`src/scripts/shell.js`

```js
import { createAppLayout } from '@netba/ui/app-layout';
import { createMenu } from '@netba/ui/menu';

const app = document.querySelector('.nb-app');
const layout = createAppLayout(app);
const menu = createMenu(app.querySelector('.nb-menu'), { active: app.dataset.section });

export function destroy() {
  menu.destroy();
  layout.destroy();
}
```

`src/pages/index.html`

```html
<nb-layout src="../layouts/admin.html" title="Overview" section="home">
  <a class="nb-link" href="devices.html">View devices</a>
</nb-layout>
```

`src/pages/devices.html`

```html
<nb-layout src="../layouts/admin.html" title="Devices" section="devices">
  <ul class="nb-status-list">
    <li><a class="nb-link" href="device.html">North gateway</a> Offline</li>
  </ul>
</nb-layout>
```

`src/pages/device.html`

```html
<nb-layout src="../layouts/admin.html" title="North gateway" section="devices">
  <nb-slot name="parents"><li><a class="nb-link" href="devices.html">Devices</a></li></nb-slot>
  <nb-slot name="actions"><a class="nb-button" href="devices.html">Back to devices</a></nb-slot>
  <article class="nb-card nb-card-body">Device ID GW-017</article>
</nb-layout>
```

## Integration and acceptance

- Links, breadcrumbs and content work without scripts. This example uses JavaScript for the active section, collapse and drawer. When rendering on the server, mark the current link in the initial HTML. Choose one initialization path per host. Omit `enhance` when configuring the controllers yourself.
- Mount page helpers inside the content slot. With the heading and actions above, omit the helper's `title` and `actions`. Give tables a caption. Use `heading: 2` for a named subsection. Load only the modules a page uses.
- With an existing client router, intercept only eligible internal links that the application will handle. Confirm departure, cancel obsolete requests, ignore late results and destroy page-owned controls before removing their hosts. On success update the URL, active section, breadcrumb and titles, close the drawer and focus the main landmark. Restore query and scroll position on history traversal. Call the shared module's `destroy()` when unmounting the whole shell.
- At the default font size the sidebar is 224 px wide and collapses to a 64 px strip with an expand button. The header is at least 56 px high. The [layout tokens](layout.md#application-shells) give content 24 px padding, dropping to 12 px below a 40rem viewport. With enhancement the same sidebar moves into a modal drawer below **1024 CSS px of shell width**. Without scripts the navigation stacks below a **64rem viewport**.
- Check 320, 390, 1023, 1024 and 1440 px, an embedded narrow shell, zoomed text, both themes and disabled scripts. Test skip links, keyboard navigation, Escape and focus return, direct entry, refresh, Back, unavailable records and failed loads. Resizing the shell must preserve form input. Repeat with a second section such as Members before considering a shared API.
