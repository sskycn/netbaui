# NetbaUI 前端开发流程

[English](workflow.md) · [原生 CLI](compiler-rust.zh-CN.md) · [Studio](https://github.com/sskycn/NetbaStudio/blob/main/docs/dev-studio.zh-CN.md)

最新进展见[26 项续验、范围与数据](workflow-increments.zh-CN.md)，覆盖跨进程构建、手写页面、交互分页与静态部署。

NetbaUI 是基于 Rust 和原生 Web 技术的一站式前端开发工具。使用者可以只引入 CSS，也可以独立加载浏览器模块，按需使用项目工具。应用负责提供接口、权限与业务逻辑。

早期的逐项结论、升级步骤、测试与遗留问题见[0.12.0 复审和 0.13.0 验证](audit-0.12.0.zh-CN.md)。

## 历史基线与分阶段验收清单

基线为 `afda3e2`。下表最后一列列出各阶段要验证的目标，实际交付以验收记录为准。

| 阶段 | 主分支已有 | 部分实现或缺失 | 验收目标 |
| --- | --- | --- | --- |
| 工程 | 38 个控制器、35 个标签映射、Rust CLI、Node 适配和 Cargo 嵌入 | Studio 重读配置，开发与发布路径规则不同，项目诊断仅有文本 | 统一目录与路径规则，支持结构化诊断，核心可独立构建，默认产物不变 |
| 页面 | 普通 HTML、布局、插槽、组件、参数、YAML、条件循环、静态路径和 SSR 路由 | 缺少构建期数据、显式客户端页面、自定义错误页 | 同一前缀下混用三种渲染方式，验证转义、导航、增量和零脚本 |
| 数据 | 原生事件、表单、分页筛选、请求取消、字典缓存、OpenAPI 增删改查 | 缺少独立状态和接口类型生成 | 验证状态与请求复用、清理、严格类型检查和手写适配器保护 |
| Studio | 项目内页面、主题、数据源、映射、操作配置、模拟预览和差异审阅 | 缺少通用页面编排、源码编辑、拖放和历史 | 鼠标与键盘可操作，验证不同宽度、撤销重做、冲突拦截，编辑器不进入生产 |
| 优化 | 全局依赖图、SWC、按需样式、跨模块优化、分包、哈希、双编码与增量缓存 | 整站统计难以反映单页成本，需要测量模板重复开销 | 验证冷暖构建、一致性、实际传输与延迟加载 |
| 交付 | 三种模板、监听预览、源码诊断、分析、构建、独立 SSR、Rust 嵌入 | 缺少自动刷新、页面测试与统一发布命令 | 无 Node 完成创建至发布，验证刷新、可访问性与兼容提示，说明后端接入 |
| 稳定 | CI、兼容样例、三浏览器、声明文件、基准和双语指南 | 缺少端到端升级路径 | 完整回归、公开 API 对照、原生包验证、迁移说明与平台限制 |

## 模块边界

`src/` 独立提供 CSS、ES 模块和类型。NetbaCLI 中的 Rust 核心负责 HTML、组合与组件展开。`project` 功能按需加入配置、依赖图、SWC 转换、分包、压缩和文件发布。`project/ssr` 负责模板计划，`serve` 只读取发布产物和外部私有路由。[Netba Studio](https://github.com/sskycn/NetbaStudio) 通过[公开 SDK](sdk.md)使用编译器，负责可视化编辑与变更审阅。Netba CLI 负责 OpenAPI 导入与生成。Node 入口保留兼容，生产构建可以直接使用原生工具包。

配置统一使用 `netbaui.config.json`，源码与输出分离。项目维护入口和业务适配器，生成器只管理独立文件。基线示例共 11 页，4 页零脚本。整站去重后原始 143,756 字节，Brotli 46,428 字节，Gzip 53,673 字节，含未压缩回退，不含清单。

## 项目报告

`check`、`test`、`analyze`、`build`、`compile` 支持 `--json`。成功时标准输出包含 `manifest`、`rebuilt`、`warnings`，项目失败时输出 `error` 并返回 1。诊断含错误码、级别、文件、从 1 开始的行号和 UTF-16 列号、消息。命令参数错误仍使用标准错误流。检查与分析不写文件。OpenAPI 沿用已有同步报告。

编译与发布共用配置读取、覆盖值和路径前缀校验。Studio 使用同一快照中的目录，开发与发布共用分段 URL 解码和目录索引。Brotli 依赖和流式对照测试归入编码子包，`node ../netbacli/scripts/test-ui.mjs .` 覆盖 Rust 工作区。

## 按页渲染与导航

复制[工作坊项目](workflow-example/)到空目录，运行 `netba ui build`、`netba ui serve`，打开打印的网址。日程和 404 页零脚本，计数器通过一个原生模块更新页面。

- 在 .nbhtml 的 YAML 头中设置 `render: ssg`，可选 `model: ../data/sessions.json`。模型为相对当前页、位于 src 内且不经过符号链接的 JSON 对象，大小受 maxBytes 限制。缺省为空对象。构建时执行条件与循环，转义输出。数据文件只作为依赖，修改后重建引用页。不要在公开内容中放入敏感数据。
- 省略 render 或指定 `render: ssr` 沿用[私有路由](serve-cli.zh-CN.md)和显式 base、manifest。只有这些页面进入 SSR 计划。静态托管显示预览。
- `render: csr` 生成静态页面骨架，要求有带 src 的模块脚本。通过自己的 JS 或 TS 读取数据并更新 DOM。模板仅使用静态 Page 参数，无自动水合。普通 HTML 行为不变。

使用 `section: home` 向工作台布局传递当前菜单项。正文可使用 `@Page.title` 等静态字段，布局属性用 `{{nb:description}}`。静态导航可引用源模板或输出的 .html，动态路由使用部署前缀下的公开地址。私有路由与上游地址不写入页面。

显式设置 base，确保任意深度的错误页都能加载资源。可在 pages/errors/ 放置 404.html、403.html、502.html、503.html、504.html。开发预览支持缺失页面，发布服务支持缺失页面和上游错误，保留状态码并禁用缓存。第三方静态主机需配置相应映射。新清单对显式模式增加可选 render 字段，原有模板默认值和 SSR 计划版本 2 保持不变。混合站点请配套升级构建和发布工具。

## 可选状态与异步数据

从 `@netba/ui/state` 导入 `createState(initial)`。通过 get 读取初值，set 替换值并同步通知，Object.is 相等时不通知。subscribe 接收回调及可选的 `{ signal }`，返回取消订阅函数。用原生事件表达操作，多个组件可共享同一个局部状态。卸载时调用 destroy，见[计数器](workflow-example/src/scripts/counter.ts)。

从 `@netba/ui/resource` 导入 `createResource(load, { maxAge: 30000 })`。read(key) 调用用户提供的 `load(key, { signal })`，同键合并进行中的请求，切换键取消旧请求。将 signal 传给适配器，并处理 Promise 拒绝和 AbortError。get 与 subscribe 提供 idle、loading、ready 和 error 状态。默认不缓存，maxAge 以毫秒设置最近一次成功结果的可复用时长。clear 取消并清空，destroy 释放资源。按视图隔离，权限变化时清空，避免保存凭据和敏感数据。用 textContent 和具备名称的 output 反馈结果。

OpenAPI 每页生成受管的 `scripts/generated/<slug>.types.d.ts`。可通过 `import type { Row, Operations } from './generated/projects.types.js'` 导入，用 `Operations['createProject']['body']` 约束提交参数。类型覆盖支持的扁平字段、必填、枚举、可空值及映射后的列表和详情，写操作返回值为 unknown。运行时仍需校验。类型文件不发布，手工修改后同步会提示冲突。

## 单页传输与增量编译

`netba ui analyze --json` 的 transfer 按页面列出 HTML 和去重资源 URL 的原始、Brotli、Gzip 字节，包含未压缩回退、延迟模块和显式额外文件。SSR 统计的是静态预览。外部资源、接口响应和响应头另计。

在 macOS arm64、Rust 1.100.0 上，`pnpm benchmark:compiler:rust` 的 200 页 SSG 单模型编辑中位数从 9.51 ms 降至 1.30 ms，5 次编辑后与全量构建的清单一致。只有依赖节点未变且最终打包哈希相同才复用结果。每代图额外保留的模板输出不超过 maxBytes，一次性构建不保留。

运行 `pnpm build` 和 `pnpm benchmark:workflow`。Chromium 141 在本地回环地址上用 5 个新上下文测得日程页中位加载时间 3.9 ms、正文 768 字节、零脚本。计数页 5.3 ms、正文 7,687 字节，其中 JS 443 字节。合成点击 1,000 次的同步分发和文本更新耗时 1.6 ms，不含绘制。部署环境需要单独实测。

## 本地开发与交付

将原生工具所在目录加入 PATH，在可写目录下执行以下命令。在检查前用 Ctrl+C 停止开发服务。

```sh
netba ui init site --template workshop
cd site
netba ui dev --reload
netba ui check
netba ui test --json
netba ui analyze
netba ui build --manifest
netba ui preview --check
netba ui release site-v1
netba ui preview --out-dir site-v1
```

打开终端打印的 /workshop/ 地址。默认开发响应保留产物原文。开启 `--reload` 只在开发 HTML 响应中加入外部模块。可见页面通过 GET 长轮询发送当前版本。相关改动成功发布时服务器立即响应，空闲时每 20 秒续订。重连时若已错过改动，服务器立即返回最新版本。不带版本的查询仍会立即返回。每页只跟踪自己的 HTML 和发布资源，包括共享资源和间接导入。只修改导航目标页面不会刷新当前页面或清空表单。仅样式变更时，先加载启用的同源外链样式，全部成功后再一起替换并确认版本。加载失败或超时会保留旧样式和旧版本，500 毫秒后重试。当前页面的其他依赖发生变化时刷新文档。构建失败保留上一次成功版本。页面隐藏时暂停。使用此选项时请在 base 下保留 `_netbaui/reload.js` 和 `_netbaui/revision` 路径。项目 CSP 可能限制模块或请求。更改监听地址要重启，更改 base 后请打开新网址。

仅修改 SSG 数据时会复用已编译的模板并重新渲染。若同一 JSON 还被该页作为资源引用，会同时重新处理资源。一次构建内连续使用同一份数据的页面可复用解析结果，构建结束即释放。

`test` 按页面渲染方式检查。SSG 检查代入模型后的最终 HTML，只检查实际输出的条件分支和循环内容。循环中重复的问题按源码位置合并，并指回原页面、布局或组件。SSR 在构建时没有请求数据，检查所有可能分支。CSR 只检查静态外壳，不执行脚本。检查会提示缺少语言、标题、移动端视口、图片替代文本、按钮、表单控件、链接名称以及使用过时元素等问题。NB7001 至 NB7007 和 NB7101 使该命令退出码为 1，使用 JSON 时也需读取 warnings。原有 check 行为不变。这些静态规则无法覆盖动态内容、所有可访问名称、对比度或浏览器特性，需要另测键盘、读屏和目标浏览器。

`test` 还会报告缺少标题或无障碍名称的 iframe（NB7009）和没有名称的空白折叠标题（NB7010）。这两项检查会跳过隐藏子树，`check` 和 `build` 的行为不变。

`preview` 是只读 [serve](serve-cli.zh-CN.md) 的别名。`release DIRECTORY` 从源码重新构建，在已存在的父目录下暂存并验证完整清单与文件，成功后安装到相对配置文件的**新目录**，保留 dist 和旧版。不要同时传入 --out-dir、--no-manifest 或监听参数。命令只生成本地版本。CI 中先运行 test，按版本区分目录。

- 静态托管时按 base 部署公开资源，配置[预压缩协商](compiler-rust.zh-CN.md)和错误页状态，保留清单供内部使用。
- 独立 SSR 使用 `netba ui release site-v1 --ssr netbaui.ssr.json`，然后运行 `netba ui serve --out-dir site-v1 --ssr netbaui.ssr.json`。保留站点清单，私有路由与上游环境变量留在服务端。验证不发出上游请求，切换流量前需实测动态路由。
- Rust 宿主可复用 [Cargo embed](compiler-rust.zh-CN.md)。[NetbaServer 示例](../compiler/examples/cargo/netbaserver.rs) 使用编译生成的资源表。在使用 NetbaServer 0.1、bytes 1 和 http 1 的宿主中复用示例 build.rs、web/ 与配置，将文件复制为 src/website.rs 并声明 `mod website;`。规划前调用 `registry.register(website::Website)?;`，为 website 实例设置 HTTP 或 HTTPS 端点。示例使用配套编译器生成的 `site::BASE` 和 `site::select_encoding`，在配置的 `base`（默认 `/`）下按 ASCII 路径精确处理 GET 与 HEAD。按请求选择可用的预压缩文件，设置 `Vary: Accept-Encoding`，无可用表示时返回 406，挂载路径之外返回 404。宿主管理访问策略和接口。动态渲染也可将私有 SSR 上游指向应用提供的 HTTP 接口。

同一台 macOS 主机清空 PATH，以绝对路径运行三页工作坊，预热一次、测量五次，含进程启动的中位数为 check 44.87 ms、test 45.01 ms、带清单的 build 44.88 ms、新目录 release 47.49 ms。

## 升级到 0.12.0

1. 保存源码、手写修改、旧产物和配套工具。当前为私有发行包。核对压缩包校验值后解压到新目录，保留可执行文件旁的 ui/。可选 Node 包与 CI 使用同一版。检查 `netba ui --version` 以及 NETBA_BIN 指向。
2. 普通 HTML、已有 CSS 类、控制器导入和项目配置可以继续使用。新增状态与请求模块按需引入。模板仍默认 SSR。早期使用 data-nb-ssr 占位符的项目需[迁移到 .nbhtml](ssr-templates.zh-CN.md)，私有路由独立保存，SSR 使用显式 base 和清单重建。
3. Rust 调用者用结构体字面量创建 PageRecord 时需补上 `render: None`。清单读取器需接受可选 render 字段。渲染计划保持 v2，私有路由保持 v1，Node 桥接协议保持 1 并校验包版本。工具、UI 或清单不匹配时请配套升级并重建，避免手改版本字段。
4. 共享新编辑器元数据前先升级团队和 CI 工具。若有批量配置，运行 `netba studio openapi --batch netbaui.openapi.json` 查看计划，检查新增声明和本地差异，确认后加 --write。遇到归属冲突时先保留手写代码，在源码项目中处理。手写适配器和页面独立维护，CI 使用 --check。
5. 运行 check、test、analyze 后发布到新目录，预览并验证导航与接口。回滚时使用整套旧工具、源码和产物。公开入口以 [API 清单](public-api.md) 为准，入口调整需同步兼容测试、清单审阅和迁移说明。

已用 NetbaServer 0.1 的 `4c4c414` 和锁定的 NetbaRuntime `7769724` 在回环地址验证可选宿主示例。GET / 和 HEAD /index.html 返回 200，未知路径返回 404，POST / 返回 405。未修改外部服务配置。

## 0.12.0 验收记录

本机为 macOS arm64、Rust 1.100.0，贡献者脚本使用 Node 24.22.3。其他平台的压缩包需在相应主机复核。

| 阶段 | 验证结果 |
| --- | --- |
| 工程 | Rust 默认和项目功能集通过。701 个兼容样例在精确与最简比较下零差异。基线 11 页及编码变体逐字节一致，清单只变更版本号 |
| 页面 | 混合站点验证共同前缀、动态数据、转义和错误状态。工作坊从零脚本日程跳转到单模块计数页 |
| 数据 | 状态嵌套更新、取消、缓存、异常、清理和文件保护通过，生成类型与包声明经过 TypeScript 检查 |
| Studio | Chromium 和 WebKit 验证拖放、键盘排序、响应式预览、源码编辑、历史与手改冲突 |
| 优化 | 增量结果与干净构建一致，Chromium 实际编码字节与逐页分析相符 |
| 交付 | 解压后清空 PATH 生成项目，工作坊通过测试、发布和预览校验。错误私有路由不会留下发布目录。Cargo 离线嵌入与可选宿主实测通过 |
| 兼容 | 0.11.1 工作台可用 0.12.0 重建并验证，版本混用会被拒绝。NodeNext、Bundler 均通过。独立消费验证复现 181 个文件，覆盖 24 个独立入口和 38 个控制器 |

命令见[开发指南](development.md)。[第二轮性能复核](native-performance.zh-CN.md)覆盖 macOS 上的 Chromium、WebKit 和 Linux 上的 Firefox。静态规则与浏览器自动化不涵盖真实读屏软件或全部硬件。

## NetbaServer

开发者可选择复测宿主集成。准备 Rust 测试所需的贡献者工具、已解压的原生包和可解析 Cargo 依赖的本地 NetbaServer 0.1 源码。在 NetbaUI 仓库根目录运行以下命令。

```sh
NETBA_BIN=/path/to/netba node scripts/review/netbaserver.mjs /path/to/netbaserver
```

脚本使用当前仓库的适配器示例和指定的原生编译器，在临时 Cargo 项目中嵌入澄川运维，核对 HTTP 实际长度，再让独立 SSR 服务请求回环地址上的 NetbaServer 测试接口。过程不连接生产服务。已有宿主需复制新版 `example/netbaserver.rs` 后重新编译。运行时通过共享的静态字节计算 GET 与 HEAD 长度，仅为 GET 发送正文。
