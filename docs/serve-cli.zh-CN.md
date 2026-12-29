# 用 netbaui serve 部署静态页面和按请求渲染的页面

[English](serve-cli.md) · [原生编译器](compiler-rust.zh-CN.md) · [示例项目](serve-example/netbaui.config.json)

**设计提案。** 当前 CLI 已能构建示例中的两个静态页面。下文的 `serve` 命令、SSR 清单字段和请求时渲染能力尚未实现。

同一次构建可以提供静态首页 `/guide/`，也可以为 `/guide/farms/:id` 下的每个农场返回不同的 HTML。服务器根据请求读取一条记录，填好文档标题、主标题和详情再返回。修改记录后，下次访问即可看到新内容。浏览器关闭 JavaScript 也能通过链接浏览。

## 命令

```sh
netbaui build --manifest
netbaui serve
```

需要服务端渲染（SSR）时，启动同一份产物并显式指定路由文件。每个端口只启动一个服务。

```sh
export FARM_API_ORIGIN=http://127.0.0.1:9090
netbaui serve --ssr netbaui.ssr.json --check
netbaui serve --ssr netbaui.ssr.json --port 8080
```

| 参数 | 拟议行为 |
| --- | --- |
| `--config FILE` | 读取指定项目配置。省略时尝试读取当前目录的 `netbaui.config.json`。显式指定的文件必须存在 |
| `--out-dir DIR` | 指定已发布的目录，相对项目配置目录解析。没有配置时相对当前目录。默认为 `dist` |
| `--host HOST`、`--port PORT` | 默认为 `127.0.0.1:4177`。端口范围为 1–65535。监听其他网卡需显式配置 |
| `--base /path/` | 按构建时的路径前缀挂载静态站点。空值表示根路径。启用 SSR 时采用清单记录的前缀，配置冲突则报错 |
| `--ssr FILE` | 仅为指定 JSON 中的路由启用 SSR。该文件放在发布目录之外。省略时仅提供静态文件，不请求数据源 |
| `--check` | 校验产物、路由和必需的环境设置后退出，不监听端口，也不连接应用接口 |

命令行参数优先于 JSON。`--config`、`--ssr` 后的文件相对当前工作目录解析。拒绝位置参数、重复选项、构建和 Studio 专用参数。Node 入口继续向 `netbaui-rs` 传递 `--ui-root`、用户参数和退出信号，并转发退出码。原生服务只需要可执行文件、发布目录和可选的私有路由配置。读取服务设置时无需 `src/`、`ui/`、Node 或 Cargo。

`serve` 以只读方式打开一次发布结果。它不构建、不监听源码、不启动 Studio，也不注入刷新脚本。编辑项目时继续用 `dev`。构建器会保留输出目录内的无关文件，因此服务只公开清单列出的文件。缺少 `netbaui-manifest.json` 时停止启动，提示执行 `build --manifest` 或设置 `"manifest": true`。相邻的构建归属文件留在构建机上。

## 两个农场共用一个详情页

把[示例目录](serve-example/)复制到独立目录，在里面执行 `netbaui build`。[项目配置](serve-example/netbaui.config.json)已开启清单并将 `base` 设为 `/guide/`。[首页](serve-example/src/pages/index.html)链接到两个动态地址。[详情页](serve-example/src/pages/farm.html)在文档头和正文中分别保留普通的占位文本。

```html
<title data-nb-ssr="farm.name">Farm details</title>
```

```html
<h1 data-nb-ssr="farm.name">Farm details</h1>
<nb-card title="Growing season">
  <dl>
    <dt>Crop</dt>
    <dd data-nb-ssr="farm.crop">Unknown</dd>
    <dt>Area (ha)</dt>
    <dd data-nb-ssr="farm.hectares">Unknown</dd>
  </dl>
</nb-card>
```

应用提供 [netbaui.ssr.json](serve-example/netbaui.ssr.json)。

```json
{
  "version": 1,
  "originEnv": "FARM_API_ORIGIN",
  "routes": [
    {
      "path": "/farms/:id",
      "page": "farm.html",
      "get": "/farms/:id/detail.json",
      "query": ["lang"]
    }
  ]
}
```

