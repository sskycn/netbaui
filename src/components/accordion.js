import { registry, remember } from '../core/dom.js';

const { init } = registry('*', (root, config, signal) => {
  const sections = [...root.querySelectorAll(':scope > details')];
  const multiple = config.multiple ?? root.hasAttribute('data-nb-multiple');
  if (!sections.length || typeof multiple !== 'boolean') throw new TypeError('Expected details sections and a boolean multiple option');
  const reset = sections.map(node => remember(node, 'name'));
  const group = 'nb-group-' + crypto.getRandomValues(new Uint32Array(2)).join('-');
  function isolate(node) {
    if (!multiple && node.open) {
      for (const other of sections) if (other !== node && other.open) other.open = false;
    }
  }
  for (const node of sections) {
    if (multiple) node.removeAttribute('name');
    else if ('name' in node) node.name = group;
    else node.addEventListener('toggle', () => isolate(node), { signal });
  }
  const first = sections.find(node => node.open);
  if (first) isolate(first);
  function set(index, state) {
    const node = sections[index];
    if (!Number.isInteger(index) || !node || !root.isConnected || signal.aborted || node.open === state) return false;
    node.open = state;
    isolate(node);
    return true;
  }
  return {
    open: index => set(index, true), close: index => set(index, false),
    toggle: index => set(index, !sections[index]?.open),
    destroy: () => reset.forEach(restore => restore())
  };
});

export const accordion = { init };
