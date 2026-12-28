import { focus, identify, remember } from '../core/dom.js';
import { floating } from '../core/floating.js';

export function panel(anchor, node, signal, onClose = () => {}) {
  const restore = remember(anchor, 'aria-controls', 'aria-expanded');
  anchor.setAttribute('aria-controls', identify(node));
  anchor.setAttribute('aria-expanded', 'false');
  node.hidden = true;
  let release;
  function close(reason) {
    if (!release) return;
    const hide = release;
    release = null;
    hide();
    anchor.setAttribute('aria-expanded', 'false');
    onClose();
    if (reason !== 'outside' && reason !== 'destroy' && reason !== 'tab') focus(anchor);
  }
  function open() {
    if (release || signal.aborted || anchor.matches(':disabled') || !anchor.isConnected) return false;
    release = floating(anchor, node, 'bottom-start', close, () => close('destroy'));
    anchor.setAttribute('aria-expanded', String(Boolean(release)));
    return Boolean(release);
  }
  signal.addEventListener('abort', () => { close('destroy'); restore(); node.remove(); }, { once: true });
  node.addEventListener('focusout', e => {
    if (e.relatedTarget && e.relatedTarget !== anchor && !node.contains(e.relatedTarget)) close('tab');
  }, { signal });
  return { open, close, active: () => Boolean(release) };
}

// One slot per independent operation. An ignored abort cannot publish a late result.
export function requestSlot(signal) {
  let current;
  function cancel() {
    const old = current;
    current = null;
    old?.abort();
  }
  async function run(work, success, failure) {
    if (signal.aborted) return false;
    const previous = current;
    const task = current = new AbortController();
    previous?.abort();
    if (current !== task) return false;
    try {
      const data = await work({ signal: task.signal });
      if (current !== task || signal.aborted) return false;
      success(data, () => current === task && !signal.aborted);
      return current === task;
    } catch {
      if (current === task && !signal.aborted) failure();
      return false;
    } finally {
      if (current === task) current = null;
    }
  }
  signal.addEventListener('abort', cancel, { once: true });
  return { cancel, run, pending: () => Boolean(current) };
}
