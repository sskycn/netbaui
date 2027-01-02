# 主题与密度

[English](theming.md) · [快速入门](getting-started.zh-CN.md)

默认使用浅色主题和 normal 密度。在文档或局部容器上设置 `data-nb-theme="light"`、`"dark"` 或 `"system"`。system 模式随 `prefers-color-scheme` 变化。CSS 的 `light-dark()` 使用最近的配色方案，嵌套主题和原生输入控件也遵循该方案。

样式表不为整个页面绘制背景。使用 `.nb-body` 设置正文排版，并自行设置背景；卡片会绘制自己的表面。

```html
<html lang="en" data-nb-theme="system">
  <title>Theme example</title>
  <link rel="stylesheet" href="netbaui.css">
  <body class="nb-body" style="background:var(--nb-color-bg)">
    <section class="nb-card nb-card-body" data-nb-theme="dark" data-nb-density="compact">
      <button class="nb-button nb-button-primary">Refresh</button>
      <div class="nb-card nb-card-body" data-nb-theme="light">
        <label class="nb-field">Name<input class="nb-input"></label>
      </div>
    </section>
  </body>
</html>
```

内部字段仍为 compact 密度；在其容器设置 `data-nb-density="normal"` 可恢复正常间距。修改任一属性都不需要重新构建 CSS。

| 密度 | 小 / 中 / 大控件 | 表格单元格 | 卡片区域 |
| --- | --- | --- | --- |
| compact | 26 / 30 / 36 | 6 | 12 |
| normal | 30 / 36 / 44 | 12 | 20 |
| comfortable | 36 / 44 / 50 | 16 | 24 |

表中是默认缩放下的像素值，分别对应 `--nb-control-height-sm`、`--nb-control-height-md`、`--nb-control-height-lg`、`--nb-cell-padding` 和 `--nb-panel-padding`。实际 rem 值随根字号缩放；多行内容可能需要更多空间。

## 品牌颜色覆盖

在库样式之后加载覆盖规则，为两种配色方案提供可访问的颜色，并测试悬停、按下和焦点状态。以下示例将 [Agri 配色](../examples/agri/agri.css)应用于一个子树。

```css
.farm {
  --nb-color-primary: light-dark(#13744c, #7be3ae);
  --nb-color-primary-hover: light-dark(#0b603e, #a4f2c8);
  --nb-color-primary-active: light-dark(#064b31, #67cf97);
  --nb-color-focus: light-dark(#086546, #7be3ae);
}
```

单一纯色会在嵌套配色方案中保持不变。若对比方向改变，也要覆盖 `--nb-color-on-primary`。严格 CSP 环境下，将所有规则写入自己的样式表。另见[设计令牌](design-tokens.zh-CN.md)。
