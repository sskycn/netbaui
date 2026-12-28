import { init, confirm, loading, toast } from '../../dist/netbaui-core.js';

const form = document.querySelector('#preferences');
init(form);
form.addEventListener('submit', async event => {
  event.preventDefault();
  if (!await confirm({ trigger: event.submitter, title: 'Apply preferences?', message: 'Keep these choices until you reload.', confirmText: 'Apply' })) return;
  const state = loading.show(event.submitter, { text: 'Saving…', overlay: true });
  try {
    await new Promise(resolve => setTimeout(resolve, 450));
    const fields = [...form.querySelectorAll('[role="switch"]')];
    for (const field of fields) field.defaultChecked = field.checked;
    const select = form.elements.theme;
    const theme = select.value;
    for (const option of select.options) option.defaultSelected = option.value === theme;
    document.documentElement.dataset.nbTheme = theme;
    const count = fields.filter(field => field.checked).length;
    form.querySelector('output').textContent = count + ' delivery preference' + (count === 1 ? '' : 's') + ' enabled';
    toast.success('Preferences saved');
  } finally {
    state.hide();
  }
});
