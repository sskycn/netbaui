# NetbaUI SSR 模板语法

[English](ssr-templates.md) · [部署指南](serve-cli.zh-CN.md) · [页面](serve-example/src/pages/farm.nbhtml) · [布局](serve-example/src/layouts/guide.nbhtml)

用 `.nbhtml` 页面将请求数据渲染为转义文本、条件分支和列表。普通 `.html` 和 `.htm` 页面保持静态。

文件头的 YAML Front Matter 选择布局并提供静态参数。正文用类 Razor 的 `@` 语法读取本次请求的 JSON。应用继续在发布目录外的 `netbaui.ssr.json` 中定义路由和取数方式。浏览器收到完整 HTML，无需模板脚本或水合。

## 从一个农场详情页开始

按[部署指南](serve-cli.zh-CN.md#两个农场共用一个详情页)直接运行[示例](serve-example/)。示例已包含[项目配置](serve-example/netbaui.config.json)、[私有路由](serve-example/netbaui.ssr.json)和[两份数据](serve-example/api/farms/)。以下是 `src/pages/farm.nbhtml` 的完整源码。

```html
---
layout: ../layouts/guide.nbhtml
title: Farm guide
lang: en
---
<nb-link href="./index.html">All farms</nb-link>
<h1>@(Model.farm.name ?? "Farm details")</h1>
@if (Model.farm.inSeason) {
  <p>Current crop is @(Model.farm.crop ?? "unknown").</p>
} else {
  <p>Out of season</p>
}
<nb-card title="Plots">
  <ul>
    @foreach (var plot in Model.farm.plots) {
      <li>@plot.name · @plot.hectares ha</li>
    } @empty {
      <li>No plots recorded</li>
    }
  </ul>
</nb-card>
@section footer {
  <p>Contact farms@@example.org</p>
}
```

布局 `src/layouts/guide.nbhtml` 可以同时读取静态标题和本次请求的农场名称。

```html
<!doctype html>
<html lang="{{nb:lang}}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>@(Model.farm.name ?? "Farm details") · @Page.title</title>
</head>
<body class="nb-body">
  <main class="nb-container">@RenderBody()</main>
  <footer class="nb-container">@RenderSection("footer")</footer>
</body>
</html>
```

构建时将 `farm.nbhtml` 映射到 `farm.html`。沿用 `base: /guide/`，路径 `/farms/:id` 仍只向 `/farms/:id/detail.json` 发一次 GET。两个地址会返回不同的页面。

| 浏览器请求 | 预期结果 |
| --- | --- |
| [北边农场](serve-example/api/farms/north/detail.json) `/guide/farms/north` | 标题为 `Willow & Reed · Farm guide`，正文有 `Current crop is Pears.`，依次显示 `East <A> · 0 ha` 和 `West · 12 ha` |
| [南边农场](serve-example/api/farms/south/detail.json) `/guide/farms/south` | 标题为 `Lake Orchard · Farm guide`，正文有 `Out of season`，列表只有 `No plots recorded`。不会读取缺失的 `crop` |
| 两页共同要求 | 页脚显示 `Contact farms@example.org`，链接可回到首页。响应中没有 `revision`、Front Matter、模板指令或初始化脚本 |

北边农场第一行的 HTML 片段应等价于 `<li>East &lt;A&gt; · 0 ha</li>`。浏览器应显示字符 `<A>`，列表中不产生链接元素。

## 入口和 Front Matter

本指南介绍默认 SSR 模式。另可使用 `render: ssg` 配合本地 JSON `model`，或用 `render: csr` 配合浏览器模块。静态参数也支持 `description`。详见[按页渲染与导航](workflow.zh-CN.md#按页渲染与导航)。只有 SSR 要求显式 base 和 manifest。

- 项目构建只从页面目录（默认 `pages/`）发现 `.nbhtml` 入口，输出时保留子目录。`farm.nbhtml` 与 `farm.html` 同时存在时构建失败。普通 `.html`、`.htm` 文件不启用新语法。同一站点可包含静态页和模板页，模板展开后禁止包含 `data-nb-ssr`。
- 页面可省略文件头。去掉可选 UTF-8 BOM 后，第一行和结束行必须各自恰好是 `---`，支持 LF 和 CRLF。只有首行开启识别，结束后正文里的 `---` 是普通内容。文件头只允许一份 YAML 映射。拒绝未闭合、未知键、重复键、锚点、别名、合并键、显式标签和非字符串值。数字或布尔形式的文本需要加引号。
- 布局和片段不声明 Front Matter。文件头不求值，不允许定义数据源、请求头、凭据或路由。所有静态值都应适合公开。

| 字段 | 约定 |
| --- | --- |
| `layout` | 可选。相对页面文件的本地布局路径。指定后正文为片段，省略时正文为完整 HTML 文档。沿用 `src` 边界、禁止符号链接和循环依赖的规则 |
| `section`、`description` | 非空静态字符串。使用 `section: home` 匹配工作台菜单标识，布局中分别用 `{{nb:section}}`、`{{nb:description}}` 引用。`@section` 仍表示页面插槽 |
| `title`、`lang` | 可选的非空字符串。页面与布局用 `@Page.title`、`@Page.lang` 读取，布局还可通过已有的 `{{nb:title}}`、`{{nb:lang}}` 接收静态参数。引用未声明的值会导致构建失败 |

静态参数只在引用处输出。布局负责写出 `<title>` 和 `lang`。例如 `title: "@Model.farm.name"` 的值是字面文本，不会再次解析。

## 表达式和控制流

只借用 Razor 的书写习惯。模板可以取值、比较、选择分支和遍历数组。业务计算、权限判断和本地化格式由应用完成。编译器拒绝任意 C#、Rust 或 JavaScript、`@{ ... }` 代码块、函数调用、赋值、动态下标和原始 HTML 输出。

| 写法 | 行为 |
| --- | --- |
| `@Model.farm.name` | 从本次 JSON 根对象读取字段。在 `<p>Welcome to @Model.farm.name.</p>` 这样的混合文本中也可使用 |
| `@(plot.hectares)ha` | 圆括号限定表达式边界，避免把 `ha` 当成字段名的一部分 |
| `@(Model.farm.crop ?? "unknown")` | 仅当路径缺失或为 `null` 时使用字面量。`0`、`false` 和空字符串原样保留 |
| `@if (Model.farm.inSeason) {` | 支持 `} else if (条件) {` 和 `} else {`。从左到右测试，命中即停止，只求值选中的分支 |
| `@foreach (var plot in Model.farm.plots) {` | 按 JSON 数组顺序渲染。`@plot` 是当前元素，`@plot.name` 是它的字段。可选的 `} @empty {` 是 NetbaUI 扩展，仅在数组为空时执行一次 |
| `@@`、`@* 说明 *@` | 分别输出一个 `@` 和移除一段不可嵌套的模板注释。未闭合注释报错 |

### 表达式和块头文法

```ebnf
name      = ? [A-Za-z_][A-Za-z0-9_]* ? ;
path      = name { "." name } ;
scalar    = JSON-string | JSON-number | "true" | "false" ;
output    = "@" path | "@(" path [ "??" scalar ] ")" ;
condition = [ "!" ] path | path ( "==" | "!=" ) ( scalar | "null" ) ;
header    = "@if" "(" condition ")" "{"
          | "@foreach" "(" "var" name "in" path ")" "{"
          | "@section" name "{" ;
```

- 名称区分大小写。`@` 与名称之间、路径内部不加空格。`var`、`in`、`section` 与相邻名称之间需要空格。指令名、`Model` 和 `Page` 不能作为循环变量名。
- 路径首段必须是 `Model`、`Page` 或当前可见的循环变量。`Page` 在构建期展开为静态文本。条件、集合和 `??` 左侧使用请求数据或循环变量。循环变量仅在循环体内可见，不能遮蔽已有名称，也不能出现在本级 `@empty` 中。未知名称在构建时报错。
- 路径逐层访问对象。遇到缺失键或 `null` 视为空值，可用 `??` 或 `== null`、`!= null` 显式处理。对标量或数组取子字段是类型错误。直接输出只接受字符串、有限数值或布尔值。缺值、类型错误及非数组循环源在请求时返回 502。
- 单独的条件或取反要求布尔值。与 `null` 以外的字面量比较时要求同类型标量，按值比较，不做字符串或真值转换。例如循环中的 `plot.hectares == 0` 匹配数值零，字符串 `"0"` 会报类型错误。对象和数组只允许判空。
- 隐式路径在不能继续读取 `.名称` 时结束。`@Model.name.` 保留句号。隐式 `@` 前紧邻 ASCII 字母、数字或下划线时保留原文，因而 `farms@example.org` 仍是邮箱。紧贴其他文字可用 `@(Model.name)`。`@@` 和 `@*` 优先识别。`&#64;` 解码得到的字符不会开启指令。

### HTML 和布局边界

1. 在源码的 HTML 文本上下文识别语法，先于实体解码和参数替换。脚本、样式、HTML 注释、`pre`、`code`、`textarea`、`template`、其他原始文本元素和外部命名空间保持字面内容。CSS 中的 `@media` 不受影响。原生元素可使用完整的带引号绑定，例如 `<p title="@Model.note" aria-label='@(Model.label ?? "详情")'>` 或 `<img alt="@row.label" src="./photo.png">`。仅允许 `title`、`aria-label` 和图片的 `alt`。不支持 URL、事件、样式、类名、标签名、组件参数和字面内容。属性值额外转义单双引号。请使用配套的构建与部署程序，旧版验证器会拒绝这些新位置。静态参数继续使用 `{{nb:…}}`。
2. 最终允许插值的位置是 `head` 中的 `title` 以及 `h1`–`h6`、`p`、`span`、`dd`、`th`、`td`、`li` 的直接文本。文本可与普通标记并列。插入数据时只转义一次 `&`、`<`、`>`，不重新解析结果。其他正文位置可加 `<span>`。
3. 控制块头、`}`、`} else {`、`} else if (…) {`、`} @empty {` 各自独占一行，允许缩进。指令行本身不输出。每个分支包含同一父节点下完整的兄弟元素，不能跨标签、文件或插槽。表格行循环放在显式 `<tbody>` 内。嵌套块按最近未闭合块配对。
4. `layout` 在构建期展开为 `nb-layout`。页面顶层 `@section footer {` 对应直接子节点 `<nb-slot name="footer">`，其余内容进入默认插槽。`.nbhtml` 布局中 `@RenderBody()` 和 `@RenderSection("footer")` 各自占据完整子节点位置，分别对应默认和命名插槽。二者是保留指令。默认出口必须恰好一个，命名出口缺少输入时为空，重复声明、重复出口和未消费的分区报错。
5. 也可引用普通 `.html` 布局，直接沿用 `nb-slot` 出口。`nb-include` 和 `nb-use` 仍在构建期组合静态 HTML 片段。动态块中禁止脚本、交互初始化和跨边界 ID 引用，循环还禁止固定或自动生成的 `id`。展开组件后再次检查，避免重复 ID 或控件失去标签。

`@section` 只能写在声明布局的页面顶层，布局出口不能放进条件或循环。以下错误在读取接口数据前即可发现。

| 无效写法 | 构建诊断和修改建议 |
| --- | --- |
| `<a href="@Model.url">` | 请求数据不能写入 URL。用静态链接和动态文字，例如 `<a href="./index.html"><span>@Model.farm.name</span></a>` |
| `@Model.farm.name.trim()` | 不允许方法调用。应用返回格式化后的字段 |
| `@empty` 中使用 `@plot.name` | 空数组没有当前项。在空分支中写出提示文字 |

## 编译和部署

项目必须显式设置 `base`（如 `/` 或 `/guide/`），并配置 `"manifest": true` 或传入 `--manifest`。安装 CLI 后，在[示例目录](serve-example/)中执行以下命令。

```sh
netba ui check --manifest
netba ui build --manifest
export FARM_API_ORIGIN=http://127.0.0.1:9090
netba ui serve --ssr netbaui.ssr.json --check
```

1. **检查源码。** 项目模式的 `check` 和 `build` 使用相同的语法检查。单文件 `compile` 拒绝 `.nbhtml`。编译器展开静态参数、布局、插槽和组件，在解析和精简 HTML 后校验插值位置和块边界。`__nb_ssr_` 是内部保留前缀。源码诊断的行号和 UTF-16 列号从 1 开始，计入文件头。
2. **查看静态预览。** 构建时收集所有分支的样式和资源。`dist/farm.html` 输出静态内容和 `Page` 参数，数据插值仅显示显式的 `??` 备用值，否则为空。预览跳过整个条件和循环，包括 `else` 和 `@empty`。`dev` 和未传 `--ssr` 的静态服务均显示此预览。示例标题为 `Farm details · Farm guide`。
3. **发布完整产物。** 含模板的项目在 `netbaui-manifest.json` 中生成 `ssr.version` 2、`ssr.base` 和按输出路径索引的 `ssr.templates`。每项包含带标记的 HTML、已解析的渲染指令和摘要。常规文件摘要覆盖预览和资源。静态片段和字段名均应视为公开信息。私有路由文件 `netbaui.ssr.json` 仍用 `version: 1`，放在发布目录之外。
4. **校验并启动服务。** 最后一条命令离线检查路由覆盖、文件摘要、指令嵌套、变量作用域和所有分支的 HTML 上下文，并逐字节比对重新生成的预览。启动[示例接口](serve-cli.zh-CN.md#两个农场共用一个详情页)后去掉 `--check` 即可监听。SSR 模式从静态映射移除模板预览及其别名。各请求共享已验证的渲染计划，独立使用数据、循环变量和输出缓冲区，无需解析 HTML 或执行模板源码。

模板最多嵌套 32 层。每次请求的全部循环合计最多遍历 10,000 项，包含没有输出的迭代。遍历超限或 HTML 超过 8 MiB 时返回 502，不发送残缺页面。[取数和 HTTP 约定](serve-cli.zh-CN.md#路由和取数)还限制上游 JSON 为 1 MiB，超时为 3 秒。动态响应使用 `Cache-Control: private, no-store`。

## 迁移文本绑定

将 `farm.html` 改名为 `farm.nbhtml`，去掉 `data-nb-ssr` 后重新构建。私有路由中的输出路径仍为 `farm.html`。服务拒绝 v1 SSR 清单。普通 HTML 中的旧属性不触发渲染，模板中出现旧属性会导致构建失败。

若要求接口必须提供名称，写成 `<h1>@Model.farm.name</h1>`。若希望预览和接口缺值时都显示备用文字，写成 `<h1>@(Model.farm.name ?? "Farm details")</h1>`。字段路径遵循上面的标识符规则，`display-name` 这样的键需要应用另行提供 `displayName`。
