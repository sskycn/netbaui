import { createTable } from '../../../dist/components/table.js';

let group = 'North', mode, sequence = 0;
const info = document.querySelector('output');
const history = [];
function log(text) {
  history.unshift(text);
  history.length = Math.min(3, history.length);
  info.textContent = group + ' · ' + history.join(' · ');
}
function provider(zone) {
  const data = Array.from({ length: 73 }, (_, i) => ({
    id: i + 1, name: zone + ' ' + (i % 2 ? 'Express' : 'Standard') + ' ' + (i + 1),
    quantity: 1 + i * 17 % 100, shipped: i % 3 === 0
  }));
  return async ({ search, filters, sort, page, pageSize }, { signal }) => {
    const id = ++sequence, scenario = mode;
    mode = null;
    log('Request ' + id);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(resolve, scenario === 'slow' || scenario === 'race' ? 2200 : 320);
      if (scenario !== 'race') signal.addEventListener('abort', () => {
        clearTimeout(timer);
        log('Canceled ' + id);
        reject(signal.reason);
      }, { once: true });
    });
    if (scenario === 'fail') {
      log('Failed ' + id);
      throw new Error('Simulated failure');
    }
    let result = data.filter(row => row.name.toLowerCase().includes(search.toLowerCase()));
    if (filters.shipped != null) result = result.filter(row => row.shipped === filters.shipped);
    if (sort) result.sort((a, b) => (a.quantity - b.quantity) * (sort.direction === 'asc' ? 1 : -1));
    log((signal.aborted ? 'Ignored late response ' : 'Returned ') + id);
    return { rows: result.slice((page - 1) * pageSize, page * pageSize), total: result.length };
  };
}
const table = createTable('#records', {
  dataSource: provider(group), rowKey: 'id', search: true, toolbar: true, pagination: { pageSize: 10 },
  labels: { error: 'The simulated provider failed. Try again.' },
  columns: [
    { field: 'name', title: 'Shipment', searchable: true },
    { field: 'quantity', title: 'Quantity', sortable: true },
    { field: 'shipped', title: 'Shipped', filter: { type: 'boolean' }, format: v => v ? 'Yes' : 'No' }
  ]
});
for (const id of ['fail', 'slow']) document.querySelector('#' + id).addEventListener('click', () => {
  mode = id;
  table.refresh();
});
document.querySelector('#race').addEventListener('click', () => {
  mode = 'race';
  table.refresh();
  table.setSearch(table.getState().search === 'Express' ? 'Standard' : 'Express');
});
document.querySelector('#switch').addEventListener('click', () => {
  group = group === 'North' ? 'South' : 'North';
  table.setDataSource(provider(group));
});
