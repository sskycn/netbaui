export function controls(form) {
  // Named controls can shadow even form.elements.
  return Array.from(Object.getOwnPropertyDescriptor(HTMLFormElement.prototype, 'elements').get.call(form));
}

export function discover(form) {
  const fields = new Map();
  for (const control of controls(form)) {
    const { name, type } = control;
    if (!name || !control.matches('input, select, textarea') || ['button', 'reset', 'submit', 'image'].includes(type)) continue;
    if (!fields.has(name)) fields.set(name, []);
    fields.get(name).push(control);
  }
  return fields;
}

export const enabled = control => !control.matches(':disabled');
const checked = control => ['checkbox', 'radio'].includes(control.type);

export function raw(control) {
  if (checked(control)) return control.checked;
  if (control.type === 'file') return Array.from(control.files);
  if (control instanceof HTMLSelectElement) return Array.from(control.selectedOptions, option => option.value);
  return control.value;
}

export function same(a, b) {
  return a === b || (Array.isArray(a) && Array.isArray(b) &&
    a.length === b.length && a.every((value, i) => value === b[i]));
}

function read(control, parse) {
  if (control instanceof HTMLSelectElement) {
    const selected = Array.from(control.selectedOptions).filter(enabled).map(option => option.value);
    return control.multiple ? selected : selected[0] ?? '';
  }
  const value = raw(control);
  if (control.type === 'file') return control.multiple ? value : value[0] ?? null;
  if (parse) {
    const parsed = parse(value, control);
    if (typeof parsed === 'number' && (!Number.isFinite(parsed) || Math.abs(parsed) > Number.MAX_SAFE_INTEGER)) {
      throw new RangeError('Invalid parsed number');
    }
    return parsed;
  }
  if (control.type !== 'number') return value;
  if (!value) return null;
  const number = control.valueAsNumber;
  if (!Number.isFinite(number) || Math.abs(number) > Number.MAX_SAFE_INTEGER) {
    throw new RangeError('Use a string parser for large numbers');
  }
  return number;
}

export function extract(group, parse) {
  if (group.length === 1) {
    const [node] = group;
    if (!enabled(node)) return undefined;
    if (node.type === 'radio') return node.checked ? node.value : null;
    return read(node, parse);
  }
  const active = group.filter(enabled);
  if (!active.length) return undefined;
  if (group.every(node => node.type === 'radio')) return active.find(node => node.checked)?.value ?? null;
  if (group.length > 1 && group.every(node => node.type === 'checkbox')) {
    return active.filter(node => node.checked).map(node => node.value);
  }
  return active.map(node => read(node, parse));
}

export function assign(control, value) {
  if (checked(control)) control.checked = Boolean(value);
  else if (control.type === 'file') {
    if (!same(raw(control), value)) control.value = '';
  } else if (control instanceof HTMLSelectElement) {
    const values = (Array.isArray(value) ? value : value == null ? [] : [value]).map(String);
    if (control.multiple) {
      for (const option of control.options) option.selected = values.includes(option.value);
    } else if (!values.length) control.selectedIndex = -1;
    else control.value = values[0];
  } else control.value = value ?? '';
}

export function populate(group, value) {
  const checks = group.length > 1 && group.every(node => node.type === 'checkbox');
  const radios = group.every(node => node.type === 'radio');
  group.forEach((control, index) => {
    let next = group.length > 1 && Array.isArray(value) ? value[index] : value;
    if (checks) next = Array.isArray(value) && value.includes(control.value);
    if (radios) next = value != null && control.value === String(value);
    assign(control, next);
  });
}

// A single pass evaluates all predicates against the same pre-change values.
export function conditions(fields, settings, snapshot) {
  const originals = new Map();
  const wrappers = new Map();
  const entries = Object.entries(settings ?? {});
  function update() {
    if (!entries.length) return [];
    const values = snapshot();
    const changed = [];
    for (const [name, rules] of entries) {
      const states = Object.fromEntries(Object.entries(rules).map(([key, test]) => [key, Boolean(test(values))]));
      let modified = false;
      for (const node of fields.get(name) ?? []) {
        const wrapper = node.closest('.nb-field') ?? node;
        if (!wrappers.has(wrapper)) wrappers.set(wrapper, wrapper.hidden);
        if (!originals.has(node)) {
          const { disabled, required, readOnly } = node;
          originals.set(node, { disabled, required, readOnly });
        }
        const initial = originals.get(node);
        const hidden = states.visible === undefined ? wrappers.get(wrapper) : !states.visible;
        if (wrapper.hidden !== hidden) {
          wrapper.hidden = hidden;
          modified = true;
        }
        for (const key of ['disabled', 'required', 'readOnly']) {
          const value = key === 'disabled' && hidden ? true : states[key] ?? initial[key];
          if (key in node && node[key] !== value) {
            node[key] = value;
            modified = true;
          }
        }
      }
      if (modified) changed.push(name);
    }
    return changed;
  }
  function reset() {
    for (const [node, state] of originals) {
      for (const key of Object.keys(state)) if (key in node) node[key] = state[key];
    }
    for (const [wrapper, hidden] of wrappers) wrapper.hidden = hidden;
    originals.clear();
    wrappers.clear();
  }
  return { update, reset };
}
