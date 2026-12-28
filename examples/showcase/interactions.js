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
