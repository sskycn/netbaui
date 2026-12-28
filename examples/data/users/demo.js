import { createTable } from '../../../dist/components/table.js';
import { drawer, toast } from '../../../dist/netbaui-core.js';
import { nameCell, statusColumn } from '../directory.js';

const people = ['Ada Chen', 'Noah Ellis', 'Lina Zhou', 'Maya Roy', 'Alex Quinn', 'Oliver Wood'];
const data = Array.from({ length: 36 }, (_, i) => ({
  id: i + 1, username: people[i % 6].split(' ')[0].toLowerCase() + (i + 1),
  name: people[i % 6] + (i >= 6 ? ' ' + Math.ceil((i + 1) / 6) : ''), active: i % 3 !== 1,
  created: new Date(Date.UTC(2024, 3, i + 1, 10)).toISOString().slice(0, 16).replace('T', ' '),
  last: new Date(Date.UTC(2026, 0, 31 - i, i % 24)).toISOString().slice(0, 16).replace('T', ' ')
}));
const sheet = drawer.init('dialog');
function details(row) {
  document.querySelector('#name').textContent = row.name;
  const list = document.querySelector('dl');
  list.replaceChildren();
  for (const column of columns) {
    const title = document.createElement('dt');
    title.className = 'nb-secondary';
    title.textContent = column.title;
    const value = document.createElement('dd');
    value.textContent = column.field === 'active' ? (row.active ? 'Active' : 'Inactive') : row[column.field];
    list.append(title, value);
  }
  sheet.open();
}
function change(row) {
  row.active = !row.active;
  table.refresh();
  toast.success(row.name + (row.active ? ' enabled' : ' disabled'));
}
const columns = [
  { field: 'username', title: 'Username', searchable: true, sortable: true, render: nameCell },
  { field: 'name', title: 'Display name', searchable: true, sortable: true }, statusColumn(),
  { field: 'created', title: 'Created (UTC)', sortable: true },
  { field: 'last', title: 'Last activity (UTC)', sortable: true }
];
const table = createTable('#records', {
  data, columns, rowKey: 'id', search: true, toolbar: { columns: true },
  sticky: true, maxHeight: '28rem', pagination: { pageSize: 10, jump: true },
  actions: [
    { label: 'View details', onClick: details },
    { label: 'Enable', visible: row => !row.active, onClick: change },
    { label: 'Disable', variant: 'danger', visible: row => row.active, onClick: change }
  ]
});
