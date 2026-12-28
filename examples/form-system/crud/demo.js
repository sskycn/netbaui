import { createForm } from '../../../dist/components/form.js';
import { createTable } from '../../../dist/components/table.js';
import { confirm, dialog, drawer, loading, toast } from '../../../dist/netbaui-core.js';

let rows = ['Alder', 'Birch', 'Cedar', 'Dawn', 'Elm', 'Fern', 'Grove'].map((name, id) => ({
  id, name, location: ['Hilltop', '', 'Riverside'][id % 3], active: id % 3 !== 0
}));
let next = rows.length;
const add = editor('#add', dialog);
const edit = editor('#edit', drawer);
const table = createTable('#stations', {
  data: rows, rowKey: 'id', search: { placeholder: 'Find a station' }, pagination: { pageSize: 5 },
  columns: [
    { field: 'name', title: 'Station', sortable: true, searchable: true },
    { field: 'location', title: 'Location', searchable: true },
    { field: 'active', title: 'Status', render: active => active ? 'Active' : 'Paused' }
  ],
  actions: [
    { label: 'Edit', onClick: row => edit(row) },
    { label: 'Delete', variant: 'danger', async onClick(row) {
      if (!await confirm({ title: 'Delete station?', message: row.name, confirmText: 'Delete', variant: 'danger' })) return;
      rows = rows.filter(item => item !== row);
      table.setData(rows);
      toast.success('Station deleted');
    } }
  ]
});
document.querySelector('#new').onclick = () => add();

function editor(selector, component) {
  const panel = component.init(selector);
  const host = document.querySelector(selector);
  const element = host.querySelector('form');
  let current;
  const form = createForm(element, {
    onSubmit: async (values, { signal, setErrors }) => {
      const busy = loading.show(element.querySelector('.actions'), { text: 'Saving…' });
      try {
        await new Promise(resolve => setTimeout(resolve, 250));
        if (signal.aborted) return;
        if (rows.some(row => row !== current && row.name === values.name)) {
          setErrors({ name: 'Station name already exists.' });
          return;
        }
        if (current) Object.assign(current, values);
        else rows.unshift({ id: next++, ...values });
      } finally {
        busy.hide();
      }
    }
  });
  element.addEventListener('nb:submitsuccess', () => {
    panel.close();
    if (current) table.refresh();
    else table.setData(rows);
    toast.success('Station saved');
  });
  host.addEventListener('nb:beforeclose', async event => {
    if (form.isSubmitting()) { event.preventDefault(); return; }
    if (!form.isDirty()) return;
    event.preventDefault();
    if (await confirm({ title: 'Discard changes?', message: 'Unsaved changes will be lost.', confirmText: 'Discard' })) {
      form.reset();
      panel.close();
    }
  });
  return row => {
    current = row;
    form.load(row ?? { active: true });
    panel.open();
  };
}
