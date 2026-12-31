# NetbaUI 原生工具与 Cargo 示例

选择与构建机匹配的压缩包，核对 SHA-256 后解压。保留同目录的 netba 和 ui/。将该目录加入 PATH 后即可创建站点。Windows 使用 netba.exe。构建普通站点无需安装 Rust 或 Node.js。

```sh
netba ui init site --template workshop
cd site
netba ui dev --reload
```

工作坊包含构建期生成的日程、浏览器端计数器和自定义 404。打开终端显示的站点地址，修改 src/data/sessions.json 后观察更新。需要 Studio 工作台时选 shell 模板，九页后台示例使用 admin。用 Ctrl+C 停止开发服务，再执行以下命令。

```sh
netba ui check
netba ui test
netba ui analyze
netba ui release site-v1
netba ui preview --out-dir site-v1
```

test 增加静态可访问性和过时标签检查。release 在配置文件旁构建并验证新目录，每版请使用新目录名。静态托管只需公开资源。只读服务需要配套的清单，SSR 路由配置留在公开目录外。升级时整体替换工具和 UI，用新版重建站点后再切换流量。保留旧工具和旧站点以备回滚。

## Rust 嵌入

进入NetbaUI 仓库的 compiler/examples/cargo 目录，运行 `cargo run --locked --offline -- index.html`。可分别追加 br 或 gzip 选择编码。标准输出为正文，标准错误流显示响应头信息。自有项目可复用 build.rs、配置、web/ 和 src/main.rs 中的 include!。资源表仅按解码后的相对路径精确查找，HTTP 路由、访问策略和编码协商由宿主管理。

NetbaServer 0.1 宿主可选用 example/netbaserver.rs。宿主依赖 bytes 1 和 http 1，规划前注册 Website，为 website 实例设置 HTTP 端点。请使用配套编译器。示例在配置的 base（默认 /）提供首页，按 ASCII 路径查找资源，支持原文、Brotli 和 Gzip 协商以及 406 响应。将 precompress 设为 true 可嵌入较小的压缩变体。GET 与 HEAD 共享静态字节，宿主按其长度填写 Content-Length，只为 GET 发送正文。普通 Cargo 示例独立运行。

## 澄川运维后台

将仓库的 `examples/applications/fleetdesk/` 目录复制到工作区。把原生工具目录加入 PATH 后，在副本中运行 `netba ui openapi --check` 和 `netba ui dev --reload`。`fleetdesk/README.zh-CN.md` 项目指南说明六个页面、虚构数据、HTTP 接入和可选 SSR。无需安装 Node 或 Cargo。
