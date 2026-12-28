import { createTable } from '../../../dist/components/table.js';
import { dialog, drawer, confirm, toast } from '../../../dist/netbaui-core.js';
import { nameCell, statusColumn } from '../directory.js';

const names = ['Cedar Hill', 'Willow Creek', 'Maple Grove', 'Oak Ridge', 'Silver Lake', 'Meadow Bend', 'Pine Valley'];
const places = ['Oregon', 'Washington', 'Idaho', 'California', 'Utah'];
let rows = Array.from({ length: 35 }, (_, i) => ({
  id: i + 1, name: names[i % 7] + (i < 7 ? '' : ' ' + (1 + Math.floor(i / 7))),
  location: places[i % 5], area: 30 + (i * 49) % 210, active: i % 4 !== 1, devices: 2 + i * 11 % 30
}));
let next = 36, editing;
const batch = document.querySelector('#batch');
const add = dialog.init('#add');
const edit = drawer.init('#edit');
const table = createTable('#records', {
  data: rows, rowKey: 'id', sticky: true, maxHeight: '30rem',
  search: { placeholder: 'Farm or location' }, toolbar: { columns: true, content: batch },
  pagination: { pageSize: 10 }, selection: { mode: 'multiple', crossPage: true },
  columns: [
    { field: 'name', title: 'Farm name', searchable: true, sortable: true, render: nameCell },
    { field: 'location', title: 'Location', searchable: true },
    { field: 'area', title: 'Area', align: 'end', sortable: true, render(value) {
      const size = document.createElement('bdi');
      size.textContent = value + ' ha';
      return size;
    } },
    statusColumn(),
    { field: 'devices', title: 'Devices', align: 'end', sortable: true }
  ],
  actions: [
    { label: 'Edit farm', onClick(row) {
      editing = row;
      const fields = document.querySelector('#edit form').elements;
      fields.farm.value = row.name;
      for (const key of ['area', 'devices', 'location']) fields.namedItem(key).value = row[key];
      fields.active.checked = row.active;
      edit.open();
    } },
    { label: 'Delete farm', variant: 'danger', async onClick(row) {
      if (!await confirm({ title: 'Delete farm?', message: row.name + ' will be removed from this demo.',
        confirmText: 'Delete', variant: 'danger' })) return;
      rows = rows.filter(item => item !== row);
      table.setData(rows);
      toast.success('Farm deleted');
    } }
  ]
});
document.querySelector('#records').addEventListener('nb:selectionchange', event => {
  batch.disabled = !event.detail.selectedKeys.length;
});
batch.addEventListener('click', () => {
  const selected = table.getSelectedRows();
  for (const row of selected) row.active = true;
  table.clearSelection();
  table.refresh();
  toast.success('Activated ' + selected.length + ' farms');
});
document.querySelector('#new').addEventListener('click', () => {
  document.querySelector('#add form').reset();
  add.open();
});
for (const form of document.querySelectorAll('dialog form')) {
  form.addEventListener('submit', event => {
    event.preventDefault();
    const fields = new FormData(form);
    const values = { name: fields.get('farm').trim(), location: fields.get('location').trim(),
      devices: Number(fields.get('devices')), area: Number(fields.get('area')), active: fields.has('active') };
    if (form.parentElement.id === 'edit') {
      Object.assign(editing, values);
      edit.close();
      table.refresh();
      toast.success('Farm updated');
    } else {
      add.close();
      rows = [{ ...values, id: next++ }, ...rows];
      table.setData(rows);
      toast.success('Farm added');
    }
  });
}
