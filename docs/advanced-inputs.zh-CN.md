# 高级输入

[English](advanced-inputs.zh-CN.md) · [快速入门](getting-started.zh-CN.md)

替换宿主前销毁控制器，释放保存的方法及生成目标的引用。通过过期句柄调用可能返回 false；要读取新值需重新创建控制器。将提供的中止信号传给远程数据提供函数。多选保留标准选项行的挂载，自定义渲染器则可能重新绘制。

普通输入使用原有 [CSS 控件](components.zh-CN.md)，只增强需要额外行为的已连接元素。包根入口仍为 CSS。下列 12 个构造函数提供 14 种能力；多选和远程选择是同一个 select 的选项。

| `@netba/ui/` 包入口 | 导出 | 宿主 | 值 |
| --- | --- | --- | --- |
| `select` | `createSelect` | select | ID、null 或 ID 数组 |
| `auto-complete` | `createAutoComplete` | text、search、email、url 或 tel input | 文本，包括空字符串 |
| `tree` | `createTree` | 空容器 | ID、null 或 ID 数组 |
| `tree-select` | `createTreeSelect` | select | ID、null 或 ID 数组 |
| `cascader` | `createCascader` | select | 有序 ID 路径 |
| `date-picker` | `createDatePicker` | date input | 日期或 null |
| `date-range-picker` | `createDateRangePicker` | 开始 date input 和具名结束 date input | 起止记录或 null |
| `time-picker` | `createTimePicker` | time input | 时间或 null |
| `date-time-picker` | `createDateTimePicker` | datetime-local input | 本地墙上时间或 null |
| `upload` | `createUpload` | file input | File、null 或 File 数组 |
| `image-upload` | `createImageUpload` | file input | 相同的本地文件类型 |
| `image-preview` | `createImagePreview` | 触发按钮 | 图片集，无字段 |

静态使用时从 `./dist/components/<entry>.js` 导入并保留完整模块树；也可选择每个系列的[独立包](input-performance.md)。共享浮层栈时将相关组件放在同一模块图中。使用完整样式表，或加载 foundation、button、field、control、status、layout、floating、modal 和 advanced 样式。不会执行全局扫描。

## 选择

```html
<link rel="stylesheet" href="./dist/netbaui.min.css">
<form id="station" class="nb-form">
  <div class="nb-field">
    <label for="site" class="nb-label">Site</label>
    <select class="nb-select" id="site" name="site" required>
      <option value="">Choose a site</option>
      <option value="0">Orchard</option>
      <option value="1">Hill</option>
    </select>
  </div>
  <button class="nb-button">Save</button>
  <output></output>
</form>
<script type="module">
  import { createSelect } from './dist/components/select.js';
  import { createForm } from './dist/components/form.js';
  const site = createSelect('#site', { searchable: true, clearable: true });
  const form = createForm('#station', {
    controls: { site },
    onSubmit(values) {
      document.querySelector('output').textContent = values.site;
    }
  });
</script>
```

原生 option 和 optgroup 无需配置即可使用。也可提供 `options`，其中包含 `{ value, label, disabled?, ...metadata }` 或分组 `{ label, disabled?, options }`；其他数据结构可使用 `getValue(item)`、`getLabel(item)`。`render(item)` 可返回文本或可信的新 DOM 节点，普通字符串始终作为文本渲染；选项渲染内容不要包含交互元素。

大标识符使用非空字符串；显式安全整数保留数字类型。序列化字符串相同的选项以第一个为准，包括 `0` 与 `"0"` 冲突；空字符串是占位符。浏览器提交始终使用字符串。具名 select 按选择顺序镜像已提交选项，搜索字段不重复使用名称；销毁时恢复原 option 节点。在 HTML 保留真实回退选项，以便无 JavaScript 时使用。

- 按需设置 `value`、`placeholder`、`searchable`、`clearable`。本地结果初始显示 50 项，可加载更多。`open()`、`close()`、`focus()` 控制交互。
- 设置 `multiple: true` 或使用 multiple select；`maxSelections` 限制交互选择数，`maxTags` 折叠溢出标签。程序赋值可恢复超过交互限制的记录。点击标签删除按钮，或在空搜索中按 Backspace 删除最后一个启用选项。用户清除保留禁用选择，API `clear()` 清除全部。禁用的已选项可能出现在类型化输出中，但原生提交会省略。
- `update({ searchable, clearable, listLabel, pageSize, maxResults })` 更新交互及下次搜索；远程提供函数始终启用搜索。改变 `multiple` 需重新创建 Select 或 TreeSelect；互相矛盾的模式补丁在修改数据前抛错。TreeSelect 根据 `multiple` 决定勾选方式。
- `update({ options })` 保留选中 ID 及缺失行原有标签。改变 `context` 或提供函数会清除旧搜索、结果和选择；需要时在更新中提供新选项和新值。
- AutoComplete 保留输入的名称、autocomplete 属性和任意自由文本，选择建议时写入其标签。输入法组合期间暂停搜索；方向键移动活动项，Enter 提交，Escape 关闭。Select 的搜索文本不会变成 ID。

