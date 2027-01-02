# 布局

[English](layout.zh-CN.md) · [快速入门](getting-started.zh-CN.md)

加载核心样式包，或依次加载 `src/foundation.css` 和 `src/layouts/layout.css`。四个基元均使用 border-box。保持 DOM 顺序适合阅读和键盘导航。

| 类名 | 行为与定制 |
| --- | --- |
| `.nb-container` | 居中、宽度 100%，两侧响应式内边距为 16–24px。`--nb-container-width` 默认 75rem；添加 `.nb-container-fluid` 可移除宽度上限。 |
| `.nb-grid` | 等宽列；`--nb-grid-columns` 接受正整数，默认 1。视口宽度不超过 36rem 时收为一列。 |
| `.nb-grid-auto` | 添加到网格后按可用空间自动适配列；`--nb-grid-min` 默认 14rem，不超过容器宽度。 |
| `.nb-flex` | 行布局，默认 `--nb-align: center`、`--nb-justify: start`、`--nb-wrap: wrap`；分别使用 CSS 的 align-items、justify-content 和 flex-wrap 值。 |
| `.nb-stack` | 垂直排列并拉伸子项。 |

在网格、flex 行或 stack 上设置 `--nb-gap`；默认 `var(--nb-space-4)`，会继承至嵌套布局，直至被覆盖。窄面板可使用自动适配，宽表格用 `.nb-table-scroll` 包裹。

```html
<main class="nb-container">
  <div class="nb-stack">
    <div class="nb-flex" style="--nb-justify:space-between">
      <h1 class="nb-heading">Inventory</h1>
      <span class="nb-tag">3 groups</span>
    </div>
    <div class="nb-grid" style="--nb-grid-columns:3">
      <div class="nb-card nb-card-body">North</div>
      <div class="nb-card nb-card-body">South</div>
      <div class="nb-card nb-card-body">West</div>
    </div>
  </div>
</main>
```

## 应用外壳

在基础样式和组件样式之后加载 `src/layouts/application.css` 与 `src/layouts/pages.css`，也可使用完整 CSS。[最小后台页面](applications.md)和[四个响应式示例](../examples/applications/patterns.html)展示静态与增强外壳。

```html
<a class="nb-skip" href="#main">Skip to content</a>
<div class="nb-app" data-nb-layout="sidebar">
  <header class="nb-app-header" data-nb-sticky>
    <strong class="nb-brand">Field office</strong>
    <div class="nb-actions"><a class="nb-link" href="settings.html">Settings</a></div>
  </header>
  <aside class="nb-sidebar">
    <strong>Directory</strong>
    <nav class="nb-menu" aria-label="Primary">
      <a class="nb-menu-item" aria-current="page" href="./">Sites</a>
    </nav>
    <small>Local example</small>
  </aside>
  <main class="nb-app-content nb-page" id="main" tabindex="-1">
    <header class="nb-page-header">
      <div><h1 class="nb-heading">Sites</h1><p class="nb-secondary">All regions</p></div>
      <div class="nb-actions"><a class="nb-button" href="new.html">Create site</a></div>
    </header>
    <form class="nb-toolbar" action="./">
      <label class="nb-field">Name<input class="nb-input" name="name"></label>
      <div class="nb-actions"><button class="nb-button">Search</button></div>
    </form>
  </main>
  <footer class="nb-app-footer">Operations</footer>
</div>
```

