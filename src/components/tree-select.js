import { create, remember } from '../core/dom.js';
import { childrenLoaded } from '../advanced/forest.js';
import { button, control, notify } from '../advanced/control.js';
import { panel, requestSlot } from '../advanced/panel.js';
import { selectShell } from '../advanced/select-shell.js';
import { createTree } from './tree.js';

export const createTreeSelect = control('select', (host, config, signal) => {
  const multiple = config.multiple ?? host.multiple;
  let initial = config.value ?? config.selected ?? Array.from(host.selectedOptions, item => item.value);
  const root = create('div', 'nb-tree-select');
  const trigger = button('', () => layer.active() ? layer.close() : open());
  trigger.setAttribute('aria-haspopup', 'tree');
  const clear = button('×', () => {
    const changed = chosen.size;
    setValue(null);
    if (changed) notify(host, signal);
    trigger.focus();
  }, 'Clear selection');
  const popup = create('div','nb-popover nb-choice-panel');
  const search = create('input','nb-input');
  search.placeholder = 'Search tree';
  search.setAttribute('aria-label', 'Search tree');
  const container = create('div','');
  popup.append(search, container);
  root.append(trigger, clear, popup);
  const shell = selectShell(host, trigger, multiple, signal);
  const name = trigger.getAttribute('aria-label');
  host.after(root);
  const layer = panel(trigger, popup, signal);
  const resolver = requestSlot(signal);
  const chosen = new Map();
  let tree, restoreDisabled, disabled;
  function collect(keepUnknown) {
    const ids = tree.getValues();
    const selected = new Set(ids.map(String));
    for (const [key, item] of chosen) {
      if (!selected.has(key) && (!keepUnknown || tree.getPath(item.value).length)) chosen.delete(key);
    }
    for (const id of ids) add(id, tree.getPath(id));
    display();
  }
  function onChange() {
    resolver.cancel();
    collect(multiple);
    if (!multiple) layer.close();
    notify(host, signal);
  }
  function loaded() {
    if (!chosen.size) return;
    tree.setValue(getValue());
    collect(true);
  }
  function add(value, path) {
    chosen.set(String(value), { value: path.at(-1)?.id ?? value,
      label: path.length ? path.map(node => node.label).join(' / ') : String(value) });
  }
  function display() {
    const items = [...chosen.values()];
    shell.write(items);
    trigger.textContent = items.map(item => item.label).join(', ') || config.placeholder || 'Choose…';
    trigger.setAttribute('aria-label', name + ' · ' + trigger.textContent);
    clear.disabled = !items.length || trigger.disabled;
  }
  function getValue() {
    const items = [...chosen.values()].map(item => item.value);
    return multiple ? items : items[0] ?? null;
  }
  function setValue(value) {
    layer.close('tab');
    resolver.cancel();
    chosen.clear();
    tree.setValue(value);
    for (const id of tree.getValues()) add(id, tree.getPath(id));
    const unknown = (value == null ? [] : [value].flat()).filter(id => !tree.getPath(id).length);
    if (config.resolvePath && unknown.length) {
      for (const id of unknown) if (multiple || !chosen.size) add(id, []);
      resolver.run(context => Promise.all(unknown.map(id => config.resolvePath(id, context))), paths => {
        paths.forEach((path, i) => {
          if (chosen.has(String(unknown[i])) && !tree.getPath(unknown[i]).length) add(unknown[i], path);
        });
        display();
      }, () => {});
    }
    display();
  }
  function open() {
    if (!layer.open()) return;
    search.value = '';
    tree.search('');
    search.focus();
  }
  function sync() {
    shell.sync();
    trigger.disabled = host.matches(':disabled');
    if (trigger.disabled) { layer.close('tab'); resolver.cancel(); }
    tree.setDisabled(trigger.disabled);
    clear.disabled = trigger.disabled || !chosen.size;
  }
  function setDisabled(value) {
    restoreDisabled ??= remember(host, 'disabled');
    host.disabled = disabled = Boolean(value);
    sync();
  }
  search.oninput = () => tree.search(search.value);
  search.onkeydown = e => { if (e.key === 'ArrowDown') { e.preventDefault(); tree.focus(); } };
  try {
    tree = createTree(container, { ...config, multiple, checkable: multiple, onChange, [childrenLoaded]: loaded });
    setValue(initial);
    initial = getValue();
    if (config.disabled) setDisabled(true);
    else sync();
  } catch (error) {
    restoreDisabled?.();
    tree?.destroy();
    shell.destroy();
    root.remove();
    throw error;
  }
  return {
    target: trigger, getValue, setValue, setDisabled, open, close: layer.close, sync,
    reset: () => setValue(initial), clear: () => setValue(null),
    update(patch) {
      if ('multiple' in patch && patch.multiple !== multiple) throw new TypeError('Recreate TreeSelect to change multiple');
      if ('checkable' in patch && patch.checkable !== multiple) throw new TypeError('TreeSelect checks follow multiple');
      if ('disabled' in patch && Object.keys(patch).length === 1) return setDisabled(patch.disabled);
      resolver.cancel();
      tree.update({ ...patch, multiple, checkable: multiple, onChange });
      Object.assign(config, patch);
      // The child tree owns the current hierarchy.
      delete config.nodes;
      delete config.options;
      setValue(patch.value ?? patch.selected);
      initial = getValue();
      if ('disabled' in patch) setDisabled(patch.disabled);
      else sync();
    },
    destroy() {
      trigger.onclick = null;
      tree.destroy();
      root.replaceChildren();
      root.remove();
      shell.destroy();
      if (host.disabled === disabled) restoreDisabled?.();
      chosen.clear();
    }
  };
});
