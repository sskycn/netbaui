# NetbaUI Rust 编译器

[English](compiler-rust.md) · [项目配置](compiler.md) · [组件参考](compiler-components.md)

[原生 CLI](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/compiler/rust/src/main.rs) 可以构建 NetbaUI 发行包，也可以编译使用它的网站。SWC 处理 HTML、CSS、JavaScript 和 TypeScript。NetbaUI 编译器负责展开组件、解析资源依赖和发布静态文件。两种生产构建均无需 Node.js。浏览器直接使用 HTML、CSS 和原生 ES 模块，无需运行时加载器。

## 安装原生编译器

按**运行编译器的机器**选择系统和 CPU 架构，交叉编译 Rust 应用时也按构建机选择。在 NetbaUI 仓库中安装锁定的开发工具、rustup 管理的 Rust 1.100.0 和 tar，运行 `pnpm pack:compiler`。产物为 `artifacts/netbaui-rs-<版本>-<系统>-<架构>.tar.gz` 及同名的 `.sha256` 文件。CI 将 macOS、Linux x64 和 Windows x64 工具包及各平台文件摘要清单保留七天。

请配套使用 0.13.0 的 SWC 编译器、UI 资源和可选的 Node 包。Node 调用前会校验编译器版本与桥接协议。遇到 `NB5003` 时，请安装配套的工具，或清除过期的 `NETBAUI_RS` 设置后重启 Node。不同平台的私有 `.tgz` 包同名，请分目录存放。

在 Windows x64 上，将工具包和校验文件放在同一目录，打开 PowerShell 并执行以下命令。

```powershell
$archive = Get-Item netbaui-rs-*-win32-x64.tar.gz
$sha = (Get-Content "$($archive.FullName).sha256").Split(' ')[0]
if ((Get-FileHash $archive).Hash -ne $sha) { throw 'Archive digest mismatch' }
tar -xzf $archive.FullName
Set-Location netbaui-rs-*-win32-x64/example
$env:NETBAUI_RS = (Resolve-Path ../netbaui-rs.exe).Path
& $env:NETBAUI_RS build --manifest
```

将一个工具包及其校验文件放在同一目录中，校验后运行内置示例。macOS 可将 `sha256sum -c` 换成 `shasum -a 256 -c`。

```sh
sha256sum -c netbaui-rs-*.tar.gz.sha256
tar -xzf netbaui-rs-*.tar.gz
cd netbaui-rs-*/example
export NETBAUI_RS="$PWD/../netbaui-rs"
"$NETBAUI_RS" check
"$NETBAUI_RS" build --manifest --max-compress
```

保留可执行文件和同级的 `ui/` 目录。使用工具包构建静态站点无需安装 Node 或 Cargo，部署时只需 `dist/` 内的资源。Linux 版本可能依赖构建机的系统库，请在实际使用的构建环境中验证。

## 离线升级生成项目