### 远程选项

```js
import { createSelect } from '@netba/ui/select';

const rows = [{ value: '001', label: 'North' }, { value: '002', label: 'South' }];
const remote = createSelect('#site', {
  value: '002', minLength: 1, debounce: 200, pageSize: 20, maxResults: 500,
  async dataSource({ search, page, pageSize }, { signal }) {
    signal.throwIfAborted();
    const matches = rows.filter(row => row.label.toLowerCase().includes(search.toLowerCase()));
    return { options: matches.slice((page - 1) * pageSize, page * pageSize), total: matches.length };
  },
  async resolveValues(ids, { signal }) {
    signal.throwIfAborted();
    return rows.filter(row => ids.includes(row.value));
  }
});
```

同一数据源可用于 AutoComplete。页码从 1 开始，默认远程每页 20 条、输入防抖 200ms、最小长度 0。控制器只保留当前查询，默认最多 500 个唯一远程结果，另保留显式选择。省略 total 时，满页后允许继续加载。`loadMore()` 和 `retry()` 也有可见按钮。查询变化取消过期请求和计时器；每次操作在应用成功或失败前检查请求身份。提供函数即使忽略中止也不能覆盖较新结果。缺失远程标签初始显示 ID；解析失败保留回退值。不涉及框架请求客户端、认证或持久缓存。

## Tree、TreeSelect 和 Cascader

```html
<div id="resources"></div>
<label for="resource">Resource</label><select id="resource" name="resource"></select>
<label for="path">Path</label><select id="path" name="path" multiple></select>
<script type="module">
  import { createTree, createTreeSelect, createCascader } from './dist/netbaui-hierarchy.min.js';
  const nodes = [{ id: 'site', label: 'Site', children: [{ id: 0, label: 'Pump' }] }];
  const tree = createTree('#resources', {
    nodes, label: 'Resources', checkable: true, strategy: 'independent', expanded: ['site']
  });
  const choice = createTreeSelect('#resource', { nodes, leafOnly: true, value: 0 });
  const path = createCascader('#path', { options: nodes, value: ['site', 0] });
</script>
```

使用稳定的 `id` 或 `value`、`label`、`disabled` 和 `children`，可选访问器 `getId`、`getLabel`。迭代索引拒绝树中任意位置的循环和重复字符串表示；输入节点仍归调用方所有。仅挂载可见树行，但展开层有大量兄弟项时仍可能很大。

`createTree` 支持 `multiple`、`checkable`、`value`、`expanded`、`leafOnly`、`render(node)` 和 `onChange(value)`。`getValues()` 即使单选模式也返回数组；`setValues(ids)` 替换选择；`getPath(id)` 返回有序 ID 和标签记录；`expand(id)`、`collapse(id)`、`search(text)` 操作已加载节点及匹配祖先。展开、键盘焦点和选择彼此独立；方向键导航，Home/End 移至两端，Enter/空格选择，展开箭头用于展开可选分支。

- **Independent** 是默认策略，勾选仅改变所选 ID；授权示例不作权限决定。
- **Cascade** 使用 `checkable: true, strategy: 'cascade'`，勾选传播至已加载且启用的后代。禁用分支停止传播，不计入父级数量；部分选中父项暴露 `aria-checked="mixed"`。新加载后代不继承旧勾选；父状态根据已知子项重新计算，不会为推断选择而加载整棵树。

惰性数据提供 `loadChildren(node, { signal })`，返回数组或 Promise。存在该回调时，缺少 `children` 表示未加载分支，除非设置 `leaf: true` 或 `hasChildren: false`；空数组是已加载叶节点。对同一节点的并发展开等待同一结果。即使提供函数忽略 signal，取消也会使待处理展开以 false 完成。刷新移除已消失、变为禁用或在 leaf-only 模式不再符合叶节点条件的选中 ID；折叠取消该节点请求。可通过失败行或 `refresh(id)` 重试；替换会丢弃已移除后代的工作。`update({ context, nodes, value })` 替换树并取消现有工作。

可勾选树设置 `leafOnly: true` 和 `strategy: 'cascade'` 时，组行汇总启用子项（包括嵌套组）：全部选中为 `aria-checked="true"`，部分选中为 `mixed`。`getValues()` 只包含选中叶节点；组可展开或折叠而不切换全部子项。搜索保留结果外选择；汇总仅反映已加载节点。

