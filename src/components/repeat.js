import { create, identify } from '../core/dom.js';
import { handle } from '../core/handle.js';
import { render } from '../form/render.js';

export const createRepeat = handle('*', (host, { form, fields, legend = 'Item' }, signal) => {
  const groups = new Map();
  function build(record = {}) {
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
    return { id, group, names };
  }
  function add(record) {
    const item = build(record);
    if (signal.aborted) return false;
    groups.set(item.id, item);
    host.append(item.group);
    form.refreshFields();
    return item.id;
  }
  function remove(id) {
    if (!groups.has(id)) return false;
    groups.get(id).group.remove();
    groups.delete(id);
    form.refreshFields();
    return true;
  }
  function replace(items) {
    for (const { group } of groups.values()) group.remove();
    groups.clear();
    for (const item of items) {
      groups.set(item.id, item);
      host.append(item.group);
    }
    form.refreshFields();
  }
  return {
    add, remove, clear: () => replace([]),
    load(records) {
      const items = records.map(build);
      if (signal.aborted) return false;
      replace(items);
      return items.map(item => item.id);
    },
    getValues() {
      return Array.from(groups.values(), ({ names }) => Object.fromEntries(
        Array.from(names, ([key, name]) => [key, form.getValue(name)]).filter(([, value]) => value !== undefined)
      ));
    },
    destroy: () => replace([])
  };
});
