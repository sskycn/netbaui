# 设计令牌

[English](design-tokens.md) · [快速入门](getting-started.zh-CN.md)

公开的 CSS 自定义属性使用 `--nb-` 前缀。加载样式表后，可在页面或子树上覆盖语义属性。以下数值以根字号 16px 为例；核心样式不会修改浏览器的根字号。

## 配色

| 属性 | 浅色 | 深色 | 用途 |
| --- | --- | --- | --- |
| `--nb-color-primary` | #2563EB | #92BBFF | 操作和链接 |
| `--nb-color-primary-hover` | #1D4ED8 | #B2CEFF | 悬停 |
| `--nb-color-primary-active` | #1E40AF | #77AAFF | 按下操作和主要状态文字 |
| `--nb-color-on-primary` | #FFFFFF | #101828 | 品牌色背景上的文字或滑块 |
| `--nb-color-success` | #087451 | #6EE7B7 | 成功 |
| `--nb-color-warning` | #914900 | #FFCF76 | 警告 |
| `--nb-color-danger` | #BD2638 | #FF9BA8 | 错误和危险操作 |
| `--nb-color-info` | #086B99 | #7DD3FC | 信息 |
| `--nb-color-bg` | #F6F8FB | #101521 | 页面和交替行 |
| `--nb-color-surface` | #FFFFFF | #192233 | 卡片和输入框 |
| `--nb-color-surface-hover` | #F0F4FA | #253248 | 悬停和柔和表面 |
| `--nb-color-text` | #172033 | #F1F5FC | 正文 |
| `--nb-color-text-secondary` | #53647B | #B4C1D5 | 次要文字、占位符和帮助 |
| `--nb-color-text-disabled` | #64748B | #97A6BE | 禁用控件 |
| `--nb-color-border` | #E2E8F0 | #36445A | 装饰性分隔线 |
| `--nb-color-control-border` | #77869B | #8698B4 | 交互控件边界 |
| `--nb-color-focus` | #1D4ED8 | #A1C6FF | 键盘焦点 |


根级基础变量 `--nb-blue-600`、`--nb-slate-200` 和 `--nb-slate-900` 分别提供浅色主题的主色、边框和正文默认值。局部修改应覆盖语义令牌，因为对基础变量的引用在语义属性定义处解析。

## 字体、间距与动效

| 属性 | 默认值 |
| --- | --- |
| `--nb-font-family`、`--nb-font-mono` | 系统无衬线字体（含简体中文回退字体）、系统等宽字体 |
| `--nb-font-size-sm`、`--nb-font-size-md`、`--nb-font-size-lg` | 相当于 13、14、16px |
| `--nb-font-weight-normal`、`--nb-font-weight-medium`、`--nb-font-weight-bold` | 400、500、650 |
| `--nb-line-height`、`--nb-line-heading` | 1.5、1.25 |
| `--nb-space-1` 至 `--nb-space-6` | 相当于 4、8、12、16、20、24px |
| `--nb-border-width` | 1px |
| `--nb-radius-sm`、`--nb-radius-md`、`--nb-radius-lg` | 相当于 4、6、10px |
| `--nb-shadow` | 柔和的卡片阴影 |
| `--nb-duration`、`--nb-easing` | 140ms、ease-out；减少动效时为 0s |

[密度令牌](theming.zh-CN.md)控制高度和内边距，[布局属性](layout.zh-CN.md)控制排列。直接在组件上覆盖 `--nb-button-height` 可调整按钮，`--nb-control-height` 可设置文本控件的最小尺寸，`--nb-tone` 可设置标签、徽标或提示的颜色。主题属性在内部管理 `--nb-scheme`。
