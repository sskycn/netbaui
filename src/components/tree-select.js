import { create } from '../core/dom.js';
import { button, control, notify } from '../advanced/control.js';
import { panel, requestSlot } from '../advanced/panel.js';
import { selectShell } from '../advanced/select-shell.js';
import { createTree } from './tree.js';

export const createTreeSelect = control('select', (host, config, signal) => {
  const multiple = config.multiple ?? host.multiple;
  let initial = config.value ?? Array.from(host.selectedOptions, item => item.value);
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
  let tree;
  function onChange(value) {
    resolver.cancel();
    const unknown = [...chosen.values()].filter(item => !tree.getPath(item.value).length);
    chosen.clear();
    if (multiple) for (const item of unknown) chosen.set(String(item.value), item);
    for (const id of [value].flat()) add(id, tree.getPath(id));
    display();
    if (!multiple) layer.close();
    notify(host, signal);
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
          if (chosen.has(String(unknown[i]))) add(unknown[i], path);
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
  search.oninput = () => tree.search(search.value);
  search.onkeydown = e => { if (e.key === 'ArrowDown') { e.preventDefault(); tree.focus(); } };
  try {
    tree = createTree(container, { ...config, multiple, checkable: multiple, onChange });
    setValue(initial);
    initial = getValue();
    sync();
  } catch (error) {
    tree?.destroy();
    shell.destroy();
    root.remove();
    throw error;
  }
  return {
    target: trigger, getValue, setValue, open, close: layer.close, sync,
    reset: () => setValue(initial), clear: () => setValue(null),
    update(patch) {
      if ('multiple' in patch && patch.multiple !== multiple) throw new TypeError('Recreate TreeSelect to change multiple');
      if ('checkable' in patch && patch.checkable !== multiple) throw new TypeError('TreeSelect checks follow multiple');
      resolver.cancel();
      tree.update({ ...patch, multiple, checkable: multiple });
      Object.assign(config, patch);
      // The child tree owns the current hierarchy.
      delete config.nodes;
      delete config.options;
      setValue(patch.value);
      initial = getValue();
    },
    destroy() {
      trigger.onclick = null;
      tree.destroy();
      root.replaceChildren();
      root.remove();
      shell.destroy();
      chosen.clear();
    }
  };
});
