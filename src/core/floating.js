import { element, emit, focus, identify, inheritScope, remember } from './dom.js';
import { overlay } from './overlay.js';
import { placement, position } from './position.js';

const owners = new WeakMap();

export function floating(anchor, node, side, close, destroy, dismiss) {
  const reset = remember(node, 'hidden', 'popover', 'style');
  const native = typeof node.showPopover === 'function';
  if (native) node.setAttribute('popover', 'manual');
  node.hidden = false;
  inheritScope(node, anchor);
  try {
    if (native) {
      node.showPopover();
      // A native beforetoggle handler can veto opening without throwing.
      if (!node.matches(':popover-open')) {
        reset();
        return null;
      }
    }
  } catch (error) {
    reset();
    throw error;
  }
  const stop = position(anchor, node, side);
  const release = overlay({ node, anchor, close, destroy, dismiss });
  return () => {
    stop();
    release();
    if (native && node.matches(':popover-open')) node.hidePopover();
    reset();
  };
}

export function popup(anchor, config, signal, menu) {
  const node = element(config.target ?? anchor.dataset.nbTarget);
  if (node === anchor || node.contains(anchor) || owners.has(node)) throw new TypeError('Panel already has a trigger');
  const side = placement(config.placement ?? anchor.dataset.nbPlacement ?? 'bottom-start');
  const resetAnchor = remember(anchor, 'aria-expanded', 'aria-controls', 'aria-haspopup', 'id');
  const resetNode = remember(node, 'hidden', 'id', 'role', 'aria-labelledby');
  anchor.setAttribute('aria-controls', identify(node));
  anchor.setAttribute('aria-expanded', 'false');
  node.hidden = true;
  const navigation = menu?.(anchor, node, signal, close, open);
  let release, changing = false;
  const detail = source => ({ trigger: anchor, source });
  function open(source = 'api') {
    if (changing || release || signal.aborted || !node.isConnected || !anchor.isConnected ||
        anchor.matches(':disabled, [aria-disabled="true"]')) return false;
    changing = true;
    try {
      if (!emit(node, 'beforeopen', detail(source)) || signal.aborted || !node.isConnected || !anchor.isConnected) return false;
      release = floating(anchor, node, side, close, () => instance.destroy(), () => hide('parent'));
      if (!release) return false;
      if (signal.aborted || !anchor.isConnected || !node.isConnected) {
        release();
        release = null;
        return false;
      }
      anchor.setAttribute('aria-expanded', 'true');
    } finally {
      changing = false;
    }
    if (navigation) navigation.focus(source === 'up');
    else focus(node.querySelector('[autofocus]'));
    if (signal.aborted || !release) return false;
    emit(node, 'open', detail(source));
    return true;
  }
  function close(source = 'api') {
    if (!release || changing) return false;
    changing = true;
    try {
      if (!emit(node, 'beforeclose', detail(source)) || signal.aborted) return false;
    } finally {
      changing = false;
    }
    hide(source);
    return true;
  }
  function hide(source) {
    if (!release) return;
    const cleanup = release;
    release = null;
    cleanup();
    anchor.setAttribute('aria-expanded', 'false');
    if (!['outside', 'tab', 'destroy'].includes(source)) focus(anchor);
    emit(node, 'close', detail(source));
  }
  function toggle(source = 'api') { return release ? close(source) : open(source); }
  anchor.addEventListener('click', () => toggle('trigger'), { signal });
  node.addEventListener('click', event => {
    if (event.target.closest('[data-nb-close]')?.closest('.nb-popover, .nb-dropdown') === node) close('button');
  }, { signal });
  node.addEventListener('toggle', event => {
    if (release && typeof node.showPopover === 'function' && event.target === node && event.newState === 'closed' && !node.matches(':popover-open')) hide('native');
  }, { signal });
  const instance = {
    open, close, toggle,
    destroy() {
      owners.delete(node);
      hide('destroy');
      navigation?.destroy();
      resetAnchor();
      resetNode();
    }
  };
  owners.set(node, instance);
  return instance;
}
