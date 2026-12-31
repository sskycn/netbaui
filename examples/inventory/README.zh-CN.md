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
