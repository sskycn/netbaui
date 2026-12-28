import { createTable } from '@netba/ui/table';
import { farmsOptions } from '@netba/options';
import { farms } from './records.js';
const columns = farmsOptions.columns.slice();
columns[0] = { ...columns[0], render(name, row) {
  const link = document.createElement('a');
  link.className = 'nb-link';
  link.href = 'farm.html?id=' + row.id;
  link.textContent = name;
  return link;
} };
createTable('#farms', { ...farmsOptions, columns, data: farms, search: { placeholder: '搜索农场' }, labels: { search: '查找' } });
