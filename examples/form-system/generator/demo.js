import { createDataForm } from '../../../dist/components/data-form.js';
import { createRepeat } from '../../../dist/components/repeat.js';

const editor = createDataForm('#editor', {
  fields: [
    { name: 'title', label: 'Plan name', required: true, defaultValue: 'North greenhouse' },
    { name: 'interval', type: 'number', label: 'Interval (minutes)', min: 1, step: 1, defaultValue: 15 },
    { name: 'mode', type: 'select', label: 'Schedule', options: [
      { label: 'Every day', value: 'daily' }, { label: 'Weekdays', value: 'work' }
    ] },
    { name: 'color', label: 'Map color', render() {
      const input = document.createElement('input');
      input.type = 'color';
      input.value = '#168358';
      return input;
    } }
  ],
  submitLabel: 'Save plan',
  onSubmit() {
    document.querySelector('output').textContent = 'Saved with ' + contacts.getValues().length + ' contacts';
  }
});
const form = document.querySelector('#editor form');
const list = document.createElement('div');
list.id = 'contacts';
list.className = 'nb-stack';
const button = document.createElement('button');
button.className = 'nb-button';
button.type = 'button';
button.textContent = 'Add contact';
form.lastElementChild.before(list, button);
const contacts = createRepeat(list, {
  form: editor, legend: 'Contact', fields: [{ name: 'email', label: 'Email', type: 'email', required: true }]
});
function inspect() { document.querySelector('pre').textContent = form.outerHTML; }
button.onclick = () => {
  const id = contacts.add();
  const group = document.getElementById(id);
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'nb-button';
  remove.textContent = 'Remove contact';
  remove.onclick = () => { contacts.remove(id); button.focus(); inspect(); };
  group.append(remove);
  group.querySelector('input').focus();
  inspect();
};
inspect();
