import { create } from '../core/dom.js';
import { page } from '../layouts/page.js';
import { createTable } from './table.js';

export const createListPage = page((host, config, signal, add, cleanup) => {
  let table = config.tableInstance ?? (typeof config.table?.getState === 'function' ? config.table : null);
  if (!table) {
    const panel = add(create('div', 'nb-card nb-card-body'));
    const node = create('table', 'nb-table');
    panel.append(node);
    table = createTable(node, { caption: config.title, ...config.table });
    cleanup.push(() => table.destroy());
  }
  return { table, refresh: () => !signal.aborted && table.refresh(), getState: () => table.getState() };
});
