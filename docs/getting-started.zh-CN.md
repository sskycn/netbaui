# 快速入门与文档导航

[English](getting-started.md) · [项目 README](../README.zh-CN.md)

NetbaUI 提供适用于原生 HTML 的 CSS、可选的 JavaScript 控制器和可选的编译器。应用可以按需选用；UI 库在运行时不依赖编译器或框架。以下示例使用源码仓库。安装发布版本请参阅 [npm 发布指南](npm.zh-CN.md)。

## 构建与预览

在仓库根目录安装开发工具并构建发行文件。文档中的开发环境使用 Node.js 22 或 24、pnpm 12.4.1，以及通过 Rustup 安装的 Rust 1.100.0。纯原生构建和其他要求见[开发与分发](development.md)（英文）。

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm dev
```

打开[组件展示页](http://127.0.0.1:4173/examples/showcase/)。`pnpm dev` 会先构建 Shell 和后台示例，再启动本地服务；它不会监听 UI 源码变化。修改库源码后需要重新构建。独立原生编译器的安装方式见[原生编译器指南](compiler-rust.zh-CN.md)。

## 不使用框架的页面

构建后，新建页面目录，将生成的整个 `dist/` 目录复制进去。在 `dist/` 同级保存以下 `index.html`，并通过 HTTP 服务打开，例如运行 `python3 -m http.server 8000` 后访问 `http://localhost:8000/`。模块导入依赖完整的发行目录及其相对路径，不能只复制两个组件文件。

```html
<!doctype html>
<html lang="zh-CN" data-nb-theme="system">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>设备</title>
  <link rel="stylesheet" href="./dist/netbaui.min.css">
</head>
<body class="nb-body">
  <main class="nb-stack">
    <h1>设备</h1>
    <form id="search" class="nb-form">
      <label class="nb-field">搜索词
        <input class="nb-input" name="term" required>
      </label>
      <button class="nb-button nb-button-primary">显示搜索词</button>
      <output aria-live="polite"></output>
    </form>
    <table id="equipment"><caption>设备库存</caption></table>
  </main>
  <script type="module">
    import { createForm } from './dist/components/form.js';
    import { createTable } from './dist/components/table.js';

    const table = createTable('#equipment', {
      rowKey: 'id',
      columns: [
        { field: 'name', title: '名称' },
        { field: 'count', title: '数量', sortable: true }
      ],
      data: [{ id: 1, name: '传感器', count: 24 }, { id: 2, name: '网关', count: 3 }]
    });
    const form = createForm('#search', {
      onSubmit(values) {
        document.querySelector('#search output').textContent = values.term;
      }
    });

    // 移除视图时调用 form.destroy() 和 table.destroy()。
  </script>
</body>
</html>
```

提交搜索词后页面会显示该词，点击“数量”表头可以排序。表单和表格彼此独立，此示例不会筛选数据行。数据和网络请求由应用负责。禁用 JavaScript 后原生表单仍可使用；表格的数据行需要表格控制器生成。

## 选择入口并管理生命周期

| 需求 | 入口 | 初始化方式 |
| --- | --- | --- |
| 仅使用样式 | `dist/netbaui.min.css` | 在语义化 HTML 上添加类名；重置样式单独提供，可选加载。 |
| 声明式交互 | `dist/netbaui.min.js` | 作为 ES 模块加载，执行一次 `init(document)`。 |
| 显式设置交互 | `dist/netbaui-core.js` 或 `dist/components/dialog.js` | 导入后显式初始化。 |
| 表单、表格和高级控件 | `dist/components/form.js`、`table.js` 等 | 导入所需控制器并调用构造函数。 |

