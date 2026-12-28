import { registry } from '../core/dom.js';

const { init } = registry('details', (node, config, signal) => {
  function set(value) {
    if (signal.aborted || !node.isConnected || node.open === value) return false;
    node.open = value;
    return true;
  }
  return { open: () => set(true), close: () => set(false), toggle: () => set(!node.open) };
});

export const collapse = { init };
