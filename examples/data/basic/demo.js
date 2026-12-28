import { createTable } from '../../../dist/netbaui-data.min.js';

const data = ['Adapters', 'Batteries', 'Cables', 'Cameras', 'Clips', 'Drives', 'Hubs', 'Lamps', 'Meters', 'Sensors', 'Stands', 'Switches']
  .map((item, index) => ({ item, quantity: index * 3 + 2 }));
const table = createTable('#records', {
  columns: [{ field: 'item', title: 'Item' }, { field: 'quantity', title: 'Quantity', sortable: true, align: 'end' }],
  data, pagination: { pageSize: 5, pageSizes: [5, 10, 20] }
});
let count = 0;
document.querySelector('#replace').addEventListener('click', () => {
  count++;
  table.setData(data.map(row => ({ ...row, quantity: row.quantity + count })));
});
