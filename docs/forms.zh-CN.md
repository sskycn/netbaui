# 原生表单

[English](forms.zh-CN.md) · [快速入门](getting-started.zh-CN.md)

浏览器负责控件、焦点、自动填充和提交格式。先使用 [CSS 控件](components.zh-CN.md)；仅在应用需要类型化数据、校验、基线或回调时增强已连接的表单。

```html
<link rel="stylesheet" href="./dist/netbaui.min.css">
<form id="farm" class="nb-form">
  <label class="nb-field">Name<input class="nb-input" name="name" required></label>
  <label class="nb-field">Area<input class="nb-input" name="area" type="number" min="0" step="0.01"></label>
  <button class="nb-button nb-button-primary">Save</button>
  <button type="reset" class="nb-button">Reset</button>
  <output></output>
</form>
<script type="module">
  import { createForm } from './dist/components/form.js';
  const farm = createForm('#farm', {
    summary: true,
    onSubmit(values) {
      document.querySelector('#farm output').textContent = 'Saved ' + values.name;
    }
  });
  farm.load({ name: 'Orchard', area: 0 });
</script>
```

通过包解析时使用 `@netba/ui/form`；也可只复制 `netbaui-form.min.js` 和样式表。模块化构建应保持相对导入路径。生成器和重复组有[独立入口](form-performance.md)。不要在同一控件上混用独立包；不会自动扫描或发起网络请求。

## 值与所有权

`getFormData(submitter?)` 创建原生 `FormData`，包含成功控件、重复条目、实际文件和可选的具名提交按钮。未勾选的复选框被省略，数字仍是字符串，空文件控件可能产生空文件；重复名称使用 `getAll`。浏览器在构造期间可能触发 `formdata`。

`getValues()` 返回新对象，键是原样的自有字段名；`getValue(name)` 对未知或完全禁用的组返回 `undefined`。方括号、点、`constructor` 和 `__proto__` 都是普通键。检查是否存在时使用 `Object.hasOwn`；不要将不可信键合并进应用原型。

| 原生控件 | 类型化值 | 空值 | 禁用时 |
| --- | --- | --- | --- |
| text、search、tel、password、email、url、textarea、hidden | 字符串 | `''` | 省略 |
| number | 有限 JS 数字，包括零 | `null` | 省略 |
| date、time、datetime-local | 浏览器字符串，如 `2026-04-18`、`09:30` 或 `2026-04-18T09:30` | `''` | 省略 |
| 单个复选框或开关 | 布尔值 | `false` | 省略 |
| 同名复选框组 | 按控件顺序排列的已选字符串 | `[]` | 省略禁用成员 |
| 单选组 | 选中字符串 | `null` | 省略禁用成员 |
| select | 选中字符串 | `''` | 排除禁用控件或选项 |
| 多选 select | 按选项顺序排列的字符串 | `[]` | 排除禁用控件或选项 |
| file | `File` | `null` | 省略 |
| 多文件 | `File[]` | `[]` | 省略 |
| 其他重复名称 | 按启用控件 DOM 顺序排列的数组 | 取决于元素 | 省略禁用成员 |
| 按钮、无名称控件 | 不存在 | 不存在 | 省略 |

发现字段时遵循 `form.elements`，包括带 `form="farm"` 的外部控件。原生 `:disabled` 尊重禁用 fieldset 的首个 legend。只读控件保留在两种输出中。重复组应使用同类控件；判断单个复选框还是复选框组时包含禁用成员。完整位置数组对应所有位置，包括禁用控件；非空短数组的长度若恰好等于启用控件数，`setValues` 和 `load` 按文档顺序写入启用位置；其他长度仍按位置处理。因此未修改结构的表单可以接收自己的 `getValues()`，不会把值移动到禁用控件。

```html
<form id="plots">
  <input name="plot" value="archived" disabled>
  <input name="plot" value="north">
  <input name="plot" value="south">
</form>
<script type="module">
  import { createForm } from './dist/components/form.js';
  const form = createForm('#plots');
  form.setValues(form.getValues()); // Keeps archived, north and south in place.
  form.setValue('plot', ['east', 'west']); // Updates the two active fields.
  form.setValue('plot', ['history', 'north', 'south']); // Addresses all three.
  form.destroy();
</script>
```

若选中的单选项已禁用而组内另有启用项，类型化值为 `null`；整组禁用则省略。将此表单返回的原始记录直接传回 `setValues` 或 `load` 时，只要原节点仍属于该组且保持禁用，原有被排除的选择会保留。关联只属于该表单和记录；复制或序列化后丢失。要显式清除，使用 `setValue('choice', null)`、新的 `{ choice: null }` 或 `clear()`。

