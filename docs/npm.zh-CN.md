# npm 发布指南

[English](npm.md)

正式版本发布后，运行 `npm install @netba/ui` 安装，使用 `npx netbaui --version` 检查 CLI。浏览器引入 `@netba/ui/styles.css` 或 `@netba/ui/table` 等入口时不会加载编译器。

一个包内含 macOS ARM64 和 x64、Linux ARM64 和 x64（Ubuntu 24.04、glibc）、Windows x64 五种原生程序。安装时会下载全部程序，占用更多磁盘空间，但无需安装脚本或额外下载。Node 入口会自动选择本机程序。其他系统可设置 `NETBAUI_RS` 指向版本匹配的可执行文件。未提供 Alpine/musl 构建。

## 首次发布

1. 在 main 上手动运行 [Publish to npm](https://github.com/sskycn/netbaui/actions/workflows/publish.yml)。手动运行只验证和打包。等五个平台安装测试全部通过，在七天内下载本次运行的 `npm-package` 并解压。
2. 如果 npm 上尚无此包，使用已开启双重认证且有权在 `@netba` 下创建包的账号，在解压目录运行以下命令。请替换为实际文件名，第二条命令将公开发布首版。已有包可跳过此步。

   ```sh
   npm login --registry=https://registry.npmjs.org/
   npm publish ./netba-ui-0.13.0.tgz --access public --registry=https://registry.npmjs.org/
   ```

3. 下次发布前，在 npmjs.com 的包页面打开 **Settings → Trusted publishing**。选择 GitHub Actions，填写所有者 `sskycn`、仓库 `netbaui`、文件名 `publish.yml`，Environment 留空，勾选允许直接执行 `npm publish`。无需保存 npm 令牌。新绑定须在两天内首次成功发布，过期后需重新创建。参阅 [npm 可信发布](https://docs.npmjs.com/trusted-publishers/)和[包的前置条件](https://docs.npmjs.com/cli/commands/npm-trust/)。

## 后续发布

同步更新包版本、更新日志、中英文 README 和 API 清单。在已审查的提交上发布正式 GitHub Release，使用与版本完全匹配且未使用的标签，例如 `0.13.1` 对应 `v0.13.1`。普通推送、单独推送标签和预发布均不会发包。首发版本号不可重复使用。

流程运行 CI，对比原生归档和各平台私有包，合并出一个公开安装包。五个平台分别禁用安装脚本，离线安装并构建示例。仅最终发布任务获得 OIDC 权限，将测试过的同一份归档发布到 npm 的 `latest` 标签。可用 `npm view @netba/ui version --registry=https://registry.npmjs.org/` 核对结果。源码目录和[单平台归档](compiler.md#install-from-a-private-archive)保留私有标记。
