import { create, registry } from '../core/dom.js';
import { link } from './link.js';

export function actions(items, signal) {
  const group = create('div', 'nb-actions');
  for (const item of items) {
    const node = create(item.href == null ? 'button' : 'a', 'nb-button', item.label);
    if (item.variant) node.classList.add('nb-button-' + item.variant);
    if (item.href != null) link(node, item);
    else {
      node.type = 'button';
      node.disabled = Boolean(item.disabled);
      if (item.onClick) node.addEventListener('click', item.onClick, { signal });
    }
    group.append(node);
  }
  return group;
}

// Add page chrome around existing content without replacing caller-owned children.
export function page(setup) {
  return registry('*', (host, config, signal) => {
    const hadClass = host.hasAttribute('class');
    const added = !host.classList.contains('nb-page');
    const cleanup = [];
    function add(node, before = false) {
      if (node == null) return;
      if (!(node instanceof Node)) node = document.createTextNode(String(node));
      const marker = document.createComment('page slot');
      if (node.parentNode) node.before(marker);
      if (before) host.prepend(node);
      else host.append(node);
      cleanup.push(() => marker.parentNode ? marker.replaceWith(node) : node.remove());
      return node;
    }
    function dispose() {
      for (const fn of cleanup.reverse()) fn();
      if (added) host.classList.remove('nb-page');
      if (!hadClass && !host.classList.length) host.removeAttribute('class');
    }
    try {
      host.classList.add('nb-page');
      add(config.before, true);
      if (config.title || config.actions || config.description) {
        const header = create('header', 'nb-page-header');
        const titles = create('div', '');
        if (config.title) titles.append(create(config.heading === 2 ? 'h2' : 'h1', 'nb-heading nb-heading-lg', config.title));
        if (config.description) titles.append(create('div', 'nb-secondary', config.description));
        header.append(titles);
        if (config.actions) header.append(actions(config.actions, signal));
        add(header, true);
      }
      const api = setup(host, config, signal, add, cleanup);
      add(config.after);
      return { ...api, destroy: dispose };
    } catch (error) {
      dispose();
      throw error;
    }
  }).init;
}