复选框组和多选框对每个传入值只消费一次；值重复时优先匹配已选且启用的项。补丁保留未提及的禁用选项；替换或显式 `null` 可以清除它们。单选框的空字符串补丁保留被排除的占位选项，使其继续不进入原生 `FormData`。替换使用完整记录；修改字段结构后刷新表单。

标识符保持字符串，不转换时区。数字由浏览器转换并遵循普通浮点舍入；绝对值超过 `Number.MAX_SAFE_INTEGER` 时提取抛出 `RangeError`。长标识符和精确小数应使用文本输入，小数可加 `inputmode="decimal"`。需要保留 number 输入清理后的字符串时，可用 `parse: { area: (raw, control) => raw }`。同步解析器在数字转换前接收原始输入，也适用于文本、textarea 和单个布尔控件；选择组、select 和文件保留原生映射。转换失败会以表单消息阻止校验和回调提交；条件看到 `null`。

## 填充与状态

| 方法 | 效果 |
| --- | --- |
| `setValue(name, value)` | 更新一个已知名称，保留基线。 |
| `setValues(patch)` | 更新给定自有键，保留其他值和基线。 |
| `load(record)` | 替换全部字段，包括禁用和只读字段；清除缺失名称、文件选择、错误和 touched 状态，取消过期工作并建立干净状态。 |
| `reset()` | 同步执行可取消的原生重置并恢复当前基线；取消时返回 false。 |
| `clear()` | 等同于 `load({})`，开始空的干净记录。 |
| `accept()` | 取消待处理工作（包括惰性级联路径），并接受当前已提交到控件的值；要包含待处理写入，先等待其完成。 |
| `isDirty()`、`getChangedValues()` | 与基线比较，返回布尔值或只含变化名称的类型化值。 |
| `getState()` | 返回冻结的 `pristine`、`dirty`、`touched`、`valid`、`invalid`、`validating`、`submitting`、`submitted` 标志快照。 |
| `isSubmitting()`、`isValidating()` | 分别报告提交和字段检查是否进行中。 |

惰性级联使用 `await form.setValue('path', ['site', 'plot'])` 或 `await form.setValues({ path, note })`。同步字段立即更新；若 setter 启动异步工作，返回的 Promise 在字段、条件和脏状态更新后结束。依赖检查使用解析后的值；校验结果需另行 `await form.validate()`。同字段的新编辑、替换记录、重置或销毁会取代待处理更新。用 `await form.load(record)` 建立干净基线。

单个复选框传布尔值，单选传字符串，复选框组和多选传字符串数组，重复文本控件传位置数组；null 清除选择。输入受浏览器清理规则约束。文件路径不能填充选择器，重置也无法重建之前的文件选择，需要时重新选择文件。原生 reset 按钮和 `HTMLFormElement.prototype.reset.call(element)` 在浏览器默认操作后的下一个任务恢复增强基线；需要排序后续工作时监听 `nb:formreset`。

初始基线采用初始化时的实时值。脏状态比较包括禁用值、精确原始文本、勾选状态、DOM 顺序中的所选值及文件身份；恢复原值会清除脏状态。禁用字段可能影响脏状态但不出现在类型化输出中。失焦标记 touched。有效性反映当前原生约束和已知错误；运行自定义检查使用 `await form.validate()`。submitted 表示上一次成功回调，直到下一次尝试、重置或加载；之后编辑可同时处于 dirty 和 previously submitted 状态。

## 校验

`validate()` 和 `validateField(name)` 返回布尔值 Promise。每个精确名称可提供一个规则或有序规则数组。以下示例增强带日期和代码字段的表单：

```js
import { createForm } from '@netba/ui/form';

const booking = createForm('#booking', {
  messages: { valueMissing: 'Choose a date.', validation: 'Check unavailable. Retry.' },
  rules: {
    end: {
      dependencies: ['start'],
      validate: (end, values) => !end || !values.start || end >= values.start || 'End precedes start.'
    },
    code: [
      { required: true, minLength: 2, maxLength: 8, pattern: /^[A-Z]+$/, message: 'Use 2–8 capital letters.' },
      { trigger: 'input', debounce: 200, async validate(value, values, { signal }) {
        const reserved = await Promise.resolve(['TEST']);
        return signal.aborted || !reserved.includes(value) || 'Code reserved.';
      } }
    ]
  }
});
```

