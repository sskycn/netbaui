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

export function control(selector, setup) {
  return handle(selector, (node, config, signal) => {
    const restore = remember(node, 'disabled');
    let disabled;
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
      setDisabled(value) { node.disabled = disabled = Boolean(value); api.sync?.(); },
      ...api,
      own() { api.owned = true; },
      destroy() { api.destroy(); if (node.disabled === disabled) restore(); }
    };
  });
}
