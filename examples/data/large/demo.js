import { generate, columns } from './rows.js';
import { createTable } from '../../../dist/components/table.js';

const host = document.querySelector('table');
let start, size = 1000;
host.addEventListener('nb:querychange', () => { start = performance.now(); });
host.addEventListener('nb:load', () => {
  const elapsed = performance.now() - start;
  document.querySelector('output').textContent = size.toLocaleString() + ' records · ' + host.tBodies[0].rows.length +
    ' body rows · ' + elapsed.toFixed(2) + ' ms';
});
const data = generate(size);
start = performance.now();
const table = createTable(host, { columns, rowKey: 'id', data, search: true, selection: 'multiple',
  sticky: true, maxHeight: '24rem' });
for (const btn of document.querySelectorAll('.scenarios button')) btn.addEventListener('click', () => {
  size = Number(btn.value);
  table.setData(generate(size));
});
