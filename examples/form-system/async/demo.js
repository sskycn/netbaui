import { createForm } from '../../../dist/netbaui-form.js';

const log = message => {
  const item = document.createElement('li');
  item.textContent = message;
  document.querySelector('ol').prepend(item);
};
const status = document.querySelector('output');
let failed = false;
let east = true;
const form = createForm('#availability', {
  rules: { code: { trigger: 'input', validate(value, values, { signal }) {
    const slow = value === 'Slow';
    log('Started ' + value);
    return new Promise(resolve => {
      const id = setTimeout(() => {
        log((signal.aborted ? 'Ignored late result for ' : 'Checked ') + value);
        resolve(!slow || 'This code is reserved.');
      }, slow ? 900 : 160);
      signal.addEventListener('abort', () => {
        log('Canceled ' + value);
        if (!slow) { clearTimeout(id); resolve(true); }
      }, { once: true });
    });
  } } },
  onSubmit() {
    if (!failed) { failed = true; throw Error('Simulated failure'); }
    status.textContent = 'Saved';
  }
});
document.querySelector('#race').onclick = () => {
  form.setValue('code', 'Slow');
  form.validateField('code');
  form.setValue('code', 'Fast');
  form.validateField('code');
};
document.querySelector('#switch').onclick = () => {
  east = !east;
  failed = false;
  status.textContent = '';
  form.load({ code: east ? 'East' : 'West' });
  log('Loaded ' + form.getValue('code'));
};