离线升级需要安装 [Netba Studio](https://github.com/sskycn/NetbaStudio)。

在可信项目的副本中运行候选原生包，先保留旧包、源码备份和已验证的发布目录。暂停其他写入。配置路径自定义时，每一步都传入同一个 `--config FILE`。

```sh
netbastudio upgrade --json
netbastudio upgrade --write --expect "$PLAN_HASH" --json
netbastudio upgrade --check
netbaui-rs test
```

第一步读取版本 1 的 Studio 已存映射，在临时副本重新生成接口页面，报告文件名和摘要。核对后将这次的 `planHash` 填入 `PLAN_HASH`。没有已存接口页时仅检查项目。命令不下载接口文档、调用业务接口或安装新包。修改接口契约时另用 [OpenAPI 同步](https://github.com/sskycn/NetbaStudio/blob/main/docs/openapi-cli.zh-CN.md)。`--check` 在无变化时返回 0，有待写入变更时返回 2，出错时返回 1。

可变更范围限于生成文件和 `.netbaui/studio.json`。手改冲突、缺少项目维护的入口、路径不安全或计划过期都会阻止写入。写入后检查失败会尝试恢复之前的内容，并报告并发修改。保存写入结果中的 `backup` 编号。`.netbaui/upgrades/` 含旧项目配置和发生变化的生成源码，请保存在本地并排除在提交和部署之外。单次序列化后的完整备份上限为 4 MiB，暂存支持最多 128 MiB 常规源码文件。另存独立备份以应对中断或磁盘故障。

```sh
netbastudio upgrade --rollback "$BACKUP_ID" --json
netbastudio upgrade --rollback "$BACKUP_ID" --write --expect "$RESTORE_HASH"
```

使用候选原生包，将回滚预览返回的**新** `planHash` 填入 `RESTORE_HASH`。回滚核对备份摘要、当前配置和每个受影响文件，恢复原始字节，仅移除本次升级新增且内容未变的文件，保留备份供复核。有冲突时手工合并。恢复后用旧包复验。此命令保留已安装的编译器、线上部署和手写适配器。参见[历史版本验证](workflow-increments.zh-CN.md)。

## 使用 Rust 完成构建

在 NetbaUI 仓库根目录构建可执行文件，生成 UI 发行包，再编译示例站点。

```sh
rustup toolchain install 1.100.0 --profile minimal
cargo +1.100.0 build --locked --release --manifest-path compiler/rust/Cargo.toml --features project --bin netbaui-rs
compiler/rust/target/release/netbaui-rs dist
compiler/rust/target/release/netbaui-rs build --ui-root . --config compiler/examples/netbaui.config.json --manifest --out-dir ../../test-results/rust-site
```

- `dist` 读取当前仓库的 `src/`，向 `dist/` 写入 CSS、可独立使用的脚本包、按模块组织的 ES 文件和 TypeScript 声明。默认报告原始、Brotli 和 Gzip 体积。`dist --manifest` 改为向标准输出写入 JSON，将本次构建的 CSS 和 JS 文件相对于 `dist/` 的路径映射到 SHA-256 摘要。工具包仅收录这份清单中的运行时文件。项目构建时按需选择的 UI 样式模块已按[导入顺序](../src/netbaui.css)嵌入可执行文件。修改这些源码后请重新编译可执行文件并运行 `dist`。
- 如需独立使用，复制可执行文件，在它旁边创建 `ui/` 目录，放入同一源码版本的 `package.json` 和 `dist/`。也可以通过 `--ui-root DIR` 指向包含这两项的目录。编译器会按 `--version` 显示的 UI 版本进行校验，并读取本地导出配置。
- [npm 打包流程](development.md)也会准备对应平台的可执行文件。JavaScript API 通过它调用 Rust。部署时只需将站点产物交给静态服务器，或嵌入其他程序。

### 创建项目与本地预览

将独立安装的可执行文件加入搜索路径后，在空目录中执行以下命令。

```sh
netbaui-rs init
netbaui-rs dev --base /demo/
```

`init` 会创建 `netbaui.config.json` 和 `src/pages/index.html`，已有配置文件或 `src` 时会拒绝覆盖。打开[本地预览](http://127.0.0.1:4177/demo/)，编辑页面，构建成功后刷新浏览器。`dev` 默认直接提供输出文件并禁用缓存。[`dev --reload`](workflow.zh-CN.md#本地开发与交付) 可自动更新样式和刷新页面，仅适合本地开发。更改 `--host` 或 `--port` 后需要重启。

使用 `netbaui-rs init my-app --template shell` 创建[空白工作台](app-shell.zh-CN.md#从空白工作台开始)，进入 `my-app` 后运行 `netbaui-rs dev`。需要[九页后台示例](app-shell.zh-CN.md#创建后台项目)时，使用 `netbaui-rs init my-admin --template admin`。省略目录参数时会在当前目录创建。可执行文件内置了两套模板的源码和各自的接入指南 `APP-SHELL.md`。使用 `--template workshop` 可创建 SSG 和 CSR 混合示例。检查、预览和构建需要配套的 UI 发行包。

[Netba Studio](https://github.com/sskycn/NetbaStudio) 已拆分为独立项目。使用 `netbastudio dev` 进行可视化设计。仅使用框架时，`netbaui-rs dev` 仍可构建并预览。兼容旧命令时，将环境变量 `NETBASTUDIO_BIN` 设为配套可执行文件的绝对路径，或把它与 netbaui-rs 放在同一目录并保留匹配的 ui/。此时 dev、studio、openapi、upgrade、content、publish 会转交给独立版。`dev --no-studio` 始终只启动应用预览。参阅 [Rust SDK](sdk.md)。

运行 [`netbastudio openapi api.yaml --menu`](https://github.com/sskycn/NetbaStudio/blob/main/docs/openapi-cli.zh-CN.md) 预览批量生成的页面、菜单和请求。加 `--write` 同步，或加 `--check --json` 在 CI 检查变更。原生 CLI 可直接处理本地文件和 HTTP(S) 地址，无需 Node.js 或开发服务器。

执行 `netbaui-rs build --manifest` 后，用 [`netbaui-rs serve`](serve-cli.zh-CN.md) 提供静态服务，不监听源码变化，也不启动 Studio。加 `--ssr netbaui.ssr.json` 即可按请求渲染 [`.nbhtml` 模板](ssr-templates.zh-CN.md)。部署只需可执行文件和站点产物。可选的路由文件放在发布目录外。

已有服务器时可以用 `watch` 监听并重新构建。两条命令都会跟踪源码和配置文件的变化。构建出错后，修复输入并重新保存即可。用其他进程写入同一个输出目录前，请按 Ctrl+C 停止监听。

```sh
netbaui-rs check
netbaui-rs analyze
netbaui-rs build --manifest --analyze
netbaui-rs build --analyze --json > build-report.json
netbaui-rs compile src/pages/index.html -o preview/index.html
```

`check` 和 `analyze` 会校验输出计划和文件归属，不写入文件。`analyze` 还会报告依赖、组件使用情况、无脚本页面和产物体积。`build` 从 `src/pages/` 发现 `.html`、`.htm` 和 `.nbhtml` 页面，并在 `dist/` 中保留其目录结构。单个静态入口及其依赖可以用 `compile` 编译。使用模板或跨页链接的站点请用 `build`。SSR 模板要求显式指定 `base` 并开启清单。其他模式见[按页渲染](workflow.zh-CN.md#按页渲染与导航)。

`build --analyze` 会发布站点并输出终端摘要。为展示决策，即使重启后输入未变也会重新规划。测量重启耗时请用普通 `build`。报告保存在源码目录和输出目录之外，公开清单格式保持不变。

加上 `--json` 后，常规报告会增加每页含懒加载资源的 `transfer` 和以下 `analysis` 数据。

- `dependencies` 包含页面输入及本地资源依赖，脚本使用移除类型后的 JS 路径。`css` 列出最终样式表的使用页面。
- `decisions` 记录组件裁剪、回退、私有名称、CSS、内联试算和预加载的对象、动作和原因。`constants` 统计表达式替换次数，`privateNames` 统计名称映射数。
- `cache.hitRate` 为本次构建中资源查找的复用比例，`restoredEncodings` 单独统计从磁盘恢复的编码对数。`stagesMs` 给出从发现页面到发布的各阶段耗时，编码试算计入发起试算的阶段。
- `scriptBytesSaved` 比较链接前去重的已转换模块与最终 JS 字节数。`encodingBytesSaved` 比较已发布压缩副本与原件。版本间对照见[相同输入的发行包测量](graph-packing.md)。

`--config` 和 `--ui-root` 相对于命令执行目录。`src`、`outDir`、单文件输入和 `-o` 等项目路径相对于配置文件所在目录。`pages`、`layouts`、`components`、`assets` 以及 `extra` 中的路径相对于 `src`。请将源码和输出放在互不重叠的目录中。

### 减少传输体积

| 默认设置 | HTML | CSS | JS | 代码压缩 | 静态预压缩 |
| --- | --- | --- | --- | --- | --- |
| `dev`、`watch`、`embed`、`Project::open` | `readable` | `full` | `modules` | 关闭 | 关闭 |
| `--optimize` | `compact` | `shared` | `modules` | 开启 | 关闭 |
| `--max-compress` | `minimal` | `shared` | `shared` | 开启 | 开启 |

`build`、`check`、`analyze`、`compile` 和 `Project::production` 在未指定 `optimize` 和 `maxCompress` 时自动启用 `maxCompress: true`。只要显式设置其中任一项，即使值为 `false`，也不会自动套用该预设。CLI 参数优先于同名 JSON 设置。预设只填充未指定的字段。例如，仅传入 `--no-minify` 会保留 HTML 模式、资源共享与预压缩设置。

```sh
netbaui-rs build --no-precompress
netbaui-rs build --no-max-compress --no-optimize --out-dir readable
netbaui-rs dev --max-compress
```

- 在最大压缩、代码压缩和**最简 HTML** 同时启用时，[SWC 输出器](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/compiler/rust/src/project/markup.rs)直接处理展开后的树，精简符合条件的标记、内联脚本和样式，不统一折叠文本空白。遇到模板、预格式化文本、外部命名空间、事件处理属性、CSP 元数据、nonce 或 integrity 属性，或接近字节上限时，可能回退到兼容输出方式。若通过 HTTP 响应头配置 CSP 哈希，请基于最终产物计算。只编译可信 HTML 源码。
- **公开名称** 包括显式私有前缀之外的手写 ID、公开的 `nb-` 类、`--nb-` 变量、入口导出和应用属性名，编译器会保留这些名称。在单个独立静态页面中，若作者代码无法观察编译器生成的 ID，则可缩短这些 ID 并同步更新其引用。
- 页面没有交互、脚本、配置模块或显式请求的 JS 时，可实现**零 JS 输出**。开启自动绑定时，交互绑定计划相同的页面可以复用初始化模块。设置 `manual: true` 后由应用自行初始化。

### 选择样式策略

0.13.0 的自动 CSS 分组允许纯静态页引用本地样式表。外部样式仍能选中原 ID。存在脚本或事件属性时保留保守分析。参见[后台冷加载实测](audit-0.12.0.zh-CN.md#冷加载实测)。

`--css-mode full` 使用发行包的完整样式表。`page` 按类名前缀所属的组件和交互选择样式模块，选择结果相同的页面共用一个文件。`shared` 合并多个页面需要的样式模块。单文件编译只考虑当前入口。

启用最大压缩且未显式指定 `cssMode` 时，[打包器](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/compiler/rust/src/project/pack.rs)会估算每页独立冷启动一次、再共享缓存访问全站一次的总成本。开启预压缩时使用 Brotli 和 Gzip 的实际响应体积，关闭时使用快速 Gzip 估算。静态页可以独立使用较小的样式表，交互页无需包含静态页独有的类。如果冷加载节省的字节不足以抵消新增样式表的成本，编译器还会评估精简后的合并样式表。成本相同时优先共享。显式指定 `--css-mode shared` 可强制合并并关闭自动控制器分析。

[控制器分析](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/compiler/rust/src/project/controllers.rs)复用共享 JS 模式中已有的模块语法树。它只识别有限的本地初始化代码，包括具名控制器导入、字面量数据、简单的渲染回调和可识别 DOM 元素的类名操作。`className`、`setAttribute("class", …)` 和 `classList` 可使用字符串常量、拼接、条件分支与模板字符串。每个表达式最多展开 32 种结果，每种最多 4,096 个 UTF-8 字节。遇到未知类名、展开参数或超限组合时保留常规样式表。编译器会核对内置 UI 模块摘要和发行包样式表，保留交互后才会出现的类与所有公开 CSS 变量。外部或内联脚本、无法跟踪的 DOM 修改、无法识别的回调、已修改的 UI 模块及不支持的模块图都会沿用原有回退策略。修改已审查的 UI 源码后请重新构建 CLI，扩展分析范围前请检查动态类名的构造方式。

其余情况下，遇到动态标记、脚本和未知类名系列时，[样式选择器](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/compiler/rust/src/project/styles.rs)会回退到完整 CSS。如果能确定运行时生成的**全部**类名，可以通过 JSON 声明额外的样式组，例如 `"styles": ["advanced", "data"]`。遇到未知静态类名系列时仍使用完整样式表。当共用同一份按需样式表的每个页面都能确定静态类名集合时，最大压缩模式可以移除无法匹配的选择器和未使用的设计变量依赖。修改样式组声明后请验证交互状态和主题。

混合站点采用自动 CSS 分组时，常规样式表保留 `styles` 声明的模块。打包器仍可按已验证的无脚本页面的标记单独生成较小的样式表。显式指定 `cssMode` 或给全静态站点声明模块时，沿用原有策略。

### 跨页面共享 JavaScript

使用外部 `<script type="module" src="…">` 入口、带扩展名的相对导入和已公开的 `@netba/ui/<entry>` 导出。静态导入、重新导出和字符串字面量形式的 `import()` 都会进入依赖图。动态导入保留按需加载行为。应用脚本可以通过 `@netba/options` 导入生成的页面配置。用 `modules` 指定额外的 UI 入口，用 `extra` 指定其他源码文件，包括编译器无法推断的运行时路径。显式指定这些文件会生成相应产物，不会添加脚本标签。

分析 `.ts` 和 `.mts` 的依赖前，SWC 会先移除类型及纯类型导入。例如，在 `src/pages/index.html` 中添加 `<script type="module" src="../scripts/app.ts"></script>`，并创建以下两个文件。

```ts
// src/scripts/app.ts
import { label } from "./label.mts";
document.title = label;

// src/scripts/label.mts
export const label: string = "Plots";
```

公开入口会输出为 `scripts/app.js`。已解析的 TypeScript 导入会改用 JavaScript URL。`app.ts` 和 `app.js` 等文件若产生相同输出路径，编译器会报错。请单独运行类型检查。编译器面向浏览器 ES 模块，不提供通用 npm 解析、CommonJS 转换或框架加载器。

`--js-mode modules` 在 URL 和 TypeScript 转换后保留各个模块的路径。`shared` 模式下，[链接器](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/compiler/rust/src/project/chunks.rs)根据各模块的使用入口和执行顺序合并兼容的模块。SWC 可以进行多轮常量折叠、函数内联、死代码消除和内部标识符缩短。消除死代码后，链接器会检查优化后的语法树中仍然存在的动态导入，移除不可达的私有分块，同时保留增量更新需要的源文件依赖。私有分块使用内容哈希命名，请与公开入口一起部署。

压缩模式下，即使入口不同，只要使用私有辅助模块的页面集合完全一致，且这些模块初始化时没有可观察的副作用，就可以合并分块。每个懒加载入口单独计入访问集合。链接器会再次核对各入口的执行顺序和导出边界。页面引用的入口组合发生变化时，增量构建会重新计算分包方案。

若多个入口连续导入两个私有分块，且第二个分块首先导入第一个，链接器可以通过第二个分块转发第一个分块的实时绑定。链接器会限制新增导入和导出的数量，避免共享分块膨胀。私有分块的多项导出还可以直接使用 SWC 缩短后的局部名，后续导入会同步更新。单项导出保留稳定的短别名，公开入口和懒加载入口保留原有导出名。

当链接器无法保证模块行为一致时，会保留模块边界，例如静态循环导入、`import.meta`、顶层 `await`、动态拼接的导入路径和依赖 URL 身份的引用。压缩构建会保留有 URL 身份约束或完整性保护的模块及其导入方的路径，将它们的直接依赖视为公开入口，再单独重试其余互不连通的模块组，可读构建回退时沿用已有的模块布局。动态拼接的路径仍需显式声明相应资源。

最大压缩可在显式 HTML `head` 末尾加入 `<link rel="modulepreload">`。对于普通本地模块入口，只沿静态导入关系按预估传输成本选择私有共享分块，每个至少 2 KiB，最多四个。动态导入仍按需加载。含生成的初始化脚本、导入映射、已有模块预加载、受保护或带额外属性脚本的页面以及 `.nbhtml` 模板会跳过。需要自行控制时可手写模块预加载或使用 `--js-mode modules`。请同时测量目标网络下的首次内容绘制和加载时间。

在共享、压缩的 JS 中，使用已有 HTML 表单的 `createFormPage` 可以省去字段生成代码。所有调用都必须使用可静态分析的字面量配置，且不提供 `form.fields`。编译器会核对相关 UI 模块。工厂暴露、配置不明或渲染器有其他使用方时保留通用实现。单独导入组件依然支持两种模式。

### 组件功能裁剪和私有名称压缩

共享压缩模式会检查 SWC 绑定、直接调用、实例方法和向具名导入函数传递一层的 Table 工厂。编译器可识别生成的配置和列表页内嵌表格，合并同一实现所有使用方的需求。懒加载命名空间、实例逃逸或未知选项会保留受影响的组件。`setDataSource` 保留数据源切换，仍可删除未使用的选择和工具栏逻辑。列定义不确定时保留排序和过滤。无自定义规则的 Form 保留原生校验。本地 Select 可省去远程查询。独立公开入口保留完整 API。

编译器先比对已审查模块的摘要。Table、Form、Select、choices 和 form-page 的注释或空白变化后，还会比较 SWC 语法树。可执行代码变化、依赖未经验证或初始化结构不匹配时保留相关实现。更改已审查的组件后，请重新构建 CLI 并验证裁剪和回退路径。

在无环模块中，链接器通过具名转导出、算术、比较、模板、条件表达式和先前的初始化结果传播常量。仅接受绝对值不超过最大安全整数且非负零的有限数值，以及不超过 128 个 UTF-8 字节的字符串。对于未逃逸对象和稠密数组，可解析自有原始值属性、数组下标和对象解构。遇到写入、别名、未知键、访问器、公开对象或可观察的迭代时保留相应读取。仅替换来自先前模块的值。私有叶子模块无初始化副作用且绑定不再使用时才会省去请求。

在每个参与页面的标准模式 HTML 根元素上声明 `data-nb-private="local-"`。用连字符结尾的小写前缀标记私有类、ID 和 CSS 变量，避开 `nb-` 和外部访问的锚点。在最大压缩、自动样式和共享 JS 模式下，同前缀的页面、多份本地样式及简单模块脚本共享一套映射。编译器联动更新标签、ARIA 引用、可解析的页内和跨页片段、选择器与 `var()` 引用，支持 `@media`、`@supports` 和 `@layer`。

可以用字面量调用 `document.getElementById`、`querySelector` 和 `querySelectorAll`，使用简单类和 ID 选择器、局部常量及字面量 `classList` 操作。组外页面指向组内的链接、未标记页面复用资源、受保护标记、CSS 属性选择器、导入、模板或未知脚本都可能阻止这组名称缩短。请确保外部代码不依赖这些私有名称。其他前缀仍可独立优化。

```html
<!doctype html>
<html data-nb-private="local-">
<head><title>搜索</title><link rel="stylesheet" href="../search.css"></head>
<body><label for="local-query">搜索</label><input class="local-field" id="local-query"></body>
</html>
```

把文档放在 `src/pages/index.html`，在 `src/search.css` 中写入 `.local-field { --local-accent: #235; color: var(--local-accent) }`。

### 静态资源与 HTTP 部署

编译器也会追踪 `<link imagesrcset>`、`<object data>` 和 ES 模块中的 `new URL("../images/icon.png", import.meta.url)`，并保留查询串与片段。仅识别全局 `URL`、确定的模块基址和带扩展名的相对资源字面量。无法静态发现的动态路径及 Worker 入口可列入 `extra`。

HTML 相对资源路径以声明它的源文件为基准，包括布局和片段文件。编译器跟踪支持的 `srcset` 候选、外部 CSS 的 `@import` 和 `url()` 引用、图片和字体。外部 URL 和以根目录开头的 URL 不纳入本地依赖图。

受支持的内联 `<script type="module">` 导入、`<style>` 和 `style` 属性中的相对依赖同样以声明它们的源文件为基准。页面含有 CSP `<meta>`、`nonce` 或 `integrity` 属性时，编译器会跳过整页的内联依赖重写。此时请按发布后的页面路径编写引用，并用 `extra` 包含仅由这些引用使用的文件。带有 `integrity` 的本地模块和样式表保留原始字节，请为此类引用提供浏览器能够直接使用的文件。

最大压缩模式可在静态 HTML 中复用内容相同且 URL 不可观察的图片。响应式图片、链接、动态标记和依赖原始 URL 的引用可能阻止重写。SVG 保留原目录，确保相对引用仍然有效。CSS、下载链接、响应式候选或模块如果仍引用某个 URL，打包器会保留该路径。检查 `src` 或使用 `attr()` 的样式表会保护对应页面的图片 URL。发布前校验页面链接、必需资源、脚本入口和待写入文件，缺少依赖时在安装前停止。

图片检测读取 PNG 首个图像数据块之前的块头、GIF 帧描述和子块长度、WebP 容器头及 AVIF 文件类型框。监听构建按内容摘要和媒体类型缓存判断结果。无法识别的头部和已知动画保留外链。检测不执行完整图片解码。

仅在服务器的 CSP 允许使用 `data:` 图片时，才在 JSON 中设置 `"inlineAssets": true`。默认保留独立的图片文件。启用后，编译器会在符合条件的静态页面上考虑内联不超过 4 KiB、无外部依赖且未共享的位图，比较内联前后压缩 HTML 的体积变化与节省的图片字节和预估请求开销。

整组图片内联收益不足时，按从小到大的顺序最多单独试算四张。模型为每种编码的额外请求估算 96 字节开销，并考虑重复访问时可复用外部文件。JS 分组仍取决于共享可达性与执行顺序。试算次数有限，不能保证全局最小。

`--precompress` 先尝试 Brotli 11 级。输入不超过 2 KiB、达到 64 KiB 或重复率很高时，还会尝试 10 级。短文件可以试算另一种字面量上下文模型，不超过 512 字节时还会尝试 4 级。Gzip 对 2 KiB 至不足 64 KiB 的输入比较 9 级和 7 级，其他输入使用 9 级。每种编码保留本次试算中最小的结果。不同编译器版本之间，单个文件可能变大或变小。

每种编码只有在小于原文件时才写出同名 `.br` 或 `.gz` 文件。支持 HTML、CSS、JS、JSON、SVG、文本、XML、Web 应用清单和 Wasm。服务器自行编码，或需要减少构建时间和磁盘占用时，可使用 `--no-precompress`。此时编译器以快速 Gzip 估算比较不同的打包方案，不写入预压缩文件。

多核环境下，编译器最多启用一个额外线程，处理相互独立的 JS 分块或大批未命中缓存的编码任务。JS 依赖的最终 URL 确定后才处理引用它们的分块。主线程编码小于 64 KiB 的输入时，辅助线程可以同时处理不超过 8 KiB 的输入。更大的输入逐个编码，限制工作缓冲区占用的峰值内存。小型站点和单核环境可以按顺序执行相同的处理步骤。

新进程还会尝试复用上次多页构建同时生成的 Brotli 和 Gzip。现有归属文件中的可选 `encoder` 标识组合了目标平台、依赖锁文件和编码器实现。只有项目归属、输入内容摘要和两个变体的摘要均匹配，并且两个文件经限量解压后与新输入逐字节相同，才会复用。仍会检查每个目标文件是否被外部改写。旧记录或缺失的变体触发重新压缩。单文件编译及 `--no-precompress` 不使用此缓存。不会额外写入语法树、模型数据或新缓存文件。

成本模型对 Gzip 与 Brotli 等权计价，每次额外 HTTP 交互估算 96 字节。分离样式表时计入跨页访问多一次缓存未命中的开销。图片内联按两次首次访问和一次外部图片已缓存的重复访问估算。实际请求头和访问频率由部署环境决定。

### 深度校验发布产物

```sh
netbaui-rs build --manifest
netbaui-rs check --deep --manifest --json
```

使用相同的项目、UI 发行文件和构建选项。此命令只读，跳过跨进程缓存，重新计算输出，逐字节比对受管理的文件并解压核验每份压缩副本。有归属记录时也会核对受管理路径及摘要。随后重新解析已比对的最终 HTML、内联样式和脚本、CSS 与 JS，核对静态依赖和页面清单。无公开清单也能运行。动态路径、外部站点和后端响应需要另测。发现文件缺失或不一致时返回失败，保留原文件。首次构建前仍可执行普通 `check`。Rust 可调用 `Project::production(options)?.verify()?`。

### 跨进程复用编译依赖图

缓存命中时用共用的 64 KiB 缓冲区分块核对文件摘要，发布时也分块比对原文件。校验覆盖空文件、追加、截短及末字节变化。解析、链接、生成新资源和读取公开清单时仍可能需要整个文件。

无警告的完整项目构建可在现有输出归属文件中保存私有 `graph`。它记录页面依赖、链接后的模块关系、输入及输出摘要。使用 `--manifest` 时从校验过的构建清单读取页面索引，否则索引仅存于私有状态文件。状态文件不额外保存应用脚本、模型值或语法树。

引用 `@netba/options` 的脚本也记录原始输入摘要，各页独立解析选项。源文件变化或新增冲突使用者时重新验证。参见[打包对照测试](packing-review.zh-CN.md)。

连续执行两次 `netbaui-rs build --json`。第二次 `rebuilt` 为空表示编译器已核对配置、编译器构建版本、页面入口、源码、UI 输入和受管产物。即使时间戳相同也会重新读取并核对内容摘要。只修改页面时，只要模块输入顺序和加载分组等条件一致，仍可复用链接后的 JavaScript。编译器变化、图不兼容、上下文依赖不完整或文件缺失时，回到正常编译及文件归属检查。

`check` 和 `analyze` 可读取验证后的结果。`test` 始终重建语法树与源码位置。单文件编译不使用该图。开发服务继续使用内存依赖图。请保管私有状态文件并与其输出目录配套使用。需要做全量对比时可指定新的同级输出目录。

增量编译按源文件内容复用编码结果和摘要。发生替换时，额外缓存上一轮至多 16 项、总计不超过 64 KiB 的压缩数据，供下一次成功的增量构建使用。关闭预压缩时，内容未变的候选资源会复用 Gzip 体积估算。Unix 上会核对源码树以外的 UI 输入，包括完整样式表。每个常规文件单独检查，共用的父目录每轮只解析一次。文件状态变化或文件系统无法可靠区分修改时，会重新读取内容。

每次发布都会重新读取输出所有权文件。只有其内容仍与上次发布一致、输出路径集合也完全相同时，才复用已验证的文件名和排序。每个输出路径仍会接受检查，覆盖或移除文件前还会核对原始字节。在支持相应操作的 macOS 和 Linux 文件系统上，首次发布到尚不存在的目录时，可以整体重命名暂存目录。只替换少量现有文件时，可以在输出目录旁暂存新文件，逐个原子交换，保留旧文件用于回滚。其他环境沿用原有的暂存与重命名流程。所有权文件最后安装。

仅需最终报告的 Rust 工具可调用 `project.build_once(BuildRequest::Full)`。它消耗项目实例，在最终预压缩前释放临时语法树。CLI 的单次构建命令采用这条路径。需要复用依赖图处理后续编辑时，继续使用 `project.build(request)`。

- 原文件和预压缩版本一起部署。保留原 URL 和 MIME 类型，依据 `Accept-Encoding` 协商。编码后的响应发送 `Content-Encoding: br` 或 `Content-Encoding: gzip`，所有版本均发送 `Vary: Accept-Encoding`。客户端允许原始编码时可回退到原文件。
- 对 HTML、入口脚本、共享样式和初始化模块等稳定 URL 启用缓存再验证。初始化模块名可由绑定计划决定，即使链接后字节变化，名称也可能保持不变。仅对根据最终内容寻址的文件使用不可变缓存。
- `--manifest` 输出 `netbaui-manifest.json`，记录各页依赖、资源引入原因、文件哈希和体积。`files` 和 `totals` 对原文件只计一次。`brotli` 和 `gzip` 分别列出体积更小的编码版本。统计不包含清单自身。可达资源包含延迟加载的依赖，实际导航、请求和缓存情况请在浏览器中测量。

## 将站点嵌入 Rust 应用

在上面的示例目录运行 `cargo run --locked --offline -- index.html`。[构建脚本](../compiler/examples/cargo/build.rs) 会调用 `netbaui-rs embed --config netbaui.config.json`，沿用 Cargo 提供的 `OUT_DIR`。脚本优先使用 `NETBAUI_RS` 指定的路径，未设置时从 `PATH` 查找。将脚本、配置和 `web/` 目录复制到应用即可，无需新增 Cargo 依赖。

`embed` 使用 `Project::open` 的默认设置。示例配置显式开启 `optimize` 和 `precompress`。如需在发布构建中启用最大压缩，请在构建脚本的 `embed` 命令中加入 `--max-compress`，或在对应的项目配置中设置 `"maxCompress": true`。Cargo 的 `--release` 参数本身不会更改站点预设。

```rust
mod site {
    include!(concat!(env!("OUT_DIR"), "/netbaui.rs"));
}

fn main() {
    let page = site::get("index.html").expect("missing page");
    println!("{} ({} bytes)", page.content_type, page.bytes.len());
    for (name, variant) in [("br", page.brotli), ("gzip", page.gzip)] {
        if let Some(bytes) = variant {
            println!("{name} ({} bytes)", bytes.len());
        }
    }
}
```

`embed` 将项目输出重定向到 `OUT_DIR/netbaui-site`，不接受 `--out-dir`。此目录、相邻的构建状态文件和 `OUT_DIR/netbaui.rs` 由编译器维护。Cargo 跟踪编译器、已有配置、源码树、UI 元数据和发行资源。建议从首次构建开始显式指定配置文件。编译出错会让 Cargo 构建失败，并保留上次成功生成的资源表。

`site::ASSETS` 按 Rust 字符串顺序列出所有公开原件。`site::get` 接收已解码的站点相对路径，省略开头的斜杠、查询串和片段。未命中返回 `None`。构建元数据和压缩副本均无独立条目。每个 `Asset` 提供 `path`、`content_type`、`bytes` 和分别可选的 `brotli`、`gzip` 字节。未知媒体类型按 `application/octet-stream` 处理。应用负责基础路径、首页路由、内容协商和错误响应。按上文的 HTTP 部署说明选择客户端接受且存在的编码。嵌入额外的编码版本会增加二进制体积。只需原文件时请关闭 `precompress`。

## 调用 Rust 库

在与 NetbaUI 仓库并列的 Rust 应用中添加[本地依赖](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/compiler/rust/src/lib.rs)，按实际目录调整路径。在 `build.rs` 中调用时请使用 `[build-dependencies]`。

```toml
[dependencies]
netbaui-compiler = { path = "../netbaui/compiler/rust" }
```

```rust
use netbaui_compiler::{Diagnostic, HtmlOptions, compile_html};

fn main() -> Result<(), Diagnostic> {
    let page = compile_html("<nb-button>Save</nb-button>", &HtmlOptions::default())?;
    assert_eq!(page.html, r#"<button type="button" class="nb-button">Save</button>"#);
    Ok(())
}
```

`compile_html` 接受内存中的文档或片段，返回 HTML、交互操作、有序配置项和警告。它不注入资源、不执行脚本，也不写入文件。通过 `cwd` 和 `filename` 指定引用解析和诊断定位的基准，默认为当前目录和 `index.html`。被引用的文件必须存在。行号和以 UTF-16 计数的列号均从 1 开始。默认上限为 32 层和 8 MiB。默认启用严格检查和 `HtmlMode::Readable`。设置 `strict: false` 后，编译器会保留未知组件并给出警告。

### 增量构建

在依赖项中添加 `features = ["project"]` 即可使用[项目 API](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/compiler/rust/src/project/mod.rs)。生成 `dist/` 后，以 NetbaUI 仓库根目录为工作目录运行以下示例。

```rust
use netbaui_compiler::{BuildRequest, Diagnostic, Project, ProjectOptions};

fn main() -> Result<(), Diagnostic> {
    let mut options = ProjectOptions {
        config: Some("compiler/examples/netbaui.config.json".into()),
        ui_root: Some(".".into()),
        ..Default::default()
    };
    options.overrides.insert("outDir".into(), "../../test-results/rust-api".into());
    let mut project = Project::production(options)?;
    project.build(BuildRequest::Full)?;
    let report = project.build(BuildRequest::Changed(vec!["layouts/navigation.html".into()]))?;
    println!("{:?}", report.rebuilt);
    Ok(())
}
```

复用同一个 `Project` 实例。传入上次发布成功以来的全部变更路径，路径相对于 `src`。重命名时需同时传入新旧路径。变更列表不完整时使用 `BuildRequest::Full`，只读校验使用 `BuildRequest::Check`。`Project::config()` 返回最近一次有效的项目路径和预览设置。

自建 Rust 服务可按 HTML 输出路径在 `report.manifest.ssr` 的 `templates` 中找到 `SsrTemplate`，用未压缩的预览文件调用一次 `template.verify(path, &preview_bytes)`，复用返回的 `RenderPlan`。每次请求传入一个 `serde_json::Value` 对象并调用 `plan.render(&model)`。成功时返回包含完整文档的 `Some(Vec<u8>)`，数据无效或渲染超限时返回 `None`。路由、取数和响应头由宿主负责。

编译器发现入口、沿反向依赖查找受影响的页面，并在同一轮构建中复用布局和片段的解析结果。增量调用可以复用未变更的页面、UI 转换结果、按需样式表、链接后的模块和压缩字节。页面变更或删除仍可能影响共享文件。发布失败会保留待处理的变更，以便重试。

每个输出目录只允许一个写入进程。发布前检查文件归属并暂存变更，安装失败时尝试回滚。保留输出目录旁的状态文件，例如 `.dist.netbaui-state.json`，不要将其部署到站点。编译器会拒绝有冲突或被外部修改的受管文件，保留无关文件。

## 验证

运行 `pnpm test:compiler:rust` 验证核心和兼容性样例，运行 `pnpm test:compiler:project` 验证原生项目 API、CLI 和输出行为。浏览器验证见[开发指南](development.md)，测量方法见[基准指南](compiler-benchmark.md)。测试和打包工具使用 Node.js。