- 侧栏模式的侧边栏跨越所有行。混合布局省略 `data-nb-layout` 并保留页头和侧栏；页头布局省略侧栏；最小布局只保留内容。四种布局都可使用可选页脚。默认最小高度为 100dvh；嵌入较短布局时设置 `data-nb-height="content"`。
- 可按需在页头放置普通链接、搜索、工作区控件、账户下拉菜单和通知按钮，为紧凑控件提供可访问名称。页头和工具栏分组可换行；`.nb-actions` 将最后一组对齐至行内末端。溢出菜单和计数可复用 Dropdown 和 Badge。单个页面标题旁可放返回链接、状态徽标、面包屑和次要操作。在宽且高的屏幕上通过 `data-nb-sticky` 启用固定页头；异常高的页头应保持在普通文档流中。
- 在外壳上设置 `--nb-header-height`（至少 3.5rem）、`--nb-sidebar-width`（14rem，展开时不超过 40%）、`--nb-sidebar-collapsed-width`（4rem）、`--nb-content-max-width`（100%）、`--nb-page-padding`（1.5rem，低于 40rem 时 .75rem）、`--nb-page-gap`（1rem）、`--nb-menu-item-height`（控件高度加 .25rem，通常为 40px）和 `--nb-layout-background`（背景令牌）。侧栏导航空间受限时滚动；其他位置保留文档滚动，宽表格使用 `.nb-table-scroll`。
- 纯 CSS 导航在低于 64rem 时堆叠。可选[外壳增强](applications.md)观察外壳自身尺寸。桌面和宽布局使用相同规则；宽屏可限制内容宽度。`.nb-page` 提供行内尺寸容器，使卡片、详情和设置区域重新排列；这些模式应放在页面容器内。
- 在容器上设置 `data-nb-theme="system"`、`"light"` 或 `"dark"`，以及 `data-nb-density="compact"`、`"normal"` 或 `"comfortable"`。品牌定制可用 `light-dark()` 覆盖主色、悬停、按下和焦点令牌；参见[绿色品牌示例](../examples/applications/demo.css)。

## 面板与小屏幕

```html
<div class="nb-page">
  <div class="nb-dashboard-grid" data-nb-panels>
    <article class="nb-card nb-card-body nb-panel-wide">
      <h2 class="nb-heading">Devices</h2>
      <ul class="nb-status-list"><li>Pump <span class="nb-badge">Online</span></li></ul>
    </article>
    <nav class="nb-card nb-card-body nb-stack" aria-label="Quick actions">
      <a class="nb-link" href="new.html">Add a device</a>
    </nav>
  </div>
  <div class="nb-settings">
    <nav class="nb-menu" aria-label="Settings"><a class="nb-menu-item" href="#alerts">Alerts</a></nav>
    <section id="alerts" class="nb-card nb-card-body">
      <h2 class="nb-heading">Alerts</h2>
      <p>Choose a destination for summaries.</p>
      <form class="nb-form">
        <label class="nb-field">Email<input class="nb-input" name="email" type="email"></label>
        <footer class="nb-form-footer"><button class="nb-button">Save</button></footer>
      </form>
    </section>
  </div>
  <div class="nb-master-detail">
    <nav data-nb-master aria-label="Sites"><a href="#site">North</a></nav>
    <div id="site">
      <button class="nb-button" data-nb-back>Back to sites</button>
      <p data-nb-empty>Select a site.</p>
      <p data-nb-loading>Loading…</p>
      <div data-nb-record>North</div>
    </div>
  </div>
  <div class="nb-split"><div>First pane</div><div>Second pane</div></div>
</div>
```

仪表盘面板使用三列轨道，`.nb-panel-wide` 跨两列。面板、设置组和主从视图在窄页面容器中堆叠。分节链接保留独立表单及其编辑状态。主从视图设置 `data-nb-reverse` 可将列表放在右侧；启用增强后，在记录可用时调用 `select(id)`。返回按钮支持小屏幕单条记录视图。静态主从视图应省略状态属性和返回按钮，以保持两个区域可见。设置、认证和结果布局没有 JavaScript 生命周期。

用 `<main class="nb-auth">` 包裹居中的表单卡片，可增加同级 `aside` 构建分栏介绍。[登录](../examples/applications/admin/login.html)、[注册](../examples/applications/admin/register.html)和[恢复](../examples/applications/admin/recover.html)预览不会提交凭据。在 main 或 section 上使用 `.nb-result`，其中可包含图标、状态、标题、说明、自定义内容和 `.nb-actions`。可用于成功、警告、失败、空、无匹配、拒绝、缺失及不可用状态；HTTP 状态和导航仍由应用决定。
