# 用 netbaui openapi 批量生成和同步后台页面

[English](openapi-cli.md) · [Studio](dev-studio.zh-CN.md) · [示例清单](openapi-example/netbaui.openapi.json)

`netbaui openapi` 和原生 `netbaui-rs openapi` 使用相同的参数和退出码。首次运行生成页面，再次运行按同一来源和保存的映射增量同步。**默认预览，只有 `--write` 会写入。** 命令只读取指定的接口文档，不调用业务接口。使用旧版私有包时，请先用当前源码重新构建并安装匹配的 CLI。

原生 CLI 和 Studio 保留顶层 `data` 优先规则。嵌套响应可逐层识别元数据旁唯一的 `data`、`payload`、`result` 或 `page`，例如列表 `payload.page.records` 和总数 `payload.page.meta.count`。同层数字字段 `total`、`totalCount`、`count` 优先于 `pagination` 或 `meta` 内的数字。详情独立推断，例如 `data.result`。写入前请检查映射，歧义列表请明确配置 `rows` 与 `total`。用 `--list --json` 核对推断的分页映射。特殊协议可在应用的请求适配器中处理。

## 一次性生成

在已有项目中直接传入一份或多份文件或 URL。支持 OpenAPI 3.0、3.1 和 Swagger 2.0，按内容识别 UTF-8 JSON 或 YAML。URL 指向原始文档，不能使用 Swagger UI 网页。

```sh
netbaui openapi http://localhost:8080/v3/api-docs --list
netbaui openapi http://localhost:8080/v3/api-docs contracts/teams.json --menu
netbaui openapi http://localhost:8080/v3/api-docs contracts/teams.json --menu --write
netbaui build
```

| 参数 | 行为 |
| --- | --- |
| `--list` | 无需项目即可列出资源路径、建议标识、操作、推断映射和跳过原因 |
| `--batch FILE` | 指定批次清单，与位置参数互斥。都省略时只查找项目配置目录下的 `netbaui.openapi.json`，找不到就报错，不扫描目录 |
| `--menu` | 直接传入来源时，为识别到的 Shell 或 Admin 菜单补上缺失入口。默认关闭。使用清单时只读取清单的 `menu` |
| 默认预览 | 列出页面、操作、字段和文件差异。检查候选项目，不写源码、状态或发布目录 |
| `--write` | 检查通过后应用整批变更。无差异直接成功。发布仍由 `netbaui build` 负责 |
| `--write --expect HASH` | 重新计算计划，仅在与已审阅的 `planHash` 完全一致时写入。适合远程输入和需确认的行为变更 |
| `--check` | 只读检查源码和映射是否需要同步，供 CI 使用 |
| `--json` | 标准输出只写一份结构化报告，警告和错误见 `diagnostics` |

`--list`、`--write`、`--check` 至多选一个。`--expect` 只能与 `--write` 同用。沿用 `--config` 和 `--ui-root`。命令行路径相对当前工作目录，清单内文件相对清单目录。其他命令不会自动触发导入或同步。运行 CLI 无需启动开发服务器。

## 用清单固定生成范围

