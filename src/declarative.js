import { dialog } from './components/dialog.js';
import { drawer } from './components/drawer.js';
import { popover } from './components/popover.js';
import { dropdown } from './components/dropdown.js';
import { tooltip } from './components/tooltip.js';
import { tabs } from './components/tabs.js';
import { accordion } from './components/accordion.js';
import { collapse } from './components/collapse.js';
import { element } from './core/dom.js';

const roots = new WeakMap();
const selector = '[data-nb-toggle], [data-nb-tooltip], [data-nb-tabs], [data-nb-accordion]';

export function init(root = document) {
  if (root !== document) root = element(root);
  if (roots.has(root)) return roots.get(root);
  const instances = new Set();
  // Long-lived roots may scan many short-lived views.
  const collected = new FinalizationRegistry(ref => instances.delete(ref));
  const seen = new WeakSet();
  const controller = new AbortController();
  const { signal } = controller;
  function own(instance) {
    if (!seen.has(instance)) {
      seen.add(instance);
      const ref = new WeakRef(instance);
      instances.add(ref);
      collected.register(instance, ref, ref);
    }
    return instance;
  }
  function scan(subtree = root) {
    if (signal.aborted || !root.contains(subtree)) return;
    const nodes = [...subtree.querySelectorAll(selector)];
    if (subtree.matches?.(selector)) nodes.unshift(subtree);
    for (const node of nodes) {
      try {
        if (node.hasAttribute('data-nb-tabs')) own(tabs.init(node));
        if (node.hasAttribute('data-nb-accordion')) own(accordion.init(node));
        if (node.hasAttribute('data-nb-tooltip')) own(tooltip.init(node));
        if (node.dataset.nbToggle === 'dropdown') own(dropdown.init(node));
        if (node.dataset.nbToggle === 'popover') own(popover.init(node));
      } catch (error) {
        console.warn('NetbaUI skipped invalid markup', node, error);
      }
    }
  }
  root.addEventListener('click', event => {
    const button = event.target.closest('[data-nb-toggle]');
    if (!button || !root.contains(button) || button.matches(':disabled,[aria-disabled="true"]') || event.defaultPrevented) return;
    const type = button.dataset.nbToggle;
    if (!['dialog', 'drawer', 'collapse'].includes(type)) return;
    const control = { dialog, drawer, collapse }[type];
    try {
      const target = element(button.dataset.nbTarget);
      if (!root.contains(target)) return;
      event.preventDefault();
      own(control.init(target)).toggle(button, 'trigger');
    } catch (error) {
      console.warn('NetbaUI skipped invalid trigger', button, error);
    }
  }, { signal });
  const bindings = {
    scan,
    destroy() {
      if (signal.aborted) return;
      controller.abort();
      roots.delete(root);
      for (const ref of instances) {
        collected.unregister(ref);
        ref.deref()?.destroy();
      }
      instances.clear();
    }
  };
  roots.set(root, bindings);
  scan();
  return bindings;
}
