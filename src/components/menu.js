import { create, identify, registry, remember } from '../core/dom.js';
import { href, link } from '../layouts/link.js';

function tree(items) {
  const index = new Map();
  const seen = new Set();
  function visit(rows, parent, depth) {
    if (!Array.isArray(rows) || depth > 64) throw new TypeError('Invalid menu levels');
    return rows.map(item => {
      if (!item || typeof item !== 'object' || seen.has(item)) throw new TypeError('Invalid or repeated menu node');
      seen.add(item);
      if (['separator', 'heading'].includes(item.type)) return { type: item.type, label: item.label };
      const { id, label, children, disabled, target, icon, badge } = item;
      if (!(typeof id === 'string' && id || Number.isSafeInteger(id)) || index.has(id) || label == null) {
        throw new TypeError('Expected a unique menu ID and a label');
      }
      const row = { parent, disabled: Boolean(disabled || parent?.disabled), icon, badge,
        item: Object.freeze({ id, label: String(label), href: children != null || disabled ? undefined : href(item.href), target }) };
      index.set(id, row);
      if (children != null) row.children = visit(children, row, depth + 1);
      return row;
    });
  }
  return { roots: visit(items, null, 0), index };
}

export const createMenu = registry('nav', (host, config, signal) => {
  const original = [...host.childNodes];
  const reset = [];
  let index = new Map(), nodes = new WeakMap(), active = null;
  const path = row => {
    const result = [];
    for (; row; row = row.parent) result.unshift(row);
    return result;
  };
  function mount(container, rows, bindings = nodes) {
    for (const row of rows) {
      if (row.type) {
        container.append(row.type === 'heading' ? create('div', 'nb-menu-heading', row.label) : create('hr', ''));
        continue;
      }
      const { item, children, disabled } = row;
      const node = create(children ? 'button' : 'a', 'nb-menu-item');
      row.node = node;
      bindings.set(node, row);
      if (row.icon != null) {
        const icon = create('span', '');
        icon.setAttribute('aria-hidden', 'true');
        icon.append(row.icon instanceof Node ? row.icon.cloneNode(true) : String(row.icon));
        node.append(icon);
      }
      node.append(create('span', '', item.label));
      if (row.badge != null) node.append(create('span', 'nb-badge', row.badge));
      if (disabled) node.setAttribute('aria-disabled', 'true');
      container.append(node);
      if (children) {
        node.type = 'button';
        node.disabled = disabled;
        row.panel = create('div', 'nb-menu-group');
        row.panel.hidden = true;
        node.setAttribute('aria-controls', identify(row.panel));
        node.setAttribute('aria-expanded', 'false');
        container.append(row.panel);
      } else if (!disabled) link(node, item);
    }
  }
  function disclose(row, open) {
    if (!row?.panel || row.disabled || row.panel.hidden !== open) return false;
    if (open && config.accordion) {
      for (const other of index.values()) {
        if (other.parent === row.parent && other !== row) disclose(other, false);
      }
    }
    if (open && row.children && !row.mounted) {
      mount(row.panel, row.children);
      row.mounted = true;
    }
    if (!open && row.panel.contains(document.activeElement)) row.node.focus();
    row.panel.hidden = !open;
    row.node.setAttribute('aria-expanded', String(open));
    return true;
  }
  function expand(id) {
    const row = index.get(id);
    if (signal.aborted || row?.disabled || !(row?.children || row?.panel)) return false;
    for (const group of path(row)) disclose(group, true);
    return true;
  }
  function setActive(id) {
    const row = index.get(id);
    if (signal.aborted || id != null && (!row || row.disabled || row.children || row.panel)) return false;
    if (row?.parent) expand(row.parent.item.id);
    if (row && active === id && row.node.getAttribute('aria-current') === 'page' &&
        path(row.parent).every(parent => parent.node.hasAttribute('data-nb-active'))) return true;
    for (const old of path(index.get(active))) {
      old.node.removeAttribute('aria-current');
      old.node.removeAttribute('data-nb-active');
    }
    active = id ?? null;
    if (row) {
      row.node.setAttribute('aria-current', 'page');
      for (const parent of path(row.parent)) parent.node.toggleAttribute('data-nb-active', true);
    }
    return true;
  }
  function setItems(items) {
    if (signal.aborted) return;
    const next = tree(items);
    const list = document.createDocumentFragment();
    const bindings = new WeakMap();
    mount(list, next.roots, bindings);
    nodes = bindings;
    host.replaceChildren(list);
    index = next.index;
    const previous = active;
    active = null;
    setActive(previous);
  }
  if (config.items != null) setItems(config.items);
  else {
    const groups = new Map();
    for (const node of host.querySelectorAll('.nb-menu-item')) {
      const id = node.dataset.nbId ?? (node.id || node.getAttribute('href'));
      if (!id || index.has(id)) throw new TypeError('Expected unique markup IDs');
      const parent = groups.get(node.closest('.nb-menu-group'));
      const item = Object.freeze({ id, label: node.textContent.trim(), href: node.getAttribute('href') });
      const row = { item, node, parent, disabled: node.matches(':disabled, [aria-disabled="true"]') || parent?.disabled };
      reset.push(remember(node, 'aria-current', 'data-nb-active', 'aria-expanded'));
      if (node.matches('button[aria-controls]')) {
        row.panel = document.getElementById(node.getAttribute('aria-controls'));
        if (!host.contains(row.panel) || !row.panel.matches('.nb-menu-group')) throw new TypeError('Expected menu group');
        groups.set(row.panel, row);
        reset.push(remember(row.panel, 'hidden'));
      }
      if (node.matches('[aria-current="page"]')) active = id;
      index.set(id, row);
      nodes.set(node, row);
    }
  }
  for (const id of config.expanded ?? []) expand(id);
  setActive(config.active ?? active);
  host.addEventListener('click', event => {
    const row = nodes.get(event.target.closest('.nb-menu-item'));
    if (!row || event.defaultPrevented) return;
    if (row.disabled) { event.preventDefault(); return; }
    if (row.panel) disclose(row, row.panel.hidden);
    else if (!event.button && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey &&
        !row.node.hasAttribute('download') && (!row.node.target || row.node.target === '_self')) {
      config.onNavigate?.(row.item, event);
    }
  }, { signal });
  return {
    setItems, setActive, clearActive: () => setActive(null), getActive: () => active,
    getPath: id => path(index.get(id)).map(row => row.item),
    expand, collapse: id => !signal.aborted && disclose(index.get(id), false),
    destroy() {
      if (original.length !== host.childNodes.length || original.some((node, i) => node !== host.childNodes[i])) {
        host.replaceChildren(...original);
      }
      reset.forEach(fn => fn());
      index.clear();
      nodes = new WeakMap();
    }
  };
}).init;
