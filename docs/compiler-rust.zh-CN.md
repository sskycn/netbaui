# NetbaUI 的 Rust HTML 编译器

**使用原生工具包构建静态站点，或将站点嵌入 Rust 应用。** [Rust 库](../compiler/rust/src/lib.rs) 已实现 [Node 编译器](compiler.md) 的 HTML 编译功能，覆盖 [全部 35 个组件映射](../compiler/tests/mappings.json)。本轮以 `@netba/ui` 0.10.0 为对照。[English](compiler-rust.md)

## 安装原生编译器

按**运行编译器的机器**选择系统和 CPU 架构，交叉编译 Rust 应用时也按构建机选择。在 NetbaUI 仓库中安装锁定的开发工具、rustup 管理的 Rust 1.100.0 和 tar，运行 `pnpm pack:compiler`。产物为 `artifacts/netbaui-rs-<版本>-<系统>-<架构>.tar.gz` 及同名的 `.sha256` 文件。浏览器资源包独立分发。CI 也会保留 Linux x64 工具包。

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

## 将站点嵌入 Rust 应用

在上面的示例目录运行 `cargo run --locked --offline -- index.html`。[构建脚本](../compiler/examples/cargo/build.rs) 会调用 `netbaui-rs embed --config netbaui.config.json`，沿用 Cargo 提供的 `OUT_DIR`。脚本优先使用 `NETBAUI_RS` 指定的路径，未设置时从 `PATH` 查找。将脚本、配置和 `web/` 目录复制到应用即可，无需新增 Cargo 依赖。

```rust
mod site {
    include!(concat!(env!("OUT_DIR"), "/netbaui.rs"));
}

fn main() {
    let page = site::get("index.html").expect("missing page");
    println!("{} ({} bytes)", page.content_type, page.bytes.len());
}
```

`embed` 将项目输出重定向到 `OUT_DIR/netbaui-site`，不接受 `--out-dir`。此目录、相邻的构建状态文件和 `OUT_DIR/netbaui.rs` 由编译器维护。Cargo 跟踪编译器、已有配置、源码树、UI 元数据和发行资源。建议从首次构建开始显式指定配置文件。编译出错会让 Cargo 构建失败，并保留上次成功生成的资源表。

`site::ASSETS` 按 Rust 字符串顺序列出所有公开原件。`site::get` 接收已解码的站点相对路径，省略开头的斜杠、查询串和片段。未命中返回 `None`。构建元数据和压缩副本均无独立条目。每个 `Asset` 提供 `path`、`content_type`、`bytes` 和可选的 `brotli` 字节。未知媒体类型按 `application/octet-stream` 处理。应用负责基础路径、首页路由和错误响应。客户端接受 Brotli 且存在副本时才返回压缩内容，保留原媒体类型并设置 `Content-Encoding: br`，协商响应加上 `Vary: Accept-Encoding`。同时嵌入两种表示会增加二进制体积。只需原件时请关闭 `precompress`。

## 调用方式

在调用方的 Cargo 清单中添加本地依赖，路径相对于调用方的包目录。如果从 `build.rs` 调用，请放到 `[build-dependencies]` 下。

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

可以传入完整文档或 HTML 片段。`cwd` 默认为当前目录。有本地引用时，把它设为源码根目录，并用 `filename` 指定入口相对路径，默认是 `index.html`。入口可以只存在于内存中，引用的文件需要真实存在。每次编译独立管理缓存、ID 和导出项。

默认输出可读 HTML 并启用严格校验。将 `html_mode` 设为 `HtmlMode::Compact` 可以压缩符合条件的属性。`strict: false` 保留未知组件并给出警告。`manual: true` 允许应用自行管理原生交互绑定。`CompiledHtml` 返回 HTML、按顺序排列的交互描述、选项键值对和警告。Serde 按导出名将选项序列化为对象。失败时返回 `Diagnostic`，行列从 1 开始，列按 UTF-16 码元计数。

`compile_html` 无需安装 Node，也不会写入文件。调用方自行引入 CSS、初始化交互。需要自动注入和写入文件时使用下文的项目接口。

## 用 Rust 构建项目

开启可选的 `project` 功能即可使用 [Rust CLI](../compiler/rust/src/main.rs) 和[项目 API](../compiler/rust/src/project/mod.rs)。作为库使用时在路径依赖中加上 `features = ["project"]`。项目版的锁定依赖使用 Rust 1.100.0。仅调用 HTML 核心时无需链接 CSS 或 JavaScript 工具。

在 NetbaUI 仓库中准备一次 UI 发行资源。下面的打包命令使用 rustup、Node 24 和仓库指定版本的 pnpm。

