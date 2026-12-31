# Studio 业务模块

[English](studio-modules.md) · [Studio](dev-studio.zh-CN.md) · [ERP 集成](../examples/applications/erp/README.zh-CN.md)

## 接入已有页面

在「应用 → 业务模块」填写小写英文标识和名称，展开「归属、依赖和菜单」。选择页面时一起收集已有的数据控制器和启动脚本。可继续添加模块独占的组件、布局、流程、资源和脚本路径，公共资源可不指定归属。选择菜单入口，填写分组、前置模块和可见角色，多个值用逗号分隔。审阅后写入并构建。旧项目无需先创建 `src/modules.json`。

第 1 版清单记录文件归属和模块版本。实际行为由 HTML、CSS、JS、TS 和页面控制器定义。一个模块可包含多个页面。Studio 合并手动声明与编译器静态引用，检查循环依赖、缺失文件、归属冲突和缺失模块。「查看模块数据与事件」列出控制器中的变量、接口与动作。动态拼接路径和二进制依赖需人工核对。页面分别构建入口，公共逻辑通过 ES 模块共享，延后使用的功能可以动态导入。清单不会向生产页面注入路由或加载器。

更改模块标识时同步更新依赖。移动文件归属保留磁盘路径。在文件树移动源码时，规范格式的清单会在同一次审阅中更新，移动的文件解除自动升级关联。删除前先解除文件归属。「生成菜单片段」写入 `layouts/modules.html`。将片段引入布局，通过会话适配器显示允许访问的链接。菜单可见性仅供交互，后端需要校验每次访问。

## 从模板创建

在「从模板创建」中提供同源接口、数组路径及逗号分隔的字段，审阅生成的页面和控制器。打开数据面板继续调整请求、校验、标题和事件。进销存供应商接口可填 `/api/suppliers`、`data.items` 和 `id,name`。后端返回部分数据时需另行配置服务端分页。

| 模板 | 初始约定 |
| --- | --- |
| 标准 CRUD | 第一列为键。其余字段用 POST 新增，通过记录路径 PATCH 更新或 DELETE 删除。 |
| 主从单据 | 映射单号、商品、数量、单价。提交单号与 `lines` 数组，服务端复核明细及总额。 |
| 审批处理 | 向列表接口提交行键、版本、动作和处理意见。 |
| 树形分类 | 前两列为行键及父键。 |
| 角色分配 | 按行键 PATCH 提交标识、新角色和原角色。 |
| 指标看板 | 汇总首列以外的数值字段。仅统计已读取集合，分页数据请接服务端统计。 |

可复制模块使用 `pages/vendors/` 这样的独立子目录。复制时保留目录内部的相对路径。导出携带可解析的本地文本依赖，导入前需先安装匹配版本的前置模块。仅导入可信源码，模块文件包上限 3 MiB，公共文件和绝对地址需单独审阅。新版导入校验上次生成摘要，本地手改冲突或新版遗漏原文件时停止覆盖。可用工程历史或 Git 恢复。

## 业务组件与编辑

提取带 ID 和数据绑定的选区，Studio 写入 HTML 和 `.html.bindings.json` 配套文件，保存相关控制器、表达式、参数与支持的样式。插入新实例默认创建独立变量，也可选择复用已有数据源作为输入或双向绑定。输出使用 `nb:` 事件和 `$event`。跨页插入可一次撤销。版本导出可包含静态嵌套组件和文本模块。外部选择器、复杂样式、二进制素材与手写监听器需另行核对。升级组件定义不会静默改写既有实例的业务控制器。

在服务端分页配置中将页码或偏移量映射到变量，指定起始值 0 或 1。其他查询参数变更时回到起始位置。删除后服务端应返回纠正后的位置及对应行，Studio 读取该位置同步控件，避免再请求一遍。公共流程入参写入 `$result`，调用方可继续使用流程最后一步的结果。表达式追加步骤支持独立精度、舍入以及中间值预览，显示精度在绑定中设置。

明细表支持用制表符粘贴多行、组合唯一键（如 `sku,batch`）和关联快照。「行增量」用于独立的提交数组。直接调用 `detailRows(table,{columns,incremental:true},onPatch,signal)` 时，同一轮有效变更会合并。依次应用 `removed` 的删除位置、`changes` 的行更新，再设置 `length`。不要修改返回的行对象。调用 `snapshot()` 按需取得当前行，提交前用 `reportValidity()` 检查整表，销毁时中止信号。旧调用仍同步接收完整数组。

## 项目扩展

从 `@netba/ui/dist/data/scope.js` 和 `@netba/ui/dist/data/extensions.js` 独立导入。应用持有根作用域，再分配模块、页面、实例作用域。通过显式父级引用共享状态、事件或缓存。子作用域销毁时释放订阅，`invalidate` 取消待处理读取并清空缓存，退出应用时销毁根作用域。状态只保存在内存中。跨窗口建议发送失效通知并重新向后端读取。

```js
import {createScope} from '@netba/ui/dist/data/scope.js';
import {createExtensions} from '@netba/ui/dist/data/extensions.js';

const app = createScope('erp');
const page = app.child('catalog').child('edit');
const tools = createExtensions({signal: page.signal});
tools.install([{
  api: 1, kind: 'validator', name: 'positive',
  setup() {
    return {value: n => Number.isSafeInteger(n) && n > 0};
  }
}]);
app.on('saved', id => page.state('id',null).set(id), page.signal);
if (tools.get('validator','positive')(42)) app.emit('saved',42);
app.destroy();
```

支持 `component`、`source`、`editor`、`validator`、`expression`、`step` 和 `template` 七种可信函数。同步 `setup` 接收取消信号和依赖读取函数，只能读取 `needs` 声明的扩展，例如 `['source/stock']`。返回 `value` 函数和可选的同步 `dispose`。初始化失败时回滚当前批次，销毁顺序与依赖顺序相反。调用期间的异常由消费动作捕获。注册表只在主动导入的项目代码中运行，Studio 不执行配置中的脚本。可参考 [ERP 首页](../examples/applications/erp/overview.js) 的数据源与组件组合。
