# npm 发布指南

[English](npm.md)

通过 `npm install @netba/ui` 安装 UI 资源。命令统一由 [Netba CLI](https://github.com/sskycn/netbacli) 提供。把含有 `netba` 和配套 `ui/` 的目录加入 PATH。用 `netba ui dev` 预览，另行安装 Studio 宿主后用 `netba studio dev` 打开编辑器。npm 包提供浏览器资源和 Node 编程接口，不再安装命令。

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

流程运行 CI，对比五个平台生成的文件路径和摘要，合并出一个公开安装包。五个平台分别禁用安装脚本，离线安装，检查包导出和命令行文件是否已移除。仅最终发布任务获得 OIDC 权限，将测试过的同一份归档发布到 npm 的 `latest` 标签。可用 `npm view @netba/ui version --registry=https://registry.npmjs.org/` 核对结果。源码目录和[单平台归档](compiler.md#install-from-a-private-archive)保留私有标记。