```sh
pnpm install --frozen-lockfile
pnpm build
cargo +1.100.0 build --locked --release --manifest-path compiler/rust/Cargo.toml --features project
compiler/rust/target/release/netbaui-rs build --ui-root . --config compiler/examples/netbaui.config.json --out-dir ../../test-results/rust-site
```

独立使用时，复制 `compiler/rust/target/release/netbaui-rs`，在可执行文件旁创建 `ui/` 目录，放入同版本的 `package.json` 和 `dist/`。消费端只需这套文件和项目源码，无需安装 Node。也可以通过 `--ui-root DIR` 指定 UI 根目录，路径相对于调用命令的工作目录。构建可执行文件时从仓库的 `package.json` 读取 UI 版本。运行时检查版本和模块导出，不联网下载，也不搜索 npm 包。

将命令放入可执行文件搜索路径后，在消费项目根目录执行。指定配置文件时，输入和输出路径均相对配置文件目录解析。

```sh
netbaui-rs check
netbaui-rs analyze
netbaui-rs build --manifest --minify
netbaui-rs compile src/pages/index.html -o preview/index.html
```

- `check` 和 `analyze` 在内存中生成并校验构建结果与输出归属，不写入文件。`analyze` 还会列出依赖、组件用量和体积。清单不计自身大小。
- `build` 自动发现页面。`compile` 接受单个 HTML 文件，保留其他已管理的产物。支持三种 HTML 模式、三种 CSS 模式、两种 JS 模式、`assetMode` 的 auto 和 full、`manual`、`modules`、`extra`、`base` 以及原有输出状态格式。对比两个实现时建议使用不同输出目录。
- `--optimize` 默认启用紧凑 HTML、压缩和共享 CSS。配置文件和命令行显式选项可以覆盖预设。共享 JS 分块需要单独启用。

### 极限压缩与静态部署

```sh
netbaui-rs analyze --max-compress
netbaui-rs build --max-compress --manifest
netbaui-rs dev --max-compress
```

Rust 专用的 `--max-compress` 预设开启 JS 和 CSS 压缩、最小化 HTML、共享 CSS、共享 ES 模块和 Brotli 预压缩。启用清单时也会压缩清单的 JSON 排版。显式设置的模式和布尔值优先。用 `--no-max-compress` 关闭此预设。JSON 对应的配置项为 `maxCompress`、`htmlMode` 和 `precompress`。与 Node 共用配置文件时，建议通过 Rust 命令行传入这些选项。

- `--html-mode minimal` 或 `HtmlMode::Minimal` 缩短属性和实体写法，省略部分可选结束标签。保留文本空白、注释、模板、内联脚本和样式内容。请使用 UTF-8。字节上限仍按压缩前的 HTML 计算。
- 压缩初始化脚本时，只合并相邻且组件类型和目标相同的操作。连续编号必须与每个原始 ID 完全匹配。查找和初始化仍按原顺序逐项执行。压缩共享 JS 时，Rolldown 在严格执行顺序下启用实验性的按需包装，去掉优化器标注并缩短内部分块名。
- `--precompress` 可独立使用。仅项目构建功能依赖 Rust 的 `brotli` 编码器（锁定版本 9.1.3，BSD-3-Clause AND MIT）。编译器尝试质量等级 9、10、11，以及关闭字面量上下文建模的 11 级。对 HTML、CSS、JS、SVG、JSON、文本、XML、Web 应用清单和 Wasm，只保留小于原文件的最佳 `.br` 副本。增量构建按内容摘要复用结果。预压缩会增加构建时间和磁盘占用。只需缩小原文件或服务器已有压缩功能时，使用 `--max-compress --no-precompress`。

页面继续引用原 URL。预览服务根据 `Accept-Encoding` 选择 Brotli 或原文件。生产服务器应通过 HTTPS 提供同样的协商，保留原文件的 MIME 类型，压缩响应设置 `Content-Encoding: br`，两种响应都设置 `Vary: Accept-Encoding`。原文件和压缩副本需同步部署。清单的 `brotli` 记录压缩文件路径、哈希和大小，未生成副本时省略该字段。`files`、`totals` 和页面依赖只统计原文件。`analyze` 还会按每个资源传输一次、优先使用 Brotli 计算总量，不计响应头、清单和缓存影响。

### 跨页面共享 JavaScript

