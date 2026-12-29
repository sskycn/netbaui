# 后台应用的 App Shell

[English and runnable example](app-shell.md) · [原生布局](layout.md) · [组件接入](applications.md)

**建议一个后台共用一份布局，每个可独立访问的页面都有自己的 URL。** 例如，用户从筛选后的设备列表打开一台网关，刷新详情页仍能看到这台设备，编辑完成后可以回到刚才的列表。侧栏始终标明所属模块，面包屑指向具体记录。

示例组合了现有的 `.nb-app`、AppLayout、Menu 和原生链接。服务端模板、静态 HTML 和可选编译器都能输出同一种结构。普通跳转会加载新文档，浏览器保留后退、前进、复制链接和新标签页行为。无需新增 `createAppShell`、路由器或全局状态。

## 从空白工作台开始

在已安装 [NetbaUI CLI](compiler.md#install-from-a-private-archive) 的父目录运行以下命令。使用项目本地安装的工具时，在命令前加 `pnpm exec`。使用[独立工具包](compiler-rust.zh-CN.md)时，将 `netbaui` 换成 `netbaui-rs`。

```sh
netbaui init my-app --template shell
cd my-app
netbaui check
netbaui dev
```

打开[空白工作台](http://127.0.0.1:4177/)。在[唯一的页面](../examples/applications/shell/src/pages/index.html)的 `<nb-layout>` 内添加正文即可。[共享布局](../examples/applications/shell/src/layouts/shell.html)已提供一级标题、面包屑、桌面侧栏、移动抽屉和主题选择器。新增页面时，按项目内的 [APP-SHELL.md](../examples/applications/shell/APP-SHELL.md) 修改[菜单](../examples/applications/shell/src/layouts/menu.html)并添加页面。项目不含演示账户、模拟数据或业务模块。

[交互脚本](../examples/applications/shell/src/scripts/shell.js)按首页链接路径保存主题和桌面侧栏状态。禁用浏览器存储时，更改只对当前文档有效。禁用 JavaScript 后，导航链接保持可见，主题跟随系统。停止预览后运行 `netbaui build` 生成静态站点 `dist/`。

在已构建的仓库根目录运行 `pnpm dev:shell` 可以直接[预览精简版](http://127.0.0.1:4179/)。运行 `pnpm build:shell` 后可用 `pnpm exec playwright test tests/shell.spec.mjs` 验证交互。使用 0.10.0 编译器时，1 份 HTML、2 份 CSS 和 1 份 JS 共 55,594 字节，gzip 后为 14,176 字节，Brotli 后为 12,543 字节。

## 创建后台项目

需要包含示例数据的九页后台时，在项目目录运行以下命令。

```sh
netbaui init --template admin
netbaui check
netbaui dev
```

打开[新项目](http://127.0.0.1:4177/)。修改 `src/pages/` 下的页面，构建成功后刷新浏览器。停止预览后运行 `netbaui build`，将完整的 `dist/` 目录部署到静态 HTTP 服务。

也可以用 `netbaui init my-admin --template admin` 在已有父目录下创建子目录，再进入 `my-admin` 运行后续命令。在已构建的 NetbaUI 仓库根目录中可直接执行以下两条命令。

```sh
pnpm netbaui init my-admin --template admin
pnpm netbaui dev --config my-admin/netbaui.config.json
```

不加参数或指定 `--template minimal` 时，仍会生成单页项目。三种模板遇到已有的 `src` 或 `netbaui.config.json` 都会停止。两个 App Shell 模板还会检查 `APP-SHELL.md`，仅在没有 `.gitignore` 时创建该文件。命令保留现有的包配置和依赖。模板内置于 CLI，初始化时无需下载或安装依赖。

生成的项目与仓库示例共用同一份源码。按项目内的 [APP-SHELL.md](../examples/applications/console/APP-SHELL.md) 修改品牌、[菜单](../examples/applications/console/src/layouts/menu.html)和页面。接入业务时可保留 `shell.js` 的通用导航，替换 `app.js` 和 `store.js` 中的账户、告警和示例数据。

## 运行后台示例

按[开发说明](development.md)准备环境，在仓库根目录执行以下命令。已有构建产物时可以直接运行最后一条。

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm dev:admin
```

打开[工作台](http://127.0.0.1:4178/)或[离线设备列表](http://127.0.0.1:4178/devices.html?state=offline)，按下面三条路径试用。

1. 在离线列表搜索 `GW`，打开「北区网关」，点「编辑」修改所在区域，保存后返回列表。筛选、搜索、排序和页码通过 `state`、`q`、`sort`、`page` 随链接传递。新建第七台设备后可试用分页。离开有修改的表单时，可选择继续编辑或放弃修改。
2. 将设备从在线改为离线，顶栏铃铛、侧栏角标和工作台会显示待处理告警。在「告警记录」确认后，待处理数量减少，设备仍为离线。删除设备时会同步删除它的告警。
3. 在「团队成员」添加、编辑或移除虚构成员，点右上角头像修改「个人资料」。在「工作区设置」修改名称、主题和密度，或选择「恢复示例数据」重置本示例。

[共享布局](../examples/applications/console/src/layouts/admin.html)定义导航和插槽。[页面目录](../examples/applications/console/src/pages)包含九个入口。[壳脚本](../examples/applications/console/src/scripts/shell.js)初始化导航并在文档退出时释放资源。[应用入口](../examples/applications/console/src/scripts/app.js)恢复显示偏好。[表单帮助函数](../examples/applications/console/src/scripts/editor.js)处理未保存修改。禁用脚本后仍可使用普通导航和页面链接，读取和修改本地记录需要 JavaScript。

[示例数据](../examples/applications/console/src/scripts/store.js)仅保存在当前浏览器、当前来源的 `localStorage`，键名为 `netbaui.console.demo.v1`。其他标签页已更新数据时，请刷新后再保存。示例没有接入真实设备、登录、权限服务或后端，请只填写虚构数据。

运行 `pnpm build:admin` 生成静态站点。将 `examples/applications/console/site/` 的内容完整放到静态 HTTP 服务中，保留 `_netba/` 等目录。可部署在子目录，无需 Node 服务或 CDN。运行 `pnpm exec playwright test tests/admin.spec.mjs` 验证[后台流程](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/tests/admin.spec.mjs)。

## 默认布局

采用 `data-nb-layout="sidebar"`，侧栏占满左侧，顶栏只跨内容区。少量平级页面可省略侧栏，改用顶栏链接。登录、找回密码等独立任务用 `.nb-auth`。只有用户需要跨产品切换时，才在通栏顶栏放产品入口，让侧栏只显示当前产品的导航。

| 区域 | 放什么 | 交互约定 |
| --- | --- | --- |
| 侧栏 `.nb-sidebar` | 品牌、工作区、主导航，底部可放设置 | 品牌回概览。工作区有多个选项时才提供切换。常用入口直接显示，分组最多展开到第二级，记录和操作留在页面内。 |
| 顶栏 `.nb-app-header` | 导航开关、面包屑、全局工具和账户入口 | 左侧回答“我在哪里”，右侧操作跨页面有效。只在高度稳定时启用 `data-nb-sticky`。 |
| 页头 `.nb-page-header` | 一个 `h1`、可选状态、当前页面的操作 | 列表放“新建设备”，详情放“编辑”。每页突出一个主操作。表单把“保存”放在表单内，避免上下重复。 |
| 正文 `.nb-app-content.nb-page` | 当前页面的筛选、表格、详情、表单或设置 | 使用文档滚动。只让长导航和宽表格在各自区域内滚动。载入、空结果、失败和重试留在发生问题的区域。 |

壳只决定控件的位置和交互方式。应用提供可见菜单、工作区、账号、数据源和跳转规则。切换工作区时，应用先处理未保存修改，再更新可访问入口并清除旧工作区的记录和查询。目标不可用时进入新工作区的可用首页。隐藏入口不能替代服务端授权。

## 一条完整的导航路径

| 用户到达的页面 | 菜单归属 | 面包屑与操作 |
| --- | --- | --- |
| `devices.html?state=offline&page=2` | `devices` | 设备列表。用户点设备名进入详情，可用新标签页打开。 |
| `device.html?id=17&state=offline&page=2` | `devices` | 设备列表 / 北区网关。父级和“返回列表”都指向筛选后的第 2 页。 |
| `edit.html?id=17&state=offline&page=2` | `devices` | 设备列表 / 北区网关 / 编辑。保存成功或取消后回到该记录。校验失败保留输入，离开前由应用处理未保存修改。 |
| 直接访问不存在的记录 | `devices` | 用 `.nb-result` 告知记录不存在，提供可访问的列表入口。没有列表访问权时改为可用首页。 |

1. **页面显式声明归属。** 用稳定的 `section` 对应导航叶子 ID。多个页面可以共用同一归属。分组用按钮，目标用带 `href` 的链接。需要动态菜单时，应用将可见项交给 `createMenu`，通过 `setActive` 展开路径。不要从文件名、显示文本或 URL 前缀猜归属。
2. **面包屑指向可返回的路径。** 静态页面输出有序列表。动态页面可以用 `menu.getPath(section)` 获取基础路径，补上记录名和操作，再交给 `createBreadcrumb`。末项是当前页，其余有目标的项才可点击。详情加载前先显示“设备详情”，成功后同步更新文档标题、页头和面包屑。用文本 API 写入记录名。
3. **列表位置归 URL。** 应用只传递已知的筛选、排序和分页参数，校验后重建返回链接。直接进入详情时也有默认列表链接。远程列表在 `nb:load` 成功后更新 URL，首次挂载时用 [`initialQuery` 和 `pagination`](data.md#restore-a-query) 一次恢复。记录变动导致页码越界时，返回仍有效的页。不要依赖浏览器历史里一定有上一页。
4. **偏好与临时状态分开。** 应用可将主题、密度和桌面折叠偏好传给下一页。抽屉开关、对话框和草稿由当前页面管理。默认不增加跨页面标签栏和页面缓存。

## 新页面如何接入

共享模板只要求 `title`、`section` 和正文。按需提供父级面包屑 `parents` 和页头操作 `actions`。这些名称由应用模板定义。下面的详情页可以配合[三页示例](app-shell.md#three-page-example)中的布局、脚本和列表使用。示例演示静态页面接入，查询恢复和编辑流程由应用实现。

```html
<nb-layout src="../layouts/admin.html" title="北区网关" section="devices">
  <nb-slot name="parents"><li><a class="nb-link" href="devices.html">设备列表</a></li></nb-slot>
  <nb-slot name="actions"><a class="nb-button" href="devices.html">返回列表</a></nb-slot>
  <article class="nb-card nb-card-body">设备编号 GW-017</article>
</nb-layout>
```

- **原生 HTML 或 Rust 输出**可直接复用[原生结构](layout.md#application-shells)。首屏先输出标题、可用导航、当前路径和有意义的正文。仅需要抽屉或折叠时加载 `createAppLayout`。动态内容再按需加载菜单、面包屑或页面组件。
- **使用编译器**时，布局负责唯一的 `main`、`h1` 和全局工具。页面只填插槽、加载自己的脚本。若已使用 `<nb-app enhance>`，避免再手动初始化同一个壳。需要自定义中文抽屉标签时，省略 `enhance` 并显式传入 `label` 和 `closeLabel`。
- **页面组件**挂到正文中的独立节点。布局已生成页头时，给 ListPage、DetailPage、FormPage 或 Dashboard 省略 `title` 和 `actions`，为表格单独提供 `caption`。有原生表单时可直接用 `createForm`。需要二级标题时设置 `heading: 2`。
- **已有客户端路由的应用**可保留壳。只在接管普通站内跳转时取消默认行为。离开确认通过后取消旧请求，销毁旧页面拥有的实例，忽略迟到的响应。导航成功后同步 URL、当前项、标题与面包屑，关闭移动抽屉，再将焦点移至 `main`。前进和后退恢复对应查询与位置。销毁整个壳时再清理共享控制器。

## 响应式与验收

- 默认根字号下，侧栏宽 224 px，收起后为 64 px，只保留展开按钮。顶栏最小高度 56 px，页内间距 16 px，正文内边距 24 px。通过[布局变量](layout.md#application-shells)调整。密度、主题和品牌色沿用现有令牌。
- 增强后按**壳容器**宽度判断。小于 1024 CSS px 时，把同一侧栏移入模态抽屉。用关闭按钮、Esc 或默认遮罩退出后，焦点回到触发按钮。切回桌面恢复原折叠状态。无脚本时按**视口**判断，低于 64rem 的导航在正文前纵向排列。视口小于 40rem 时，默认正文内边距降到 12 px。
- 窄屏优先保留菜单按钮、当前位置和账户入口。长路径允许换行，操作区放到标题下方。宽表格用 `.nb-table-scroll`，不要让整页横向滚动。主导航与面包屑分别命名，在壳前放置指向 `main#main[tabindex="-1"]` 的跳过链接。
- 先用设备列表、详情和编辑验证流程，再用不同业务的成员管理复核。至少覆盖 320、390、1023、1024 和 1440 px，宽视口中的窄容器，明暗主题，键盘与放大文本，无脚本跳转，直接访问、刷新与后退，空列表、加载失败和无权访问。导航切换不应丢失正在编辑的内容。只在多个应用出现相同的重复逻辑后，再评估新增公共 API。
