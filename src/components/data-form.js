import { create, registry } from '../core/dom.js';
import { render } from '../form/render.js';
import { createForm } from './form.js';

export const createDataForm = registry('*', (host, config) => {
  const own = !(host instanceof HTMLFormElement);
  if (own && host.closest('form')) throw new TypeError('Cannot nest forms');
  const form = own ? create('form', 'nb-form') : host;
  const rules = Object.assign(Object.create(null), config.rules);
  const parse = Object.assign(Object.create(null), config.parse);
  const conditions = Object.assign(Object.create(null), config.conditions);
  const nodes = config.fields.map(field => {
    const { name } = field;
    if (field.rules) rules[name] = field.rules;
    if (field.parse) parse[name] = field.parse;
    const tests = ['visible', 'disabled', 'readOnly', 'required'].filter(key => typeof field[key] === 'function');
    if (tests.length) conditions[name] = Object.fromEntries(tests.map(key => [key, field[key]]));
    return render(field);
  });
  if (config.submitLabel) {
    const button = create('button', 'nb-button nb-button-primary', config.submitLabel);
    button.type = 'submit';
    nodes.push(button);
  }
  function remove() {
    for (const node of nodes) node.remove();
    if (own) form.remove();
  }
  try {
    form.append(...nodes);
    if (own) host.append(form);
    const api = createForm(form, { ...config, rules, parse, conditions });
    return { ...api, destroy() { api.destroy(); remove(); } };
  } catch (error) {
    remove();
    throw error;
  }
}).init;
