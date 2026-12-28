import { createForm } from '../../../dist/netbaui-form.min.js';

createForm('#station', {
  onSubmit(values) {
    document.querySelector('output').textContent = 'Saved ' + values.station + ' · ' + (values.elevation ?? '—') + ' m';
  }
});
