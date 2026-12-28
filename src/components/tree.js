import { addClass, create, emit, remember } from '../core/dom.js';
import { handle } from '../core/handle.js';
import { content } from '../advanced/control.js';
import { branch, forest } from '../advanced/forest.js';

export const createTree = handle('*', (host, options, signal) => {
  const config = { ...options };
  let multiple, cascade;
  const model = forest(config, signal, render);
  const { nodes, roots } = model;
  const original = [...host.childNodes];
  const restore = remember(host, 'role','aria-multiselectable','aria-label','aria-disabled','tabindex');
  const removeClass = addClass(host, 'nb-tree');
  host.setAttribute('role', 'tree');
  host.setAttribute('aria-label', config.label ?? host.getAttribute('aria-label') ?? 'Tree');
  const expanded = new Set();
  const selected = new Set();
  const mixed = new Set();
  const complete = new Set(); // Read-only group state in leaf-only cascade mode.
  let revision = 0;
  let rows = [], active, query = '', initial, disabled = Boolean(config.disabled);
  const getValues = () => [...selected].filter(key => nodes.has(key)).map(key => nodes.get(key).id);
  const getValue = () => multiple ? getValues() : getValues()[0] ?? null;
  const selectable = node => node && !node.disabled && (!config.leafOnly || !branch(node));
  function propagate(node, checked) {
    const stack = [node];
    while (stack.length) {
      const current = stack.pop();
      if (current.disabled) continue;
      if (selectable(current)) {
        if (checked) selected.add(current.key);
        else selected.delete(current.key);
      }
      if (cascade) for (const child of current.children) stack.push(child);
    }
  }
  function reconcile() {
    for (const key of selected) if (!selectable(nodes.get(key))) selected.delete(key);
    mixed.clear();
    complete.clear();
    if (!cascade) return;
    for (const node of [...nodes.values()].reverse()) {
      if (node.disabled || !node.children.length) continue;
      const children = node.children.filter(child => !child.disabled);
      if (!children.length) continue;
      const all = children.every(child => selected.has(child.key) || complete.has(child.key));
      if (all) (selectable(node) ? selected : complete).add(node.key);
      else {
        selected.delete(node.key);
        if (children.some(child => selected.has(child.key) || complete.has(child.key) || mixed.has(child.key))) mixed.add(node.key);
      }
    }
  }
  function paint(row, node) {
    const attr = config.checkable ? 'aria-checked' : 'aria-selected';
    const state = mixed.has(node.key) ? 'mixed' : String(selected.has(node.key) || complete.has(node.key));
    if (row.getAttribute(attr) === state) return;
    row.setAttribute(attr, state);
    if (config.checkable) row.children[1].textContent = state === 'mixed' ? '−' : state === 'true' ? '✓' : '';
  }
  function syncSelection() {
    if (signal.aborted) return;
    // Custom renderers may depend on selection outside the tree.
    if (config.render) return render();
    if (cascade) reconcile();
    rows.forEach((node, i) => paint(host.children[i], node));
  }
  function render(changed) {
    if (signal.aborted) return;
    const current = ++revision;
    const focused = host.contains(document.activeElement);
    reconcile();
    let matches;
    if (query) {
      matches = new Set();
      for (let node of nodes.values()) {
        if (!node.label.toLowerCase().includes(query)) continue;
        while (node && !matches.has(node)) { matches.add(node); node = node.parent; }
      }
    }
    const previous = rows;
    rows = [];
    const stack = [...roots].reverse();
    while (stack.length) {
      const node = stack.pop();
      if (query && !matches.has(node)) continue;
      rows.push(node);
      if (query || expanded.has(node.key)) {
        for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i]);
      }
    }
    // Static disclosure changes only one contiguous range of descendants.
    // Lazy updates, custom labels, searches and focus recovery need a full pass.
    const retained = rows.includes(active);
    const at = retained && changed && branch(changed) && !query && !config.render && !config.loadChildren
      ? previous.indexOf(changed) : -1;
    if (!retained) active = rows[0];
    const fragment = document.createDocumentFragment();
    for (let i = at + 1; i < rows.length; i++) {
      const node = rows[i];
      if (at >= 0 && node.depth <= changed.depth) break;
      const row = create('div','nb-tree-item');
      const open = expanded.has(node.key) || Boolean(query && node.children.length);
      row.tabIndex = active === node && !disabled ? 0 : -1;
      row.setAttribute('role','treeitem');
      row.setAttribute('aria-level', node.depth);
      row.setAttribute('aria-disabled', String(disabled || node.disabled));
      if (branch(node)) row.setAttribute('aria-expanded', String(open));
      row.style.paddingInlineStart = Math.min(8, node.depth - 1) * 1.05 + .4 + 'rem';
      const icon = create('span', 'nb-tree-toggle', branch(node) ? open ? '▾' : '▸' : '');
      icon.setAttribute('aria-hidden','true');
      row.append(icon);
      if (config.checkable) {
        const mark = create('span','nb-tree-mark');
        mark.setAttribute('aria-hidden','true');
        row.append(mark);
      }
      paint(row, node);
      const label = create('span','');
      const output = config.render?.(node.raw) ?? node.label;
      if (signal.aborted || current !== revision) return;
      content(label, output);
      row.append(label);
      if (model.busy(node) || node.error) row.append(create('small','nb-secondary', node.error ? 'Retry' : 'Loading…'));
      fragment.append(row);
    }
    if (at >= 0) {
      const parent = host.children[at];
      const open = expanded.has(changed.key);
      parent.setAttribute('aria-expanded', String(open));
      parent.firstChild.textContent = open ? '▾' : '▸';
      for (let i = at + 1; previous[i]?.depth > changed.depth; i++) parent.nextSibling.remove();
      parent.after(fragment);
      return;
    }
    if (!rows.length) fragment.append(create('div','nb-help','No matches'));
    host.replaceChildren(fragment);
    host.setAttribute('aria-disabled', String(disabled));
    if (focused && active) focusRow(active);
  }
  function focusRow(node) {
    if (!node || disabled) return;
    const previous = host.children[rows.indexOf(active)];
    if (previous) previous.tabIndex = -1;
    active = node;
    const row = host.children[rows.indexOf(node)];
    row.tabIndex = 0;
    row.focus();
  }
  function expand(id) {
    const node = nodes.get(String(id));
    if (!node || !branch(node) || node.disabled || disabled) return false;
    expanded.add(node.key);
    if (node.lazy || model.busy(node)) return model.load(node);
    render(node);
    return true;
  }
  function collapse(id) {
    const node = nodes.get(String(id));
    if (!node) return;
    expanded.delete(node.key);
    model.cancel(node);
    render(node);
  }
  function toggle(node) { return expanded.has(node.key) ? collapse(node.id) : expand(node.id); }
  function choose(node) {
    if (!selectable(node)) return;
    const checked = !selected.has(node.key);
    if (!multiple) {
      if (!checked) return;
      selected.clear();
    }
    propagate(node, checked);
    syncSelection();
    if (signal.aborted) return;
    const current = revision;
    emit(host, 'selectionchange', { values: getValues() });
    if (!signal.aborted && current === revision) config.onChange?.(getValue());
  }
  host.addEventListener('click', event => {
    const row = event.target.closest('.nb-tree-item');
    const node = rows[Array.prototype.indexOf.call(host.children, row)];
    if (!node || disabled || node.disabled) return;
    row.focus();
    if (node.error) model.load(node, true);
    else if (branch(node) && (event.target === row.firstChild || !selectable(node))) toggle(node);
    else choose(node);
  }, { signal });
  host.addEventListener('keydown', event => {
    if (!active || disabled || event.isComposing) return;
    const i = rows.indexOf(active);
    switch (event.key) {
      case 'ArrowUp': focusRow(rows[i - 1]); break;
      case 'ArrowDown': focusRow(rows[i + 1]); break;
      case 'Home': focusRow(rows[0]); break;
      case 'End': focusRow(rows.at(-1)); break;
      case 'ArrowRight':
        if (expanded.has(active.key) && !active.error) focusRow(active.children.find(child => rows.includes(child)));
        else expand(active.id);
        break;
      case 'ArrowLeft':
        if (expanded.has(active.key)) collapse(active.id);
        else focusRow(active.parent);
        break;
      case 'Enter': case ' ':
        if (active.disabled) break;
        if (active.error) model.load(active, true);
        else if (selectable(active)) choose(active);
        else toggle(active);
        break;
      default: return;
    }
    event.preventDefault();
  }, { signal });
  host.addEventListener('focusin', event => {
    const node = rows[Array.prototype.indexOf.call(host.children, event.target)];
    if (!node || disabled || node === active) return;
    const previous = host.children[rows.indexOf(active)];
    if (previous) previous.tabIndex = -1;
    event.target.tabIndex = 0;
    active = node;
  }, { signal });
  function assign(value) {
    selected.clear();
    for (const id of value == null ? [] : [value].flat()) {
      const node = nodes.get(String(id));
      if (!selectable(node)) continue;
      propagate(node, true);
      if (!multiple) break;
    }
  }
  function setValue(value) {
    assign(value);
    syncSelection();
  }
  function initialize(value) {
    multiple = Boolean(config.multiple || config.checkable);
    cascade = config.checkable && config.strategy === 'cascade';
    host.setAttribute('aria-multiselectable', String(multiple));
    query = '';
    expanded.clear();
    for (const id of config.expanded ?? []) expanded.add(String(id));
    assign(value);
    render();
    initial = getValue();
    for (const key of expanded) if (nodes.get(key)?.lazy) expand(key);
  }
  function destroy() {
    host.replaceChildren(...original);
    removeClass();
    restore();
    nodes.clear();
    roots.length = rows.length = 0;
    active = null;
  }
  try {
    initialize(config.value ?? config.selected);
  } catch (error) {
    destroy();
    throw error;
  }
  return {
    getValue, getValues, setValue, setValues: setValue, expand, collapse,
    clear: () => setValue(null), reset: () => setValue(initial),
    search(text) { query = String(text).trim().toLowerCase(); render(); },
    focus: () => focusRow(active),
    getPath: id => model.path(nodes.get(String(id))).map(node => ({ id: node.id, label: node.label })),
    refresh: id => model.load(nodes.get(String(id)), true),
    setDisabled(value) { disabled = Boolean(value); if (disabled) model.cancelAll(); render(); },
    update(patch) {
      const data = patch.nodes ?? patch.options ?? ('context' in patch && config.context !== patch.context ? [] : config.nodes ?? config.options);
      if (!model.replace(data ?? [], patch)) return;
      Object.assign(config, patch, { nodes: data });
      // Keep a single dataset even when the caller switches between aliases.
      delete config.options;
      if ('disabled' in patch) disabled = Boolean(config.disabled);
      if ('label' in patch) host.setAttribute('aria-label', config.label ?? 'Tree');
      initialize(patch.value ?? patch.selected);
    },
    destroy
  };
});