使用本地链接包时，可导入 `@netba/ui/styles.css`、`@netba/ui/auto`、`@netba/ui/core` 或 `@netba/ui/table` 等组件子路径。包的根入口是 CSS。交互自动入口不会初始化表格、表单或高级控件。保留完整模块目录；不要在同一页面混用交互独立包和模块化交互入口，因为它们的实例注册和浮层状态各自独立。详见[交互入口](interactions.zh-CN.md#选择一种入口)和[数据组件入口](data.zh-CN.md#入口)。

视图挂载时保存控制器句柄，移除宿主元素前调用 `destroy()`。声明式绑定不会持续扫描新增内容：插入子树后调用 `bindings.scan(element)`，卸载时调用 `bindings.destroy()`。同一宿主的首次初始化保留最初选项；需要重新初始化配置时，先销毁再创建。应用仍负责清理自己添加的监听器和异步任务。

## 主题、无障碍与数据

在文档或局部容器上设置 `data-nb-theme="light"`、`"dark"` 或 `"system"`，以及 `data-nb-density="compact"`、`"normal"` 或 `"comfortable"`。在 NetbaUI 之后加载的样式表中覆盖 `--nb-` 变量。默认主题为 light，默认密度为 normal。详见[主题](theming.zh-CN.md)和[设计令牌](design-tokens.zh-CN.md)。

使用原生标签、按钮、链接和表格标题，保留键盘操作与可见焦点。在实际应用中测试颜色对比度、错误反馈和辅助技术。详见[无障碍指南](accessibility.zh-CN.md)。

远程表格由应用提供 `dataSource(query, { signal })`，页码分页返回 `{ rows, total }`。将 signal 传给请求，在应用中处理错误，避免在通用组件中写死服务地址。游标分页的返回结构不同。两种模式见[数据组件](data.zh-CN.md)，校验和值处理见[表单指南](forms.zh-CN.md)。

## 按任务查找文档

优先链接中文指南；尚无中文版本的专题链接至英文原文。

| 任务 | 文档 |
| --- | --- |
| 原生样式与布局 | [CSS 组件](components.zh-CN.md)、[布局](layout.zh-CN.md)、[主题](theming.zh-CN.md)、[设计令牌](design-tokens.zh-CN.md) |
| 对话框、菜单等交互 | [交互与生命周期](interactions.zh-CN.md) |
| 表格、分页与表单 | [数据组件](data.zh-CN.md)、[表单](forms.zh-CN.md)、[高级输入](advanced-inputs.zh-CN.md) |
| 应用布局与示例 | [应用页面](applications.md)、[App Shell（中文）](app-shell.zh-CN.md)、[组件展示](../examples/showcase/index.html) |
| 公共 API 与类型 | [API 索引](public-api.md)、[TypeScript](typescript.zh-CN.md) |
| 构建项目或使用 Studio | [开发流程（中文）](workflow.zh-CN.md)、[编译器](compiler.md)、[Studio（中文）](dev-studio.zh-CN.md)、[OpenAPI CLI（中文）](openapi-cli.zh-CN.md) |
| 发布或渲染站点 | [原生编译器（中文）](compiler-rust.zh-CN.md)、[服务命令（中文）](serve-cli.zh-CN.md)、[SSR 模板（中文）](ssr-templates.zh-CN.md) |
| 贡献与验证 | [开发命令](development.md)、[无障碍](accessibility.zh-CN.md)、[性能](performance.md)、[更新记录](../CHANGELOG.md) |

## 常见问题

- **文件返回 404 或模块导入失败：**运行 `pnpm build`，检查路径和文件名大小写，通过 HTTP 提供完整模块化 `dist/` 目录，并确保 JavaScript MIME 类型正确。
- **组件有样式但没有交互：**CSS 不会初始化控制器。选择对应入口并初始化组件；宿主元素要求见各组件指南。
- **新增的声明式内容没有响应：**用现有绑定控制器扫描插入的子树，避免绑定根节点重叠。
- **修改选项没有效果：**重复初始化会返回保留原始选项的实例。可使用组件文档中提供的更新方法，或销毁后重新创建。
- **本地链接包导入失败：**先构建仓库，再从消费项目链接，并通过文档列出的子路径导入 JavaScript。CSS 导入需要支持 CSS 的打包工具，也可在 HTML 中用 link 加载。
