import { emit, focus, inheritScope, registry } from '../core/dom.js';
import { overlay } from '../core/overlay.js';

const bindings = registry('dialog', (node, config, signal) => {
  const { modal = node.dataset.nbModal !== 'false', backdrop = node.dataset.nbBackdrop === 'true' } = config;
  if (typeof modal !== 'boolean' || typeof backdrop !== 'boolean') throw new TypeError('Expected boolean dialog options');
  let release, restore, trigger, changing = false;

  function register() {
    release = overlay({ node, modal: node.matches(':modal'), close, destroy: () => instance.destroy() });
  }
  function open(invoker = document.activeElement, source = 'api') {
    if (signal.aborted || changing || node.open || !node.isConnected) return false;
    if (release) finish('native');
    changing = true;
    try {
      if (!emit(node, 'beforeopen', { trigger: invoker, source }) || signal.aborted || !node.isConnected) return false;
      restore = inheritScope(node, invoker);
      node.returnValue = '';
      if (modal) node.showModal();
      else node.show();
      if (signal.aborted || !node.open || !node.isConnected) {
        node.close();
        restore?.();
        restore = null;
        return false;
      }
      trigger = invoker;
      register();
    } catch (error) {
      restore?.();
      restore = null;
      throw error;
    } finally {
      changing = false;
    }
    emit(node, 'open', { trigger, source });
    return true;
  }
  function finish(source) {
    if (!release) return;
    const detail = { source, trigger, returnValue: node.returnValue };
    const cleanup = release;
    release = trigger = null;
    cleanup();
    restore?.();
    restore = null;
    focus(detail.trigger);
    emit(node, 'close', detail);
  }
  function close(source = 'api') {
    if (signal.aborted || changing || !node.open) return false;
    changing = true;
    try {
      if (!emit(node, 'beforeclose', { source, trigger }) || signal.aborted) return false;
      node.close();
    } finally {
      changing = false;
    }
    finish(source);
    return true;
  }
  const instance = {
    open, close,
    toggle: (invoker, source = 'api') => node.open ? close(source) : open(invoker, source),
    destroy() {
      if (release && node.open) node.close();
      finish('destroy');
    }
  };
  node.addEventListener('cancel', event => {
    if (event.defaultPrevented) return;
    event.preventDefault();
    close('cancel');
  }, { signal });
  // Native close is queued and may arrive after a subsequent showModal().
  node.addEventListener('close', () => {
    if (!node.open) finish('native');
  }, { signal });
  node.addEventListener('click', event => {
    if (event.target.closest('dialog, .nb-popover, .nb-dropdown') !== node) return;
    if (event.target.closest('[data-nb-close]')) {
      event.preventDefault();
      close('button');
    } else if (backdrop && event.target === node) {
      const box = node.getBoundingClientRect();
      if (event.clientX < box.left || event.clientX > box.right ||
          event.clientY < box.top || event.clientY > box.bottom) close('backdrop');
    }
  }, { signal });
  node.addEventListener('toggle', event => {
    if (event.target === node && node.open && !release) {
      register();
      emit(node, 'open', { source: 'native', trigger: null });
    }
  }, { signal });
  if (node.open) register();
  return instance;
});

export const dialog = {
  init: bindings.init,
  open: (target, config) => bindings.init(target, config).open(),
  close: target => bindings.init(target).close(),
  toggle: (target, config) => bindings.init(target, config).toggle()
};
