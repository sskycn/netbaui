# Design tokens

[简体中文](design-tokens.zh-CN.md)

Public custom properties use the `--nb-` prefix. Override the semantic properties on a page or subtree after loading the stylesheet. Values below assume a 16px root font. The core leaves the browser's root font size alone.

## Palette

| Property | Light | Dark | Use |
| --- | --- | --- | --- |
| `--nb-color-primary` | #2563EB | #92BBFF | Actions and links |
| `--nb-color-primary-hover` | #1D4ED8 | #B2CEFF | Hover |
| `--nb-color-primary-active` | #1E40AF | #77AAFF | Pressed actions and primary status text |
| `--nb-color-on-primary` | #FFFFFF | #101828 | Text or thumb on a brand fill |
| `--nb-color-success` | #087451 | #6EE7B7 | Success |
| `--nb-color-warning` | #914900 | #FFCF76 | Warning |
| `--nb-color-danger` | #BD2638 | #FF9BA8 | Errors and destructive actions |
| `--nb-color-info` | #086B99 | #7DD3FC | Information |
| `--nb-color-bg` | #F6F8FB | #101521 | Page and alternate rows |
| `--nb-color-surface` | #FFFFFF | #192233 | Cards and inputs |
| `--nb-color-surface-hover` | #F0F4FA | #253248 | Hover and subdued surfaces |
| `--nb-color-text` | #172033 | #F1F5FC | Body |
| `--nb-color-text-secondary` | #53647B | #B4C1D5 | Secondary text, placeholders and help |
| `--nb-color-text-disabled` | #64748B | #97A6BE | Disabled controls |
| `--nb-color-border` | #E2E8F0 | #36445A | Decorative dividers |
| `--nb-color-control-border` | #77869B | #8698B4 | Interactive boundaries |
| `--nb-color-focus` | #1D4ED8 | #A1C6FF | Keyboard focus |

The root primitives `--nb-blue-600`, `--nb-slate-200` and `--nb-slate-900` supply the light primary, border and text defaults. Override semantic tokens for scoped changes because references to primitives resolve where the semantic properties are defined.

## Type, space and motion

| Properties | Defaults |
| --- | --- |
| `--nb-font-family`, `--nb-font-mono` | System sans with Simplified Chinese fallbacks, system monospace |
| `--nb-font-size-sm`, `--nb-font-size-md`, `--nb-font-size-lg` | 13, 14, 16px equivalents |
| `--nb-font-weight-normal`, `--nb-font-weight-medium`, `--nb-font-weight-bold` | 400, 500, 650 |
| `--nb-line-height`, `--nb-line-heading` | 1.5, 1.25 |
| `--nb-space-1` through `--nb-space-6` | 4, 8, 12, 16, 20, 24px equivalents |
| `--nb-border-width` | 1px |
| `--nb-radius-sm`, `--nb-radius-md`, `--nb-radius-lg` | 4, 6, 10px equivalents |
| `--nb-shadow` | Subtle card shadow |
| `--nb-duration`, `--nb-easing` | 140ms and ease-out, 0s with reduced motion |

[Density tokens](theming.md) control heights and padding. [Layout properties](layout.md) configure arrangement. A direct override of `--nb-button-height` adjusts a button, `--nb-control-height` sets the minimum size of a text control and `--nb-tone` colors a tag, badge or alert. Set these on the component itself. The theme attribute manages `--nb-scheme` internally.
