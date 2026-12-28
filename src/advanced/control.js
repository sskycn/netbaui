import { create, registry, remember } from '../core/dom.js';

export function button(label, action, name = label) {
  const node = create('button', 'nb-button nb-button-sm', label);
  node.type = 'button';
  node.setAttribute('aria-label', name);
  node.onclick = action;
  return node;
}

export function notify(control) {
  for (const type of ['input', 'change']) control.dispatchEvent(new Event(type, { bubbles: true }));
}

export function content(host, value) {
  if (value instanceof Node) host.replaceChildren(value);
  else host.textContent = String(value);
}

export function control(selector, setup) {
  return registry(selector, (node, config, signal) => {
    const restore = remember(node, 'disabled');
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
      setDisabled(value) { node.disabled = Boolean(value); api.sync?.(); },
      ...api,
      own() { api.owned = true; },
      destroy() { api.destroy(); restore(); }
    };
  }).init;
}
