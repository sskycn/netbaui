# 用 netbaui serve 部署静态页面和按请求渲染的页面

[English](serve-cli.md) · [原生编译器](compiler-rust.zh-CN.md) · [示例项目](serve-example/netbaui.config.json)

`netbaui serve` 和 `netbaui-rs serve` 从已有发布目录提供服务。默认所有页面都按静态文件返回。加 `--ssr FILE` 后，指定路由会在请求时读取应用提供的 JSON 并渲染 HTML。

原生 CLI 的 `release DIR --json` 验证通过后输出构建报告。`preview --check --json` 和 `serve --check --json` 返回 `verified`、`base` 和 `files`。失败时从 JSON 的 `error` 对象读取 `code`、`severity`、`file`、`line`、`column` 和 `message`，标准错误保留原文。无源码位置时使用 `project` 的 1:1。启动监听时不能传 `--json`。

## 通过 SSH 部署静态文件

在 Linux 主机准备独立的空目录，使用规范绝对路径。静态服务器的站点根目录指向其 `current` 链接。宿主负责路径前缀、错误页和压缩协商。使用可信发布目录及专用部署账号。本机需有 `tar` 和 OpenSSH，远端需有 POSIX shell、`flock`、GNU tar、findutils 及包含 `sha256sum`、`mv -T` 的 coreutils。请事先核对并信任主机密钥。SSH 使用批处理和严格主机密钥检查。

```sh
netbaui-rs release site
netbaui-rs deploy web:/srv/site --out-dir site --check --json
netbaui-rs deploy web:/srv/site --out-dir site --json
netbaui-rs rollback web:/srv/site "$PREVIOUS_RELEASE" --json
```

目标格式为 `[user@]host:/absolute/path`。可使用主机名或 SSH 别名，目录名使用英文字母、数字、`_`、`-` 和 `.`。`--check` 只在本地验证目标格式、受管文件摘要及列表，不连接远端。上传前请检查 `files`。仅发送公开原件和清单中的 Brotli、Gzip 变体，包含模板静态预览。构建清单、私有 SSR 计划、源码树及非受管文件保留在本机。需要按请求渲染时单独使用 `serve --ssr`。

JSON 结果的 `release` 是排序后校验清单的摘要。将之前成功部署的版本号保存为 `PREVIOUS_RELEASE`，以便回滚。首次部署时 `previous` 为空。远端先验证暂存文件，保留各版于 `.netbaui-releases`，再原子切换 `current`。回滚时重新验证目标文件。远端忙碌、目录不受管或内容不符时停止切换。工具不会自动清理版本、重启服务或变更 DNS。SSH 在切换过程中断开时，请先检查远端链接再决定是否重试。

在 `.nbhtml` 中使用 YAML Front Matter 和类 Razor 表达式编写 [SSR 模板](ssr-templates.zh-CN.md)。

同一次构建可以提供静态首页 `/guide/`，也可以为 `/guide/farms/:id` 下的每个农场返回不同的 HTML。服务器根据请求读取一条记录，填好文档标题、主标题和详情再返回。修改记录后，下次访问即可看到新内容。浏览器关闭 JavaScript 也能通过链接浏览。

用 `--ssr FILE` 执行 `release` 或 `preview --check`、`serve --check` 时，会交叉验证清单内的本地页面链接。若链接指向将被隐藏的模板预览且无匹配路由，NB7008 会提示来源页。可在私有配置中为对应 .html 显式指定路由，或链接到实际公开地址。绝对 URL 和脚本生成的地址仍需另测。已部署站点的普通服务启动保持兼容。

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

| 参数 | 行为 |
| --- | --- |
| `--config FILE` | 读取指定项目配置。省略时尝试读取当前目录的 `netbaui.config.json`。显式指定的文件必须存在 |
| `--out-dir DIR` | 指定已发布的目录，相对项目配置目录解析。没有配置时相对当前目录。默认为 `dist` |
| `--host HOST`、`--port PORT` | 默认为 `127.0.0.1:4177`。端口范围为 1–65535。监听其他网卡需显式配置 |
| `--base /path/` | 按构建时的前缀挂载静态站点。未指定或为空时优先采用模板清单中的前缀，否则使用 `/`。启用 SSR 时必须与清单记录的前缀一致 |
| `--ssr FILE` | 仅为指定 JSON 中的路由启用 SSR。该文件放在发布目录之外。省略时仅提供静态文件，不请求数据源 |
| `--check` | 校验产物、路由和必需的环境设置后退出，不监听端口，也不连接应用接口 |

命令行参数优先于 JSON。`--config`、`--ssr` 后的文件相对当前工作目录解析。拒绝位置参数、重复选项、构建和 Studio 专用参数。Node 入口继续向 `netbaui-rs` 传递 `--ui-root`、用户参数和退出信号，并转发退出码。原生服务只需要可执行文件、发布目录和可选的私有路由配置。读取服务设置时无需 `src/`、`ui/`、Node 或 Cargo。