运行 `netbaui-rs build --optimize --js-mode shared --manifest`，也可以在项目配置中设置 `"jsMode": "shared"`。[链接器](../compiler/rust/src/project/chunks.rs)保留页面模块脚本、生成的初始化与选项文件、显式指定的 UI 模块和 `extra` 中 JS 文件的入口 URL 和导出。共享依赖和懒加载模块可能移入 `_netba/chunks/`，部署时要和入口一起发布。清单记录每页可达的静态与动态导入。修改一个页面也可能触发全站重新链接。

默认的 `--js-mode modules` 保留独立模块路径，适用于依赖执行顺序或动态计算导入路径的代码。与 Node 一样，如果依赖图包含 `import.meta`、非 `.js` 模块或带查询串、片段的本地导入，Rust 会为整个依赖图保留独立模块。外部 URL 仍指向原地址，纯静态页面不会注入脚本。

### 选择样式输出方式

默认的 `--css-mode full` 复制发行包里的完整 UI 样式。静态入口可试用 `netbaui-rs build --css-mode page --minify --manifest`，模块组合相同的页面共用一份文件。多页站点可用 `--css-mode shared` 合并所有有效页面的样式。编译单个文件时，两种按需模式都只考虑当前页面。

构建可执行文件时，编译器按[导入顺序](../src/netbaui.css)嵌入 UI 样式源码。修改这些源码后需要重新构建编译器。[样式选择器](../compiler/rust/src/project/styles.rs)保留完整的模块规则、设计令牌、主题、密度和交互状态。遇到脚本、模板或动态类表达式时回退到完整样式。如果已知运行时会生成哪些类，可在 JSON 中声明额外分组，例如 `"styles": ["advanced", "data"]`。静态标记中出现无法识别的 `nb-` 类族时，始终使用完整样式。

### 创建项目并预览修改

按上文准备好独立安装包后，在新项目目录执行以下命令。

```sh
netbaui-rs init
netbaui-rs dev --base /demo/
```

