# 用 netbaui openapi 批量生成和同步后台页面

[English](openapi-cli.md) · [Studio](dev-studio.zh-CN.md) · [示例清单](openapi-example/netbaui.openapi.json)

**设计提案，命令尚未实现。** 目前可用 Studio 分别导入示例文档。拟议的 `netbaui openapi` 和 `netbaui-rs openapi` 共用一套行为。第一次运行生成页面，再次运行按同一来源和已有映射增量同步。默认预览，显式写入。批量生成过程中只读取指定的接口文档，不调用业务接口。

## 一次性生成

在已有项目中直接传入一份或多份文件或 URL。支持 OpenAPI 3.0、3.1 和 Swagger 2.0，按内容识别 UTF-8 JSON 或 YAML。URL 指向原始文档，不能使用 Swagger UI 网页。

```sh
netbaui openapi http://localhost:8080/v3/api-docs --list
netbaui openapi http://localhost:8080/v3/api-docs contracts/teams.json --menu
netbaui openapi http://localhost:8080/v3/api-docs contracts/teams.json --menu --write
netbaui build
```

| 参数 | 拟议行为 |
| --- | --- |
| `--list` | 无需项目即可列出资源路径、建议标识、操作、推断映射和跳过原因 |
| `--batch FILE` | 指定批次清单，与位置参数互斥。都省略时只查找项目配置目录下的 `netbaui.openapi.json`，找不到就报错，不扫描目录 |
| `--menu` | 直接传入来源时，为识别到的 Shell 或 Admin 菜单补上缺失入口。默认关闭。使用清单时只读取清单的 `menu` |
| 默认预览 | 列出页面、操作、字段和文件差异。检查候选项目，不写源码、状态或发布目录 |
| `--write` | 检查通过后应用整批变更。无差异直接成功。发布仍由 `netbaui build` 负责 |
| `--write --expect HASH` | 重新计算计划，仅在与已审阅的 `planHash` 完全一致时写入。适合远程输入和需确认的行为变更 |
| `--check` | 只读检查源码和映射是否需要同步，供 CI 使用 |
| `--json` | 标准输出只写一份结构化报告，普通进度写入标准错误 |

`--list`、`--write`、`--check` 至多选一个。`--expect` 只能与 `--write` 同用。沿用 `--config` 和 `--ui-root`。命令行路径相对当前工作目录，清单内文件相对清单目录。其他命令不会自动触发导入或同步。运行 CLI 无需启动开发服务器。

## 用清单固定生成范围

