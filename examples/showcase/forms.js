import { createForm } from '../../dist/components/form.js';

createForm('#station-filter', {
  summary: true,
  onSubmit() { document.querySelector('#station-filter output').textContent = 'Valid'; }
});
