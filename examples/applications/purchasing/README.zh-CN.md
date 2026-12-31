# 采购申请与审批

[English](README.md)

本目录是通过 Studio 编辑的完整前端项目。独立 Python 3 宿主复用进销存的账号、会话及商品目录。宿主仅监听本机回环地址，适用于本地集成。公网部署应另行配置生产 HTTP 服务、传输保护、账号策略及审计。

## 独立运行

在本目录运行原生 CLI，旁边应有配套 UI 发行文件。数据库放在公开目录以外。分别为两个账号交互输入至少 12 位的不同密码。

```sh
netbaui-rs build
netbaui-rs check --deep
python3 -B host.py --db ../requests.sqlite --account buyer --role clerk
python3 -B host.py --db ../requests.sqlite --account reviewer --role admin
python3 -B host.py --db ../requests.sqlite --root dist
```

打开[登录页](http://127.0.0.1:8080/login.html)。空库没有商品。可使用已录入商品的进销存数据库，或在进销存管理员界面维护商品。独立宿主也开放相同的已认证同源 JSON 接口。先向 `POST /api/categories` 提交 `{"name":"茶"}`，再向 `POST /api/products` 提交 `{"category":"茶","name":"绿茶","price":"0.10"}`。服务不会自动创建账号、商品或审批结果。

## 编辑和验收

1. 运行 `netbastudio dev` 打开工作台。**数据** 面板维护 `src/pages/index.html.data.js` 的可识别生成区。手写扩展请放在生成区外。
2. 明细表写入 `rows`，通过 `catalog` 选择商品、回填单价、乘以正整数数量，并汇总两位金额。后端按当前价格、商品唯一性与数量独立核验，以整数分复算总额。
3. 指定审批人，至少录入一项商品。暂存后刷新，选中列表记录并重新打开。提交后禁止继续编辑。只有被指派的其他管理员可批准或驳回。驳回必填理由。申请人可重新打开、修改并再次提交。按状态、人员或单号查询，统计覆盖有权查看的全部匹配记录，每批默认 50 条，接口上限 200 条，打开时再读取明细。
4. 写入携带申请编号及预期版本。服务在同一事务中保留原请求，最近一次完全相同的请求可以安全重试。旧版本或同版本不同内容会返回 409。请刷新列表并核对，避免重新建单。会话过期后重新登录。审批只记录决定，不改变库存。
5. 在 [NetbaStudio](https://github.com/sskycn/NetbaStudio) 仓库执行 `pnpm build` 和 `pnpm exec playwright test tests/studio-purchasing.spec.mjs --project=chromium`。测试从空白项目导入静态布局、拖入明细表，用面板配置 17 个数据源、25 个绑定及 8 个事件，比对生成源码，再通过实际 HTTP 服务验证两账号流程。

## 价格与恢复

草稿与驳回单重开时保留原价。点击「核对最新价格」，逐行比较原价和现价，再决定是否接受。草稿可按原价保存。提交时服务端在写事务中复核现价，已保存的单价如有变动，还需核对 `priceChange` 中的 `from` 和 `to`。审批始终沿用提交价。版本冲突或尚未确认调价时保留编辑内容。响应丢失后可原样重试，或打开原单检查「处理历史」再操作。

列表接受 `status`、`q`、`offset` 和 `limit`，返回纠正后的实际位置。精确状态筛选和无条件统计使用事务内维护的汇总，全文搜索仍扫描匹配范围。用 `python3 -B host.py --db ../requests.sqlite --totals check` 核对汇总，必要时改为 `--totals rebuild`。运行 `python3 -B test_http.py` 和 `python3 -B benchmark.py` 可在临时数据库中复验并发及十万条申请。

单独复制本项目时，将`examples/inventory` 目录中的 `server.py` 和 `ledger.py` 一起放在 `host.py` 旁边。仅公开构建目录。

## 跨项目使用四个业务组件

在另一个工程打开「应用 → 组件版本」，依次导入 `controls/` 下的 JSON 文件，审阅并构建。在可编辑页面选中容器，从组件面板插入对应的 HTML 片段。使用默认的新变量即可隔离实例。商品选择器和明细表共用商品目录时，可在插入时复用已有数据源。发布前在数据面板核对实际接口。

| 版本包 | 输入和输出 |
| --- | --- |
| `person-picker.html.json` | 从 `GET /api/people` 获取审批人，选中姓名写入 `person`。 |
| `product-picker.html.json` | 从 `GET /api/catalog` 获取商品，选中商品编号写入 `product`。 |
| `order-lines.html.json` | 可编辑的 `rows` 明细，支持数量编辑、商品调价确认和精确合计。 |
| `request-table.html.json` | 按条件请求 `GET /api/applications`，显示分页结果和汇总，选中编号写入 `selected`。 |

组件包沿用采购服务的字段约定，登录、页面样式和提交由宿主页负责。重复插入时会分配独立的元素 ID 和变量名，按需在数据面板连接输出。版本包无需部署到公开目录。采购浏览器测试将四个组件导入空白工程，其中人员选择器插入两次，构建后连接 SQLite 服务验收。
