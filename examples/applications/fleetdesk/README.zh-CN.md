# 澄川运维 · Fleetdesk

[English](README.md)

这是一个水厂设备和维护工单管理前端，用 NetbaUI 0.12.0 原生安装包执行 `netbaui-rs init fleetdesk --template shell` 后从空白工作台搭建。手写部分也兼容 0.13.0。界面使用简体中文。

## 启动

复制完整示例目录到工作区，保留已生成源码，运行 `netbaui-rs dev --reload` 预览。可选的契约同步和可视化编辑需要独立安装 [Netba Studio](https://github.com/sskycn/NetbaStudio)。

```sh
netbastudio openapi operations.yaml --list
netbastudio openapi
netbastudio openapi --write
netbastudio openapi --check
netbastudio dev --reload
```

打开终端显示的应用地址，保留 `/ops/` 前缀。另一个本机地址是 Studio。选择已保存的设备或工单页，调整字段、主题、操作，先查看变更再应用。编辑后重跑 `openapi --check`。把 `.netbaui/studio.json` 与生成源码一起保存。页面入口、与 `api.js` 同级的脚本和布局由项目维护，生成片段及请求模块通过契约或 Studio 更新。

示例通过 `styles` 声明脚本生成的控件、表格和对话框需要的 `card`、`data`、`modal`、`pages`。标记中的类仍由编译器识别。若脚本新增其他模块的组件，请补充对应分组，或移除 `styles` 恢复动态标记的完整样式表回退。已有项目可保留原配置。

## 走完一次值班流程

1. 初始有 18 台设备、4 张未完工单。刷新总览，切换主题，尝试窄屏导航。
2. 在**设备台账**中查找“循环”，清空查询后添加设备。填写唯一名称、区域、状态并记下编号。行末菜单提供详情、编辑和删除。
3. 在**维护工单**中为该编号新建工单并分派负责人，返回总览确认数量。打开工单菜单，选择**完工**，填写处理记录并确认。设备状态由值班员另行更新。
4. 有关联工单的设备无法删除。先删除对应工单，再删除设备，核对总览数字。**值班手册**由 `src/data/handbook.json` 在编译期生成，可进入交班简报。静态站点显示预览，开启 SSR 后显示当前班次。

默认使用虚构记录，按应用首页路径保存在本站浏览器存储的 `fleetdesk:sample:v1:` 键下。删除该键后刷新可恢复样例。请勿输入真实人员、凭据或生产数据。示例不含账号、服务端存储、并发写入控制或权限系统。

## 切换业务接口

把 `src/scripts/api.js` 改为下面的导出并重新构建。生产依赖图会排除 `sample.js`。示例使用同源接口，将 `/api/` 单独转发到业务服务，前端挂载到 `/ops/`。在 `src/scripts/http.js` 中接入所需请求头和响应转换。授权、校验和业务约束由后端执行。

```js
export { request } from './http.js';
```

- [OpenAPI 文档](operations.yaml)和[生成清单](netbaui.openapi.json)描述 11 个资源操作。列表接受 `page`、`limit`、`q` 和 `state`，返回 `{items, total}`。行操作使用返回的编号。字段错误可用 HTTP 422 和 `{"errors":{"name":"设备名称已存在"}}`，成功写入可返回 204。
- 手写总览请求 `GET /api/summary`。返回整数 `count、running、attention、pending` 和三个数组。`queue` 含 `task、device、owner、priority`，`zones` 含 `name、count、running`，`inspections` 含 `id、name、zone、inspection`。参考[总览视图](src/scripts/overview.ts)和[示例数据](src/scripts/sample.js)。
- 可选 SSR 请求 `GET /api/shifts/current` 及 `GET /api/shifts/:id`，返回 `{"title":"晚班","note":"巡检完成","items":[{"text":"复核水泵"}]}`。`FLEETDESK_ORIGIN` 只设置服务端 GET 的上游。浏览器继续使用项目自己的适配器。

## 验证和发布

用 Ctrl+C 停止开发服务，每次发布使用新目录。

```sh
netbaui-rs check
netbaui-rs test
netbaui-rs analyze --json
netbaui-rs build
netbaui-rs release site-v1
netbaui-rs preview --out-dir site-v1 --check
netbaui-rs preview --out-dir site-v1
```

纯静态托管只需把公开资源挂到 `/ops/`，禁止对外提供清单。原生服务需要保留完整发布目录。需要 SSR 时，在项目目录中设置上游并运行以下命令。

```sh
export FLEETDESK_ORIGIN=http://127.0.0.1:9090
netbaui-rs release site-ssr --ssr netbaui.ssr.json
netbaui-rs serve --out-dir site-ssr --ssr netbaui.ssr.json
```

[路由文件](netbaui.ssr.json)留在公开目录外。此时 `/ops/brief.html` 和 `/ops/shifts/8` 都需要运行中的上游接口。发布校验只检查配置，不会访问业务接口。项目未内置后端。