- 原生 `ValidityState` 优先，包括应用的 `setCustomValidity` 消息；长度限制也检查程序设置的值。`messages` 支持 `valueMissing`、`typeMismatch`、`patternMismatch`、`tooShort`、`tooLong`、`rangeUnderflow`、`rangeOverflow`、`stepMismatch`、`badInput`，以及 `invalid`、`validation`、`parse`、`summary`、`submit`。
- 具名且可参与浏览器校验的控件会参与。隐藏输入、禁用和只读字段跳过规则；无名称控件仍参与原生提交约束。需要字段错误的控件应设置名称。
- 首个失败规则生效。`required` 拒绝空字符串、空数组、null 和 false，零视为有值。可选空值跳过内建边界和模式检查；数字边界使用 `min`、`max`。自定义函数即使可选值为空也运行，直接或通过 Promise 返回 `true` 或非空消息。意外结果、抛错和拒绝使用 `messages.validation` 表示失败。
- 交互规则默认 `blur`；`trigger` 可设为 `input`、`change`、`blur`、`submit` 或其数组。显式校验和需校验的提交执行所有规则。补丁不合成原生事件，但与用户编辑一样重新检查直接依赖项。单次检查共享冻结的类型化快照，每个直接依赖只访问一次，不递归遍历循环。
- 在表单或规则上设置毫秒 `debounce` 控制输入及依赖检查。输入法组合期间推迟输入检查。同字段的新检查取代旧检查；将提供的 `signal` 传给应用请求。即使提供函数忽略取消，过期 Promise 也不能写入错误。提交不经 debounce，重新检查当前数据。

## 错误与提交

`setErrors({ name: 'Already used' }, 'Review this record')` 设置字段错误和可选表单消息；未知名称进入摘要。用 `getErrors()` 和 `getFormErrors()` 读取副本。`clearErrors()` 清除全部反馈，`clearErrors(name)` 移除字段错误并关闭摘要。编辑清除对应字段和通用消息，其他服务器错误仍阻止需校验的提交。设置 `summary: true` 在失败时于顶部显示字段消息；增强提交失败时聚焦首个可用无效控件，否则聚焦摘要。

不提供 `onSubmit` 时遵循原生导航、校验和提交按钮覆盖。若自定义规则需要异步检查，控制器拦截初始有效事件，成功后使用原提交按钮重放 `requestSubmit`。原生 `novalidate` 或 `formnovalidate` 跳过校验。程序提交用 `submit(button?)`；返回的 Promise 表示原生 submit 事件被接受或回调成功，不能证明导航或服务器修改已完成。直接调用原生 `form.submit()` 绕过 submit 事件。

提供 `onSubmit(values, context)` 时，控制器暂时为该表单设置 `novalidate`，以呈现统一校验界面。提交锁在校验前开始，包括按 Enter 提交。禁用已启用的提交按钮之前先获取类型化和原生快照。`context` 包含 `form`、`submitter`、`formData`、`signal` 和 `setErrors`；等待远程响应后使用受保护的 setter。

```js
async function onSubmit(values, { setErrors, signal }) {
  const taken = await Promise.resolve(values.name === 'Reserved');
  if (signal.aborted) return false;
  if (taken) setErrors({ name: 'Choose another name.' });
}
```

成功完成时，未变化的提交值成为基线。接受异步结果之前，表单重新检查字段成员、顺序、名称、类型、禁用状态、所选选项资格和值，以发现未触发事件的直接 DOM 修改。过期结果不能接受新记录，也不能向其写入回调错误。过期校验、拒绝或回调失败会静默释放 busy 状态和按钮锁，不聚焦字段，也不发出终结提交事件。返回 false、映射错误或拒绝会保留输入；拒绝显示通用重试消息。编辑、切换记录、销毁或 `cancelSubmit()` 会使待处理工作失效并释放锁。中止客户端请求不能保证服务器回滚。通知、关闭对话框、重试，以及权威服务器校验、授权和业务约束由应用负责。将快照视为敏感数据；库不提供持久化、日志或请求传输。

### 事件

以下事件以表单为目标并冒泡；除 `nb:dirtychange` 的 `{ dirty }` 外 detail 为空。只有 `nb:beforesubmit` 可取消，事件不携带值。

1. 编辑和 API 修改仅在脏状态转换时发出 `nb:dirtychange`；成功重置后发出 `nb:formreset`。
2. 被拦截的提交先发出 `nb:beforesubmit`；未被阻止时，在检查前发出 `nb:submitstart`。
3. 回调成功后接受基线，发出可能的脏状态变化，最后发出 `nb:submitsuccess`。校验或回调失败在恢复后发出 `nb:submiterror`。取消使回调静默失效；原生提交使用浏览器 submit 事件。

## 条件与动态字段

