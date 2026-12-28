import { create, focus, identify, registry, remember } from '../core/dom.js';
import { floating } from '../core/floating.js';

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

export function panel(anchor, node, signal, onClose = () => {}) {
  const restore = remember(anchor, 'aria-controls', 'aria-expanded');
  anchor.setAttribute('aria-controls', identify(node));
  anchor.setAttribute('aria-expanded', 'false');
  node.hidden = true;
  let release;
  function close(reason) {
    if (!release) return;
    const hide = release;
    release = null;
    hide();
    anchor.setAttribute('aria-expanded', 'false');
    onClose();
    if (reason !== 'outside' && reason !== 'destroy' && reason !== 'tab') focus(anchor);
  }
  function open() {
    if (release || signal.aborted || anchor.matches(':disabled') || !anchor.isConnected) return false;
    release = floating(anchor, node, 'bottom-start', close, () => close('destroy'));
    anchor.setAttribute('aria-expanded', String(Boolean(release)));
    return Boolean(release);
  }
  signal.addEventListener('abort', () => { close('destroy'); restore(); node.remove(); }, { once: true });
  node.addEventListener('focusout', e => {
    if (e.relatedTarget && e.relatedTarget !== anchor && !node.contains(e.relatedTarget)) close('tab');
  }, { signal });
  return { open, close, active: () => Boolean(release) };
}

// The named select remains the only successful control. A proxy presents its values.
export function selectShell(select, target, multiple, signal) {
  const restore = remember(select, 'multiple', 'class', 'tabindex', 'aria-hidden');
  const original = Array.from(select.childNodes);
  const label = Array.from(select.labels, node => {
    const copy = node.cloneNode(true);
    copy.querySelectorAll('select').forEach(child => child.remove());
    return copy.textContent.trim();
  }).join(' ');
  target.setAttribute('aria-label', select.getAttribute('aria-label') || label || select.name || 'Choose');
  for (const key of ['aria-labelledby','aria-describedby','aria-invalid']) {
    if (select.hasAttribute(key)) target.setAttribute(key, select.getAttribute(key));
  }
  target.setAttribute('aria-required', String(select.required));
  select.tabIndex = -1;
  select.setAttribute('aria-hidden', 'true');
  select.classList.add('nb-input-source');
  select.multiple = multiple;
  let error, restoreFeedback;
  function clearFeedback() {
    if (!error) return;
    error.remove();
    restoreFeedback();
    error = null;
  }
  select.addEventListener('invalid', event => {
    event.preventDefault();
    if (!error) {
      error = create('span', 'nb-error');
      restoreFeedback = remember(target, 'aria-invalid', 'aria-describedby');
      target.setAttribute('aria-invalid', 'true');
      target.setAttribute('aria-describedby', [target.getAttribute('aria-describedby'), identify(error)].filter(Boolean).join(' '));
      select.after(error);
    }
    error.textContent = select.validationMessage;
    target.focus();
  }, { signal });
  select.addEventListener('focus', () => target.focus(), { signal });
  function write(items) {
    select.replaceChildren(...items.map(item => {
      const option = new Option(item.label, item.value, true, true);
      option.disabled = Boolean(item.disabled);
      return option;
    }));
    if (!items.length) select.selectedIndex = -1;
    if (select.validity.valid || select.matches(':disabled')) clearFeedback();
  }
  function destroy() {
    clearFeedback();
    const selected = new Set(Array.from(select.selectedOptions, item => item.value));
    restore();
    select.replaceChildren(...original);
    select.selectedIndex = -1;
    for (const option of select.options) option.selected = selected.has(option.value);
  }
  return { write, destroy };
}

// One slot per independent operation. An ignored abort cannot publish a late result.
export function requestSlot(signal) {
  let current;
  function cancel() {
    const old = current;
    current = null;
    old?.abort();
  }
  async function run(work, success, failure) {
    cancel();
    if (signal.aborted) return false;
    const task = current = new AbortController();
    try {
      const data = await work({ signal: task.signal });
      if (current !== task || signal.aborted) return false;
      success(data);
      return true;
    } catch {
      if (current === task && !signal.aborted) failure();
      return false;
    } finally {
      if (current === task) current = null;
    }
  }
  signal.addEventListener('abort', cancel, { once: true });
  return { cancel, run, pending: () => Boolean(current) };
}
