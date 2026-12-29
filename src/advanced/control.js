import { create, remember } from '../core/dom.js';
import { handle } from '../core/handle.js';

export function button(label, action, name = label) {
  const node = create('button', 'nb-button nb-button-sm', label);
  node.type = 'button';
  node.setAttribute('aria-label', name);
  node.onclick = action;
  return node;
}

export function notify(control, signal) {
  if (signal?.aborted) return;
  control.dispatchEvent(new Event('input', { bubbles: true }));
  if (!signal?.aborted) control.dispatchEvent(new Event('change', { bubbles: true }));
}

export function content(host, value) {
  if (value instanceof Node) host.replaceChildren(value);
  else host.textContent = String(value);
}

// Restore only properties written by this control and still carrying its value.
export function constraints(input, values) {
  const undo = [];
  for (const [key, value] of Object.entries(values)) {
    if (value == null) continue;
    const restore = remember(input, key);
    input[key] = value;
    const written = input.getAttribute(key);
    undo.push(() => { if (input.getAttribute(key) === written) restore(); });
  }
  return () => undo.forEach(restore => restore());
}

export function control(selector, setup) {
  return handle(selector, (node, config, signal) => {
    let disabled, restore;
    const api = setup(node, { ...config }, signal);
    const target = api.target ?? node;
    if (node.form) {
      let timer;
      node.form.addEventListener('reset', event => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          if (!event.defaultPrevented && !signal.aborted && !api.owned) api.reset?.();
        });
      }, { signal });
      signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
    }
    return {
      element: node, target, focus: () => target.focus(),
      setDisabled(value) {
        const inputs = api.inputs ?? [node];
        restore ??= inputs.map(input => remember(input, 'disabled'));
        disabled = Boolean(value);
        inputs.forEach(input => { input.disabled = disabled; });
        api.sync?.();
      },
      ...api,
      own(interact) {
        api.owned = true;
        if (interact && api.getFiles) node.addEventListener('change', interact, { signal });
      },
      destroy() {
        api.destroy();
        restore?.forEach((undo, i) => { if ((api.inputs?.[i] ?? node).disabled === disabled) undo(); });
      }
    };
  });
}