现在即可在示例目录的另一个终端运行 `python3 -m http.server 9090 --bind 127.0.0.1 --directory api`，用两份 JSON 文件模拟应用接口。该命令只提供 `api/` 下的文件，忽略查询参数。当前编译器生成的 `dist/farm.html` 会保留占位文本。以下检查需等拟议命令实现后，在 8080 端口启动 SSR 服务再执行。

```sh
curl -i 'http://127.0.0.1:8080/guide/farms/north?lang=en&campaign=summer'
curl -i http://127.0.0.1:8080/guide/farms/south
curl -I http://127.0.0.1:8080/guide/farms/missing
```

| 浏览器请求 | 服务端处理 | 预期响应 |
| --- | --- | --- |
| `/guide/` | 从本地读取 `index.html` | 200，包含两个农场链接 |
| `/guide/farms/north?lang=en&campaign=summer` | 发一次 GET 请求到 `/farms/north/detail.json?lang=en`，读取[北边农场](serve-example/api/farms/north/detail.json) | 200，源代码中的文档标题和主标题均为 `Willow &amp; Reed`，详情包含 Pears 和 12 |
| `/guide/farms/south` | 发一次 GET 请求读取[南边农场](serve-example/api/farms/south/detail.json) | 200，显示 Lake Orchard、Peaches 和 8 |
| `/guide/farms/missing` | 接口返回 404 | 404，HEAD 同样返回 404 |
| `/guide/farm.html`、`/guide/farm.html.br` | SSR 模式下不直接公开详情页原件和压缩副本 | 404，不请求接口 |

修改一条记录后直接重试。响应应出现新值，不能包含 `revision`、接口地址或整份 JSON。浏览器只需加载 HTML 和样式表。若仅启用静态服务，`/guide/farm.html` 会显示占位文本，两个动态地址均返回 404。字段名和占位文本必须可以公开。

## 构建时确定文本位置

1. 布局展开、`{{nb:name}}` 参数替换、资源选择、URL 重写和交互初始化代码生成仍在构建期完成。生成清单时校验 `data-nb-ssr`。首版仅支持含一个非空文本节点的文档标题 `title`、`h1`–`h6`、`p`、`span`、`dd`、`th` 和 `td`。拒绝嵌套标签、非 HTML 命名空间、惰性模板和其他上下文。错误定位到源码和字段。`check --manifest` 执行相同校验。
2. HTML 序列化和精简全部完成后，解析最终未压缩的 HTML，核对标记元素，记录文本的 UTF-8 字节区间。无法唯一确定区间时构建失败。同一字段可以出现多次。不能按占位文本搜索替换，示例中的两个 `Unknown` 对应不同字段。
3. 仅在存在标记页时，给 `netbaui-manifest.json` 增加可选的 `ssr` 对象。它包含 `version: 1`、构建时的 `base` 和按 HTML 输出路径索引的 `pages`。每页记录按位置排序的 `{field, start, end}` 数组，区间左闭右开。复用 `files` 里的原件摘要。清单顶层的 UI 版本和普通项目的清单保持不变。构建产物不包含接口地址和请求数据。
4. 仅部署可信的构建产物。服务启动前核对清单版本、文件大小与摘要、页面引用、区间边界和顺序。区间必须位于 UTF-8 字符边界且互不重叠。开启 SSR 要求构建时显式设置 `/` 或 `/guide/` 等前缀，让编译器生成的 CSS、脚本和页面链接在不同路由深度下都能正确解析。SSR 元数据缺失或过旧时提示重新构建。服务运行期间只读复用已核验的页面字节。
5. 每个请求独立读取 `farm.name` 这样的点分对象路径。支持字符串、有限数值和布尔值，保留 0 和 false。缺失、null、数组或对象作为最终值时按数据错误处理。按顺序复制原有字节片段，插入文本时转义 `&`、`<`、`>`，在发送响应头前完成渲染和体积检查。数据不能生成 HTML、URL、类名、属性或可执行代码。

请求过程中无需解析 HTML、编译模板或运行 JavaScript。首版面向结构固定的公开详情页，暂不支持列表循环、表达式、动态属性、客户端水合或需要用户身份的数据。已有交互页可以继续加载编译后的 ES 模块。应用脚本应避免打开页面后立即重复请求并覆盖首屏。

