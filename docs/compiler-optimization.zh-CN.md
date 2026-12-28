# NetbaUI 0.7.1 编译器配置指南

直接使用原生 HTML、CSS 和 ES 模块时可以跳过编译器。原有命令和 JSON 配置继续适用。以下命令在仓库根目录运行，使用锁定的 pnpm 和 Node 24。

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm build:compiler
pnpm netbaui analyze --config compiler/examples/netbaui.config.json
pnpm netbaui build --config compiler/examples/netbaui.config.json --optimize --css-mode page --out-dir "$PWD/test-results/static-site"
pnpm netbaui build --config compiler/examples/netbaui.config.json --optimize --js-mode shared --base /guide/ --out-dir "$PWD/test-results/admin"
```

## 选择配置

- 开发时保留默认值 `htmlMode: "readable"`、`cssMode: "full"`、`jsMode: "modules"`。单独开启 `--minify` 不会改变 HTML 格式。`--optimize` 提供紧凑 HTML、压缩和全站共享样式。显式 CLI 选项优先，其次是 JSON，再次是预设。`--no-optimize` 关闭预设。
- 独立静态页可试 `--css-mode page`。相同模块集合共用一份文件。查找页的 CSS 从 39,521 降到 17,122 字节，页面无需 JS。各页差异大时会重复存储公共规则，完整示例站点的 CSS 反而达 112,078 字节。
- 后台站点可试 `--js-mode shared`，配合共享 CSS。青禾农场连续访问五页从 51 次请求降到 31 次。代价是增量构建需要重新链接脚本，入口文件还可能包含依赖。依赖模块原始位置、特殊副作用顺序或查询参数时保留 `modules`。含 `import.meta`、非 `.js` 模块路径或本地导入带查询参数及片段的图会保留独立模块。
- 样式按完整模块选取，保留基础变量、主题、密度、媒体查询和模块内动态状态。存在脚本、事件属性、模板或显式 JS 入口时默认回退完整 CSS。只有能穷举业务代码动态所需样式时才设置非空 `styles`，例如 `["advanced","data","feedback"]`。它会解除脚本和模板回退，未识别的 NetbaUI 类族仍会触发完整 CSS。用 `analyze` 核对原因。
- `manual` 继续允许业务代码接管初始化和销毁。不要同时自动扫描和手动初始化。`assetMode` 控制交互入口策略，独立于脚本分块。紧凑输出只缩短安全的属性写法，保留正文空白与注释。

## 构建、部署和排错

相对路径以配置文件目录为基准。资源引用使用正斜杠，Windows 文件名在进入依赖图时转换为统一路径。查询串和片段会保留。`watch` 和 `dev` 对源码事件防抖 90 毫秒，每 100 毫秒检查一个配置文件，保存新配置后重建。更改监听地址、端口或仓库 UI 发行文件后需重启。程序化增量构建要提供全部变更的源码相对路径，重命名同时提供新旧路径，无法确定时调用 `build()`。同一构建器串行调用，结束时执行 `dispose()`。

输出目录独占，私有状态文件留在构建机。编译失败后保留上次成功产物，手改已跟踪文件会阻止覆盖或清理，应先保存修改并换用新目录。完整构建与 `check` 重新核对文件内容。单次构建没有跨进程锁或断电事务保证。

把整个公开目录映射到静态服务器的对应前缀（第二个优化示例为 `/guide/`），保持 ES 模块 MIME 类型与路径。入口和共享块一起部署。浏览器不需要 Node、编译器和源码。参见[英文配置](compiler.md)、[组件逐项映射](compiler-components.md)和[基准、回归与复现](compiler-review-0.7.1.md)。
