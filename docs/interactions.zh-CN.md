# 原生交互

[English](interactions.zh-CN.md) · [快速入门](getting-started.zh-CN.md)

先加载核心 CSS，通过 HTTP 以 JavaScript MIME 类型提供脚本。[展示页](../examples/showcase/index.html#dialog)包含所有组件。以下片段假设使用模块脚本及 `/dist/` 下的资源。

## 选择一种入口

| 入口 | 导入时的行为 |
| --- | --- |
| `netbaui.js` 或 `netbaui.min.js` | 自包含 ESM；执行时调用一次 `init(document)`，导出全部 API 和生成的 `bindings` 控制器。 |
| `netbaui-core.js` | 重新导出全部 API 和 `init`；导入时不扫描、不添加监听器、不写 DOM。保留旁边的 `declarative.js`、`core/` 和 `components/`。 |
| `components/dialog.js` 等 | 仅具名导出对应组件并加载其实际依赖，不自动初始化；保留相对路径。 |

对应包入口为 `@netba/ui/auto`、`@netba/ui/core` 和 `@netba/ui/components/dialog`；包根入口仍为 CSS。核心和独立模块通过相同模块 URL 共享注册表；每个独立包有私有副本。每个页面只用一个独立包 URL，并从该 URL 导入命令式辅助函数；不要与模块树、源码或第二个包混用。

```js
import { dialog, init } from '/dist/netbaui-core.js';
import { toast } from '/dist/components/toast.js';

const bindings = init(document);
const report = dialog.init('#report');
report.open();
toast.info('Preview ready', { scope: '#report' });
// When the view is removed
report.destroy();
toast.clear();
bindings.destroy();
```

## 绑定与生命周期

- 传入已连接的 HTML 元素或文档选择器。无效选择器抛出原生 SyntaxError；缺失、脱离文档或不兼容的初始化目标以及格式错误的选项抛出 TypeError。无效持续时间、消息数量限制、状态或位置抛出 RangeError。持续时间以毫秒计，范围 0 至 2147483647。未知键被忽略；Confirm 拒绝无效请求。
- `init(root = document)` 对相同的有效根返回同一控制器，根可为 document 或已连接元素。dialog、drawer 和 collapse 触发器的点击使用委托，目标必须属于该根。表单内的操作触发器使用 `type="button"`。
- 初次扫描绑定 `data-nb-toggle="dropdown"`、`data-nb-toggle="popover"`、`data-nb-tooltip`、`data-nb-tabs` 和 `data-nb-accordion`。触发器使用唯一的 `data-nb-target` 选择器；新增标记后调用 `bindings.scan(insertedElement)`。无效标记会记录警告并跳过；没有后台扫描，避免重叠的根。
- 每个 `component.init(host, options)` 在每个宿主返回一个实例，首次配置生效。改变选项或重建标签页、菜单项、展开项列表时先 `destroy()` 再初始化。重复销毁安全；重复状态切换、无效索引、禁用选择、被阻止的请求或对已销毁实例的操作返回 false，完成的状态变化返回 true。原生 details 保留当前打开状态。
- `bindings.destroy()` 移除委托并销毁该控制器获取的实例，包括复用实例；再次调用 `init` 可重启。移除视图前销毁独立实例。移除观察器仅在工作活跃期间存在，清理脱离文档的浮层、指示器和消息容器。应用卸载时显式清除命令式反馈和待处理确认。
- 选项字符串不会被当作 HTML；富内容放在原面板标记中。选择器、标记和回调只应来自可信应用代码；属性中的脚本表达式不会被执行。

## 事件约定

自定义事件从下表元素冒泡。只有 `nb:before` 开头的事件可取消，需同步调用 `event.preventDefault()`。状态未变不发事件；销毁强制清理，不请求许可。

| 目标 | 事件与时机 | detail |
| --- | --- | --- |
| Dialog、drawer、menu 或 popover 面板 | 显示前 `nb:beforeopen`，显示后 `nb:open`，库关闭前 `nb:beforeclose`，释放后 `nb:close` | `trigger`、`source`；Dialog 关闭还包含 `returnValue`。 |
| Tabs 根 | 选择前 `nb:beforechange`，ARIA 和可见性更新后 `nb:change` | 从零开始的 `index`、`previous`、目标按钮 `trigger`、`source`。 |
| Tooltip 触发器 | 插入后 `nb:show`，移除后 `nb:hide` | `trigger`。 |
| 可见 toast 或 notification | 挂载时 `nb:show`，移除前 `nb:hide` | `status`。 |
| Busy 宿主 | 首次获取后 `nb:show`，最后释放后 `nb:hide` | show 时为 `overlay`，hide 时为空。 |
| 每个 details 元素 | 浏览器 `toggle`，可能合并，不冒泡且不可取消 | 读取元素的 `open` 属性。 |

根据情况，source 包括 `api`、`trigger`、`button`、`backdrop`、`cancel`、`native`、`destroy`、`parent`、`outside`、`escape`、`up`、`down`、`select`、`tab`、`click` 和 `keyboard`。模态 Escape 使用原生 cancel。原生 `close()` 和成功的 `method="dialog"` 提交在排队的 close 事件到达时已改变状态，会绕过 `nb:beforeclose`；校验时拦截表单 submit。直接原生 show 的通知取决于浏览器 toggle 支持。需要完整序列时优先使用库方法。

## 浮层规则

面板放在触发器旁边，以实时继承主题和密度；顶层渲染保留 DOM 祖先关系。容器分离时，除非面板自行设置主题或密度，库会在打开时复制触发器上不同的 NetbaUI 变量。生成消息和确认框可指定 `scope`，默认宿主为 body；模态框内反馈使用该 dialog 作为 scope。

最后激活的浮层处理 Escape。指针按下最上层浮动面板及其触发器之外时请求关闭。原生模态对话框处理背景不可交互和焦点约束；最后一个模态框释放文档滚动锁。关闭通常将焦点返回可用触发器；外部点击、卸载和正常焦点遍历等情况除外。

浮动面板在可用时使用原生手动 popover，否则使用 fixed 定位。相同几何计算处理碰撞翻转、边界限制、视觉视口变化和 RTL，支持 `top`、`bottom`、`left`、`right`、`bottom-start`、`bottom-end`、`top-start` 和 `top-end`，逻辑对齐跟随触发器。只在显示时观察大小、滚动和交叉状态，不持续跟踪 CSS 动画。变换或裁剪祖先可能限制 fixed 回退；在这些浏览器中使用不裁剪的宿主。

## 组件参考

从选定入口使用以下具名导出。示例可使用：

```js
import {
  dialog, drawer, dropdown, popover, tooltip, tabs, collapse, accordion,
  toast, notification, confirm, loading
} from '/dist/netbaui-core.js';
```

### Dialog

使用带标签的原生 dialog 承载需要集中处理的任务，也可由声明式触发器打开。

```html
<button type="button" data-nb-toggle="dialog" data-nb-target="#report">Open</button>
<dialog id="report" class="nb-dialog" aria-label="Report">
  <form method="dialog"><button value="done">Done</button></form>
</dialog>
```
```js
const report = dialog.init('#report', { modal: true, backdrop: false });
report.open();
```

默认模态且点击背景不关闭；标记等价项为 `data-nb-modal="false"` 和 `data-nb-backdrop="true"`。`.nb-dialog-sm`、`.nb-dialog-lg` 调整尺寸。实例方法为 `open(invoker?)`、`close()`、`toggle(invoker?)`、`destroy()`；快捷方法为 `dialog.open(target, options?)`、`dialog.close(target)`、`dialog.toggle(target, options?)`。使用 autofocus、Tab 和 Escape；`data-nb-close` 按钮请求关闭但不提交。浮层事件和原生提交例外见上文。

### Drawer

抽屉是对齐到边缘的 dialog，共享 Dialog 选项、方法、键盘操作、事件和销毁。dialog 的 `data-nb-placement` 可为 `start`、`end`（默认）、`top`、`bottom`；覆盖 `--nb-drawer-width` 或 `--nb-drawer-height`。可选页头和页脚之间使用单个滚动主体。

```html
<button data-nb-toggle="drawer" data-nb-target="#filters">Filters</button>
<dialog id="filters" class="nb-drawer" data-nb-placement="start" aria-labelledby="ft">
  <h2 id="ft" class="nb-drawer-header">Filters</h2>
  <div class="nb-drawer-body">No active filters</div>
  <div class="nb-drawer-footer"><button data-nb-close>Close</button></div>
</dialog>
```
```js
drawer.init('#filters').open();
```

### Dropdown

使用按钮和单级操作；表单值保留原生 select。

```html
<button id="more" data-nb-toggle="dropdown" data-nb-target="#menu">More</button>
<div class="nb-dropdown" hidden id="menu">
  <button role="menuitem">Copy</button>
  <hr class="nb-divider">
  <button role="menuitem" disabled>Remove</button>
</div>
```
```js
const actions = dropdown.init('#more', { target: '#menu', placement: 'bottom-end' });
actions.open();
```

宿主是触发器。`target` 可传面板或选择器，也可使用触发器 data 属性；一个触发器拥有一个面板。默认位置为 bottom-start，也可设置 `data-nb-placement`。方法为 `open()`、`close()`、`toggle()`、`destroy()`。在菜单上监听浮层事件，在条目上监听原生点击。上下键循环、Home/End 跳转、Enter/空格激活、Escape 返回焦点，Tab 离开；禁用项被跳过，至少保留一个启用项。

### Popover

交互面板不使用菜单角色，其选项、所有权、浮层事件和方法与 Dropdown 相同。为组命名，在 Tab 顺序中放在触发器之后，可通过 Escape、外部点击或显式关闭按钮关闭；不约束焦点。打开时取消原生 beforetoggle 会保持触发器收起并抑制 `nb:open`。

```html
<button id="options" data-nb-toggle="popover" data-nb-target="#choices">Options</button>
<div class="nb-popover" id="choices" hidden role="group" aria-label="Options">
  <label><input type="checkbox"> Show totals</label>
  <button data-nb-close>Done</button>
</div>
```
```js
popover.init('#options', { placement: 'top' }).toggle();
```

### Tooltip

为可聚焦触发器提供补充文字，避免放入重要文字和交互内容。悬停或聚焦显示，Escape 关闭，离开目标和提示后隐藏；原有描述 ID 会恢复。在触发器上监听 show/hide。

```html
<button id="hint" data-nb-tooltip="Includes archived items">Count</button>
```
```js
const hint = tooltip.init('#hint', { text: 'Includes archived items', placement: 'top', showDelay: 300, hideDelay: 120 });
hint.show();
```

示例为默认延迟和位置，文字也可来自属性。`show()`、`hide()` 立即生效；`destroy()` 清理待处理计时器及自有标记。

### Tabs

标签按钮引用唯一面板 ID，不带前导井号。初始化成功前保持面板可见，为标签列表命名。

```html
<div class="nb-tabs" id="views" data-nb-tabs>
  <div data-nb-tablist aria-label="View">
    <button type="button" data-nb-tab="a">Daily</button>
    <button type="button" data-nb-tab="b">Weekly</button>
  </div>
  <div id="a">Today</div><div id="b">This week</div>
</div>
```
```js
const views = tabs.init('#views', { initial: 0, orientation: 'horizontal', activation: 'auto' });
views.select(1);
```

初始索引默认为已选且启用的标签，否则为首个启用标签。读取 `index`，调用 `select(index)` 或 `destroy()`。方向键遵循方向和文字方向，Home/End 跳转；手动激活需 Enter 或空格。使用 `data-nb-orientation="vertical"` 和 `data-nb-activation="manual"` 切换行为。在根上监听 change 事件对，结构修改后重新初始化。

### Collapse

使用一个原生 details，可默认打开；summary 支持 Enter 和空格，在 details 上监听原生 toggle。

```html
<details class="nb-collapse" id="notes" open><summary>Notes</summary><p>Draft</p></details>
```
```js
collapse.init('#notes').toggle();
```

无选项。调用 `open()`、`close()`、`toggle()` 或 `destroy()`；外部按钮可使用 `data-nb-toggle="collapse"` 和目标选择器。销毁保留用户的打开状态。

### Accordion

使用直接的 details 子元素。原生 summary 键盘行为和 toggle 事件保持不变；浏览器支持时库分配唯一原生组名，否则在 toggle 时关闭兄弟项。

```html
<div class="nb-accordion" data-nb-accordion id="faq">
  <details open><summary>When?</summary><p>Today</p></details>
  <details><summary>Where?</summary><p>Online</p></details>
</div>
```
```js
const faq = accordion.init('#faq', { multiple: false });
faq.open(1);
```

默认只打开一项；`multiple: true` 或 `data-nb-multiple` 允许各项独立。`open`、`close`、`toggle` 使用从零开始的索引；`destroy()` 恢复原有分组。无 JavaScript 时原 details 按其 HTML name 工作。

### Toast

用于简短、非必要的状态消息；命令式 API 创建实时区域和可聚焦的关闭按钮。

```html
<button id="save">Save</button>
```
```js
document.querySelector('#save').addEventListener('click', () => toast.success('Saved', { duration: 4000 }));
```

使用 `toast.success`、`error`、`warning` 或 `info` 传文本和可选设置。默认 duration 为 4000ms，零表示持久。`placement` 默认 top-end，也支持 top-start、bottom-start、bottom-end；`scope` 默认 body；`max` 为 1–10，默认 3。同一 scope 和角落的首条消息决定可见上限，直到清空；最多再等待 12 条，溢出先丢弃最早等待项。悬停和焦点暂停计时。调用返回的 `dismiss()` 或 `toast.clear()`；show/hide 事件仅适用于可见消息，不移动焦点。

### Notification

用于可带操作的持久状态，共享 Toast 的位置、队列、show/hide 事件、悬停和键盘行为。Tab 到操作或关闭按钮，用 Enter 或空格激活；状态除颜色外还需文字。

```html
<button id="notify">Check export</button>
```
```js
document.querySelector('#notify').addEventListener('click', () => notification.show({
  title: 'Export ready', description: '12 reports', status: 'success',
  action: { label: 'Review', run: () => toast.info('12 reports') }
}));
```

status 支持 info（默认）、success、warning、error；duration 默认零。操作先关闭通知，再调用回调。使用返回的 `dismiss()` 或 `notification.clear()`；不会在文档之外持久化。

### Confirm

使用临时原生模态对话框提出二元问题，默认聚焦取消。Escape、取消、移除和卸载均以 false 完成，确认以 true 完成；并发请求使用不同对话框。在包含它们的 scope 上监听 Dialog 事件；原生表单提交例外同样适用。

```html
<button id="delete">Remove draft</button>
```
```js
const trigger = document.querySelector('#delete');
trigger.addEventListener('click', async () => {
  const accepted = await confirm({ trigger, title: 'Remove draft?', message: 'Local change only.',
    confirmText: 'Remove', cancelText: 'Cancel', variant: 'danger' });
  if (accepted) toast.success('Removed');
});
```

默认 title 和 confirmText 为 “Confirm”，message 为空，cancelText 为 “Cancel”，variant 为 “primary”，scope 为 document body，trigger 为当前活动元素。容器应位于其他表单之外。`confirm.destroyAll()` 完成待处理请求，不修改原生全局函数。

### Loading

使用容器或按钮显示忙碌反馈；行内加载可使用普通 span。组件设置 aria-busy、保留内容，并暂时禁用原生按钮。

```html
<button id="refresh">Refresh</button>
```
```js
const state = loading.show('#refresh', { text: 'Loading…', overlay: false });
try {
  await document.fonts.ready;
} finally {
  state.hide();
}
```

首次操作确定 text 和 overlay，直到最后一个独立句柄调用 `hide()`；示例为默认值。`loading.clear(target)` 释放所有句柄。宿主在边界发出 show/hide。视觉遮罩不禁用容器后代，也不约束焦点；需要时另行提供状态播报。CSS 处理动效并尊重减少动效设置。
