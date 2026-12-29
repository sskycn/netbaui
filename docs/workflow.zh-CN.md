# NetbaUI 前端开发流程

[English](workflow.md) · [原生 CLI](compiler-rust.zh-CN.md) · [Studio](dev-studio.zh-CN.md)

NetbaUI 是基于 Rust 和原生 Web 技术的一站式前端开发工具。使用者可以只引入 CSS，也可以独立加载浏览器模块，按需使用项目工具。应用负责提供接口、权限与业务逻辑。

## 主分支审核与分阶段验收清单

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

`src/` 独立提供 CSS、ES 模块和类型。Rust 核心负责 HTML、组合与组件展开。`project` 功能按需加入配置、依赖图、SWC 转换、分包、压缩和文件发布。`project/ssr` 负责模板计划，`serve` 只读取发布产物和外部私有路由。`dev/studio` 与 CLI 共用 OpenAPI 导入、生成与变更审阅。Node 入口保留兼容，生产构建可以直接使用原生工具包。

配置统一使用 `netbaui.config.json`，源码与输出分离。项目维护入口和业务适配器，生成器只管理独立文件。基线示例共 11 页，4 页零脚本。整站去重后原始 143,756 字节，Brotli 46,428 字节，Gzip 53,673 字节，含未压缩回退，不含清单。

## 项目报告

`check`、`analyze`、`build`、`compile` 支持 `--json`。成功时标准输出包含 `manifest`、`rebuilt`、`warnings`，项目失败时输出 `error` 并返回 1。诊断含错误码、级别、文件、从 1 开始的行号和 UTF-16 列号、消息。命令参数错误仍使用标准错误流。检查与分析不写文件。OpenAPI 沿用已有同步报告。

编译与发布共用配置读取、覆盖值和路径前缀校验。Studio 使用同一快照中的目录，开发与发布共用分段 URL 解码和目录索引。Brotli 依赖和流式对照测试归入编码子包，`pnpm test:compiler:project` 覆盖 Rust 工作区。

## 按页渲染与导航

复制[工作坊项目](workflow-example/)到空目录，运行 `netbaui-rs build`、`netbaui-rs serve`，打开打印的网址。日程和 404 页零脚本，计数器通过一个原生模块更新页面。

- 在 .nbhtml 的 YAML 头中设置 `render: ssg`，可选 `model: ../data/sessions.json`。模型为相对当前页、位于 src 内且不经过符号链接的 JSON 对象，大小受 maxBytes 限制。缺省为空对象。构建时执行条件与循环，转义输出。数据文件只作为依赖，修改后重建引用页。不要在公开内容中放入敏感数据。
- 省略 render 或指定 `render: ssr` 沿用[私有路由](serve-cli.zh-CN.md)和显式 base、manifest。只有这些页面进入 SSR 计划。静态托管显示预览。
- `render: csr` 生成静态页面骨架，要求有带 src 的模块脚本。通过自己的 JS 或 TS 读取数据并更新 DOM。模板仅使用静态 Page 参数，无自动水合。普通 HTML 行为不变。

正文可使用 `@Page.title` 等静态字段，布局属性用 `{{nb:description}}`。静态导航可引用源模板或输出的 .html，动态路由使用部署前缀下的公开地址。私有路由与上游地址不写入页面。

显式设置 base，确保任意深度的错误页都能加载资源。可在 pages/errors/ 放置 404.html、403.html、502.html、503.html、504.html。开发预览支持缺失页面，发布服务支持缺失页面和上游错误，保留状态码并禁用缓存。第三方静态主机需配置相应映射。新清单对显式模式增加可选 render 字段，原有模板默认值和 SSR 计划版本 2 保持不变。混合站点请配套升级构建和发布工具。

## 可选状态与异步数据

从 `@netba/ui/state` 导入 `createState(initial)`。通过 get 读取初值，set 替换值并同步通知，Object.is 相等时不通知。subscribe 接收回调及可选的 `{ signal }`，返回取消订阅函数。用原生事件表达操作，多个组件可共享同一个局部状态。卸载时调用 destroy，见[计数器](workflow-example/src/scripts/counter.ts)。

从 `@netba/ui/resource` 导入 `createResource(load, { maxAge: 30000 })`。read(key) 调用用户提供的 `load(key, { signal })`，同键合并进行中的请求，切换键取消旧请求。将 signal 传给适配器，并处理 Promise 拒绝和 AbortError。get 与 subscribe 提供 idle、loading、ready 和 error 状态。默认不缓存，maxAge 以毫秒设置最近一次成功结果的可复用时长。clear 取消并清空，destroy 释放资源。按视图隔离，权限变化时清空，避免保存凭据和敏感数据。用 textContent 和具备名称的 output 反馈结果。

OpenAPI 每页生成受管的 `scripts/generated/<slug>.types.d.ts`。可通过 `import type { Row, Operations } from './generated/projects.types.js'` 导入，用 `Operations['createProject']['body']` 约束提交参数。类型覆盖支持的扁平字段、必填、枚举、可空值及映射后的列表和详情，写操作返回值为 unknown。运行时仍需校验。类型文件不发布，手工修改后同步会提示冲突。

## 单页传输与增量编译

`netbaui-rs analyze --json` 的 transfer 按页面列出 HTML 和去重资源 URL 的原始、Brotli、Gzip 字节，包含未压缩回退、延迟模块和显式额外文件。SSR 统计的是静态预览。外部资源、接口响应和响应头另计。

在 macOS arm64、Rust 1.100.0 上，`pnpm benchmark:compiler:rust` 的 200 页 SSG 单模型编辑中位数从 9.51 ms 降至 1.30 ms，5 次编辑后与全量构建的清单一致。只有依赖节点未变且最终打包哈希相同才复用结果。每代图额外保留的模板输出不超过 maxBytes，一次性构建不保留。

运行 `pnpm build` 和 `pnpm benchmark:workflow`。Chromium 141 在本地回环地址上用 5 个新上下文测得日程页中位加载时间 3.5 ms、正文 768 字节、零脚本。计数页 4.4 ms、正文 7,690 字节，其中 JS 446 字节。合成点击 1,000 次的同步分发和文本更新耗时 1.6 ms，不含绘制。部署环境需要单独实测。
