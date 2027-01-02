# 原生数据组件

[English](data.zh-CN.md) · [快速入门](getting-started.zh-CN.md)

仅需导航时使用 Pagination；需要本地或调用方提供的分页数据时，用 DataTable 增强原生表格。没有脚本自动扫描 `.nb-table`，纯 CSS 表格保留自身行为。参见[运行示例](../examples/showcase/index.html#data-table)和[性能测量](data-performance.md)（英文）。

## 入口

运行 `pnpm build`，通过 HTTP 并以正确 CSS 和 JavaScript MIME 类型提供文件。包根入口仍为 CSS，交互自动入口不包含数据组件。

| 用途 | 包入口 | dist 中的原生 ESM |
| --- | --- | --- |
| 仅 Pagination | `@netba/ui/pagination` | `components/pagination.js` |
| DataTable | `@netba/ui/table` | `components/table.js` |
| 两者，独立包 | `@netba/ui/dist/netbaui-data.min.js` | `netbaui-data.js` 或 `netbaui-data.min.js` |
| 仅 Pagination，独立包 | `@netba/ui/dist/netbaui-pagination.min.js` | `netbaui-pagination.js` 或 `netbaui-pagination.min.js` |

复制模块树时保留相对路径。模块入口共享同一模块树中的交互模块；表格菜单与应用对话框一起使用时优先选择模块入口。每个独立包各自拥有实例和浮层状态，同一宿主只使用一种实现。展示页将独立数据示例和交互演示分开；不需要发布包。

## 恢复查询

将 `initialQuery` 传给 `createTable`，或传入 `createListPage` 的 `table` 选项。远程表格首次加载时一起发送条件；挂载后逐个调用 setter 可能发起中间请求。URL 由应用解析和验证。

```js
const table = createTable('#equipment', {
  columns: [
    { field: 'name', searchable: true, sortable: true },
    { field: 'active', filter: 'boolean' }
  ],
  search: true, toolbar: true,
  pagination: { page: 2, pageSize: 20 },
  initialQuery: {
    search: 'pump', filters: { active: false },
    sort: { field: 'name', direction: 'desc' }
  },
  dataSource: loadEquipment
})
```

各条件均可省略，搜索文本会去除首尾空白。传入与列筛选匹配的类型化值；未知筛选、无效值和无效排序在挂载前抛错。页码和大小仍由 pagination 管理；重置清除搜索、筛选和排序。初始值只消费一次。

## 最小静态页面

与压缩样式表和数据包一起通过 HTTP 提供：

```html
<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Equipment</title>
<link rel="stylesheet" href="netbaui.min.css">
<body class="nb-body">
<table id="equipment"><caption>Equipment</caption></table>
<script type="module">
  import { createTable } from './netbaui-data.min.js';
  const table = createTable('#equipment', {
    rowKey: 'id', search: true, toolbar: { columns: true },
    columns: [
      { field: 'name', title: 'Item', searchable: true },
      { field: 'count', title: 'Count', sortable: true, align: 'end' }
    ],
    data: [{ id: 1, name: 'Sensors', count: 24 }, { id: 2, name: 'Cables', count: 0 }],
    pagination: { pageSize: 20 }
  });
</script>
</body>
</html>
```

## 分页

```html
<nav id="pages" aria-label="Equipment pages"></nav>
```

```js
import { createPagination } from '/dist/components/pagination.js';
const pages = createPagination('#pages', {
  page: 1, pageSize: 20, total: 1236, pageSizes: [10, 20, 50, 100], jump: true,
  onChange({ page, pageSize }) { console.log(page, pageSize); }
});
pages.update({ total: 97, page: 2 }, { silent: true });
```

- 使用空的 nav 或块容器；块容器内会生成 nav。`destroy()` 恢复原始子节点及受管理属性。传入已连接元素或选择器；重复创建返回原实例并保留首次选项。
- 默认页码 1、每页 20 条、总数 0，页面大小选项如上，不显示跳转。`pageSizes: []` 隐藏选择器。页面大小必须是正安全整数，总数必须是非负安全整数；整数页码限制在可用范围内。零记录时页码为 1、范围为 0–0，方向控件和跳转均禁用。
- `getState()` 返回冻结的 `{ page, pageSize, total, pageCount }`。使用 `setPage(n)`、`setPageSize(n)` 或 `update({ page?, pageSize?, total? }, { silent? })`；改变大小默认回到第 1 页，除非同时指定页码。这些方法返回是否发生变化；总数下降时页码自动收缩。`silent: true` 抑制通知。移除前调用 `destroy()`。
- 渲染后，大小变化发出 `nb:pagesizechange`，否则页码变化发出 `nb:pagechange`；只发出其中一个，再调用 `onChange`。只更新总数且页码不变时不通知。事件 detail 和回调接收冻结状态及 `source`（`user` 或 `api`）。回调自身负责异步工作。
- 原生按钮支持 Tab、Enter 和空格，跳转在 Enter 或 change 时提交；当前页使用 aria-current。最多渲染五个数字按钮和四个方向按钮。标签遵循下方的本地化配置。

### 独立游标控件

使用相同 nav 和 `createPagination('#pages', { mode: 'cursor', hasNext: true, onChange })`。调用方负责请求和令牌；两个可用性标志默认均为 false。响应后调用 `pages.update({ hasPrevious, hasNext })`；布尔更新不发事件，请求期间应禁用两者。

冻结状态包含 `mode`、`pageSize`、`hasPrevious` 和 `hasNext`。激活方向时发出 `nb:pagechange`，detail 包含状态、`source` 和 `direction`（`'previous'` 或 `'next'`），并传给 `onChange`。更改大小默认清除两个标志并发出 `nb:pagesizechange`。只显示两个文本按钮和可选大小选择器，可覆盖 `labels.previous`、`labels.next`、`labels.pageSize`。数字选项和跳转被忽略，`setPage()` 返回 false。

## 表格配置与所有权

传入已连接的 HTMLTableElement 或其选择器，提供非空 columns 数组，以及 `data` 和 `dataSource` 中恰好一个。启用选择时提供稳定 `rowKey`：字段名或返回非空白字符串或安全整数的 getter。数字 0 和字符串 "0" 不同。目标和配置错误抛出 TypeError，数值范围错误抛出 RangeError，格式错误的选择器抛出原生 SyntaxError。重复字段、无效或重复的本地键被拒绝；远程键在每个返回页面内检查唯一性。

- `caption` 覆盖原表格标题；否则使用原标题、aria-label 或表格标签。应提供有意义的名称。`rowNumbers: true` 显示从 1 开始的结果位置；`sticky: true, maxHeight: '28rem'` 将表头固定在滚动区域内。
- `pagination` 默认为页码分页，接受 page、pageSize、pageSizes、jump；远程数据另见[游标分页](#游标分页)。默认启用分页。本地 `pagination: false` 渲染所有匹配行，仅适合小数据集；远程模式要求分页。
- 组件保留原表格并暂时替换其内容。没有其他元素子节点的现有 `.nb-table-scroll` 会被复用，否则新建容器。销毁时恢复原节点及其事件处理器；不要手动替换受管理后代。
- 在父容器设置主题、密度和品牌覆盖，使控件和菜单继承。样式来自现有表格和控件以及 `src/components/data.css`。工具栏和分页器可换行，可聚焦表格区域独立滚动；不添加 grid 角色、单元格导航模型或自动移动卡片布局。

## 列与处理

每个 `field` 是唯一的字面属性名，`title` 覆盖标题，嵌套数据可使用 getter。选项包括 CSS `width`、`minWidth`、逻辑 `align`（start、center、end）、`visible`（默认 true）、`searchable`、`sortable`、`filter`、`value(row)`、`format(value, row)`、`render(value, row, onCleanup)` 和 `compare(a, b, rowA, rowB)`。

```js
const columns = [
  { field: 'owner', title: 'Owner', value: r => r.owner?.name, searchable: true },
  { field: 'area', title: 'Area', width: '9rem', align: 'end', sortable: true,
    filter: { type: 'number' }, format: n => n == null ? '—' : n + ' ha' },
  { field: 'active', title: 'Status', filter: 'boolean',
    render(value, row, onCleanup) {
      const badge = document.createElement('span');
      badge.className = 'nb-tag';
      badge.textContent = value ? 'Active' : 'Inactive';
      return badge;
    } }
];
```

渲染优先使用 render，其次 format，最后为默认文本：数字使用 Intl.NumberFormat，nullish 值使用缺失标签。精度、日期、单位和本地化布尔值使用 format。普通字符串经 textContent 写入；只有显式 render 回调可以返回可信 DOM 节点，每个单元格应创建新节点。需要时同步调用 `onCleanup(() => operation.abort())` 注册资源释放。行替换、可见性变化、空状态替换和销毁时执行清理。getter、比较器和 render 回调应同步，且不修改表格。

本地模式保留调用方数组和行引用，但处理过程不写入。依次执行搜索、筛选、稳定排序、分页；总数是分页前的匹配数，只有当前页创建行，翻页复用处理后的顺序。数据集或条件变化、重置和刷新会在同步通知之前使该顺序失效。本地查询失败会显示错误行并丢弃顺序；下一次改变页码或大小时重新计算并限制页码。原地编辑数据（包括行数变化）后调用 refresh；数据集身份变化时显式替换。

- 搜索只检查标记为 searchable 的字段，包括隐藏字段。默认对底层值进行去空白、不区分大小写的字面子串比较。使用 `search: true` 或 `search: { enabled: true, placeholder: 'Find', debounce: 250, caseSensitive: true }` 启用输入；默认延迟 250ms。输入法组合完成后 Enter 提交；空字符串清除搜索。没有 searchable 字段时，非空本地搜索无匹配。
- 可排序表头依次切换升序、降序和无排序；活动 th 暴露 aria-sort。默认比较支持数字、布尔值、Date 和 Intl.Collator 文本；每列应保持一致值类型。null 和 undefined 在两个方向都排最后；相等值保持原顺序。清除排序恢复源顺序。
- 标准筛选使用 `filter: 'text'`、`'boolean'`、`'number'` 或 `'date'`，等同于 `filter: { type: 'boolean' }` 等对象形式。自定义谓词或带选项的 `select` 使用对象形式。控件在 change 时提交；精确选项可写为 `options: [{ label: 'Active', value: true }]`，值可为字符串、有限数字或布尔值。空 select 字符串、false 和 0 互不相同；用 null 或 undefined 清除。文本筛选去首尾空白，空白即清除；所有筛选按 AND 组合。
- 范围值为 `{ min, max }`，两端均可省略且包含边界；两端均省略即清除。边界必须为顺序正确的有限数字或严格 YYYY-MM-DD 格式的有效公历日期。日期范围为 0001-01-01 至 9999-12-31，使边界可经原生输入往返；0.8.2 起年份 0000 无效。无效边界在修改前抛出 `RangeError`。标准日期筛选忽略无效日期或非字符串值，不做时区转换。可选 `filter.predicate(value, wanted, row)` 在输入校验后覆盖本地测试。
- 显示格式不会改变搜索、筛选或排序值。locale 控制数字格式和文本比较；应用负责定义等价的远程语义。

## 选择、操作和工具栏

`selection: 'single'` 使用原生单选，`'multiple'` 使用复选框，省略则不选择。对象形式为 `{ mode: 'multiple', disabled: row => row.locked, crossPage: true }`。表头复选框只涵盖本页启用行并报告 indeterminate。默认查询变化会清除选择，刷新会协调已加载的键。跨页选择在翻页、搜索、筛选和排序时保留键；本地选中行来自完整数据集并按源顺序排列，远程选中行只包含当前加载的行。调用方须保证跨页键唯一；未加载键在重新加载或显式清除前无法重新验证。

原地修改本地数据后调用 `refresh()`，移除已消失或已禁用的选择，包括非当前页及被筛掉的行。每个表的选择单选框使用私有组，不随外层表单提交；需要提交时用 `getSelectedKeys()` 填充应用拥有的具名控件。

```js
const actions = [
  { label: 'View', ariaLabel: row => 'View ' + row.name, onClick: row => console.log(row.id) },
  { label: 'Archive', variant: 'danger', visible: row => !row.archived,
    disabled: row => row.locked, onClick: row => console.log('Requested', row.id) }
];
```

每个可用操作在 [Dropdown](interactions.zh-CN.md#dropdown) 中使用原生按钮。处理器接收当前行和菜单按钮；确认、修改、错误处理和刷新由应用控制。ariaLabel 可为文本或函数；variant 包括 ghost、primary、secondary、danger 和 outline。已聚焦行控件消失时焦点返回滚动区域。

配置的搜索、筛选和选择控件自动出现；`toolbar: true` 启用刷新按钮。`toolbar: { refresh: false, columns: true, content: myElement }` 提供列选择和包含应用控件的自定义元素。元素移入工具栏，销毁时返回原位置；监听器仍由调用方管理。已选数量按钮清除选择，至少保留一列数据可见。隐藏列保留顺序、排序、搜索和筛选；使用 getState 自行持久化。

## 远程数据源

以下模块需要 ID 为 records 的表格和应用提供的数据函数；库不内置传输。

```js
import { createTable } from '/dist/components/table.js';

export function mount(list) {
  return createTable('#records', {
    rowKey: 'id', search: true,
    columns: [{ field: 'name', title: 'Name', searchable: true, sortable: true }],
    dataSource: async (query, { signal }) => {
      const result = await list(query, { signal });
      return { rows: result.items, total: result.total };
    }
  });
}
```

提供函数默认接收冻结的 `{ page: 1, pageSize: 20, search: '', filters: {}, sort: null }`；排序为 `{ field, direction: 'asc' | 'desc' }`。始终返回请求页的 rows 数组及匹配后的非负安全整数 total；有效页面填满页大小或剩余数量。空数据返回零和空数组。远程结果按提供顺序显示，不再次筛选或排序。

每次查询或刷新使上一代失效并中止其 signal，迟到的成功或错误不能覆盖新行或清除新加载状态；忽略 signal 的提供函数仍可能继续运行。末页失效时表格请求一次最后有效页，第二次仍无效则报错。即使复用同一函数访问不同数据集，也应调用 setDataSource；它移除旧记录、取消工作并清除选择。[远程示例](../examples/data/remote/index.html)在内存中模拟请求。

初始化立即开始加载。远程查询用加载或刷新消息替换行并设置 aria-busy；成功后进入 ready、empty 或 noResults。`renderEmpty(state, query, onCleanup)` 可提供文本或新节点。异常、请求拒绝及无效结果显示带 `labels.error` 的受控错误行，不显示原始错误；除非 `retry: false`，重试调用 refresh。需要时由应用记录提供函数错误。

## 游标分页

相同选项可用于 `createTable` 或 [ListPage](applications.md) 的 `table`。以下静态示例模拟只能向前访问的两个批次；URL 由应用管理，也可在首次加载恢复所有条件。

```html
<link rel="stylesheet" href="/dist/netbaui.min.css">
<main id="list"></main>
<script type="module">
  import { createListPage } from '/dist/netbaui-pages.min.js';
  const host = document.querySelector('#list');
  const params = new URL(location.href).searchParams;
  const sizes = [10, 20, 50, 100];
  const size = Number(params.get('size'));
  host.addEventListener('nb:load', ({ detail }) => {
    const url = new URL(location.href);
    if (detail.cursor === undefined) url.searchParams.delete('cursor');
    else url.searchParams.set('cursor', detail.cursor);
    url.searchParams.set('size', detail.pageSize);
    history.replaceState(history.state, '', url);
  });
  const list = createListPage(host, { title: 'Equipment', table: {
    columns: [{ field: 'name', title: 'Item' }],
    pagination: { mode: 'cursor', cursor: params.get('cursor'),
      pageSize: sizes.includes(size) ? size : 10, pageSizes: sizes },
    async dataSource({ cursor }, { signal }) {
      signal.throwIfAborted();
      if (cursor === 'batch/B') return { rows: [{ name: 'Cable' }] };
      return { rows: [{ name: 'Sensor' }], nextCursor: 'batch/B' };
    }
  } });
  // Call list.destroy() when removing this view.
</script>
```

- `dataSource(query, { signal })` 接收冻结的 `{ cursor, pageSize, search, filters, sort }`。省略 `initialQuery.cursor` 时继承 `pagination.cursor`；显式提供则覆盖，包括 `null`、`undefined` 和 `''`，它们均从游标 undefined 的首批开始。令牌是不透明字符串，包括空白；原样传递并用 URLSearchParams 编码 URL。
- 返回 `{ rows, nextCursor?, previousCursor? }`；短批次和空批次有效。行数超过 pageSize、键无效或非 nullish 的非字符串令牌会显示常规重试界面。不要求 total；即使批次已满，省略 nextCursor 也禁用下一页。
- 上一页优先使用服务端 previousCursor，否则使用上次成功访问的游标。历史为每次向前移动保留一个令牌，包括初始 undefined 位置。恢复的位置没有本地历史；只能向前的服务在重新加载后无法返回恢复位置之前。
- 搜索、筛选、排序、大小变化、重置和替换数据源均从无游标位置重新开始；刷新重复当前位置，重试重复失败目标。只有最近成功渲染的移动更新历史。加载或错误期间两个方向均禁用；销毁中止请求并丢弃历史。
- `getState()` 和事件保留 `mode: 'remote'`，并以 cursor、hasPrevious、hasNext 及可用的 previousCursor、nextCursor 代替 page 和 total。hasPrevious 为 true 且 previousCursor 为 undefined 时返回首批。使用 `nb:load` 获取已提交的 URL 快照；`nb:querychange` 描述请求位置，可能在失败前发出。
- 行号和播报的记录数描述当前批次。不提供数字导航，`setPage()` 返回 false；本地数据（包括 `setData()`）抛错。切换分页模式需要重新创建表格。

## 方法与事件

| 实例方法 | 效果 |
| --- | --- |
| `getState()` | 冻结的查询及状态、总数或游标导航、模式、selectedKeys 和 visibleColumns。 |
| `setData(rows)`、`setDataSource(fn)` | 切换本地或远程，清除选择和查询，恢复配置的大小和第 1 页，保留可见性。 |
| `refresh()` | 重新处理本地行或请求当前远程查询。 |
| `setPage(n)`、`setPageSize(n)` | 可知时限制在可用页范围；大小变化从第 1 页开始。 |
| `setSearch(text)`、`setFilter(field, value)`、`clearFilters()` | 改变条件并回到第 1 页；清除筛选保留搜索。 |
| `setSort(field, direction)`、`clearSort()` | 单字段 asc 或 desc，或恢复原顺序；回到第 1 页。 |
| `setColumnVisible(field, boolean)` | 改变可见单元格和表头，不请求数据。 |
| `getSelectedKeys()`、`getSelectedRows()` | 返回冻结数组；选中行中的对象仍归调用方所有。 |
| `clearSelection()` | 清除键并更新控件。 |
| `reset()` | 清除选择、搜索、筛选和排序，恢复初始可见性与大小并加载第 1 页。 |
| `destroy()` | 中止工作，移除生成控件，停止观察器和计时器，释放数据并恢复宿主。 |

初始化幂等，本地 DOM 修改同步发生。产生加载的方法成功后返回值为 true 的 Promise；已处理错误或被取代的结果返回 false。无操作直接返回 false，无效参数可能同步抛错，可见性和选择变化返回布尔值。重复销毁安全；移除宿主前调用。销毁后的旧句柄返回 false；更改列定义需重新创建。

表格事件从表格冒泡且不可取消。冻结 detail 是状态快照加 source（api、user 或 correction）。创建前监听可观察首次同步加载。监听器或单元格回调中同步启动的新查询会取代待处理工作，较早的结果和异常不能覆盖新行或发出第二次完成事件。render 和比较回调不应反复改变查询。

- 查询变化先发出对应事件（`nb:pagechange`、`nb:pagesizechange`、`nb:searchchange`、`nb:filterchange` 或 `nb:sortchange`），处理前再发 `nb:querychange`。大小事件包括页码重置。替换数据集、重置和页码修正只发 `nb:querychange`。本地查询事件发生时 total 和 status 可能仍描述先前结果。
- 成功更新控件后发出 `nb:selectionchange` 和 `nb:columnchange`。查询清除选择时先报告选择变化，再报告查询。
- 可见性变化期间单元格回调抛错时，表格保留请求的列、释放部分单元格、显示错误行并发出 `nb:error`。setter 返回 false，不发 `nb:columnchange`；切换本身不发请求。隐藏问题列或修正回调后重试，或调用 `refresh()` 重复当前查询；成功加载前游标导航保持禁用。
- 成功渲染（包括空结果）后发出 `nb:load`，受控失败后发出 `nb:error`。初始加载和显式刷新不发查询变化；重复设置未变条件不产生重复请求。

## 标签与无障碍

按键覆盖标签。分页支持 pagination、first、previous、next、last、page、total（范围分隔符）、pageSize 和 jump。表格还支持 table、records、number、search、clear、refresh、columns、actions、selected、clearSelection、select、selectPage、all、yes、no、from、to、range、missing、loading、refreshing、empty、noResults、error 和 retry。标题、选项、行操作文字和表格标题也需本地化。键盘及手动检查见[无障碍指南](accessibility.zh-CN.md)。

此版本支持单列排序、一级操作、页码分页和远程游标；不提供虚拟滚动、自动刷新、后端存储、跨页行缓存或选择所有远程记录。