打开[本地预览](http://127.0.0.1:4177/demo/)，编辑 `src/pages/index.html`，构建完成后刷新页面。按 Ctrl+C 停止。如果已有服务器提供静态文件，改用 `netbaui-rs watch`。

- `init` 生成与 Node 相同的起始页面和配置，无需加载 UI 资源。如果已有 `src` 或 `netbaui.config.json`，包括悬空符号链接，命令会拒绝覆盖。
- 两个常驻命令启动后立即构建，合并 90 毫秒内的源码事件，每 100 毫秒检查一次配置，支持原子替换和切换源码目录。构建期间收到的修改进入下一批。源码或配置编辑出错时，修复并保存即可重试。启动前需要有效配置和已有的源码目录。
- `dev` 默认监听 `127.0.0.1:4177`，可用 `--host` 和 `--port` 覆盖。更换地址或端口需要重启。`base` 和 `outDir` 在构建成功后生效。服务只通过 GET 和 HEAD 提供该目录下的普通文件，禁用缓存，不注入刷新脚本。请将私有文件放在输出目录之外，预览服务仅供本地开发。
- 按 Ctrl+C 或在 Unix 上发送 SIGTERM，程序会在当前发布完成后退出。使用其他编译器写入同一目录前，请先停止监听。

### Rust 增量构建

在进程中复用同一个 `Project` 实例。传入上次成功发布后的所有变更，路径相对于 `src`，重命名时同时传入新旧路径。项目构建会校验原文件，允许仅更改文件名的大小写。如果两个名称同时存在或原产物被手动修改，构建会在写入前报错。`Project::config()` 提供最近一次有效配置的文件路径、源码与输出目录、访问前缀、主机和端口。下面的示例假设在已构建 UI 资源的仓库根目录执行。

```rust
use netbaui_compiler::{BuildRequest, Diagnostic, Project, ProjectOptions};

fn main() -> Result<(), Diagnostic> {
    let mut options = ProjectOptions {
        config: Some("compiler/examples/netbaui.config.json".into()),
        ui_root: Some(".".into()),
        ..Default::default()
    };
    options.overrides.insert("outDir".into(), "../../test-results/rust-api".into());
    let mut project = Project::open(options)?;
    project.build(BuildRequest::Full)?;
    let report = project.build(BuildRequest::Changed(vec!["layouts/navigation.html".into()]))?;
    println!("{:?}", report.rebuilt);
    Ok(())
}
```

编译器按文件和父目录查找受影响的页面。导航目标被删除时，重新校验引用它的页面。每次请求仍会发现入口。同一次构建中的页面复用布局和片段的解析结果，每页单独处理参数、插槽、诊断和依赖。缓存达到源码字节预算或 10,000 个片段时会清空，每次构建结束后释放。

增量构建会先校验 UI 源文件的摘要，再复用转换结果。共享 JS 模式下，公开入口、模块路径和内容、URL 回退条件及压缩配置均相同时，复用上一次成功发布的分块。即使脚本只是从一个页面移到另一个页面，也会重新计算每页的资源。配置或 UI 资源变化会触发全量页面编译。

在 Unix 系统上，增量构建可以复用未变更产物的校验结果。文件摘要、设备号、inode、大小、ctime 和 mtime 必须一致，文件只能有一个硬链接，且变更时间必须早于同一设备上的发布状态文件。无法确认时以及在其他平台上，编译器直接核对文件内容。全量构建、检查、替换和删除文件前，都会按内容验证已有产物。缓存元数据只保存在内存中。发布失败后，待处理的修改保留到下次调用。变更范围不明确时使用 `Full`。同一输出目录只允许一个写入方。

### 项目验证

运行 `pnpm test:compiler:project` 执行[独立 CLI 对照](../compiler/rust/tests/project.test.mjs)、[增量测试](../compiler/rust/tests/project.rs)和发布回滚测试。完成 `pnpm build` 后，执行 `pnpm build:compiler:rust`，再运行 `NETBA_COMPILER_ROOT=test-results/rust-site pnpm exec playwright test tests/compiler.spec.mjs --output=test-results/rust-browser`，即可用浏览器验证 Rust 生成的站点。

在 UI 0.9.1 的示例配置下，两种实现都生成 11 页、92 个组件实例、4 个无脚本页面和 68 个文件，文件数不含清单。测试核对页面记录、公开入口、HTML 原文和静态资源，再按各自的实际产物核对 SHA-256 和字节数。Node → Rust → Node 的归属交接在临时目录验证。测试会用同一个 Lightning CSS 输出器处理双方的按需样式后再比较。

| 示例产物，单位为字节 | HTML | CSS | JS | 其他 | 总计 |
| --- | ---: | ---: | ---: | ---: | ---: |
| Node | 17,243 | 40,473 | 91,981 | 271 | 149,968 |
| Rust | 17,243 | 40,473 | 90,493 | 271 | 148,480 |
| Node 加 `--optimize --js-mode shared` | 16,343 | 40,473 | 89,095 | 271 | 146,182 |
| Rust 加 `--optimize --js-mode shared` | 16,343 | 40,473 | 87,510 | 271 | 144,597 |
| Rust 加 `--max-compress`，原文件 | 16,123 | 40,473 | 87,510 | 271 | 144,377 |
| Rust 加 `--max-compress`，协商后的响应体 | 5,498 | 7,390 | 33,606 | 180 | 46,674 |

启用共享 JS 后，Rust 从 `520e077` 的 43 个文件、14 个分块降为 41 个文件、12 个分块。Node 生成 42 个文件，其中 13 个分块。测试会执行两种产物，核对导出的实时绑定、模块单例、执行顺序和懒加载。极限压缩额外生成 40 个副本，占用 46,625 字节，剩下的 49 字节模块直接使用原文件。另一个样例连续放置 100 个 `<nb-tooltip text="Help">Help</nb-tooltip>`，压缩后的模块化初始化脚本从 `520e077` 的 4,149 字节降至 120 字节。

在同一示例中，按页选择使 Rust 版首页的 CSS 从 39,543 字节降至 17,176 字节。不同样式组合会重复包含公共规则，全站 CSS 从 40,473 字节增至 112,307 字节。共享模式因动态页面回退到完整样式。使用 `--optimize` 的 Rust 站点总计 147,580 字节。

### 复测项目构建性能

完成 `pnpm build` 后，分别运行 `pnpm benchmark:compiler:rust` 和 `pnpm benchmark:compiler`。[Rust 基准](../compiler/rust/examples/benchmark.rs)检查重编译页数，并把最后一次增量构建的清单和文件与全新构建逐字节比较。第一组与 [Node 基准](../compiler/benchmark.mjs)使用相同的 1,000 页项目，每页 3 张卡片。第二组使用仓库中的 11 个示例页并开启 `--optimize --js-mode shared`。

以下是同一台 Apple M4 上 5 次运行的中位数，单位为毫秒。环境为 macOS arm64、UI 0.9.1、Rust 1.100.0 发布构建和 Node 24.22.3。此处历史数据对比引入 Brotli 之前的 `df3a5ad` 和 `520e077`。计时覆盖发布过程，不含进程启动、测试源码写入和全新构建对照。文件系统和机器负载会影响结果。

| 场景 | Rust 优化前 | Rust 优化后 | Node |
| --- | ---: | ---: | ---: |
| 1,000 页全量构建 | 258.71 | 167.78 | 245.55 |
| 修改单页 | 24.41 | 3.81 | 7.59 |
| 修改公共布局 | 370.77 | 276.99 | 306.85 |
| 无变化 | 22.67 | 3.07 | — |
| 示例全量构建 | 19.11 | 19.00 | — |
| 修改农场页文案 | 11.95 | 2.37 | — |
| 修改五页共用的布局 | 15.23 | 3.85 | — |
| 修改农场页脚本 | 11.80 | 8.14 | — |
| 示例无变化 | 7.91 | 1.24 | — |

用 `/usr/bin/time -l` 测得 Rust 基准进程的峰值常驻内存从 38.92 MiB 变为 39.06 MiB。macOS arm64 发布版可执行文件从 35,793,936 字节缩小到 27,633,776 字节，未计配套 UI 目录。发布构建会移除符号。调试需要符号时，使用开发构建或设置 `CARGO_PROFILE_RELEASE_STRIP=none`。

## 兼容性验证

在仓库根目录使用稳定版 Rust 执行以下命令。第二条还需要先用 `pnpm install --frozen-lockfile` 安装 Node 开发依赖。

```sh
cargo test --locked --manifest-path compiler/rust/Cargo.toml
pnpm test:compiler:rust
```

Rust 测试逐字节核对共享样例。[差异测试](../compiler/rust/tests/compat.mjs) 把相同输入交给现有 Node API 和 [Rust 测试程序](../compiler/rust/examples/compile_html.rs)，比较 HTML、交互描述、选项值与导出顺序，以及警告和错误的位置、消息和引用链。0.10.0 对照的 701 组用例全部一致，包含 184 组预期错误和 8 条警告。覆盖每个组件的专属属性，以及 11 个示例页面的可读与紧凑模式。

兼容结论限于已测范围。SWC 和 parse5 处理畸形原生 HTML 时可能存在差异。Rust 还对组合后的 HTML 检查 200 层上限，并在 `xmp`、`noembed`、`noframes`、`plaintext` 的原始文本中保留参数原文。请仅编译可信项目源码，原生脚本和事件属性会保留。

解析适配层使用锁定版本的 SWC（Apache-2.0）跟踪位置和 HTML 恢复结果。Serde（MIT 或 Apache-2.0）负责序列化。JSON 测试程序仅用于开发。这些依赖不会进入浏览器。

同样的 701 组输入也会运行最小化 HTML 模式。测试用同一解析器重新序列化并比较 DOM，诊断、交互绑定和选项仍需精确匹配。项目测试用 Node 独立解压每个示例副本，逐字节比对原文件。

## 一条输入如何生成页面

把下面的片段作为 `pages/settings.html` 的内容。

```html
<nb-button open="edit">修改</nb-button><nb-dialog id="edit" title="设置"><nb-button close>关闭</nb-button></nb-dialog>
```

现有 `compileHTML` 的结果如下，为便于阅读给 HTML 加了换行。

```html
<button type="button" class="nb-button" data-nb-toggle="dialog" data-nb-target="#edit" aria-controls="edit" id="nb-2">修改</button>
<dialog class="nb-dialog" id="edit" aria-labelledby="nb-1"><h2 class="nb-heading" id="nb-1">设置</h2><button type="button" data-nb-close="" class="nb-button">关闭</button></dialog>
```

```json
{"actions":[{"kind":"dialog","id":"nb-2","target":"#edit"}],"options":{},"warnings":[]}
```

1. 预留作者给出的 `edit`。展开对话框时，标题先获得 `nb-1`。
2. 整页展开后再解析 `open`，允许按钮引用后面出现的对话框。收集交互时按钮获得 `nb-2`。提前分配按钮 ID 会破坏兼容性。
3. 只有项目构建才注入样式链接和外部 `settings.init.js`。默认模式复用现有 `components/dialog.js`，`manual` 模式交给应用初始化。去掉交互且没有作者脚本的页面不加载 JS。

## 代码组织

- [HTML 核心](../compiler/rust/src/lib.rs) 负责解析、布局、组件展开、引用校验和序列化。
- [项目 API](../compiler/rust/src/project/mod.rs) 管理配置、入口发现、依赖索引、构建报告和增量状态。每次构建返回 `manifest`、`rebuilt` 和 `warnings`。
- [资源处理](../compiler/rust/src/project/assets.rs) 生成初始化与静态选项模块，调用[转换器](../compiler/rust/src/project/transform.rs) 解析项目 CSS 和 ES 模块。
- [发布模块](../compiler/rust/src/project/output.rs) 核对文件归属并在写入失败时回滚。

## 从解析到原生 HTML

### 解析器选型

核心使用 [SWC HTML](https://docs.rs/swc_html_parser/28.0.0/swc_html_parser/)。它提供文档和片段入口，元素有源码范围、命名空间和独立的模板内容。[元素结构](https://docs.rs/swc_html_ast/latest/swc_html_ast/struct.Element.html) 可支持后续转换。[html5ever 的 TokenSink](https://docs.rs/html5ever/latest/html5ever/tokenizer/trait.TokenSink.html) 回调直接提供行号，精确列号和原始结束标签范围还需额外跟踪。

使用解析器驱动的 [ParserInput](https://rustdoc.swc.rs/swc_html_parser/parser/input/trait.ParserInput.html) 包装词法器，原样转发状态切换，记录相关起止标签及字节范围。用模板元素作为片段上下文，开启脚本解析语义，禁止自闭合扩展。按现有规则选择文档或片段，遇到前导注释后才出现文档标记时重新按文档解析。

树构建会移动或丢弃部分标签。对照原始标签、解析错误和最终节点，检查显式闭合、嵌套表单、表格与选择框中的组件、模板和 SVG。每个结束标签只能匹配一次，不能仅凭节点的结束偏移推断显式闭合。脚本中的字符串不参与匹配。若无法区分合法和误放的指令，暂停该解析器的采用，保留 Node 路径和失败样例。

| 输入 | 兼容要求 |
| --- | --- |
| `茶🌿<nb-input/>` | `NB1004`，第 1 行第 4 列。内部保存 UTF-8 字节范围，报告时转换为从 1 起算的 UTF-16 列 |
| `<nb-card><nb-card>A</nb-card>` | 外层未闭合，报 `NB1004` |
| `<select><nb-button>X</nb-button></select>` | 即使建树后组件消失，仍在第 9 列报 `NB1004` |
| `<table><nb-button>X</nb-button></table>` | 即使建树后组件移位，仍在第 8 列报 `NB1004` |
| `<script>const x = "<nb-button>";</script>` | 原样保留脚本文本，不产生组件或动作 |
| `<pre><nb-tag>A</nb-tag></pre>` | 组件示例序列化为转义文本 |

### Rust 解析实验

独立实验使用 Rust 1.99.0 和 `swc_html_parser` 28.0.0。逐个解析映射的 `source` 字符串和 `compiler/examples/src` 下的 HTML 源文件，按标签名和字节范围把每个 `nb-*` 节点与一对原始标签一一对应。35/35 个映射输入和 18/18 份示例源码均能对应，分别记录到 42 和 88 个起始标签，含组合指令。最初的实验只验证标签位置，当前的差异测试进一步核对了组件展开结果。

另测的 10 个边界输入说明，不能直接用解析器错误决定编译是否成功。

- 嵌套同名卡片少一个结束标签时，两个节点的结束偏移都是 29，SWC 未报错。需要从内向外消费结束标签，把错误定位到缺少闭合的外层。
- 直接放进 `select` 的按钮保留在树中，SWC 未报错。直接放进 `table` 则收到 `StartTagInTable`，放进 `td` 合法。必须结合原始位置、解析错误和父元素做上下文检查。
- 模板与 SVG 中的组件也能正常建树，需要单独检查惰性内容和命名空间。脚本正文中的同名字串没有产生标签。

### 组合与展开

缓存未修改的解析树。每次实例化用独立的可变节点，节点记录源文件、字节范围和本次引用链。按需从源码生成错误摘录。保留有序属性、注释、文档类型、命名空间和模板内容。组件实现只操作这些结构，避免依赖解析器内部节点或拼接未经转义的 HTML。

1. `nb-layout` 独占页面根并引用完整文档。`nb-include` 继承作用域，`nb-use` 创建局部字符串参数。插槽按名称消费一次，保留默认值、结构插槽和调用方来源。检测重复、冲突和未消费的插槽。
2. 解码 HTML 实体后，仅在允许的文本和属性中替换 `{{nb:name}}`，输出时按上下文转义。沿用可执行属性、危险 URL 和指令路径限制。保留脚本及样式正文，编译器不负责清洗任意不可信页面。
3. 用当前调用栈查环，允许多个实例使用同一片段。每页默认包含深度 32，上限 128，访问最多 10,000 次，每份源码最多嵌套 200 层。累计源码、参数展开和输出各自检查 `maxBytes`，默认 8 MiB。命中缓存也计入预算。
4. 预留 ID，按原有顺序展开 35 个组件，校验原生嵌套、标签、ARIA、触发目标与选项导出名。严格文档的悬空引用报错，片段的外部引用发警告。未知组件依照 `strict` 处理。诊断保留现有 NB 编码、严重级别、相对路径、行列、摘录和引用链。
5. 裸编译直接序列化。项目构建先完成资源处理和注入，再序列化。可读模式与现有映射逐字节比较。紧凑模式仅缩短安全的 HTML 属性写法，保留正文空白、首行换行、注释、SVG 和模板语义。

一个容易写错的例子是[静态示例](../compiler/examples/src/pages/static/index.html)传给卡片页脚的链接。`compile_html` 保留 `./about.html`。两种项目构建器均以页面为基准，在 `static/index.html` 中生成 `about.html`。改动目标页正文只重建目标页。删除目标页才需要重新检查引用方。

## Rust 项目构建

### 配置与 UI 资源

沿用 [CLI 与 JSON 契约](compiler.md#cli-and-configuration)，依次合并默认值、优化预设、显式 JSON 和显式 CLI。先从 CLI 和 JSON 确定最终的 `optimize` 开关。布尔覆盖保留“未指定”状态，避免把 `--no-minify` 当成缺省值。拒绝未知键和错误类型。项目路径基于配置文件目录解析，保留无配置单文件模式的根目录规则。

命令默认使用可读 HTML、完整样式和独立 ES 模块，成功返回 0，失败返回 1。清单的 `version` 表示 UI 版本。Rust 应用可以在 `build.rs` 中把站点输出到 `OUT_DIR` 的独立子目录。跟踪配置、源码目录和 UI 资源的变化，包括新增文件。嵌入时保留相对路径和 MIME 类型，私有状态文件留在构建机。

### 资源图

- 分开处理操作系统路径、以 `/` 分隔的逻辑名和 URL。按声明文件解析引用，路径只解码一次，校验根目录和符号链接后再按段编码。保留查询串、片段、Windows 盘符与 UNC 的语义，以及 POSIX 文件名里的反斜杠。`base` 只改变 HTML 引用，ESM 和 CSS 内部仍用相对路径。区分入口链接和资源依赖，外部 URL 不下载。
- `assetMode=auto` 生成按需导入，`full` 使用现有声明式入口，增强型应用布局和菜单保留显式工厂。`manual` 只抑制自动初始化。表格和可搜索选择框仍生成 `*.options.js`。导出值用 JSON 编码，禁止把参数当代码。含 `@netba/options` 的模块按页面解析，避免跨页复用错误配置。不同内容落到同一文件时报告冲突。
- 用 [Lightning CSS](https://docs.rs/lightningcss/latest/lightningcss/) 分析项目 CSS 的 `@import` 和 `url()`，并处理压缩。`page` 和 `shared` 根据 19 个分组及依赖关系选择模块。文件名的分组位序和清单中分组名称的排序与 Node 一致。
- 先支持 `jsMode=modules`。用 [Oxc](https://docs.rs/oxc_parser/latest/oxc_parser/struct.ParserReturn.html) 解析 ESM 导入、再导出及字面量动态导入，执行 ES2022 转换与压缩。只修改已解析的模块说明符，保留模块身份及执行顺序。保留 `@netba/ui/…` 导出校验，拒绝意外的包解析和路径越界。
- 共享模式下，[Rolldown](https://docs.rs/rolldown/1.6.0/rolldown/) 只链接已校验的内存模块，严格保留入口导出和执行顺序。编译器重新计算每个现存页面可达的文件，在增量缓存里保留原始模块。链接失败时在发布前返回 `NB2005`。

项目功能锁定 Rolldown 1.6.0（MIT）、与之匹配的 Oxc 0.164.0（MIT）及 Lightning CSS 1.0.0-alpha.72（MPL-2.0）。Tokio 在独立线程上运行异步链接器，保留同步项目 API。额外依赖用于 JSON、稳定排序、URL 编码、SHA-256、Unicode 规范化及同文件系统暂存。升级时重跑项目差异与浏览器测试。浏览器直接加载生成的 ES 模块。

### 增量与发布

`build`、`compile`、`check`、`analyze` 共用一条生成路径。先在内存中生成候选图和文件集，再核对输出归属。检查和分析到此结束，不创建目录、写清单或提交候选图。

1. 已提交图保存入口、页面结果、资源、依赖反向索引和导航链接。资源按根目录、逻辑名和用途区分。配置或 UI 资源改变时丢弃不再适用的缓存，完整重建。路径重命名同时处理新旧名称。
2. 变更只展开受影响的页面。共享样式根据仍有效的全部页面重新计算，分组和压缩设置未变时复用已生成的样式。按现有 JS 的 UTF-16 码元顺序排列逻辑文件名，清单保留现有字段、归属原因、字节数和 SHA-256。统计时每个资源只计一次，排除清单本身。
3. 校验输入输出不重叠、路径不越界、目标及父目录无符号链接，检查大小写、Unicode 规范化及文件与目录冲突。读取相邻的 `.<outDir 名称>.netbaui-state.json`，保留 `netbaui-1` 格式。拒绝覆盖无归属或手工改动的文件。只清理内容仍匹配旧摘要的过期文件。单文件编译保留其他页面。
4. 在同一文件系统暂存，备份后替换，最后写私有状态。普通写入失败按逆序回滚，构建失败保留待处理变更。成功后才提交新图。每个目录仅允许一个写入方，不承诺跨进程并发或断电事务。
5. [命令行监听器](../compiler/rust/src/dev/mod.rs) 使用 notify（CC0-1.0）递归监听原生文件事件，使用 ctrlc（MIT 或 Apache-2.0）处理进程信号。[预览服务](../compiler/rust/src/dev/preview.rs) 使用 tiny_http（MIT 或 Apache-2.0）解析 HTTP 并传输文件。这些依赖随可选的 `project` 功能启用，不进入 HTML 核心和浏览器产物。

## 迁移顺序和验收

| 阶段 | 交付物 | 进入下一阶段的条件 |
| --- | --- | --- |
| 0 | 固定 Node 对照结果，验证解析器 | 文档、片段、恢复、源码位置和错误码有差异用例，不能漏掉被解析器移走的指令 |
| 1 | `compile_html` | 共用 `mappings.json`，35 项 HTML 逐字节一致，动作、选项、警告、组合及非法输入用例一致 |
| 2 | `compile`、`build`、`check`、`analyze`，完整样式与独立模块 | 11 页示例可在无 Node 的消费目录构建，4 页无脚本。路径、只读检查、失败回滚和输出保护通过 |
| 3 | 增量、`init`、`watch`、`dev` | 脚手架拒绝覆盖。编辑、删除、重命名、错误恢复、停止监听均有测试。每次成功增量结果和同一实现的干净构建逐字节一致 |
| 4 | 紧凑 HTML、按需 CSS、共享 JS 与发行包 | 7 个命令和配置矩阵通过差异测试，三个浏览器验证，独立安装及回退演练通过后再评估切换默认命令 |

当前 Node 测试直接导入 JS。复用[组件](../compiler/tests/compiler.test.mjs)、[项目](../compiler/tests/project.test.mjs)和[优化](../compiler/tests/optimization.test.mjs)用例时，把同一输入分别交给 Node 和 Rust 测试程序。只在测试侧交换 JSON，不把进程通信引入生产路径。用 `NETBA_SITE` 指向独立服务的 Rust 产物，运行[浏览器用例](../tests/compiler.spec.mjs)，核对无脚本表单、键盘操作、焦点恢复、主题和响应式布局。

跨实现比较时，逐项校验页面、依赖、逻辑入口、可达资源和执行效果。不同压缩器的字节和分块名可变，逐文件核对各自清单与实物，记录体积差异。相同工具和输入必须可复现。先在两个新目录平行构建，再用临时副本验证 Node → Rust → Node 的归属交接。切换前保留上次完整站点和 Node 工具，回退时整站恢复，避免混用模块。

## 已测的 Node 基线（0.8.2，`070fa6a`）

在 Apple M4、macOS arm64、Node 24.22.3 上运行以下现有命令。示例配置已启用压缩和公开清单。数字不包含清单文件。

```sh
pnpm build
pnpm test:compiler
pnpm build:compiler
pnpm netbaui analyze --config compiler/examples/netbaui.config.json
pnpm netbaui analyze --config compiler/examples/netbaui.config.json --optimize --js-mode shared
pnpm benchmark:compiler
```

| 对照组 | 文件 | HTML 字节 | CSS 字节 | JS 字节 | 其他字节 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 示例配置 | 68 | 17,243 | 40,473 | 91,777 | 271 |
| 加 `--optimize --js-mode shared` | 42 | 16,343 | 40,473 | 88,891 | 271 |

两组均有 11 页、92 个组件实例和 4 个无脚本页面。[现有基准](../compiler/benchmark.mjs)的 1,000 页用例每页含 3 张卡片。5 次中位数为全量 268.06 ms、单页变更 8.45 ms、布局变更 324.57 ms，不含进程启动。当前版本对照见 [0.9.1 同机实测](#复测项目构建性能)。
