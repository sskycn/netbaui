import { create, identify } from '../core/dom.js';
import { assign } from './fields.js';

export function render(field, name = field.name) {
  if (!name || typeof name !== 'string') throw new TypeError('Expected a field name');
  const { type = 'text', label = name, help, defaultValue } = field;
  const wrapper = create('div', 'nb-field');
  let node = typeof field.render === 'function' ? field.render({ name }) : field.render;
  if (!node) {
    if (type === 'select') {
      node = create('select', 'nb-select');
      for (const item of field.options ?? []) {
        const option = create('option', '', item.label);
        option.value = item.value;
        option.disabled = Boolean(item.disabled);
        node.append(option);
      }
    } else if (type === 'textarea') node = create('textarea', 'nb-textarea');
    else {
      node = create('input', ['checkbox', 'radio'].includes(type) ? 'nb-' + type : 'nb-input');
      node.type = type;
      if (['submit', 'reset', 'button', 'image'].includes(node.type)) throw new TypeError('Expected a field type');
    }
  }
  if (!(node instanceof HTMLElement) || !node.matches('input, textarea, select') || node.isConnected) {
    throw new TypeError('Expected a detached native control');
  }
  node.name = name;
  for (const key of ['placeholder', 'required', 'disabled', 'readOnly', 'min', 'max', 'step',
    'minLength', 'maxLength', 'pattern', 'multiple', 'autocomplete']) {
    if (field[key] != null && typeof field[key] !== 'function' && key in node) node[key] = field[key];
  }
  if (defaultValue !== undefined) assign(node, defaultValue);
  if (node.type === 'hidden') return node;
  const caption = create('label', 'nb-label', label);
  caption.htmlFor = identify(node);
  if (node.required) {
    const marker = create('span', 'nb-required', '*');
    marker.setAttribute('aria-hidden', 'true');
    caption.append(marker);
  }
  if (['checkbox', 'radio'].includes(node.type)) {
    caption.prepend(node);
    wrapper.append(caption);
  } else wrapper.append(caption, node);
  if (help) {
    const description = create('p', 'nb-help', help);
    node.setAttribute('aria-describedby', [node.getAttribute('aria-describedby'), identify(description)].filter(Boolean).join(' '));
    wrapper.append(description);
  }
  return wrapper;
}
