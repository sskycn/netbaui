import { createForm } from '@netba/ui/form';
import { confirm } from '@netba/ui/components/confirm';
import { signal, feedback } from './shell.js';

export const nameRule = { validate: value => !!value.trim() || '请填写有效内容。' };

export function editor(form, { data, ...options }) {
  const instance = createForm(form, {
    messages: { valueMissing: '请填写此项。', submit: '保存失败，请重试。' },
    ...options
  });
  if (data) instance.load(data);
  form.hidden = false;
  signal.addEventListener('abort', instance.destroy);
  if (form.closest('dialog')) return instance;

  function warn(event) {
    event.preventDefault();
    event.returnValue = true;
  }
  form.addEventListener('nb:dirtychange', event => {
    if (event.detail.dirty) {
      feedback('');
      window.addEventListener('beforeunload', warn, { signal });
    } else window.removeEventListener('beforeunload', warn);
  }, { signal });

  // Only guard ordinary same-tab links. Keep modifier clicks and downloads native.
  document.addEventListener('click', async event => {
    const link = event.target.closest('a[href]');
    if (!link || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey ||
        event.shiftKey || event.altKey || link.target || link.hasAttribute('download') ||
        link.hash || !instance.isDirty()) return;
    event.preventDefault();
    if (await confirm({
      title: '有未保存的修改', message: '离开后，本次修改将丢失。',
      cancelText: '继续编辑', confirmText: '放弃修改', variant: 'danger', trigger: link
    })) {
      instance.reset();
      location.assign(link.href);
    }
  }, { signal });
  return instance;
}