使用 `conditions: { interval: { visible: v => v.auto, required: v => v.auto } }`。`visible`、`disabled`、`readOnly` 和 `required` 谓词在初始化、变化、刷新、重置及加载时，对变更前的类型化值运行一次，应由独立字段驱动。隐藏字段保留值、变为禁用，并退出校验和两种输出。每个条件字段使用独立 `.nb-field` 容器。真正的 `input[type=hidden]` 仍可序列化；销毁恢复原始状态。

添加、重命名或移除控件后调用 `refreshFields()`。移除的控件失去错误、待处理检查和基线条目；新控件初始为干净状态。仅结构变化不会使表单变脏，需要时单独跟踪增删行。使用原生事件或 setter 通知控制器值变化。

```js
import { createForm } from '@netba/ui/form';
import { createRepeat } from '@netba/ui/repeat';

// Start with <form id="team"><div id="contacts"></div></form>.
const team = createForm('#team');
const contacts = createRepeat('#contacts', {
  form: team, legend: 'Contact',
  fields: [{ name: 'email', type: 'email', label: 'Email', required: true }]
});
const ids = contacts.load([{ email: 'one@example.invalid' }, {}]);
contacts.remove(ids[0]);
const id = contacts.add({ email: 'two@example.invalid' });
const records = contacts.getValues();
```

`add(record?)` 返回稳定的 fieldset ID；`remove(id)` 保留兄弟项身份。`clear()` 移除所有组，`load(records)` 替换所有组并返回新 ID。名称由唯一 ID、点和局部键组成。`getValues()` 按 DOM 插入顺序返回记录。重复组使用原生约束和平面字段定义；组数据与父记录分开加载，先销毁重复组控制器，再销毁父控制器。

`required`、`disabled`、`readOnly` 使用布尔值。Repeat 不安装 DataForm 的解析器、自定义规则或条件回调；数字使用 `type: 'number'`，或在读取行后转换文本。编译期检查见 [RepeatField](typescript.zh-CN.md#重复字段)。

## 可选生成器

```js
import { createDataForm } from '@netba/ui/data-form';

const editor = createDataForm('#editor', {
  fields: [
    { name: 'name', label: 'Name', required: true },
    { name: 'area', label: 'Area', type: 'number', min: 0, step: 0.01 },
    { name: 'status', label: 'Status', type: 'select', options: [{ label: 'Active', value: 'active' }] }
  ],
  submitLabel: 'Save',
  onSubmit() { document.querySelector('output').textContent = 'Saved'; }
});
```

使用已连接的 `<div id="editor"></div><output></output>` 或未增强的 form。生成器添加真实控件，返回相同表单方法，销毁时移除自己的节点。字段接受 `name`、`label`、输入 `type`、`textarea` 或 `select`、`placeholder`、`help`、`defaultValue`、`required`、`disabled`、`readOnly`、`min`、`max`、`step`、`minLength`、`maxLength`、`pattern`、`multiple`、`autocomplete`、`options`、`rules`、`parse` 和条件回调。可通过 `render` 传入脱离文档的原生 input、textarea 或 select，或传入返回这些控件的 `render({ name })` 函数；每次提供带唯一 ID 的新节点。文本使用安全 DOM 方法。[生成器示例](../examples/form-system/generator/index.html)展示颜色选择器和可检查的标记。

## 集成与清理

[站点目录](../examples/form-system/crud/demo.js)将选中行加载到抽屉，在干净对话框中创建记录，并将重复名称映射为字段错误。成功后通过 `table.refresh()` 更新或用 `setData(rows)` 插入，并在放弃编辑和删除前使用 Confirm。[农场编辑器](../examples/form-system/agri/demo.js)展示条件灌溉、记录切换和异步检查。

重复初始化返回保留初始配置的原句柄。即使只是移除表单，也要调用 `destroy()`：它中止委托监听和待处理工作、移除生成的反馈并释放基线引用；重复销毁安全。新配置需重新初始化。应用监听器、忽略 signal 的应用请求和脱离文档的标记生命周期仍由应用负责。

## 可选高级控件

通过 `controls` 按原生字段名注册已初始化适配器，例如向 `createForm` 传入 `controls: { site: createSelect('#site', { searchable: true }) }`。表单拥有已注册适配器的生命周期、校验目标和记录基线。惰性级联路径应等待 `form.load(record)`；开始和结束日期使用不同名称。文件在类型化记录中保持本地；应用应设置上传阻塞策略并显式读取成功的适配器结果。参见[高级输入集成](advanced-inputs.zh-CN.md#表单所有权事件与清理)。
