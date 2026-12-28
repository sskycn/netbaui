import { create, element, emit, options, remember, watchRemoval } from '../core/dom.js';

const pending = new WeakMap();

function show(target, config = {}) {
  const node = element(target);
  const { text = 'Loading…', overlay = false } = options(config);
  if (typeof overlay !== 'boolean' || node.matches('input,textarea,select,img,br,hr')) {
    throw new TypeError('Expected a content container and boolean overlay option');
  }
  let entry = pending.get(node);
  if (!entry) {
    const reset = remember(node, 'aria-busy', 'data-nb-loading', ...(node.matches('button') ? ['disabled'] : []));
    const indicator = create('span', 'nb-loading', text);
    indicator.setAttribute('role', 'status');
    node.setAttribute('aria-busy', 'true');
    node.dataset.nbLoading = overlay ? 'overlay' : 'inline';
    if (node.matches('button')) node.disabled = true;
    node.append(indicator);
    const stop = watchRemoval([node, indicator], () => release(node));
    entry = { count: 0, reset, indicator, stop };
    pending.set(node, entry);
  }
  entry.count++;
  if (entry.count === 1) emit(node, 'show', { overlay });
  let active = true;
  return {
    hide() {
      if (!active || pending.get(node) !== entry) return false;
      active = false;
      if (--entry.count === 0) release(node);
      return true;
    }
  };
}

function release(node) {
  const entry = pending.get(node);
  if (!entry) return;
  pending.delete(node);
  entry.stop();
  entry.indicator.remove();
  entry.reset();
  emit(node, 'hide');
}

export const loading = { show, clear: target => release(element(target)) };
