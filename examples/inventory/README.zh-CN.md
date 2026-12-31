# Studio 进销存接口联调

独立的 Python 3 与 SQLite 服务只监听本机回环地址，数据库初始为空，没有内置用户或单据。UI 库和原生 CLI 均不依赖 Python 或 SQLite。

1. 在空白项目中通过 OpenAPI 向导导入 `products.json`、`categories.json`、`suppliers.json`。页面标识取文件名去掉后缀，API 基址填写 `/api`。启用删除，排序和方向参数分别填 `sort` 与 `direction`，商品批量删除可选填 `/products/batch-delete`。向导会添加基址。
2. 在 **应用** 选择进销存，启用服务端会话。资料写入角色填 `admin`，过账填 `admin,clerk`，`viewer` 只读。生成并审阅后，以 `/` 为基址交付服务端版本。
3. 在本目录创建私有数据库，确保数据库在发布目录外。交互输入至少 12 位密码。

```sh
python3 server.py --db ./private.sqlite --account operator --role admin
python3 server.py --db ./private.sqlite --root /path/to/project/release-server
```

访问终端显示的地址。依次创建分类、供应商和商品，分类名要一致，采购入库后再销售。可用不同账号重复第一条命令创建其他角色。运行 `python3 test_http.py` 验证 HTTP 接口和并发写入。

## 接口约定

* 同源表单提交到 `POST /api/login`。会话有效期 15 分钟。`GET /api/session` 返回账号和角色，`POST /api/logout` 注销会话。
* `GET /api/stock` 返回带十进制字符串单价与金额的库存。`GET /api/orders` 返回已过账单据及明细。追加 `?requestId=...` 仅查询当前账号的对应回执。
* `POST /api/orders` 需要唯一 `requestId`、`kind`（`purchase` 或 `sale`），采购时提供供应商 ID。每单 1–1000 行，不重复选品，每行包括商品 ID、正整数数量与字符串单价。后端核价，以整数分计算，同一事务写入库存与回执。首次成功返回 201，同账号同单重试返回 204。相同标识内容不同返回 409，库存或价格无效返回 422，全单回滚。
* 回执丢失后查询结果或沿用原标识重试。不同标签页独立新建的单据不会自动去重。库存金额按当前目录价计算，销售金额按过账时的单价计算。

本机联调服务不对外部署。正式环境由宿主提供 HTTPS、身份与权限校验、审计、限流和备份。禁止发布数据库和工程根目录。

## 分页查询与回执核对

单据主表使用 `GET /api/orders?view=page&page=1&limit=20`，返回 `items` 和 `total`，每页最多 200 条。`kind=sale` 和 `kind=purchase` 分别筛选销售与采购，`q` 匹配单号或往来单位，`from` 与 `to` 按 ISO 日期筛选，包含首尾两天。`view=detail&id=42` 按需读取明细，`view=summary` 返回筛选范围内的分类汇总。为保护原来在浏览器汇总的旧报表，无参数旧接口仍返回全集。大数据项目应使用显式视图。库存报表分别读取 `/api/stock?view=summary` 和当前商品页。已有数据库在首次启动时回填单据索引。

浏览器按来源、账号和页面将单据保存在 IndexedDB。已登录的客户端随单据附带账号标识以发现其他标签切换账号，权限由服务端会话校验。回执的 `business` 来自原始请求，包括操作类型、供应商、各行商品编号、数量和价格。收到 409 或查到内容不符的回执时，单据保持锁定。可在列表中核对未确认单据，其他业务可新建单据。不要把未确认的交易换编号重新录入。在仓库示例目录运行 `python3 -B benchmark.py`，可在临时库中测量 10 万张真实过账记录。

## 冲突核对与旧版迁移

发生冲突时，比较原单与回执，向业务方核对实际过账结果，再勾选确认。可仅归档原单，也可归档并复制成新的可编辑草稿。两项写入共用一个 IndexedDB 事务。新草稿不携带旧请求标识，不会自动发送。未经核对再次提交仍可能造成重复业务。

旧版无参数 `GET /api/orders` 保留全量结果，通过 `X-Order-View: legacy-full` 和 Link 提示迁移。先用 `?view=migration` 预览总数与页数，再将列表切换到 `view=page`、明细切换到 `view=detail&id=…`，汇总改用 `view=summary` 或 `view=categories`。跨分类单据在各分类分别计一次，金额只计对应行。缺少分类快照的历史行归入“未记录分类”。按日期和类型使用事务内更新的日汇总，关键词筛选可能扫描历史单据。

升级前请备份数据库。首次启动会补齐历史汇总。`python3 server.py --db ledger.sqlite --totals check` 逐单核对回执和汇总，显式使用 `--totals rebuild` 可在单一事务中修复汇总，不改库存或回执。`python3 -B benchmark.py` 用临时数据库验证十万笔过账。
