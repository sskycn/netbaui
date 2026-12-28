import { create } from '../core/dom.js';
import { page } from '../layouts/page.js';

export const createDetailPage = page((host, config, signal, add) => {
  const fields = [];
  for (const section of config.sections) {
    const card = add(create('section', 'nb-card nb-card-body'));
    if (section.title) card.append(create('h2', 'nb-heading nb-heading-sm', section.title));
    const list = create('dl', 'nb-descriptions');
    const columns = Math.min(4, Math.max(1, Math.trunc(section.columns || config.columns || 2)));
    list.style.setProperty('--nb-columns', columns);
    card.append(list);
    for (const field of section.fields) {
      const row = create('div', '');
      const value = create('dd', '');
      row.style.gridColumn = 'span ' + Math.min(columns, Math.max(1, Math.trunc(field.span || 1)));
      row.append(create('dt', 'nb-secondary nb-small', field.label), value);
      list.append(row);
      fields.push({ field, value });
    }
  }
  let revision = 0;
  function setData(record = {}) {
    if (signal.aborted) return;
    const current = ++revision;
    for (const { field, value } of fields) {
      const raw = field.get ? field.get(record) : Object.hasOwn(record, field.field) ? record[field.field] : null;
      const result = field.format ? field.format(raw, record) : raw;
      if (current !== revision || signal.aborted) return;
      value.replaceChildren(result instanceof Node ? result :
        result == null || result === '' ? config.placeholder ?? '—' : String(result));
    }
  }
  setData(config.data);
  return { setData };
});
