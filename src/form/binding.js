import { discover, enabled, extract, populate, same } from './fields.js';

const safe = el => !['file', 'password'].includes(el.type);
export function groupOf(el) {
  if (!el.name) return [el];
  if (el.form) return discover(el.form).get(el.name) || [];
  return Array.from(el.getRootNode().querySelectorAll('input,textarea,select'))
    .filter(node => !node.form && node.name === el.name && !['submit','button','image','reset'].includes(node.type));
}

export function readGroup(group) {
  if (group.length && group.every(safe)) return extract(group);
}
export function writeGroup(group, value) {
  if (!group.length || !group.every(safe)) return;
  const active = group.filter(enabled);
  if (!active.length || same(extract(group), value)) return;
  if (group.length > 1 && group.every(el => el.type === 'checkbox')) {
    const selected = Array.isArray(value) ? value.map(String) : [];
    return populate(active, active.length === 1 ? selected.includes(active[0].value) : selected);
  }
  if (group.length > 1 && active.length === 1 && Array.isArray(value) && group[0].type !== 'radio') {
    value = value[value.length === group.length ? group.indexOf(active[0]) : 0];
  } else if (active.length !== group.length && Array.isArray(value) && value.length === group.length) {
    value = value.filter((_, i) => enabled(group[i]));
  }
  populate(active, value);
}
export function fillForm(form, record) {
  if (record === undefined) return;
  for (const [name, group] of discover(form)) {
    if (record == null || Object.hasOwn(record, name)) writeGroup(group, record?.[name] ?? null);
  }
}

// Payloads contain successful editable controls only. Preserve the owner's
// radio and checkbox grouping even with external form-associated controls.
export function recordOf(form) {
  const entries = [];
  for (const [name, group] of discover(form)) {
    const value = readGroup(group);
    if (value !== undefined) entries.push([name, value]);
  }
  return Object.fromEntries(entries);
}
export function controlField(f) {
  const { name, label, min, max, minLength, maxLength, required } = f;
  const options = f.options?.map(value => ({ label:String(value), value:String(value) }));
  const type = options?.length ? 'select' : ({ number:'number', integer:'number', boolean:'checkbox', date:'date', textarea:'textarea' })[f.kind] || 'text';
  return { name, label:label || name, type, options, required, min, max, minLength, maxLength, step:type === 'number' ? f.kind === 'integer' ? 1 : 'any' : undefined };
}
