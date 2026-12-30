export function controls(form) {
  // Named controls can shadow even form.elements.
  return Array.from(Object.getOwnPropertyDescriptor(HTMLFormElement.prototype, 'elements').get.call(form));
}

function fieldName(node) {
  const { name, type } = node;
  if (name && node.matches('input, select, textarea') && !['button', 'reset', 'submit', 'image'].includes(type)) return name;
}

export function discover(form) {
  const fields = new Map();
  for (const control of controls(form)) {
    const name = fieldName(control);
    if (!name) continue;
    if (!fields.has(name)) fields.set(name, []);
    fields.get(name).push(control);
  }
  return fields;
}

export const enabled = control => !control.matches(':disabled');
const checked = control => ['checkbox', 'radio'].includes(control.type);

export function raw(control, withPositions = false) {
  if (checked(control)) return control.checked;
  if (control.type === 'file') return Array.from(control.files);
  if (control instanceof HTMLSelectElement) {
    const selection = [];
    for (const option of control.selectedOptions) {
      if (withPositions === true) selection.push(option.index);
      selection.push(option.value);
    }
    return selection;
  }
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
  if (!parse && control.type !== 'number') return value;
  const parsed = parse ? parse(value, control) : value ? control.valueAsNumber : null;
  if (typeof parsed === 'number' && (!Number.isFinite(parsed) || Math.abs(parsed) > Number.MAX_SAFE_INTEGER)) {
    throw new RangeError(parse ? 'Invalid parsed number' : 'Use a string parser for large numbers');
  }
  return parsed;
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
  if (group.every(node => node.type === 'checkbox')) {
    return active.filter(node => node.checked).map(node => node.value);
  }
  return active.map(node => read(node, parse));
}

// Consume duplicate values once each, preferring existing enabled selections.
// Disabled slots can still be explicitly assigned or cleared by replacement.
function choose(options, values, key, replace) {
  const counts = new Map();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  const groups = [[], [], []];
  for (const node of options) groups[enabled(node) ? node[key] ? 0 : 1 : 2].push(node);
  for (const group of groups) {
    for (const node of group) {
      const left = counts.get(node.value);
      if (left) counts.set(node.value, left - 1);
      if (left || group !== groups[2] || replace) node[key] = Boolean(left);
    }
  }
}

export function assign(control, value, restore = false, replace = true) {
  if (checked(control)) control.checked = Boolean(value);
  else if (control.type === 'file') {
    if (!same(raw(control), Array.isArray(value) ? value : [value])) control.value = '';
  } else if (control instanceof HTMLSelectElement) {
    if (restore) {
      control.selectedIndex = -1;
      for (let i = 0; i < value.length; i += 2) {
        const option = control.options[value[i]];
        if (option?.value === value[i + 1]) option.selected = true;
        else if (!control.multiple) control.value = value[i + 1];
      }
      return;
    }
    const values = (Array.isArray(value) ? value : value == null ? [] : [value]).map(String);
    if (!control.multiple) {
      // An excluded placeholder reads as ''. Keep it out of FormData on replay.
      if (!replace && values[0] === '' && !Array.from(control.selectedOptions).some(enabled)) return;
      values.splice(1);
    }
    choose(control.options, values, 'selected', replace || value == null || !control.multiple);
    if (!control.multiple && control.value !== values[0]) control.selectedIndex = -1;
  } else control.value = value ?? '';
}

export function populate(group, value, replace = false) {
  if (group.length === 1) {
    const [node] = group;
    if (node.type === 'radio') node.checked = value != null && node.value === String(value);
    else assign(node, value, false, replace);
    return;
  }
  if (group.every(node => node.type === 'radio')) {
    choose(group, value == null ? [] : [String(value)], 'checked', true);
    return;
  }
  if (group.every(node => node.type === 'checkbox')) {
    choose(group, Array.isArray(value) ? value : [], 'checked', replace || value == null);
    return;
  }
  const positional = Array.isArray(value);
  // Full arrays keep the legacy positions. An exact compact record returned
  // by extract() uses only enabled slots, including external form controls.
  if (positional && value.length && value.length < group.length) {
    const active = group.filter(enabled);
    if (value.length === active.length) group = active;
  }
  group.forEach((node, index) => assign(node, positional ? value[index] : value, false, replace));
}

export function submissionGuard(form) {
  // Capture order, membership and successful values without re-running parsers.
  function state() {
    const values = [];
    for (const node of controls(form)) {
      const name = fieldName(node);
      if (!name) continue;
      values.push(node, name, node.type, enabled(node));
      if (checked(node)) values.push(node.value);
      const value = raw(node, true);
      if (Array.isArray(value)) {
        for (const item of value) values.push(item);
      } else values.push(value);
      if (node instanceof HTMLSelectElement) {
        for (const option of node.selectedOptions) values.push(enabled(option));
      }
    }
    return values;
  }
  const sent = state();
  return () => same(state(), sent);
}

export function records(fields, adapters, baseline, parse) {
  // A null radio value cannot encode an excluded selection. Keep it private
  // to this form and the exact record, so an explicit null still clears.
  const excluded = new WeakMap();
  function write(record, name, group, value, replace) {
    const radio = value == null && excluded.get(record)?.get(name);
    if (radio && group.includes(radio) && radio.type === 'radio' && !enabled(radio)) radio.checked = true;
    else populate(group, value, replace);
  }
  const parsers = new Map(Object.entries(parse ?? {}));
  function groupValue(name, group) {
    const adapter = adapters.get(name);
    if (adapter && !adapter.range) return enabled(adapter.element) ? adapter.getValue() : undefined;
    return extract(group, parsers.get(name));
  }
  function getValue(name) {
    const group = fields.get(name);
    return group && groupValue(name, group);
  }
  function changed(group, previous = baseline) {
    return group.some(node => !same(previous.get(node), raw(node, true)));
  }
  function values(onlyChanged = false, tolerateInvalid = false) {
    const entries = [];
    let radios;
    for (const [name, group] of fields) {
      if (onlyChanged && !changed(group)) continue;
      try {
        const value = groupValue(name, group);
        if (value !== undefined) entries.push([name, value]);
        if (value == null && group[0]?.type === 'radio') {
          const selected = group.find(node => node.checked && !enabled(node));
          if (selected && group.every(node => node.type === 'radio')) (radios ??= new Map()).set(name, selected);
        }
      } catch (error) {
        if (!tolerateInvalid) throw error;
        entries.push([name, null]);
      }
    }
    const result = Object.fromEntries(entries);
    if (radios) excluded.set(result, radios);
    return result;
  }
  function snapshot(tolerateInvalid = false) {
    const data = values(false, tolerateInvalid);
    for (const [key, value] of Object.entries(data)) {
      if (Array.isArray(value)) data[key] = Object.freeze([...value]);
    }
    return Object.freeze(data);
  }
  function isDirty() {
    for (const group of fields.values()) if (changed(group)) return true;
    return false;
  }
  return { write, getValue, changed, values, snapshot, isDirty };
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
