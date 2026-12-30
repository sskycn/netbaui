# NetbaUI 编译器配置指南

[原生构建与 Cargo 嵌入](compiler-rust.zh-CN.md) · [英文配置](compiler.md) · [组件映射](compiler-components.md) · [同机对照和复现脚本](compiler-benchmark.md)

Rust 和 SWC 负责生成 UI 发行包、编译项目并输出静态文件。生产构建无需 Node.js。直接使用原生 HTML、CSS 和 ES 模块的项目可以跳过组件编译器。

在已通过 rustup 安装 Rust 1.100.0 的仓库根目录运行以下命令。

```sh
cargo +1.100.0 build --locked --release --features project --manifest-path compiler/rust/Cargo.toml --bin netbaui-rs
cli="$PWD/compiler/rust/target/release/netbaui-rs"
"$cli" dist
"$cli" build --ui-root . --config compiler/examples/netbaui.config.json --manifest --analyze
"$cli" analyze --ui-root . --config compiler/examples/netbaui.config.json
```

使用发行压缩包时把可执行文件和同级的 `ui/` 目录放在一起，在项目目录直接运行 `netbaui-rs build`。需要原有 Node 接口时，用构建机对应平台的私有包，或设置 `NETBAUI_RS` 指向配套版本的可执行文件。

## 选择配置

- **生产构建**。未指定 `optimize` 和 `maxCompress` 时，`build`、`compile`、`check`、`analyze` 和 `Project::production` 自动启用最大安全压缩。显式传入任一预设，包括 `false`，即可指定自己的策略。命令行参数优先于同名 JSON 字段，预设只填充缺省值。迁移时可以用 `--no-max-compress` 恢复旧默认值。
- **开发调试**。`dev`、`watch`、`Project::open`、Node 构建器及 Cargo 嵌入默认保留可读 HTML、完整样式和独立模块。`--optimize` 启用紧凑 HTML、压缩和共享样式。需要验证生产行为时可显式传入 `--max-compress`。
- **样式**。在所有类名都能确定的静态页，编译器会删除不可能匹配的 UI 选择器和未使用的自定义属性，并保留传递依赖、主题、密度和交互状态。存在自定义脚本、事件属性、模板或未知类族时保留完整样式。只有能穷举所有动态需求时才填写非空 `styles`，例如 `["advanced","data","feedback"]`。
- **缓存取舍**。默认策略根据 Brotli 和 Gzip 的实际字节数，估算静态页冷加载和跨页缓存成本。在示例站，查询页冷加载从 7,292 降到 2,597 字节，全站 Brotli 总量从 46,674 增至 49,568 字节。以连续访问为主时可用 `--css-mode shared` 强制全站一份样式表。独立页面也可试用 `--css-mode page`。关闭预压缩时使用快速 Gzip 估算。
- **脚本**。模块脚本支持带扩展名的相对导入、`@netba/ui/` 子路径和 `@netba/options`。SWC 移除类型和纯类型导入，将 `.ts`、`.mts` 输出为 `.js`。类型检查单独执行。链接器按入口、依赖及执行顺序合并模块，保留动态导入。循环、顶层 `await`、`import.meta` 或无法确定的导入会保留模块边界。用 `extra` 显式包含运行时才确定的文件。
- **标识符与资源**。保留公开类名、令牌、应用属性和手写 ID。满足封闭条件的单个静态页可缩短编译器生成的 ID 并同步标签及无障碍引用。简单静态图片可按内容去重。仅在 CSP 允许图片使用 `data:` 时配置 `"inlineAssets": true`，让编译器评估是否内联不超过 4 KiB 的独占位图。保留完整的响应式候选、查询串和片段。
- **跨页私有名称**。对可完整分析的页面，用相同的 `data-nb-private="local-"` 声明私有前缀。具体限制见[组件功能裁剪和私有名称压缩](compiler-rust.zh-CN.md#组件功能裁剪和私有名称压缩)。
- **初始化**。无交互、无应用脚本、无选项模块且没有额外指定 JS 的页面不输出 JS。`manual: true` 由应用管理初始化和销毁。`assetMode` 控制交互入口策略。不要同时自动扫描和手动初始化。

## 构建、部署和排错

`build --analyze --json` 在发布时报告依赖、资源体积、组件裁剪、CSS 使用页面、缓存命中率、阶段耗时和回退原因。只读检查使用 `analyze`。发布后运行 `check --deep` 验证最终资源。

相对路径以配置文件目录为基准。资源引用以声明它的文件为基准。配置 `base` 可指定部署前缀。程序化增量构建要提供全部变更的源码相对路径，重命名同时提供新旧路径，无法确定时执行完整构建。同一构建器串行调用，Node 构建器结束时执行 `dispose()`。

每个输出目录使用一个写入进程，私有状态文件留在构建机。构建失败后保留上次成功的产物。手改受管文件会阻止覆盖或清理，请保存修改并换用新目录。单次构建没有跨进程锁或断电事务保证。

将原件与更小的 `.br` 和 `.gz` 文件一起部署。按请求的 `Accept-Encoding` 协商，保留原 MIME 类型，返回对应的 `Content-Encoding` 和 `Vary: Accept-Encoding`。只有最终内容哈希命名的文件适合长期不可变缓存。HTML、稳定入口、共享样式与按绑定计划命名的初始化脚本应重新验证。用 `--no-precompress` 可关闭静态预压缩。