## 路由和取数

- 配置要求 `version: 1`、`originEnv` 和非空的 `routes` 数组，拒绝未知配置项。每条路由必须指定 `path`、`page` 和 `get`。`path` 相对站点前缀匹配，`page` 指向已记录文本区间的 `pages[].html`。SSR 模式从静态映射移除所有标记页和对应的首页别名，每个标记页必须有路由。拒绝能同时匹配同一路径的规则、与剩余静态路径冲突的规则及 `/_netba/` 下的规则。文件顺序不影响结果。
- 去掉站点前缀后精确匹配。静态路径以斜杠结尾时查找 `index.html`，未知路径返回 404。先按原始路径段拆分，再按 UTF-8 解码一次。拒绝错误编码、段内分隔符、空字符、点路径和中间空段。只按清单中的精确名称读取发布根目录内的普通文件。拒绝符号链接、列目录以及直接访问元数据和压缩副本。
- `:id` 匹配一个路径段，长度为 1–128 个 ASCII 字母、数字、下划线或连字符。参数必须独占一个路径段。上游路径只能引用路由声明的参数，逐段编码后和固定路径组合。只转发 `query` 列出的查询参数，省略时不转发。允许的参数出现多次返回 400，未列出的参数忽略。
- 启动时读取一次 `originEnv` 指定的环境变量。只接受 HTTPS 来源或回环地址的 HTTP 来源，不允许用户信息、根路径以外的路径、查询串或片段。`get` 必须是同一来源上的绝对路径。拒绝协议、主机覆盖和目录越界。不根据请求选择主机，不跟随重定向，不转发浏览器请求头，也不透传上游响应头。应用负责数据选择、格式和权限检查。
- 每次匹配发起一次有上限的 GET，HEAD 也执行相同取数。无重试，无跨请求响应缓存。建议初始上限为总耗时 3 秒、解码后 JSON 1 MiB、最终 HTML 8 MiB。成功要求上游返回 200 和 JSON 对象。上游 403、404 映射为相同状态，超时返回 504，其他接口失败或数据不合法返回 502。只返回通用错误页，日志记录路由模式、状态和耗时，省略查询值、请求头和正文。

## HTTP 与上线验证

| 情况 | 拟议行为 |
| --- | --- |
| 静态文件 | 复用 MIME 映射，按请求协商清单中已有的 Brotli、gzip 和原件。有多种编码时发送 `Vary: Accept-Encoding`。采用 `Cache-Control: no-cache` 和所选文件摘要对应的 ETag。`If-None-Match` 命中返回 304 |
| 动态 HTML | 返回 UTF-8 HTML，使用 `Cache-Control: private, no-store` 和原始编码。不得复用占位页的压缩副本、ETag 或长度。错误响应也禁用缓存 |
| 请求处理 | HEAD 保留 GET 的状态码和响应头，不发送正文。其他方法返回 405 和 `Allow: GET, HEAD`。没有可接受的编码时返回 406。无效路径返回 400 |
| 过载与退出 | 限制并发取数，饱和时返回 503，静态请求仍可处理。收到 SIGINT 或 SIGTERM 后停止接收请求，限时等待在途请求，关闭连接并释放端口。检查成功或正常关闭退出 0，输入、启动或服务致命错误退出 1 |

命令由 Rust CLI 实现。与 `dev` 共用 MIME 和编码协商逻辑，保持预览和 Studio 行为独立。复用项目已有的 HTML 解析、JSON、HTTP 客户端和服务端依赖。避免在现有预览服务的单个请求循环内阻塞取数。将完整产物部署到新目录，重启切换版本。公网 TLS 由部署侧代理处理。

验收时比较 Node 和原生入口，验证原生服务在没有项目源码和 UI 目录时仍能启动。覆盖摘要不一致、区间过期或重叠、前缀冲突、路由重复、缺失数据、超时、过载和端口释放。并发访问两个农场验证隔离。切换 HTML 优化和预压缩模式，核对原始响应及 Chromium、Firefox、WebKit 关闭脚本时的非 ASCII 文本、重复占位和含标签的输入。检查键盘导航，并单独验证交互页只初始化一次。分别测量静态吞吐、SSR 延迟、内存和应用接口耗时。
