import { create, registry, remember } from '../core/dom.js';
import { link } from '../layouts/link.js';

export const createBreadcrumb = registry('nav', (host, config, signal) => {
  const original = [...host.childNodes];
  const reset = remember(host, 'aria-label');
  function setItems(items) {
    if (signal.aborted) return;
    const list = create('ol', '');
    items.forEach((item, i) => {
      const row = create('li', '');
      if (i === items.length - 1) row.setAttribute('aria-current', 'page');
      if (!row.hasAttribute('aria-current') && item.href != null) row.append(link(create('a', 'nb-link', item.label), item));
      else row.textContent = item.label;
      list.append(row);
    });
    host.replaceChildren(list);
  }
  if (config.items) setItems(config.items);
  if (!host.hasAttribute('aria-label') && !host.hasAttribute('aria-labelledby')) host.setAttribute('aria-label', config.label || 'Breadcrumb');
  return { setItems, destroy() { reset(); host.replaceChildren(...original); } };
}).init;
