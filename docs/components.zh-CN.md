# CSS 组件

[English](components.zh-CN.md) · [快速入门](getting-started.zh-CN.md)

Dialog、Drawer、Dropdown、Popover、Tooltip、Tabs、Collapse、Accordion、Toast、Notification、Confirm 和 Loading 见[原生交互](interactions.zh-CN.md)。

全部 16 个 CSS 组件都可与[四个布局基元](layout.zh-CN.md)配合使用。使用原生属性、属性值和事件，例如 `input`、`change`、`click` 和 `submit`。下列 CSS 示例无需初始化或清理。先运行 `pnpm build` 并加载生成的 `dist/netbaui.css`。[展示页](../examples/showcase/index.html)提供可展开标记的实时示例。

## 排版、链接与分隔线

使用 `.nb-body` 获取默认排版；根据文档结构选择标题元素，再用 `.nb-heading` 设置大小，可选 `.nb-heading-lg` 或 `.nb-heading-sm`。次要和弱化文字使用相同的可访问颜色；弱化文字还会恢复正常字重。变化的数字可使用等宽数字。

```html
<h1 class="nb-heading nb-heading-lg">Inventory</h1>
<p class="nb-body">Available <span class="nb-number">128</span></p>
<p class="nb-secondary">Location <code class="nb-code">A-01</code></p>
<small class="nb-muted nb-small">Updated today</small>
<hr class="nb-divider">
<div class="nb-flex">
  <a class="nb-link" href="#stock">View stock</a>
  <span class="nb-divider nb-divider-vertical" aria-hidden="true"></span>
  <span id="stock">In stock</span>
</div>
```

导航使用真实链接，内置悬停、按下和键盘焦点样式。水平线分隔内容，装饰性垂直分隔线在行内拉伸。

## 按钮

使用原生按钮，默认为中性样式。可添加 `.nb-button-primary`、`.nb-button-secondary`、`.nb-button-outline`、`.nb-button-ghost` 或 `.nb-button-danger`；使用 `.nb-button-sm` 或 `.nb-button-lg` 调整尺寸。`.nb-button-block` 占满宽度；`.nb-button-icon` 用于方形图标按钮，必须提供可访问名称。原生 `disabled` 阻止激活；在表单内显式设置 type。

```html
<button class="nb-button nb-button-primary" type="submit">Save</button>
<button class="nb-button nb-button-icon" type="button" aria-label="Add item">+</button>
```

## 输入框、文本区域、选择框和字段

文本、密码、邮件、数字和搜索输入使用 `.nb-input`，可调整大小的多行文本使用 `.nb-textarea`，原生选择使用 `.nb-select`。每个基础类支持相应尺寸修饰符：`.nb-input-sm`、`.nb-input-lg`、`.nb-textarea-sm`、`.nb-textarea-lg`、`.nb-select-sm` 和 `.nb-select-lg`。文本区域的行数和原生多选框决定各自的内容高度。

```html
<div class="nb-field">
  <label class="nb-label" for="email">Email <span class="nb-required" aria-hidden="true">*</span></label>
  <input class="nb-input" type="email" id="email" required aria-describedby="hint error"
         value="alex@" aria-invalid="true">
  <span class="nb-help" id="hint">Required for delivery.</span>
  <span class="nb-error" id="error">Enter a complete email address.</span>
</div>
<label class="nb-field">Notes<textarea class="nb-textarea" rows="3"></textarea></label>
<label class="nb-field">Region<select class="nb-select"><option>North</option></select></label>
```

字段将标签、控件和消息组合在一起。原生 `required` 要求输入；`:user-invalid` 和 `aria-invalid="true"` 提供错误样式，后者表示已知错误，但不改变原生有效性。宿主负责移除过期错误并更新关联。[表单示例](../examples/forms/index.html)展示基于 CSS 的校验反馈。需要保持焦点和提交值的文本字段优先使用 `readonly`；禁用字段不参与提交。

## 复选框、单选框和开关

使用关联标签。同名单选框构成互斥组。为开关提供稳定标签，以复选框的选中状态表示开关状态。混合状态只能由宿主设置 `input.indeterminate = true`，该属性不会改变提交的值。

```html
<label class="nb-label"><input type="checkbox" class="nb-checkbox" checked> Include details</label>
<fieldset class="nb-field">
  <legend class="nb-label">Schedule</legend>
  <label class="nb-label"><input type="radio" class="nb-radio" name="interval" value="day" checked> Daily</label>
  <label class="nb-label"><input type="radio" class="nb-radio" name="interval" value="week"> Weekly</label>
</fieldset>
<label class="nb-label"><input type="checkbox" class="nb-switch" role="switch"> Notifications</label>
```