从[空白工作台](app-shell.zh-CN.md#从空白工作台开始)开始。将[批次清单](openapi-example/netbaui.openapi.json)、[项目接口](openapi-example/projects.yaml)和[团队接口](openapi-example/teams.json)放在项目根目录。也可将任一 `input` 换成 HTTP(S) 地址。在有匹配 CLI 的项目目录中运行以下命令。

```sh
netbaui openapi --batch netbaui.openapi.json
netbaui openapi --write
netbaui openapi --check --json
```

也可以直接从已安装依赖的 NetbaUI 仓库根目录试用。下面的路径指向新建的项目，清单里的两个输入相对清单本身定位。

```sh
pnpm build
pnpm netbaui init my-admin --template shell
cp docs/openapi-example/* my-admin/
pnpm netbaui openapi --config my-admin/netbaui.config.json
pnpm netbaui openapi --config my-admin/netbaui.config.json --write
pnpm netbaui openapi --config my-admin/netbaui.config.json --check
pnpm netbaui build --config my-admin/netbaui.config.json
```

`version: 1` 清单由全局 `menu` 和非空 `sources` 组成。每个来源指定 `input`，可选请求前缀 `base` 和页面列表 `pages`。省略 `base` 时，已有页面保留原前缀，新页面从同源根路径请求。静态站点的 `base` 独立配置。显式页面要求唯一 `slug` 和非空 `operations`，可覆盖 `title`、`rowKey`、`rows`、`total`、`pageKey`、`sizeKey`。拒绝未知字段、空清单、重复选择、跨资源组合和无效映射。每页最多一个列表。行操作需要可读的行键。带总数的页码分页需要两个不同的查询参数及有效的列表和总数路径。例如用 `"rows": "payload.entries"` 指向对象数组、`"total": "meta.found"` 指向数字。根数组使用空路径并采用本地分页。

在 [Studio 的批量生成面板](dev-studio.zh-CN.md#可视化编辑批次清单)可以直接编辑默认清单。全局 `menu` 开启时，指定页面可用 `"menu": false` 跳过该页，或用 `"menuTitle": "项目列表"` 设置新增链接的文字，默认使用页面标题。名称最多 80 个字符。只追加缺少的菜单项，已有链接保持原样。这两项是可选的版本 1 扩展。旧版 CLI 拒绝未知字段，团队使用扩展前请先升级本地和 CI 的工具。

示例首次生成 **2 页、6 个操作和 2 个菜单入口**。项目页通过稳定的操作 ID 选取 5 项，团队页按方法和路径选取 1 项。清单没有选中 `deleteProject`。

| 接口 | 生成的界面和行为 |
| --- | --- |
| `GET /api/projects` | 查询框、表格、空状态和重试。传入 `page`、`limit`，从 `items`、`total` 读取行和总数 |
| `GET /api/projects/{id}` | 按行键加载详情，在对话框中展示可读字段 |
| `POST /api/projects`、`PATCH /api/projects/{id}` | 新增和编辑表单。带入已有行数据，检查必填和格式，防止重复提交 |
| `POST /api/projects/{id}/archive` | 归档前要求填写原因并确认。对行键编码，处理 204 成功响应并刷新列表 |
| `GET /teams` | 读取根数组，使用本地分页 |

应用通过 `request({ operation, method, path, query, body, signal })` 对接后端。页面的 `can(operation, row)` 控制操作可见性。服务端负责最终授权。生成的列表页打开后可能发送真实请求，示例文档本身不提供后端。

## 选择列表分页协议

编译时读取 `sizeKey` 对应查询参数的闭区间 `minimum`、`maximum`、枚举 `enum` 和有效的整数默认值 `default`。例如 `{type: integer, enum: [3, 7, 12], default: 7}` 首次请求 7 条，只提供三个合法选项。未配置枚举时，从 10、20、50、100 中保留范围内的选项，并加入初始条数。无有效默认值时将 10 调整到合法区间，枚举优先使用 10，其次取最小合法值。只有一个选项时隐藏选择器。条数须为 JavaScript 安全正整数。修改限制后需重新审阅生成结果。`multipleOf` 和开区间等其他限制由请求适配器处理。

在 `sources[].pages` 的页面条目配置一种协议。下例假定请求包含可选字符串 `after` 和条数参数 `limit`，响应中的下一页令牌可以省略。

```json
{
  "slug": "members",
  "operations": ["listMembers"],
  "rows": "data.items",
  "paging": "cursor",
  "pageKey": "after",
  "sizeKey": "limit",
  "nextCursor": "data.meta.token"
}
```

| 数据格式 | 映射 |
| --- | --- |
| 一次返回全集 | 不配置分页参数。根数组使用 `rows: ""`。由表格在本地切片。 |
| 页码 | 使用 `pageKey`、`sizeKey`、`rows` 和数字 `total` 路径。默认从 1 开始，`paging` 为 `zero` 时从 0 开始。 |
| 偏移量 | 设置 `paging: "offset"`，例如 `pageKey: "offset"` 和 `sizeKey: "limit"`。偏移量等于跳过的记录条数。 |
| 无总数 | 上述两种数字协议可用布尔字段路径 `hasMore` 代替 `total`，按顺序前后翻页。 |
| 游标 | 配置 `paging: "cursor"`、`pageKey` 和 `nextCursor`。服务端固定条数时可省略 `sizeKey`。可选 `previousCursor` 指向上一页游标，否则回退使用本次查询历史。 |

首次请求省略游标。后续将原令牌作为查询值传给原接口，绝不把令牌当作 URL。末页省略下一页令牌或返回 null。下一页令牌与当前令牌相同、总数非法或请求失败时显示重试操作。重新查询、清空筛选或调整条数会回到起点。有歧义时请显式设置路径。生成的 `ListResponse` 仅描述映射字段。扩展分页按需引入 `_paging.js`。在版本 1 清单中使用新字段前请同步升级 Studio 和 CI 工具。

## 独立请求模块

从 0.13.0 开始，CLI 与 Studio 同时生成独立 ESM 和类型声明。可在 `src/scripts/` 的自有模块中复用已选择的操作，不引入表格或 DOM。生成页面使用相同的请求模块。

```js
import { request } from './api.js';
import { createRequests } from './generated/projects.requests.js';

const api = createRequests(request);
const controller = new AbortController();
const result = await api.listProjects({ query: { page: 1, limit: 10 }, signal: controller.signal });
console.log(result);
```

操作名使用 operationId 或方法和路径，如 `api['GET /teams']`。行操作传入 `id`，请求模块负责路径编码。可传 `body`、`query` 和 `signal`，卸载时调用 `controller.abort()`。请求返回适配器的原始响应，类型为 `unknown`。`Operations` 中的 result 描述页面投影。调用方负责校验外层数据、错误处理及操作授权，不会自动执行页面的 can 回调。

## 增量同步

把示例 `projects.yaml` 中三条路径的前缀从 `/projects` 改为 `/v2/projects`，保留操作 ID，并把 `Project.required` 从 `[name]` 改成 `[name, ownerEmail]`。再次运行 `netbaui openapi` 可看到 5 个已选操作的路径变更，以及新增、编辑表单的必填约束变化。文件差异如下。

```text
settings  .netbaui/studio.json
update  src/scripts/generated/projects.js
update  src/scripts/generated/projects.requests.js
update  src/scripts/generated/projects.types.d.ts
pending · 2 pages · 4 files
```

此时 `--check` 返回 2。执行 `--write` 后，原页面地址、菜单、项目适配器和团队页面保持不变。表单字段由生成的 JS 描述，因此这次不需要改 HTML。重复运行时没有差异，`--check` 返回 0，文件时间戳不变。

| 情况 | 决策 |
| --- | --- |
| 自动发现 | 按路径分组，标签只建议标题。首次为每个列表资源选择列表、详情、新增和编辑。现有页面保持原选择，新操作仅提示。新资源按首次规则处理 |
| 显式清单 | 只处理列出的页面和操作。允许单独动作页、删除和自定义操作。移除某项会从该页移除操作。移除整页只停止本清单对该页的同步，不删除文件、菜单或历史映射 |
| 操作改名或迁移 | 同一来源内先按唯一 `operationId`，再按请求方法和完整路径一对一匹配。显式选择器必须在新文档中成立。ID 可跟随路径迁移，字面路径必须手动更新。重名 ID 要用方法和路径 |
| 已选操作消失、资源拆分或匹配不唯一 | 阻止写入，列出无法匹配的项，要求调整清单。不能凭相同页面标识覆盖另一个来源 |
| 方法、操作类型或行级与页面级位置改变 | 要求清单明确选择新操作，预览标出新旧行为，使用 `--write --expect HASH` 确认。确认不能跳过校验或强制覆盖冲突 |
| [数据字典](dev-studio.zh-CN.md#数据字典和关联接口) | 保留兼容绑定。关联的 GET 列表可来自同一文档内未生成页面的资源。同步检查值、名称和上级参数，跟随操作 ID 更新路径。手填路径保持不变。CLI 不请求业务数据 |
| 字段变化 | 按位置和名称匹配，显式清单优先，其次是兼容的 Studio 手改值，最后是新文档推断值。保留标签、顺序、可见性和主题。新增必填字段必须显示。请求排除只读字段，展示排除只写和密码字段 |
| 只改了文档描述或排版 | 如果只有原文摘要变化，仅更新状态，报告中单独标明。不会重写生成代码 |

来源使用规范化的项目相对文件路径或可保存的完整 URL。跨来源标识冲突、不相关的同名资源以及旧记录只有文件名时，禁止自动猜测。旧记录首次关联需显式指定原页面，核对文件名、摘要和操作。已有映射由 Studio 和 CLI 共同维护，保留原页面标识和来源。

## 写入和菜单

| 默认路径 | 归属与冲突处理 |
| --- | --- |
| `src/pages/<slug>/index.html`、`src/scripts/<slug>.js`、共享 `src/scripts/api.js` | 仅缺失时创建，后续由项目维护。新页面遇到已有手写入口时终止 |
| `src/layouts/generated/<slug>.html`、`src/scripts/generated/<slug>.js`, `<slug>.requests.js`, `<slug>.requests.d.ts`, `src/scripts/generated/<slug>.types.d.ts`、共享 `src/scripts/generated/resource.js`、可选的 `src/scripts/generated/_lookups.js` 和 `src/scripts/generated/_paging.js` | 只写内容变化的文件。手改受管文件且将被替换时阻止整个批次，列出冲突路径 |
| `src/layouts/menu.html` | 启用菜单后一次合并全部缺失链接。按清单顺序追加，自动发现使用稳定的标识顺序。用 `data-nb-id` 和解析后的目标路径核对身份，保留已有标题、图标和分组。标识与目标冲突时报错。未知布局列出待手工接入的链接 |
| `.netbaui/studio.json` | 合并一次，复用版本 1 的页面、来源、原始默认值和文件摘要，保留其他页面。应与源码一起提交以便 CI 复现。发布不需要此文件 |

示例在空白 Shell 中写入 18 个不同文件，包括 5 个首次创建的文件、11 个受管文件、1 份菜单和 1 份状态。

## CI 检查

把本地接口文档、批次清单、生成的源码和 `.netbaui/studio.json` 一起提交。CI 在项目根目录运行以下命令。用固定的本地文档可避免依赖远程服务的可用性。

```sh
netbaui openapi --check --json > openapi-report.json && netbaui build
```

| 退出码 | 含义 |
| --- | --- |
| `0` | 检查一致。普通预览发现待写入的变更也会成功 |
| `1` | 参数、文档、映射、冲突、校验或写入失败，优先于待同步差异 |
| `2` | 仅 `--check` 使用，表示存在待同步差异。请在本地审阅、写入并提交 |

`--json` 输出一份版本为 1 的报告。查看 `status`（`listed`、`clean`、`pending`、`written`、`blocked`）、`pages` 中的操作和变更、`files` 中的文件路径与前后摘要，以及 `diagnostics` 中的警告和错误。页面和操作的 `selected` 表示是否纳入本次生成。文本报告用 `+` 和 `-` 表示选中和未选中，`*` 表示必填。只列出候选项或无法形成计划时，`planHash` 为 `null`。

`requiresConfirmation` 为真时，先审阅变更，再把本次 `planHash` 传给 `netbaui openapi --write --expect HASH`，并沿用相同来源和选项。文档、清单、项目配置、已保存映射或计划中的文件摘要变化后，旧摘要失效。不要在 CI 自动确认行为变化。

## 写入保护与限制

- CLI 与 Studio 共用原生 Rust 解析、映射、增量合并和生成逻辑。[页面设计](dev-studio.zh-CN.md#设计生成页面)保存在 `.netbaui/studio.json`。提交该文件可以让同步保留自定义字段和按钮设置。请同步升级本地和 CI 的 CLI。CLI 和 Studio 的批量生成功能读取相同清单。单页编辑器独立工作。
- 每份文档读取一次。共享文件只规划一次。存在变更时先在临时目录检查整批候选源码。写入前复核状态和目标，拒绝越界、符号链接和过期计划。写入或复查失败时，仅回滚仍与本次写入内容相同的文件，保留并发编辑。
- 沿用 [Studio 的映射和限制](dev-studio.zh-CN.md#限制与写入保护)。每份文档最多 4 MiB、500 个可解析操作，每页最多 64 项，项目状态最多 4 MiB。支持内部引用和扁平 JSON 表单。外部引用、复杂联合和上传需要手动接入。无法解析的未选接口会有警告，显式选择这些接口会报错。
- HTTP(S) 读取沿用超时、代理和回环直连规则，不跟随跳转或服务声明。CLI 拒绝含用户信息、查询串或片段的地址。受保护文档请用本地副本。不要在路径、字段或枚举中放置密钥。
