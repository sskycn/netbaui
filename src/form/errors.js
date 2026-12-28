import { create, identify, remember } from '../core/dom.js';
import { enabled } from './fields.js';

export function presentation(form, fields, summary, messages, adapters) {
  const errors = new Map();
  const server = new Set();
  const nodes = new Map();
  let general = [];
  let box;

  function remove(name) {
    nodes.get(name)?.();
    nodes.delete(name);
    errors.delete(name);
    server.delete(name);
  }

  function clear(names = [...errors.keys()]) {
    for (const name of names) remove(name);
    general = [];
    box?.remove();
    box = null;
  }

  function show(name, message) {
    if (errors.get(name) === message) return;
    remove(name);
    if (!message) return;
    errors.set(name, message);
    const group = fields.get(name).filter(node => enabled(node) && node.type !== 'hidden');
    if (!group.length) return;
    const error = create('p', 'nb-error', message);
    const id = identify(error);
    const targets = adapters.get(name)?.target ? [adapters.get(name).target] : group;
    const undo = targets.map(node => {
      const restore = remember(node, 'aria-invalid', 'aria-describedby');
      node.setAttribute('aria-invalid', 'true');
      node.setAttribute('aria-describedby', [node.getAttribute('aria-describedby'), id].filter(Boolean).join(' '));
      return restore;
    });
    const last = group.at(-1);
    const wrapper = last.closest('.nb-field');
    if (wrapper) wrapper.append(error);
    else (last.closest('label') ?? last).after(error);
    nodes.set(name, () => {
      error.remove();
      undo.forEach(restore => restore());
    });
  }

  function report(focus = false) {
    let first;
    const list = [...general];
    for (const [name, group] of fields) {
      if (!errors.has(name)) continue;
      const adapter = adapters.get(name);
      if (!first && adapter && enabled(adapter.element) && adapter.target.getClientRects().length) first = adapter.target;
      first ??= group.find(node => enabled(node) && !node.readOnly && node.type !== 'hidden' && node.getClientRects().length);
      if (summary || !nodes.has(name)) list.push(errors.get(name));
    }
    if (box && list.length && list.length === box.childElementCount &&
      list.every((message, i) => box.children[i].textContent === message)) {
      if (focus) (first ?? box).focus();
      return;
    }
    box?.remove();
    box = null;
    if (list.length) {
      box = create('div', 'nb-error nb-form-summary');
      box.tabIndex = -1;
      box.setAttribute('role', 'alert');
      box.setAttribute('aria-label', messages.summary ?? 'Form errors');
      for (const message of list) box.append(create('div', '', message));
      Element.prototype.prepend.call(form, box);
    }
    if (focus) (first ?? box)?.focus();
  }

  function set(mapping, message) {
    general = message ? [String(message)] : [];
    for (const [name, text] of Object.entries(mapping)) {
      if (fields.has(name)) {
        show(name, text ? String(text) : '');
        if (text) server.add(name);
      } else if (text) general.push(String(text));
    }
    report();
  }

  return {
    clear, show, report, set, server, errors,
    valid: () => !errors.size && !general.length,
    general: () => [...general]
  };
}
