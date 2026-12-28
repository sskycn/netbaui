import { createForm } from '../../../dist/components/form.js';

createForm('#member', {
  conditions: { region: { visible: values => values.role === 'Manager' } },
  rules: {
    repeat: {
      dependencies: ['email'],
      validate: (value, values) => value === values.email || 'Email addresses must match.'
    }
  },
  onSubmit() { document.querySelector('output').textContent = 'Member saved'; }
});
