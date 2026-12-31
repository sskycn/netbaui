# 用 netbastudio openapi 批量生成和同步后台页面

[新版指南](https://github.com/sskycn/NetbaStudio/blob/main/docs/openapi-cli.zh-CN.md)

[Netba Studio](https://github.com/sskycn/NetbaStudio) 已拆分为独立项目。使用 `netbastudio dev` 进行可视化设计。仅使用框架时，`netbaui-rs dev` 仍可构建并预览。兼容旧命令时，将环境变量 `NETBASTUDIO_BIN` 设为配套可执行文件的绝对路径，或把它与 netbaui-rs 放在同一目录并保留匹配的 ui/。此时 dev、studio、openapi、upgrade、content、publish 会转交给独立版。`dev --no-studio` 始终只启动应用预览。参阅 [Rust SDK](sdk.md)。
