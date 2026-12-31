# 七模块 ERP 与 SQLite 联调

[English](README.md) · [Studio 模块说明](../../../docs/studio-modules.zh-CN.md)

先按[进销存说明](../../inventory/README.zh-CN.md)创建独立工程，导入三组 OpenAPI 页面并启用服务端会话，三个接口文件保留在工程根目录。在「应用 → 业务模块」新建 `system`，名称填「系统管理」，选择「角色分配」，接口填 `/api/members`，数组路径填 `items`，字段填 `name,role`。审阅写入。角色接口使用原角色检查并发变更。

在本目录执行以下命令，将示例路径换成实际路径。组装器默认使用仓库中的[采购申请工程](../purchasing/README.zh-CN.md)，也可通过 `--approval` 指定另行配置的同结构工程。

```sh
python3 -B assemble.py /path/to/inventory /path/to/erp
cd /path/to/erp
netbaui-rs build
netbaui-rs test
netbaui-rs check --deep
python3 -B erp.py --db ../erp.sqlite --account reviewer --role admin
python3 -B erp.py --db ../erp.sqlite --account buyer --role clerk
python3 -B erp.py --db ../erp.sqlite --root dist
```

打开[登录页](http://127.0.0.1:8080/login.html)。服务只监听回环地址，数据库放在站点目录之外，账号密码至少 12 个字符。管理员先创建分类、供应商和商品，采购员提交申请，管理员通过另一个会话处理审批。审批使用提交时单价，到货入库和销售出库分别过账。通过库存及报表检查数量与金额。管理员可调整其他账号的角色，原角色不匹配或审批人仍有待处理单据时拒绝相应变更。

在安装了开发测试依赖的源码仓库运行 `node examples/applications/erp/verify.mjs /path/to/erp`。每种浏览器分别使用临时数据库，经过真实 HTTP 接口联调，结束后清理账号。构建后的前端无需 Node.js 或 Studio。

组装脚本要求标准源码布局，只写入新工程。`src/modules.json` 包含基础资料、采购、销售、库存、审批、报表和系统管理七组归属。新增页面接入进销存会话，首页使用可选扩展刷新库存。再次生成应用时需核对这些集成文件。请使用已审阅的工程，不要把项目根目录、Studio 或回环联调服务直接暴露到公网。
