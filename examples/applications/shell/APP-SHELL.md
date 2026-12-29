# Blank App Shell

In this directory, use `netbaui` for an installed CLI, `pnpm exec netbaui` for a local package or `netbaui-rs` for the standalone toolchain with its sibling `ui/` directory.

```sh
netbaui check
netbaui dev
```

Open [the workbench](http://127.0.0.1:4177/) and refresh after edits. Stop the preview with Ctrl+C, run `netbaui build`, then serve the entire `dist/` directory over HTTP.

## Make it yours

- Add content inside `<nb-layout>` in `src/pages/index.html`. The shared layout already provides the main landmark and page heading.
- Edit the brand and document title in `src/layouts/shell.html`. Keep the brand link pointing to the home page. Adjust colors or spacing in `src/assets/shell.css` using NetbaUI tokens such as `--nb-color-primary` and `--nb-page-padding`.
- `src/scripts/shell.js` enhances the navigation and theme picker. It remembers only the theme and desktop sidebar state in `localStorage`, scoped to the home path. With storage disabled, changes last for the current document. Without JavaScript, links remain available and the theme follows the system.

## Add a page

Insert a link inside `<nb-menu>` in `src/layouts/menu.html`.

```html
<a class="nb-menu-item" data-nb-id="about" href="../pages/about.html">关于</a>
```

Create `src/pages/about.html`. Match `section` to the unique menu ID. The optional `parents` and `actions` slots add breadcrumb links and page actions.

```html
<nb-layout src="../layouts/shell.html" title="关于" section="about">
  <nb-slot name="parents"><li><a class="nb-link" href="index.html">工作台</a></li></nb-slot>
  <nb-slot name="actions"><a class="nb-button" href="index.html">返回工作台</a></nb-slot>
  <p>项目简介</p>
</nb-layout>
```

## 中文快速接入

在项目目录运行 `netbaui dev`，打开[工作台](http://127.0.0.1:4177/)。本地安装时使用 `pnpm exec netbaui dev`，独立工具包使用 `netbaui-rs dev`。停止预览后运行 `netbaui check` 和 `netbaui build`，将完整的 `dist/` 目录部署到静态 HTTP 服务。

在 `src/pages/index.html` 的 `<nb-layout>` 内添加正文。布局已提供主区域和一级标题。在 `src/layouts/shell.html` 中修改品牌和网页标题，在 `src/assets/shell.css` 中调整样式。按上例在 `src/layouts/menu.html` 增加链接，再创建 `src/pages/about.html`。页面的 `section` 与菜单项的 `data-nb-id` 对应，`parents` 和 `actions` 插槽可省略。

`src/scripts/shell.js` 按品牌链接指向的首页路径保存主题和桌面侧栏状态。浏览器禁用存储时，更改仅对当前文档有效。关闭 JavaScript 后仍可使用原生导航链接，主题跟随系统。
