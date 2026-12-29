# Admin App Shell

Start in the directory containing `netbaui.config.json`. With the local UI package installed, use `pnpm exec netbaui` in place of `netbaui`. With the standalone toolchain, use `netbaui-rs` and keep its sibling `ui/` directory.

```sh
netbaui check
netbaui dev
```

Open [the dashboard](http://127.0.0.1:4177/) and [the device list](http://127.0.0.1:4177/devices.html?state=offline). Refresh after edits. Stop the preview with Ctrl+C and run `netbaui build`. Serve the entire `dist/` directory over HTTP, including `_netba/`. Only the generated files are needed in production.

## Adapt the shell

- Change the document title suffix, brand, workspace and global actions in `src/layouts/admin.html`. Edit the navigation in `src/layouts/menu.html`, icons in `src/layouts/icons.html` and styles in `src/assets/console.css`.
- `src/scripts/shell.js` owns the sidebar, mobile drawer, active section, breadcrumbs and cleanup. `src/scripts/app.js` adds the sample account, theme, alert count and preferences. To use just the shell, point the layout's module script at `../scripts/shell.js` and remove the sample controls and pages, including their links. Keep the menu, breadcrumb and main landmark.
- `src/scripts/store.js` holds fictional records in the current origin's local storage. Change the key before sharing an origin with another app. Reset the demo in **工作区设置**. Replace the store and page actions with application data and enforce permissions on the server. Never store credentials here.
- The device list, detail, create and edit pages share the `devices` section. See `src/scripts/query.js` for return links and `src/layouts/device-form.html` for a shared form. The pages use native links. The demo records require JavaScript.

## Add a page

Add this link inside `<nb-menu>` in `src/layouts/menu.html`. Give each destination a stable ID.

```html
<a class="nb-menu-item" data-nb-id="reports" href="../pages/reports.html">报表</a>
```

Create `src/pages/reports.html`. Match `section` to the menu ID. The layout supplies the only `main` and `h1`. Both named slots are optional.

```html
<nb-layout src="../layouts/admin.html" title="报表" section="reports">
  <nb-slot name="parents"><li><a class="nb-link" href="index.html">工作台</a></li></nb-slot>
  <nb-slot name="actions"><a class="nb-button" href="devices.html">设备列表</a></nb-slot>
  <article class="nb-card nb-card-body">本月报表</article>
</nb-layout>
```

## 中文快速接入

在项目目录运行 `netbaui dev`，打开[工作台](http://127.0.0.1:4177/)。使用本地安装包时将命令换成 `pnpm exec netbaui dev`。独立工具包使用 `netbaui-rs dev`。修改后刷新页面，发布前运行 `netbaui check` 和 `netbaui build`，将完整的 `dist/` 目录部署到静态 HTTP 服务。

在 `src/layouts/admin.html` 修改品牌、标题后缀和全局操作。按上例在 `src/layouts/menu.html` 增加导航链接，再创建 `src/pages/reports.html`。页面的 `section` 对应菜单项的 `data-nb-id`。详情与编辑页可以共用列表的菜单归属。布局统一输出页头和正文区域。

`src/scripts/shell.js` 负责通用导航，`app.js` 接入账户、告警和偏好。示例数据由 `store.js` 保存在当前来源的浏览器存储中，可在「工作区设置」恢复。只使用虚构数据。同一来源部署多个项目时请区分存储键。接入真实业务时请替换示例数据和操作，在服务端验证权限。