`serve` 以只读方式打开一次发布结果。它不构建、不监听源码、不启动 Studio，也不注入刷新脚本。编辑项目时继续用 `dev`。构建器会保留输出目录内的无关文件，因此服务只公开清单列出的文件。缺少 `netbaui-manifest.json` 时停止启动，提示执行 `build --manifest` 或设置 `"manifest": true`。相邻的构建归属文件留在构建机上。

## 两个农场共用一个详情页

把[示例目录](serve-example/)复制到独立目录，在里面执行 `netbaui build`。[项目配置](serve-example/netbaui.config.json)已开启清单并将 `base` 设为 `/guide/`。[首页](serve-example/src/pages/index.html)链接到两个动态地址。[详情页](serve-example/src/pages/farm.nbhtml)通过 Front Matter 选择[布局](serve-example/src/layouts/guide.nbhtml)。布局设置文档标题，页面根据记录选择要显示的段落并列出地块。下面摘录了主标题和条件分支。

```html
<h1>@(Model.farm.name ?? "Farm details")</h1>
@if (Model.farm.inSeason) {
  <p>Current crop is @(Model.farm.crop ?? "unknown").</p>
} else {
  <p>Out of season</p>
}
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

在示例副本的另一个终端里运行以下命令，用两份 JSON 文件模拟应用接口。该命令只提供 `api/` 下的文件，忽略查询参数。Python 仅用于这个演示。

```sh
python3 -m http.server 9090 --bind 127.0.0.1 --directory api
```

在同一目录执行上方的 SSR 命令。打开[农场指南](http://127.0.0.1:8080/guide/)，或在另一个终端检查原始响应。

```sh
curl -i 'http://127.0.0.1:8080/guide/farms/north?lang=en&campaign=summer'
curl -i http://127.0.0.1:8080/guide/farms/south
curl -I http://127.0.0.1:8080/guide/farms/missing
```

| 浏览器请求 | 服务端处理 | 预期响应 |
| --- | --- | --- |
| `/guide/` | 从本地读取 `index.html` | 200，包含两个农场链接 |
| `/guide/farms/north?lang=en&campaign=summer` | 发一次 GET 请求到 `/farms/north/detail.json?lang=en`，读取[北边农场](serve-example/api/farms/north/detail.json) | 200，文档标题和主标题的源码均含 `Willow &amp; Reed`，显示 Pears 和两块地 `East <A> · 0 ha`、`West · 12 ha` |
| `/guide/farms/south` | 发一次 GET 请求读取[南边农场](serve-example/api/farms/south/detail.json) | 200，显示 Lake Orchard、`Out of season` 和 `No plots recorded` |
| `/guide/farms/missing` | 接口返回 404 | 404，HEAD 同样返回 404 |
| `/guide/farm.html`、`/guide/farm.html.br` | SSR 模式下不直接公开详情页原件和压缩副本 | 404，不请求接口 |

修改一条记录后直接重试。响应应出现新值，不能包含 `revision`、接口地址或整份 JSON。浏览器只需加载 HTML 和样式表。若仅启用静态服务，`/guide/farm.html` 会显示占位文本，两个动态地址均返回 404。字段名和占位文本必须可以公开。

### 直接在源码仓库中运行

无需全局安装 CLI。在仓库根目录执行 `python3 -m http.server 9090 --bind 127.0.0.1 --directory docs/serve-example/api`。另开终端，在同一根目录执行以下命令。构建时的 `--out-dir` 相对项目配置文件解析。服务启动时无需该文件，会从清单读取 `/guide/`。

```sh
pnpm build
pnpm netbaui build --config docs/serve-example/netbaui.config.json --out-dir ../../test-results/serve-site
export FARM_API_ORIGIN=http://127.0.0.1:9090
pnpm netbaui serve --out-dir test-results/serve-site --ssr docs/serve-example/netbaui.ssr.json --check
pnpm netbaui serve --out-dir test-results/serve-site --ssr docs/serve-example/netbaui.ssr.json --port 8080
```

## 模板和预览

- 构建时显式设置 `/` 或 `/guide/` 等 `base` 前缀，让 CSS、脚本和页面链接在不同路由深度下都能正确解析。发布前执行 `check --manifest`。每个 `.nbhtml` 都生成一份静态 `.html` 预览，包含静态参数和显式 `??` 备用值，跳过条件和循环。
- 编译器打包所有分支，将[渲染指令](ssr-templates.zh-CN.md#编译和部署)写入 `netbaui-manifest.json` 的 `ssr.templates`。将 v2 SSR 元数据与匹配的预览、资源一起部署。服务监听前校验分支和预览。旧项目需要[迁移文本绑定](ssr-templates.zh-CN.md#迁移文本绑定)后重新构建。
- 每次请求读取一份 JSON 对象，仅渲染选中的分支。插值转义 `&`、`<`、`>`，不能设置属性或插入标记。模板最多嵌套 32 层，每次请求的全部循环总计最多遍历 10,000 项。类型错误、必填字段缺失、遍历或输出超限均在发送页面前返回 502。
- 浏览器无需 SSR 脚本。交互模块放在动态块之外，页面加载时避免再次获取同一份首屏数据。

## 路由和取数

- 配置要求 `version: 1`、`originEnv` 和非空的 `routes` 数组，拒绝未知配置项。每条路由必须指定 `path`、`page` 和 `get`。`path` 相对站点前缀匹配，`page` 指向已编译模板对应的 `pages[].html`。SSR 模式从静态映射移除所有模板预览和对应的首页别名，每个模板必须有路由。拒绝能同时匹配同一路径的规则、与剩余静态路径冲突的规则及 `/_netba/` 下的规则。文件顺序不影响结果。
- 去掉站点前缀后精确匹配。静态路径以斜杠结尾时查找 `index.html`，未知路径返回 404。先按原始路径段拆分，再按 UTF-8 解码一次。拒绝错误编码、段内分隔符、空字符、点路径和中间空段。只按清单中的精确名称读取发布根目录内的普通文件。拒绝符号链接、列目录以及直接访问元数据和压缩副本。
- `:id` 匹配一个路径段，长度为 1–128 个 ASCII 字母、数字、下划线或连字符。参数必须独占一个路径段。上游路径只能引用路由声明的参数，逐段编码后和固定路径组合。只转发 `query` 列出的查询参数，省略时不转发。允许的参数出现多次返回 400，未列出的参数忽略。
- 启动时读取一次 `originEnv` 指定的环境变量。只接受 HTTPS 来源或回环地址的 HTTP 来源，不允许用户信息、根路径以外的路径、查询串或片段。`get` 必须是同一来源上的绝对路径。拒绝协议、主机覆盖和目录越界。不根据请求选择主机，不跟随重定向，不转发浏览器请求头，也不透传上游响应头。应用负责数据选择、格式和权限检查。
- 每次匹配直接发起一次 GET，HEAD 也执行相同取数。忽略代理环境变量，不跨请求缓存响应。接口超时为 3 秒，JSON 上限为 1 MiB，最终 HTML 上限为 8 MiB。成功要求上游返回 200 和 JSON 对象。上游 403、404 映射为相同状态，超时返回 504，其他接口失败或数据不合法返回 502。只返回通用错误页，日志记录路由模式、状态和耗时，省略查询值、请求头和正文。

## HTTP 与上线验证

| 情况 | 行为 |
| --- | --- |
| 静态文件 | 复用 MIME 映射，按请求协商清单中已有的 Brotli、gzip 和原件。有多种编码时发送 `Vary: Accept-Encoding`。采用 `Cache-Control: no-cache` 和所选文件摘要对应的 ETag。`If-None-Match` 命中返回 304 |
| 动态 HTML | 返回 UTF-8 HTML，使用 `Cache-Control: private, no-store` 和原始编码。不得复用占位页的压缩副本、ETag 或长度。错误响应也禁用缓存 |
| 请求处理 | HEAD 保留 GET 的状态码和响应头，不发送正文。其他方法返回 405 和 `Allow: GET, HEAD`。没有可接受的编码时返回 406。无效路径返回 400 |
| 过载与退出 | 8 个线程负责 SSR，可额外排队 8 个请求，队列满时返回 503。另有 4 个线程处理静态文件和请求分发。收到 SIGINT 或 SIGTERM 后停止接收请求，最多等待 4 秒。检查成功或正常关闭退出 0，输入、启动或服务致命错误退出 1 |

只部署可信的构建产物。静态文件从磁盘流式读取，服务运行期间请保持发布目录只读。将完整产物部署到新目录，用相同的启动参数加 `--check` 校验，重启切换版本。公网 TLS 由部署侧代理处理。

## 示例实测

静态首页和农场预览的 HTML 共 1,047 字节，共用 2,341 字节的 CSS，均为压缩前大小。北边农场渲染后的 HTML 为 695 字节。服务端清单中的紧凑 `ssr` 对象为 1,478 字节。示例页面不包含 JavaScript。一次 macOS ARM64 本机测试中，原生发行版进程启动后的常驻内存为 8.7 MiB，完成请求后为 9.6 MiB。Node 24 客户端通过回环地址复用连接，每个地址预热 50 次后串行请求 1,000 次，不启用压缩。测试接口从内存返回北边农场的示例数据。SSR 耗时包含这次本地请求。部署前请用实际接口和网络重新测量。

| 请求 | 每秒请求数 | 中位耗时 | p95 耗时 |
| --- | ---: | ---: | ---: |
| 直接请求 JSON 接口 | 17,962 | 0.052 ms | 0.087 ms |
| 静态首页 | 14,373 | 0.068 ms | 0.081 ms |
| SSR 农场详情页 | 9,028 | 0.111 ms | 0.129 ms |
