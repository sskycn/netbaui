# NetbaUI 0.13.0

NetbaUI 是基于 Rust 和原生 Web 技术的一站式前端开发工具，覆盖项目创建、页面设计、组件开发、数据对接、编译优化、调试预览和构建发布。原生 CLI 无需 Node.js，UI 组件库可独立使用。

[快速入门与文档导航](docs/getting-started.zh-CN.md) · [开发流程与架构](docs/workflow.zh-CN.md) · [原生工具安装](docs/compiler-rust.zh-CN.md) · [版本变更与兼容性](CHANGELOG.md) · [TypeScript 使用指南](docs/typescript.md) · [持续集成](docs/development.md#continuous-integration)

安装配套的原生工具后，运行 `netbaui-rs init site --template workshop`，进入 site 目录并执行 `netbaui-rs dev --reload`。已有项目请阅读 [从 0.12.0 升级](docs/audit-0.12.0.zh-CN.md#升级与后续验收顺序)。

要试用完整后台，可复制原生包中的 `fleetdesk/`，在副本执行 `netbaui-rs dev --reload`。[澄川运维](examples/applications/fleetdesk/README.zh-CN.md)包含 TypeScript 总览、自动生成的设备和工单页面、静态值班手册及可选的 SSR 交班简报。[七阶段代码复审](docs/audit-0.12.0.zh-CN.md)列出逐项结论、实测数据和当前限制。

安装包已为全部 38 个控制器、手动初始化和自动绑定入口提供类型声明。升级时保留现有 CSS 和 JavaScript 导入路径即可。TypeScript 项目可从组件子路径导入类型，例如 `import type { CursorTableOptions } from '@netba/ui/table'`。使用 NodeNext 或 Bundler 解析模块。若启用样式副作用导入检查，请同时开启 `allowArbitraryExtensions`。静态部署仍只需浏览器资源。

[English](README.md) · [组件展示页](examples/showcase/index.html)

原有 16 个原生 HTML 组件和 4 个布局基元只需 CSS 即可使用。另有 12 个可选原生交互组件和两个独立的数据组件 DataTable、Pagination。可按需增强原生表单、生成字段或添加重复组。无需运行时依赖、外部字体、全局重置样式、框架或特定服务器。

[API 索引](docs/public-api.md) · [0.6.1 审查与兼容性](docs/phase-6.1-review.md) · [实测数据](docs/performance.md) · [0.7.1 查询一致性、跨平台路径及回归测试](docs/phase-7.1-stability.md) · [0.7.2 生命周期与性能复核](docs/phase-7.2-review.md)

表格标准筛选可写成 `filter: 'boolean'`、`'text'`、`'number'` 或 `'date'`。原有对象配置继续可用。指定选项或自定义筛选函数时使用对象配置。

## 可选 HTML 编译器

[Netba Studio](https://github.com/sskycn/NetbaStudio) 已拆分为独立项目。使用 `netbastudio dev` 进行可视化设计。仅使用框架时，`netbaui-rs dev` 仍可构建并预览。兼容旧命令时，将环境变量 `NETBASTUDIO_BIN` 设为配套可执行文件的绝对路径，或把它与 netbaui-rs 放在同一目录并保留匹配的 ui/。此时 dev、studio、openapi、upgrade、content、publish 会转交给独立版。`dev --no-studio` 始终只启动应用预览。参阅 [Rust SDK](docs/sdk.md)。

在[可视化工作台](https://github.com/sskycn/NetbaStudio/blob/main/docs/dev-studio.zh-CN.md#可视化工作台)中拖拽组件制作响应式页面、编辑源码，并在保存前审阅改动。

运行 `netbastudio dev`，打开终端中的 [Netba Studio](https://github.com/sskycn/NetbaStudio/blob/main/docs/dev-studio.zh-CN.md) 地址，即可调整主题、从文件或 URL 导入 OpenAPI 或 Swagger 文档（JSON、YAML），在[页面设计](https://github.com/sskycn/NetbaStudio/blob/main/docs/dev-studio.zh-CN.md#设计生成页面)中配置表格列、查询条件、表单字段和操作按钮，用模拟数据实时预览。通过[数据字典和关联接口](https://github.com/sskycn/NetbaStudio/blob/main/docs/dev-studio.zh-CN.md#数据字典和关联接口)配置枚举名称、远程下拉和多级联动。接口变更后可同步页面和请求逻辑，审阅差异后写入项目。仅需应用预览时使用 `netbaui dev --no-studio`。

用 [`netbastudio upgrade`](docs/compiler-rust.zh-CN.md#离线升级生成项目) 离线预览接口页升级，写入前核对计划，需要时可按备份回滚。

在 [Studio 的批量生成面板](https://github.com/sskycn/NetbaStudio/blob/main/docs/dev-studio.zh-CN.md#可视化编辑批次清单)编辑 `netbaui.openapi.json`，按资源勾选接口、设置页面和菜单，预览并增量同步。也可运行 [`netbastudio openapi api.yaml --menu`](https://github.com/sskycn/NetbaStudio/blob/main/docs/openapi-cli.zh-CN.md) 预览后台页面、菜单和请求逻辑，加 `--write` 写入。可用[批次清单](docs/openapi-example/netbaui.openapi.json)指定多个来源，在 CI 中运行 `netbastudio openapi --check --json` 检查是否需要同步。

执行 `netbaui build --manifest` 和 [`netbaui serve`](docs/serve-cli.zh-CN.md)，即可在 `127.0.0.1:4177` 访问发布产物。需要服务端渲染时，用类 Razor 表达式和可选的 YAML Front Matter 编写 [`.nbhtml` 模板](docs/ssr-templates.zh-CN.md)，构建时显式设置 `base`，再运行 `netbaui serve --ssr netbaui.ssr.json`。原生服务直接返回完整 HTML，无需客户端水合或 Node.js 服务。

[原生编译器](docs/compiler-rust.zh-CN.md)可以在没有 Node 的使用端构建静态站点。在源码仓库运行 `pnpm pack:compiler` 即可生成适用于当前构建机器的工具包，包含配套的 UI 文件和 [Cargo 嵌入示例](docs/compiler-rust.zh-CN.md#将站点嵌入-rust-应用)。

[编译器教程](docs/compiler.md)介绍了如何用 [35 个组件映射](docs/compiler-components.md)、布局、本地片段和插槽生成静态页面。依次执行 `pnpm build`、`pnpm build:compiler` 和 `pnpm netbaui dev --config compiler/examples/netbaui.config.json`，即可打开[编译示例](http://127.0.0.1:4177/)和[虚构的青禾农场应用](http://127.0.0.1:4177/agri/)。部署只需复制 `compiler/examples/site/` 内的文件。直接使用 HTML、CSS 和 ES 模块的项目可以跳过编译器。详见[性能和产物体积](docs/compiler-performance.md)。

[Rust 和 SWC 原生构建](docs/compiler-rust.zh-CN.md)可独立生成 UI 发行包与站点，无需 Node.js。生产命令默认启用精简 HTML、按需样式、共享脚本以及 Brotli 和 Gzip 预压缩。详见[中文配置指南](docs/compiler-optimization.zh-CN.md)和[体积、浏览器传输与构建性能对照](docs/compiler-benchmark.md)。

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

## 可选的声明式交互

将生成的 `dist/netbaui.min.js` 和 CSS 放在同一目录，保留上方样式引用。把以下代码放入页面，通过静态 HTTP 服务打开。模块会自动调用一次 `init(document)`。

```html
<button class="nb-button" data-nb-toggle="dialog" data-nb-target="#info">打开</button>
<dialog class="nb-dialog" id="info" aria-label="详情">
  <button class="nb-button" data-nb-close>关闭</button>
</dialog>
<script type="module" src="netbaui.min.js"></script>
```

## 使用本地包

[正式版本发布后](docs/npm.zh-CN.md)，可运行 `npm install @netba/ui`。试用本地构建时，在同级消费项目中运行 `pnpm add link:../netbaui`。使用支持 CSS 的打包工具引入 `@netba/ui/styles.css`。如需全局重置样式，请在主样式前引入 `@netba/ui/reset.css`。按需加载方式见[源码模块](docs/development.md)。

使用模块化入口时，省略上面的独立脚本。`@netba/ui/core` 和各组件导入时不会自动绑定页面。需要自动初始化时，可单独使用 `@netba/ui/auto`。同一页面不要混用独立包与模块化入口。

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

动态插入内容后，调用 `bindings.scan(element)` 初始化该子树。卸载视图时再销毁实例和绑定。各组件的选项、事件、键盘操作、错误与清理规则见[交互指南](docs/interactions.md)。

## 数据表格与分页

普通 `.nb-table` 始终只使用 CSS。下面的独立示例通过 HTTP 加载同目录下的 `netbaui.min.css` 和 `netbaui-data.min.js`，无需交互自动初始化脚本。

```html
<link rel="stylesheet" href="netbaui.min.css">
<table id="items"><caption>库存</caption></table>
<script type="module">
  import { createTable } from './netbaui-data.min.js';
  const table = createTable('#items', {
    rowKey: 'id', locale: 'zh-CN', search: true,
    labels: { search: '搜索', first: '首页', last: '末页', previous: '上一页', next: '下一页',
      page: '第', records: '条记录', total: '共', pageSize: '每页条数', noResults: '没有匹配记录' },
    columns: [
      { field: 'name', title: '名称', searchable: true },
      { field: 'stock', title: '数量', sortable: true }
    ],
    data: [{ id: 1, name: '传感器', stock: 24 }, { id: 2, name: '网关', stock: 3 }]
  });
</script>
```

按需导入可用 `@netba/ui/table` 和 `@netba/ui/pagination`。默认每页 20 条。远程模式通过 `dataSource(query, { signal })` 接收查询，返回 `{ rows, total }`。数据源由应用提供。使用[游标分页](docs/data.md#cursor-pagination)时，在远程表格或 ListPage 的 `table` 中设置 `pagination: { mode: 'cursor', pageSize: 10 }`，返回 `{ rows, nextCursor?, previousCursor? }`，无需总数。通过 `pagination.cursor` 恢复位置，监听 `nb:load` 将成功加载的 `event.detail.cursor` 同步到 URL。仅提供下一游标时，上一页依赖当前实例的访问历史。详情见[数据组件指南](docs/data.md)和[性能实测](docs/data-performance.md)。运行 `pnpm benchmark` 可重复测量。

- [基础表格](examples/data/basic/index.html) · [农场管理](examples/data/agri/index.html) · [用户管理](examples/data/users/index.html) · [模拟远程数据源](examples/data/remote/index.html) · [大数据集](examples/data/large/index.html)

## 原生表单

在加载样式后按需调用 `createForm`。使用本地包时从 `@netba/ui/form` 导入。可选的 `@netba/ui/data-form` 提供配置生成器，`@netba/ui/repeat` 管理重复字段组。

```html
<form id="station" class="nb-form">
  <label class="nb-field">名称<input class="nb-input" name="name" required></label>
  <button class="nb-button">保存</button>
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

`getValues()` 读取类型化值，`getFormData()` 使用浏览器原生格式。`setValues()` 局部更新，`load()` 切换整条记录，`reset()` 回到当前基线。移除表单时调用 `destroy()`。运行 `pnpm benchmark:forms` 复测性能。

- [表单指南](docs/forms.md) · [性能与验证](docs/form-performance.md)
- [基础表单](examples/form-system/basic/index.html) · [农场档案](examples/form-system/agri/index.html) · [用户管理](examples/form-system/users/index.html) · [表格增删改查](examples/form-system/crud/index.html) · [生成器](examples/form-system/generator/index.html) · [异步校验](examples/form-system/async/index.html)

## 高级输入与选择

按需使用选择、树、日期时间和文件四组组件。单选、多选、远程检索共用 `createSelect`。原生表单通过 `controls` 显式接管组件。上传默认只选择本地文件，传输由调用方提供的适配器负责。

```html
<label for="site">站点</label>
<select class="nb-select" name="site" id="site">
  <option value="0">果园</option>
  <option value="1">草地</option>
</select>
<script type="module">
  import { createSelect } from './dist/components/select.js';
  const site = createSelect('#site', { searchable: true, clearable: true });
</script>
```

- [组件与 API](docs/advanced-inputs.md) · [分发与性能](docs/input-performance.md) · `pnpm benchmark:inputs`
- [高级选择](examples/advanced/select/index.html) · [组织树](examples/advanced/tree/index.html) · [日期时间](examples/advanced/calendar/index.html) · [文件管理](examples/advanced/files/index.html) · [农业设备](examples/advanced/agri/index.html) · [授权配置示例](examples/advanced/console/index.html)

## 应用布局与页面

使用 [纯 CSS 布局](docs/layout.md)，按需启用导航、响应式抽屉与可调整分栏。ListPage 和 FormPage 复用已有表格和表单 API。支持独立模块和单文件构建，根包仍导出 CSS。

```js
import { createAppLayout } from '@netba/ui/app-layout';
const shell = createAppLayout('#app', { mobileDrawer: true });
// On unmount, call shell.destroy().
```

- [静态管理页与列表编辑教程](docs/applications.md) · [分发和性能](docs/layout-performance.md) · `pnpm benchmark:layout`
- 用 `netbaui init my-app --template shell` 创建[精简版 App Shell](docs/app-shell.zh-CN.md#从空白工作台开始)，仅包含响应式布局、导航、主题和一个空白工作台。首次构建后可运行 `pnpm dev:shell` 预览。
- 在新目录运行 `netbaui init --template admin`，即可[创建 App Shell 后台项目](docs/app-shell.zh-CN.md#创建后台项目)。要预览仓库里的九页示例，首次构建后运行 `pnpm dev:admin` 并打开[设备列表](http://127.0.0.1:4178/devices.html)。
- [原生布局](examples/applications/index.html) · [响应式示例](examples/applications/patterns.html) · [Agri 农业管理](examples/applications/agri/index.html) · [Atlas 管理后台](examples/applications/admin/index.html)

## 开发和验证

开发流程使用 Rustup、Rust 1.100.0、Node.js 22 或 24 和 pnpm 12.4.1。浏览器测试需要 Playwright 浏览器及对应系统依赖。

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium firefox webkit
pnpm build
pnpm dev
```

打开[本地展示页](http://127.0.0.1:4173/examples/showcase/)。修改源码后重新构建并刷新页面。运行 `pnpm check` 执行 CSS 检查、构建、自动化测试和私有包的严格类型检查。各项命令见[开发与分发](docs/development.md)。

## 参考资料

- [组件](docs/components.md) · [布局](docs/layout.md) · [设计令牌](docs/design-tokens.md) · [无障碍](docs/accessibility.md)
- [最小示例](examples/minimal/index.html) · [表单](examples/forms/index.html) · [仪表盘](examples/dashboard/index.html) · [农业管理](examples/agri/index.html)
- [交互展示](examples/showcase/index.html#dialog) · [农场管理](examples/farms/index.html) · [用户管理](examples/users/index.html) · [设置](examples/settings/index.html)

面向支持 `light-dark()`、`color-mix()` 和 `:user-invalid` 的现代 Chromium、Firefox 和 WebKit。示例还使用 `:has()`。原生控件外观和行为因平台而异。请提供无障碍名称、可见焦点和明确的错误提示。宿主应用仍需进行屏幕阅读器及真机验证。

示例均为静态页面，使用虚构数据。原有表单、仪表盘、农业管理和最小示例不加载脚本。展示页、交互、数据和表单系统示例使用本地模块。更改仅在当前页面有效，刷新后恢复。
