# TypeScript 使用指南

[English](typescript.md) · [快速入门](getting-started.zh-CN.md)

链接源码仓库前先构建，或安装[私有归档](compiler.md#install-from-a-private-archive)。类型声明随包提供；UI 导入不需要编译器 peer 依赖或额外类型包。浏览器项目需要 DOM 类型库。包根入口是样式表，JavaScript 请从明确的子路径导入。

```ts
import '@netba/ui/styles.css';
import { createTable, type CursorTableOptions } from '@netba/ui/table';

interface Farm { id: number; name: string }

export function mount(table: HTMLTableElement, load: CursorTableOptions<Farm>['dataSource']) {
  const farms = createTable<Farm>(table, {
    columns: [{ field: 'name' }],
    pagination: { mode: 'cursor' },
    dataSource: load
  });
  return () => farms.destroy();
}
```

样式表导入需要支持 CSS 的构建工具；原生 ESM 应用也可以在 HTML 中链接 CSS。严格检查副作用 CSS 导入时，启用 `allowArbitraryExtensions`。归档测试使用 TypeScript 5.9.3、ES2022、严格模式和下列配置之一：

| 项目 | module | moduleResolution |
| --- | --- | --- |
| 带 `"type": "module"` 的 ESM 包或 `.mts` 消费者 | NodeNext | NodeNext |
| 使用打包工具的浏览器应用 | ESNext | Bundler |

## 选择类型

- `@netba/ui/core` 提供 12 个交互 API 和 `init`；`@netba/ui/auto` 还会初始化文档并导出 `bindings`。可从 `@netba/ui/components/dialog` 等路径单独导入交互组件。
- 单独声明表格选项时，使用 `PageTableOptions<Row>` 或 `CursorTableOptions<Row>`，让数据提供函数获得正确的查询类型；也可使用 `TableOptions<Row, PageQuery>` 或 `TableOptions<Row, CursorQuery>`。未限定模式的 `TableOptions<Row>` 可转发两种模式，但严格检查时，嵌套分页标志无法为内联提供函数提供上下文类型。页码结果需要 `total`；游标结果可包含 `nextCursor` 和 `previousCursor`。本地表格接受 `data`，远程表格接受 `dataSource`。只在控制器有效期间读取冻结状态。
- 为 `createForm<T>` 或 `createDataForm<T>` 显式提供字段模型。回调快照会冻结记录和数组字段；编辑时请先复制，例如 `[...(values.path ?? [])]`。值是部分类型，因为禁用或不存在的字段可能被省略。等待延迟更新、校验和提交完成。调用方负责确保模型与原生值及解析器一致。
- 用 `import type` 导入接口。各包导出路径会解析对应 ESM 文件旁的声明，包括组件别名、公开源码模块、系列入口和 `dist/` 中 12 对独立文件。类型检查需要保留声明目录的相对结构；静态服务只需要运行时资源。

声明描述有效的句柄。调用 `destroy()` 后应丢弃句柄及其脱离实例的方法；过期调用可能返回 false。受支持的选择器、数值限制、唯一性和传入数据会在运行时校验。内部辅助路径、可选 CLI 实现和旧版 TypeScript 模块解析不属于类型化 API。参见[公共索引](public-api.md)和[升级说明](../CHANGELOG.md)。

## 重复字段

使用 `satisfies RepeatField<Row>[]` 检查 [Repeat 支持的原生选项](forms.zh-CN.md)。为兼容现有调用，范围更广的 `Field<Row>[]` 仍可使用。泛型本身不会将文本控件的值转换为数字。

```ts
import { createForm } from '@netba/ui/form';
import { createRepeat, type RepeatField } from '@netba/ui/repeat';

type Row = { quantity: number };
const fields = [
  { name: 'quantity', type: 'number', required: true, min: 1 }
] satisfies RepeatField<Row>[];
const form = createForm('#order');
const rows = createRepeat<Row>('#lines', { form, fields });
rows.add({ quantity: 2 });
rows.destroy();
form.destroy();
```

初始标记为 `<form id="order"><div id="lines"></div></form>`。空数字控件读取为 `null`；读取未完成的记录时应在行类型中包含该情况。DataForm 的 `parse`、`rules` 和 `visible` 等回调不属于原生字段子集。
