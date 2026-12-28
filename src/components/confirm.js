import { create, element, identify, options } from '../core/dom.js';
import { dialog } from './dialog.js';

const pending = new Set();

export async function confirm(config = {}) {
  const { title = 'Confirm', message = '', confirmText = 'Confirm', cancelText = 'Cancel',
    variant = 'primary', scope = document.body, trigger = document.activeElement } = options(config);
  if (!['primary', 'danger'].includes(variant)) throw new TypeError('Unknown confirmation variant');
  const host = element(scope);
  const node = create('dialog', 'nb-dialog nb-dialog-sm nb-confirm');
  const heading = create('h2', 'nb-heading', title);
  const description = create('p', 'nb-secondary', message);
  node.setAttribute('aria-labelledby', identify(heading));
  node.setAttribute('aria-describedby', identify(description));
  const form = create('form', 'nb-flex');
  form.method = 'dialog';
  const cancel = create('button', 'nb-button', cancelText);
  const accept = create('button', 'nb-button nb-button-' + variant, confirmText);
  cancel.autofocus = true;
  cancel.value = 'cancel';
  accept.value = 'accept';
  form.append(cancel, accept);
  node.append(heading, description, form);
  host.append(node);
  const instance = dialog.init(node);
  return new Promise((resolve, reject) => {
    function finish() {
      if (!pending.delete(finish)) return;
      const accepted = !node.open && node.returnValue === 'accept';
      instance.destroy();
      node.remove();
      resolve(accepted);
    }
    pending.add(finish);
    node.addEventListener('nb:close', finish, { once: true });
    try {
      if (!instance.open(trigger)) finish();
    } catch (error) {
      reject(error);
      finish();
    }
  });
}

confirm.destroyAll = () => {
  for (const finish of [...pending].reverse()) finish();
};
