import { toast, notification, confirm, loading } from '../../dist/netbaui.js';

document.querySelector('#actions').addEventListener('click', event => {
  if (event.target.matches('[role="menuitem"]')) toast.info(event.target.textContent + ' selected');
});
document.querySelector('#report').addEventListener('nb:close', event => {
  if (event.detail.returnValue === 'save') toast.success('Report named');
});
document.querySelector('#saved').addEventListener('click', () => {
  toast.success('Report saved', { duration: 4000 });
});
document.querySelector('#notify').addEventListener('click', () => {
  notification.show({ title: 'Export ready', description: '12 reports prepared.', action: { label: 'Review', run: () => toast.info('12 reports') } });
});
document.querySelector('#remove').addEventListener('click', async () => {
  const accepted = await confirm({ title: 'Remove draft?', message: 'The draft will be discarded.', confirmText: 'Remove', variant: 'danger' });
  toast.info(accepted ? 'Draft removed' : 'Cancelled');
});
document.querySelector('#refresh').addEventListener('click', () => {
  const state = loading.show('#refresh', { text: 'Updating…' });
  setTimeout(() => state.hide(), 1500);
});

import { createPagination, createTable } from '../../dist/netbaui-data.js';
import { generate, columns } from '../data/large/rows.js';

createPagination('#pages', { total: 1236, jump: true });
const readings = document.createElement('table');
document.querySelector('#data-preview').append(readings);
createTable(readings, {
  caption: 'Sensor readings', columns, data: generate(53), rowKey: 'id',
  selection: 'multiple', search: true, sticky: true, maxHeight: '17rem',
  pagination: { pageSize: 5, pageSizes: [5, 10, 20] }
});
