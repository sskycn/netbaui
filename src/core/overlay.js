import { watchRemoval } from './dom.js';

const stack = [];
let listeners;
let unlock;

function escape(event) {
  if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
  const top = stack.at(-1);
  // Native modals send a cancel event. A child floating layer consumes Escape first.
  if (!top || top.modal) return;
  event.preventDefault();
  top.close('escape');
}

function outside(event) {
  const top = stack.at(-1);
  if (!top?.anchor || event.composedPath().includes(top.node) || event.composedPath().includes(top.anchor)) return;
  top.close('outside');
}

export function overlay({ node, anchor, modal, close, destroy, dismiss = destroy }) {
  if (!stack.length) {
    listeners = new AbortController();
    document.addEventListener('keydown', escape, { signal: listeners.signal });
    document.addEventListener('pointerdown', outside, { capture: true, signal: listeners.signal });
  }
  if (modal && !unlock) {
    const style = document.documentElement.style;
    const previous = ['overflow-x', 'overflow-y'].map(name =>
      [name, style.getPropertyValue(name), style.getPropertyPriority(name)]);
    style.overflow = 'hidden';
    unlock = () => {
      for (const [name, value, priority] of previous) style.setProperty(name, value, priority);
    };
  }
  const item = { node, anchor, modal, close, dismiss };
  stack.push(item);
  const unwatch = watchRemoval(anchor ? [node, anchor] : [node], destroy);
  return () => {
    unwatch();
    const index = stack.indexOf(item);
    if (index < 0) return;
    stack.splice(index, 1);
    for (const child of stack.slice(index).reverse()) {
      if (node.contains(child.anchor || child.node)) child.dismiss();
    }
    if (unlock && !stack.some(layer => layer.modal)) {
      unlock();
      unlock = null;
    }
    if (!stack.length) {
      listeners.abort();
      listeners = null;
    }
  };
}