## 卡片、标签、徽标和提示

卡片可选页头、主体和页脚。标签用于分类，徽标显示数量或状态。`.nb-badge-dot` 应与可见状态文字配合使用。标签和徽标默认为中性样式，可增加带 `-primary`、`-info`、`-success`、`-warning` 或 `-danger` 后缀的第二个类。提示默认为 info，支持 `.nb-alert-info`、`.nb-alert-success`、`.nb-alert-warning` 和 `.nb-alert-danger`。静态提示不会自动作为实时区域播报。

```html
<article class="nb-card">
  <h2 class="nb-card-header nb-heading">Reports <span class="nb-badge">3</span></h2>
  <div class="nb-card-body nb-flex">
    <span class="nb-tag nb-tag-primary">Weekly</span>
    <span class="nb-badge nb-badge-dot nb-badge-success">Ready</span>
  </div>
  <div class="nb-card-footer">Updated today</div>
</article>
<p class="nb-alert nb-alert-warning">Warning — Two reports are incomplete.</p>
```

## 表格

使用 `.nb-table`，可选 `.nb-table-bordered`、`.nb-table-striped` 和 `.nb-table-compact`。表体行响应悬停，数字单元格及其表头使用 `.nb-number` 对齐。为 `.nb-table-scroll` 容器命名并允许聚焦，以限制水平溢出；需要时在自己的 CSS 中设置适合内容的表格最小宽度。可选排序和分页见[数据表格与分页](data.zh-CN.md)。CSS 类不会初始化表格。

```html
<div class="nb-table-scroll" role="region" aria-label="Inventory" tabindex="0">
  <table class="nb-table nb-table-striped">
    <caption>Inventory</caption>
    <thead><tr><th scope="col">Item</th><th scope="col" class="nb-number">Units</th></tr></thead>
    <tbody><tr><th scope="row">Sensor</th><td class="nb-number">12</td></tr></tbody>
  </table>
</div>
```

## 表单布局与增强

`.nb-form` 是单列布局；添加 `.nb-form-columns` 得到自适应网格，或用 `.nb-form-inline` 排列可换行筛选器。在表单或父元素上应用 `data-nb-density="compact"`，并在适当作用域覆盖 `--nb-space-4`、`--nb-control-height-md` 和主题颜色。原生 `readonly`、`disabled` 和 `hidden` 仍可使用。可选控制器使用 `.nb-error` 显示反馈，使用 `.nb-form-summary` 显示提交摘要。

值类型、校验、事件、重复组、配置和清理见[原生表单](forms.zh-CN.md)及[实时示例](../examples/showcase/index.html#form-system)。

## 高级输入

Select、MultiSelect、RemoteSelect、AutoComplete、Tree、TreeSelect、Cascader、DatePicker、DateRangePicker、TimePicker、DateTimePicker、Upload、ImageUpload 和 ImagePreview 见[高级输入](advanced-inputs.zh-CN.md)。[展示页](../examples/showcase/index.html#advanced)包含实时控件及 CSS 钩子。

在父元素设置主题和密度。组件样式继承 `--nb-color-surface`、`--nb-color-primary`、`--nb-color-control-border`、`--nb-control-height-md`、间距、圆角和焦点令牌。覆盖 `.nb-options` 和 `.nb-tree` 可调整可见列表高度，覆盖 `.nb-calendar` 可调整日历宽度，覆盖 `.nb-preview-stage img` 可调整预览范围。保留文档中的原控件及其标签。

## 应用和页面组件

使用 [CSS 布局](layout.zh-CN.md)构建 AppLayout、Header、Sidebar、Menu、Breadcrumb、PageHeader、Toolbar、DashboardGrid、DashboardPanel、MetricCard、Statistic、Trend、StatusList、QuickActions、SettingsPage、MasterDetail、SplitPane、AuthLayout 和 ResultPage。[应用指南](applications.md)（英文）介绍可选行为、ListPage、DetailPage、FormPage 和 DashboardPage 辅助组件、原生表单和表格集成、清理以及完整的列表到编辑器流程。

参阅[响应式模式](../examples/applications/patterns.html)、[Agri](../examples/applications/agri/index.html) 和 [Atlas](../examples/applications/admin/index.html)。它们都是使用本地生产资源的独立 HTML 文档。
