# Accessibility

[简体中文](accessibility.zh-CN.md)

The target is WCAG 2.2 AA where applicable. The host controls semantics, names, reading order, content and any brand overrides. Automated checks cover selected behaviors and do not establish conformance.

- Use headings in order, links with destinations, native buttons for actions, and a label for every field. Give icon buttons a name. Make checkable controls easy to activate with a clickable label. Use a fieldset and legend for related choices.
- Preserve Tab and Shift+Tab order and visible focus. Use Enter for form submission, Space to toggle checkboxes and switches, and arrow keys for radio groups. Operating system settings can change which controls Tab reaches. Avoid clipping focus outlines in wrappers.
- Use `required` and visible instructions together. Connect help and errors via `aria-describedby`. Include a specific correction in text. Use `aria-invalid` for known errors. Keep status words alongside colored badges. Use a live region only for changes that warrant announcement.
- Use a table caption and scoped headers. Give overflow regions a name and `tabindex="0"` so they can receive focus. Keep content reachable at narrow widths and test scrolling with the target browser's supported inputs.
- Check normal text at 4.5:1 or higher, large text and essential control boundaries at 3:1 or higher. Test focus rings against adjacent colors. Decorative borders and disabled styles have different roles. Recheck both schemes when changing colors.
- The motion token becomes zero with reduced motion. In forced colors, the switch keeps a border and uses thumb position as well as color. Check forced colors on the target platform.
- Test at 200% text size, browser zoom, narrow viewports and long translations. Check keyboard-only use and screen reader announcements in the consuming application.

The [browser suite](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/tests/native.spec.mjs) checks native form submission, labels and references, focus, disabled controls, contrast samples, scaling, scrolling, reduced motion, and Chromium forced-colors emulation. Text scaling and viewport resizing are proxies for zoom. Assistive technology and real device testing remain manual.

## Optional interactions

- Name every dialog and drawer. Use native modal focus containment, a visible close button and a deliberate autofocus target. Confirm initially focuses Cancel. Check focus after Escape, submission, cancellation and removal of the invoker. If a row disappears, the application should focus its next logical action.
- Use menu buttons for actions. Up and Down skip disabled actions, Home and End reach the ends, Enter and Space activate, and Escape dismisses the top overlay. Keep native selects for form values. Put a popover near its trigger in reading order and provide a keyboard path out.
- Provide a visible label or accessible name for each tab list. Arrow navigation follows orientation and horizontal direction. Manual activation requires Enter or Space. Preserve visible panel content before initialization. Keep summaries descriptive and use the native disclosure keyboard behavior.
- Keep essential help visible. Only use tooltips for supplementary text. Verify hover, focus, moving onto the tooltip, Escape and restoration of earlier descriptions.
- Toast and notification content uses polite status regions and leaves focus in place. Timed messages pause on hover and focus. Make important messages persistent and provide a separate path to essential actions. Inside a modal, place feedback inside that modal. Loading marks the host busy. Disable unavailable actions explicitly in custom containers.

See the [interaction reference](interactions.md) and [browser checks](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/tests/interaction.spec.mjs). Check real announcement timing, OS keyboard settings, touch input, zoom and high contrast in each consuming application.

## Data components

Keep a meaningful caption, column headers and scope. Use Tab for interactive controls, Enter or Space for sort buttons and Space for page checkboxes. A single selection uses native radio navigation. The column header carries aria-sort. The pager marks the current page with aria-current. Name multiple pagers distinctly using labels.pagination. Provide meaningful row keys or custom action names. Avoid hiding an active sort without telling your users.

The scroll region is focusable. When a focused body control disappears the region receives focus. Menu navigation uses the [Dropdown keys](interactions.md#dropdown). Confirm reading order, sticky header clearance, zoom, announcements, localized labels and touch targets with the target assistive technology. [Data browser tests](https://github.com/sskycn/netbaui/blob/2044f1d22b2b702e77a5d3c17fba66c6afb45488/tests/data.spec.mjs) exercise keyboard behavior, simulated IME composition, active selection and narrow layouts.

## Enhanced forms

Give every control a visible label. Prefer a separate `label[for]` inside `.nb-field` when the field has descriptions. Group related radio buttons and checkboxes in a fieldset with a legend. Include required instructions in the page language and use the native `required` attribute. Give each conditional field its own wrapper.

[Form enhancement](forms.md) appends error IDs to existing `aria-describedby` references and restores the previous `aria-invalid` and descriptions after correction or teardown. Field errors have no live role during typing. Set `summary: true` for an alert on failed submission. The first editable invalid field receives focus, with the summary as a fallback. Reveal any application-controlled collapsed regions before requesting focus. Custom messages and summaries need localization.

The controller uses `aria-busy` during checks and callback submission. Keep user feedback visible when an operation takes time. Preserve keyboard access, native autocomplete, paste and a visible focus outline. Test Enter, cancelable reset, logical tab order, zoom, forced colors, reduced motion and announcements with the assistive technology used by your audience.

## Advanced controls

Use explicit labels and a separate field wrapper. Searchable selection keeps focus on the combobox and exposes active option, selected state and expansion through ARIA. Enter commits an option, Escape dismisses and Backspace on an empty multiselect search removes the last enabled item. Use named tag buttons for individual removal. Native required feedback follows the visible input.

A tree uses roving focus, levels, expansion, checked or selected state and mixed checks. Arrow keys navigate without selecting. Provide a descriptive tree label and avoid interactive descendants inside custom row renderers. The calendar supports arrow navigation, Home, End and page keys. Day labels use full localized dates. Keep the native date and time controls for direct entry.

Always offer the file picker alongside the drop area. Report upload progress only when known, supply meaningful image descriptions and retain Escape and focus return for preview dialogs. Test target languages, forced colors, reduced motion, native picker differences and screen readers on the intended devices. See [interaction details](advanced-inputs.md).

## Application navigation and pages

Put a .nb-skip link before the shell and give the main destination an ID and tabindex="-1". Give navigation landmarks distinct accessible names. Keep a single page h1, choose heading level 2 for nested page helpers and label account and notification buttons. Native links support browser navigation. Ordinary nav and toolbar groups use normal Tab behavior. On macOS, keyboard navigation preferences may skip links until enabled.

Use disclosure buttons with aria-expanded and aria-controls for groups. Active links use aria-current="page". Keep a reachable toggle outside the sidebar. Collapse removes invisible links from focus order. The mobile drawer alone contains focus, supports Escape, and restores focus after dismissal. Give the splitter a contextual label. The separator supports arrow keys, Shift for larger changes, Home and End. Avoid essential information conveyed by color, icon, hover or chart shape alone. Supply text values and accessible chart descriptions.

Test narrow containers, long translated headings, zoom, dark surfaces and reduced motion. Sticky controls should be short. Disable stickiness if custom header or footer content wraps beyond available space. Keep settings anchors and forms mounted while editing. [Examples and API](applications.md) · [Coverage](layout-performance.md)