TreeSelect 将同一棵树组合为可搜索弹层。`multiple` 启用勾选，`leafOnly` 排除父项。选中的 ID 不在已加载数据中时，可提供 `resolvePath(id, { signal })`，返回有序 `{ id, label }` 记录，为显示提供元数据而不加载或选择所有祖先。没有解析器时只能恢复已加载且符合条件的 ID；用 `open()`、`close()` 控制弹层。

已加载节点优先于延迟标签。加载会协调勾选而不发用户事件；不符合条件的 ID 移除，其他未解析 ID 保持选中。宿主禁用或 `disabled: true` 时初始禁用；之后 `setDisabled(value)` 或 `update({ disabled: value })` 写入原生 disabled 属性但不清除值，表单条件也更新该属性。禁用 fieldset 仍优先；销毁时若属性仍为控制器最后写入的值，则恢复原值。

Cascader 每级使用原生 select，`leafOnly` 默认 true。路径是有序数组，在 FormData 中以原字段名的重复值出现。改变祖先立即清除不兼容后代并取消待处理工作。需要惰性加载的路径应等待 `setValue(path)`；表单拥有控件时使用 [`await form.setValue(name, path)`](forms.zh-CN.md#填充与状态)更新依赖字段和脏状态。`update({ context, options, value })` 替换数据；ID 在所有层级全局唯一。

## 日历与本地时间

```html
<label>Service <input type="date" id="service" name="service"></label>
<label>From <input type="date" id="from" name="from"></label>
<label>Until <input type="date" id="until" name="until"></label>
<label>Time <input type="time" id="time" name="time"></label>
<label>Appointment <input type="datetime-local" id="local" name="local"></label>
<script type="module">
  import { createDatePicker, createDateRangePicker, createTimePicker, createDateTimePicker }
    from './dist/netbaui-calendar.min.js';
  createDatePicker('#service', { min: '2026-01-01', max: '2026-12-31', locale: 'en-GB' });
  createDateRangePicker('#from', { end: '#until', maxDays: 31, shortcuts: ['last7Days', 'thisMonth'] });
  createTimePicker('#time', { min: '08:00', max: '18:00', step: 900 });
  createDateTimePicker('#local', { seconds: true });
</script>
```

日期使用 0001 至 9999 年的公历 `YYYY-MM-DD`，时间为 `HH:mm` 或 `HH:mm:ss`，本地日期时间用 `T` 连接。空组件值为 null；浏览器可能规范化并省略零秒。时间控件的 step 以秒计，`seconds: true` 默认 step 为 1。不推断时区或偏移；有歧义或不存在的墙上时间仍为本地字符串，夏令时和绝对时间戳由应用决定。

- 日期输入保留浏览器编辑器。附加日历提供月/年按钮、Today 快捷项、`firstDay`（周日 0 至周六 6，默认周一）及 Intl 标签的 `locale`。单日期设置 `enhanced: false` 时，在支持的浏览器委托原生 `showPicker`，应从用户手势调用。`clearable: false` 隐藏 Clear。
- 使用 `min`、`max` 和 `disabledDate(isoDay)` 约束。无效 API 值返回 false 且不替换选择；禁用日期不能提交。直接原生编辑仍可见以便修正，并获得自定义有效性错误；应用自定义有效性优先。方向键按日/周移动，Home/End 在一周内移动，Page Up/Down 按月，Shift 加 Page Up/Down 按年。
- 范围弹层在 Confirm 前保存草稿，Cancel 或 Escape 丢弃。有效范围包含两端、允许一天，但拒绝不完整、倒序、过长或跨禁用日的范围。直接编辑任一原生输入会立即改变该字段，可暂时产生无效部分范围。选择器赋值使用 `{ start, end }`；两项按各自名称提交。
- 设置 `today: '2026-06-18'` 使用固定参考日，否则使用本地日历日。`today`、`yesterday` 选择单日；`last7Days`、`last30Days` 包含今天；`thisMonth`、`lastMonth` 覆盖完整自然月。日历运算规范化年月日字段，不将纯日期字符串解析为时间点。

## 上传与图片

```html
<label for="files">Attachments</label>
<input type="file" name="files" id="files" multiple>
<button type="button" id="preview">View images</button>
<script type="module">
  import { createUpload, createImagePreview } from './dist/netbaui-files.min.js';
  const queue = createUpload('#files', { maxFiles: 5, maxSize: 1048576, accept: ['image/*'] });
  const gallery = createImagePreview('#preview', { bind: false });
  document.querySelector('#preview').onclick = () => {
    gallery.update({ images: queue.getValue() });
    gallery.open();
  };
</script>
```

Upload 和 ImageUpload 的 `update(patch)` 替换队列并应用新选择器约束、传输回调和并发限制；需要时再次传入现有图片元数据。无效并发数在清空队列前抛错。

仅选择不会传输。原生文件选择器为拖放提供键盘替代；多选追加接受的文件，单选替换前一项。组件使用 DataTransfer 将接受的本地文件同步到原生提交；同名文件有独立数字 ID。`maxSize` 以字节计，`maxFiles` 限制条目数，`accept` 接受 MIME 模式或扩展名；同步 `validate(file)` 返回 true 或消息。这些只是客户端提示，应用必须在服务器验证实际内容、大小、授权和存储。

```js
import { createUpload } from '@netba/ui/upload';

const queue = createUpload('#files', {
  concurrency: 3, blockPending: true,
  async upload(file, { signal, onProgress }) {
    signal.throwIfAborted();
    // Local demonstration. A real adapter reports measured percentages.
    return { reference: 'demo-' + file.name };
  }
});
```

- `add(files)` 接受本地 File；`getFiles()` 返回含 `id`、`file`、`state`、`progress` 的快照。`start()` 按插入顺序排队；`autoUpload: true` 启动新添加文件。初始化时现有原生选择绝不会自动重新传输。
- 将上传注册到 Form 的 `controls` 后，合并文件的每次接受变化会评估一次条件和规则。被拒绝且未改变列表的选择保留脏状态及现有错误。
- 状态为 `selected`、`queued`、`uploading`、`success`、`error`、`cancelled`；默认允许三个并发适配器。`onProgress(percent)` 接受 0–100 的有限数，调用无效或过期时返回 false；报告前进度不确定。`getResults()` 仅按条目顺序包含成功完成的适配器结果。
- `cancel(id)` 和 `cancelAll()` 立即中止并使工作失效；忽略取消的适配器在完成前仍占用实际并发槽。结束后可 `retry(id)`，不会自动重试。`remove(id)`、`clear()` 和 `update({ context, upload })` 只改变本地状态；远程删除和回滚由调用方负责。
- `createImageUpload` 增加惰性缩略图和预览。`images` 接受显式已有 `{ src, alt }` 元数据；`update({ images })` 替换上下文。本地文件结果和现有元数据分开；组件持有的对象 URL 在移除、替换或销毁时释放，调用方 URL 仍由调用方负责。
- `createImagePreview` 默认绑定触发器，`bind: false` 除外。`images` 可包含 File、Blob 或显式来源记录。使用 `open(index = 0)`、`next()`、`previous()`、`close()`、`update({ images })`。左右键、Escape 和焦点返回沿用 Dialog；无效图片显示回退反馈。使用可信图片来源和有意义的描述。

## 表单所有权、事件与清理

先创建控件，再通过 `createForm(form, { controls: { site, ... } })` 按原字段名传入实例。适配器暴露 `element`、`target`、`getValue()`、`setValue(value)`、可选同步 `validate()` 和 `sync()` 以及 `destroy()`；每个适配器拥有一个逻辑名称。日期范围只注册开始名称，表单记录中仍使用独立起止字符串。惰性级联路径使用 `await form.load(record)`；切换数据集时一起替换相关组件数据并加载新的表单基线。

表单读取类型化值、恢复基线 ID、跟踪原生变化、聚焦可见目标、同步条件并销毁拥有的适配器。无名称搜索和层级控件不提交，禁用字段被省略。浏览器 FormData 保留原生字符串、重复 ID 和本地文件；上传结果不会替换 File 对象。对排队或活跃工作使用 `blockPending: true`，或对任何未成功本地条目使用 `requireSuccess: true`；校验后显式读取 `getResults()`。重置不能重建已移除的文件选择。

字段控制器在适用时提供 `getValue()`、`setValue(value)`、`clear()`、`reset()`、`focus()`、`setDisabled(boolean)`、`destroy()`。程序 setter 不发事件；用户提交在原控件上派发冒泡的原生 input/change，原生文本编辑保留浏览器时机。树选择发出冒泡 `nb:selectionchange`（`{ values }`），队列状态转换发出冒泡 `nb:uploadstate`（`{ id, state }`）；两者均不可取消。不要将敏感元数据放在公开标签或 ID 中。

每个构造函数对同一元素的初始化幂等。替换宿主或改变结构选项前先销毁；重复销毁安全。独立控件逐个销毁，表单拥有的字段通过 `form.destroy()` 销毁。数据集更新使过期请求及迟到错误失效；中止不能证明远程服务已终止。

参见[选择](../examples/advanced/select/index.html)、[树](../examples/advanced/tree/index.html)、[日历](../examples/advanced/calendar/index.html)、[文件](../examples/advanced/files/index.html)、[设备](../examples/advanced/agri/index.html)和[访问分配](../examples/advanced/console/index.html)示例。
