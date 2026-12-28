import { create, element } from '../core/dom.js';
import { page, actions } from '../layouts/page.js';
import { createForm } from './form.js';
import { createDataForm } from './data-form.js';

export const createFormPage = page((host, config, signal, add, cleanup) => {
  const opts = config.form || {};
  const supplied = config.formInstance ?? (typeof opts.getValues === 'function' ? opts : null);
  const existing = config.formElement ? element(config.formElement, 'form') :
    host.matches('form') ? host : host.querySelector('form');
  if (supplied && !existing) throw new TypeError('Supply the existing form element');
  const node = existing || add(create('form', 'nb-form nb-card nb-card-body'));
  const form = supplied || (opts.fields ? createDataForm(node, opts) : createForm(node, opts));
  if (!supplied) cleanup.push(() => form.destroy());
  if (config.footer !== false) {
    const footer = create('footer', 'nb-toolbar nb-form-footer');
    if (config.sticky) footer.dataset.nbSticky = '';
    const group = actions(config.onCancel ? [{
      label: config.cancelLabel || 'Cancel', onClick: event => config.onCancel(form, event)
    }] : [], signal);
    const reset = create('button', 'nb-button', config.resetLabel || 'Reset');
    reset.type = 'reset';
    group.append(reset);
    if (!node.querySelector('button:not([type]), [type="submit"]')) {
      const submit = create('button', 'nb-button nb-button-primary', config.submitLabel || 'Save');
      submit.type = 'submit';
      group.append(submit);
    }
    footer.append(group);
    node.append(footer);
    cleanup.push(() => footer.remove());
  }
  if (config.data != null) form.load(config.data);
  return {
    form, load: record => !signal.aborted && form.load(record),
    reset: () => !signal.aborted && form.reset(), isDirty: () => form.isDirty(), getState: () => form.getState()
  };
});
