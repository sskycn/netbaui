import { registry, remember } from '../core/dom.js';

export const createMasterDetail = registry('.nb-master-detail', (host, config, signal) => {
  const reset = remember(host, 'data-nb-selected', 'aria-busy');
  let selected = config.selected ?? null;
  function select(id) {
    if (signal.aborted) return;
    selected = id;
    host.toggleAttribute('data-nb-selected', id != null);
  }
  function back() {
    if (signal.aborted || config.onBack?.(selected) === false || signal.aborted) return;
    select(null);
    host.querySelector('[data-nb-master] :is([tabindex="0"], [aria-current], button, a[href])')?.focus();
  }
  const button = host.querySelector('[data-nb-back]');
  button?.addEventListener('click', back, { signal });
  select(selected);
  return {
    select, back, getSelected: () => selected,
    setLoading(value) { if (!signal.aborted) host.setAttribute('aria-busy', String(Boolean(value))); },
    destroy: reset
  };
}).init;