从[空白工作台](app-shell.zh-CN.md#从空白工作台开始)开始。将[批次清单](openapi-example/netbaui.openapi.json)、[项目接口](openapi-example/projects.yaml)和[团队接口](openapi-example/teams.json)放在项目根目录。也可将任一 `input` 换成 HTTP(S) 地址。以下是拟议用法。

```sh
netbaui openapi --batch netbaui.openapi.json
netbaui openapi --write
netbaui openapi --check --json
```

`version: 1` 清单由全局 `menu` 和非空 `sources` 组成。每个来源指定 `input`，可选请求前缀 `base` 和页面列表 `pages`。省略 `base` 时，已有页面保留原前缀，新页面从同源根路径请求。静态站点的 `base` 独立配置。显式页面要求唯一 `slug` 和非空 `operations`，可覆盖 `title`、`rowKey`、`rows`、`total`、`pageKey`、`sizeKey`。拒绝未知字段、空清单、重复选择、跨资源组合和无效映射。每页最多一个列表。行操作需要可读的行键。服务端分页需要两个不同的查询参数及有效的列表和总数路径。

示例首次生成 **2 页、6 个操作和 2 个菜单入口**。项目页通过稳定的操作 ID 选取 5 项，团队页按方法和路径选取 1 项。清单没有选中 `deleteProject`。

| 接口 | 生成的界面和行为 |
| --- | --- |
| `GET /api/projects` | 查询框、表格、空状态和重试。传入 `page`、`limit`，从 `items`、`total` 读取行和总数 |
| `GET /api/projects/{id}` | 按行键加载详情，在对话框中展示可读字段 |
| `POST /api/projects`、`PATCH /api/projects/{id}` | 新增和编辑表单。带入已有行数据，检查必填和格式，防止重复提交 |
| `POST /api/projects/{id}/archive` | 归档前要求填写原因并确认。对行键编码，处理 204 成功响应并刷新列表 |
| `GET /teams` | 读取根数组，使用本地分页 |

应用通过 `request({ operation, method, path, query, body, signal })` 对接后端。页面的 `can(operation, row)` 控制操作可见性。服务端负责最终授权。生成的列表页打开后可能发送真实请求，示例文档本身不提供后端。

## 增量同步

把示例 `projects.yaml` 中三条路径的前缀从 `/projects` 改为 `/v2/projects`，保留操作 ID，并把 `Project.required` 从 `[name]` 改成 `[name, ownerEmail]`。再次运行 `netbaui openapi`，预期预览如下。

```text
projects   5 个操作路径变化，新增和编辑要求填写 ownerEmail
teams      无变化
更新       src/scripts/generated/projects.js
更新       .netbaui/studio.json
```

此时 `--check` 返回 2。执行 `--write` 后，原页面地址、菜单、项目适配器和团队页面保持不变。表单字段由生成的 JS 描述，因此这次不需要改 HTML。重复运行应为零差异，`--check` 返回 0，文件时间戳不变。

| 情况 | 决策 |
| --- | --- |
| 自动发现 | 按路径分组，标签只建议标题。首次为每个列表资源选择列表、详情、新增和编辑。现有页面保持原选择，新操作仅提示。新资源按首次规则处理 |
| 显式清单 | 只处理列出的页面和操作。允许单独动作页、删除和自定义操作。移除某项会从该页移除操作。移除整页只停止本清单对该页的同步，不删除文件、菜单或历史映射 |
| 操作改名或迁移 | 同一来源内先按唯一 `operationId`，再按请求方法和完整路径一对一匹配。显式选择器必须在新文档中成立。ID 可跟随路径迁移，字面路径必须手动更新。重名 ID 要用方法和路径 |
| 已选操作消失、资源拆分或匹配不唯一 | 阻止写入，列出无法匹配的项，要求调整清单。不能凭相同页面标识覆盖另一个来源 |
| 方法、操作类型或行级与页面级位置改变 | 要求清单明确选择新操作，预览标出新旧行为，使用 `--write --expect HASH` 确认。确认不能跳过校验或强制覆盖冲突 |
| 字段变化 | 按位置和名称匹配，显式清单优先，其次是兼容的 Studio 手改值，最后是新文档推断值。保留标签、顺序、可见性和主题。新增必填字段必须显示。请求排除只读字段，展示排除只写和密码字段 |
| 只改了文档描述或排版 | 如果只有原文摘要变化，仅更新状态，报告中单独标明。不会重写生成代码 |

来源使用规范化的项目相对文件路径或可保存的完整 URL。跨来源标识冲突、不相关的同名资源以及旧记录只有文件名时，禁止自动猜测。旧记录首次关联需显式指定原页面，核对文件名、摘要和操作。已有映射由 Studio 和 CLI 共同维护，保留原页面标识和来源。

## 写入和菜单

| 默认路径 | 归属与冲突处理 |
| --- | --- |
| `src/pages/<slug>/index.html`、`src/scripts/<slug>.js`、共享 `src/scripts/api.js` | 仅缺失时创建，后续由项目维护。新页面遇到已有手写入口时终止 |
| `src/layouts/generated/<slug>.html`、`src/scripts/generated/<slug>.js`、共享 `src/scripts/generated/resource.js` | 只写内容变化的文件。手改受管文件且将被替换时阻止整个批次，列出冲突路径 |
| `src/layouts/menu.html` | 启用菜单后一次合并全部缺失链接。按清单顺序追加，自动发现使用稳定的标识顺序。用 `data-nb-id` 和解析后的目标路径核对身份，保留已有标题、图标和分组。标识与目标冲突时报错。未知布局列出待手工接入的链接 |
| `.netbaui/studio.json` | 合并一次，复用版本 1 的页面、来源、原始默认值和文件摘要，保留其他页面。应与源码一起提交以便 CI 复现。发布不需要此文件 |

空白 Shell 的示例应涉及 12 个不同文件，包括 5 个首次创建的文件、5 个受管文件、1 份菜单和 1 份状态。

## CI 与实现约束

- 命令成功时**退出码**为 0，参数、输入、映射、冲突或写入失败为 1。只有 `--check` 发现可应用差异时返回 2。错误优先于差异。CI 推荐提交固定的本地文档，再单独执行 `netbaui build`。
- **JSON 报告**使用 `version`、`status`、`planHash`、`pages`、`files` 和 `diagnostics`。状态为 `listed`、`clean`、`pending`、`written` 或 `blocked`。未形成计划时摘要为 null。诊断定位到来源、资源、操作、字段或文件，并给出修复建议。报告不回显原文、凭据或文件正文。
- **Rust CLI** 解析参数，Node 入口继续转发参数和退出码。复用 Studio 的 `document.rs`、`generate.rs` 和 `store.rs`。先用现有 `contract.js` 和测试固定映射结果，再将分组和合并移至 Rust 供两个入口共用。保留 Studio 的模拟预览和同 URL 关联页面限制。
- **整批校验**时每份文档只读取一次。共享输出去重，同一路径不同内容报错。用项目与批次配置、当前映射、文档摘要及按路径排序的变更前后摘要计算稳定的 `planHash`，排除时间和随机会话 ID。暂存整个候选项目执行一次 `BuildRequest::Check`。写入前复核状态和目标，拒绝越界、链接或过期计划。逐文件替换，失败时仅回滚仍属于本次写入的内容，保留并发编辑。
- **输入限制**沿用 [Studio 的映射和限制](dev-studio.zh-CN.md#限制与写入保护)。单份最多 4 MiB、500 个可解析操作，每页最多 64 项。内部引用和扁平 JSON 表单按现有能力处理，外部引用、复杂联合和上传需要人工接入。未选接口可警告，已选项不支持则失败。HTTP(S) 读取沿用超时、代理和回环直连规则，不跟随跳转或服务声明。CLI 拒绝含用户信息、查询串或片段的地址。受保护文档请用本地副本。

验收覆盖首次生成、重复零差异、Studio 与 CLI 双向编辑、改路径和必填变化、菜单冲突、过期计划和中途回滚。比较原生 CLI 与 Node 入口的输出，在三种浏览器中核对键盘操作、取消请求、204 和字段错误。生产站点只包含应用所需的 HTML、CSS、JS 和静态资源。
