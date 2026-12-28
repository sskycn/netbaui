# Accessibility

The target is WCAG 2.2 AA where applicable. The host controls semantics, names, reading order, content and any brand overrides. Automated checks cover selected behaviors and do not establish conformance.

- Use headings in order, links with destinations, native buttons for actions, and a label for every field. Give icon buttons a name. Make checkable controls easy to activate with a clickable label. Use a fieldset and legend for related choices.
- Preserve Tab and Shift+Tab order and visible focus. Use Enter for form submission, Space to toggle checkboxes and switches, and arrow keys for radio groups. Operating system settings can change which controls Tab reaches. Avoid clipping focus outlines in wrappers.
- Use `required` and visible instructions together. Connect help and errors via `aria-describedby`. Include a specific correction in text. Use `aria-invalid` for known errors. Keep status words alongside colored badges. Use a live region only for changes that warrant announcement.
- Use a table caption and scoped headers. Give overflow regions a name and `tabindex="0"` so they can receive focus. Keep content reachable at narrow widths and test scrolling with the target browser's supported inputs.
- Check normal text at 4.5:1 or higher, large text and essential control boundaries at 3:1 or higher. Test focus rings against adjacent colors. Decorative borders and disabled styles have different roles. Recheck both schemes when changing colors.
- The motion token becomes zero with reduced motion. In forced colors, the switch keeps a border and uses thumb position as well as color. Check forced colors on the target platform.
- Test at 200% text size, browser zoom, narrow viewports and long translations. Check keyboard-only use and screen reader announcements in the consuming application.

The [browser suite](../tests/native.spec.mjs) checks native form submission, labels and references, focus, disabled controls, contrast samples, scaling, scrolling, reduced motion, and Chromium forced-colors emulation. Text scaling and viewport resizing are proxies for zoom. Assistive technology and real device testing remain manual.
