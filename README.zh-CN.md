# NetbaUI 0.1.0

[English](README.md) · [组件展示页](examples/showcase/index.html)

第一阶段提供 16 个原生 HTML 组件和 4 个布局基元，适用于仪表盘、管理应用和网站。组件库仅分发 CSS，无 JavaScript、运行时依赖或外部字体，也无需强制重置样式、前端框架或特定服务器。本地包为私有包，尚未发布。

## 直接使用静态文件

运行 `pnpm install --frozen-lockfile` 和 `pnpm build`，然后把生成的 `dist/netbaui.min.css` 复制到以下 HTML 文件旁。使用该文件的项目无需安装依赖。

```html
<!doctype html>
<html lang="zh-CN" data-nb-theme="system">
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>NetbaUI 示例</title>
  <link rel="stylesheet" href="netbaui.min.css">
  <body class="nb-body">
    <form class="nb-card nb-card-body nb-stack" data-nb-density="normal">
      <label class="nb-field">搜索<input class="nb-input" name="q" type="search" required></label>
      <button class="nb-button nb-button-primary">搜索</button>
    </form>
  </body>
</html>
```

公共类名使用 `nb-` 前缀，可在应用样式中覆盖 `--nb-` 变量。通过 `data-nb-theme` 设置 `light`（默认）、`dark` 或 `system`，通过 `data-nb-density` 设置 `compact`、`normal`（默认）或 `comfortable`。两者可独立嵌套。详见[主题和品牌定制](docs/theming.md)。

## 使用本地包

构建后，在同级消费项目中运行 `pnpm add link:../netbaui`。使用支持 CSS 的打包工具引入 `@netba/ui/styles.css`。如需全局重置样式，请在主样式前引入 `@netba/ui/reset.css`。按需加载方式见[源码模块](docs/development.md)。

## 开发和验证

使用 Node.js 22 或 24 和 pnpm 12.4.1。浏览器测试需要 Playwright 浏览器及对应系统依赖。

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium firefox webkit
pnpm build
pnpm dev
```

打开[本地展示页](http://127.0.0.1:4173/examples/showcase/)。修改 CSS 后重新构建并刷新页面。`pnpm lint` 检查 CSS，`pnpm test` 构建并执行自动化测试，`pnpm check` 执行两者。产物大小和单浏览器测试命令见[开发与分发](docs/development.md)。

## 参考资料

- [组件](docs/components.md) · [布局](docs/layout.md) · [设计令牌](docs/design-tokens.md) · [无障碍](docs/accessibility.md)
- [最小示例](examples/minimal/index.html) · [表单](examples/forms/index.html) · [仪表盘](examples/dashboard/index.html) · [农业管理](examples/agri/index.html)

面向支持 `light-dark()`、`color-mix()` 和 `:user-invalid` 的现代 Chromium、Firefox 和 WebKit。示例还使用 `:has()`。原生控件外观和行为因平台而异。请提供无障碍名称、可见焦点和明确的错误提示。宿主应用仍需进行屏幕阅读器及真机验证。

各示例均为静态页面，使用虚构数据。筛选仅作用于示例行，农场搜索提供原生候选提示。表单不会持久化修改。仅展示页可选用 JavaScript 切换主题、密度和增强导航。当前版本不含编译器和动态数据表格。
