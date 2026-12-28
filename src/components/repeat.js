import { create, identify, registry } from '../core/dom.js';
import { render } from '../form/render.js';

export const createRepeat = registry('*', (host, { form, fields, legend = 'Item' }) => {
  const groups = new Map();
  function add(record = {}) {
    const group = create('fieldset', 'nb-field');
    const id = identify(group);
    group.append(create('legend', 'nb-label', legend));
    const names = new Map();
    for (const field of fields) {
      const key = field.name;
      if (!key || names.has(key)) throw new TypeError('Expected unique names');
      const name = id + '.' + key;
      names.set(key, name);
      const defaultValue = Object.hasOwn(record, key) ? record[key] : field.defaultValue;
      group.append(render({ ...field, defaultValue }, name));
    }
    groups.set(id, { group, names });
    host.append(group);
    form.refreshFields();
    return id;
  }
  function remove(id) {
    if (!groups.has(id)) return false;
    groups.get(id).group.remove();
    groups.delete(id);
    form.refreshFields();
    return true;
  }
  function clear() {
    for (const { group } of groups.values()) group.remove();
    groups.clear();
    form.refreshFields();
  }
  return {
    add, remove, clear,
    load(records) { clear(); return records.map(add); },
    getValues() {
      return Array.from(groups.values(), ({ names }) => Object.fromEntries(
        Array.from(names, ([key, name]) => [key, form.getValue(name)]).filter(([, value]) => value !== undefined)
      ));
    },
    destroy: clear
  };
}).init;
