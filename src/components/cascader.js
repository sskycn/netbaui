import { create } from '../core/dom.js';
import { branch, forest } from '../advanced/forest.js';
import { button, control, notify } from '../advanced/control.js';
import { selectShell } from '../advanced/select-shell.js';

export const createCascader = control('select', (host, config, signal) => {
  const model = forest(config, signal, render);
  let initial = config.value ?? Array.from(host.selectedOptions, item => item.value);
  let path = [];
  let revision = 0;
  const root = create('div','nb-cascader');
  const first = create('select','nb-select');
  const shell = selectShell(host, first, true, signal);
  const name = first.getAttribute('aria-label');
  const status = create('span','nb-help');
  status.setAttribute('role','status');
  const clear = button('×', () => { pick(0, null); first.focus(); }, 'Clear path');
  host.after(root);
  function committed() {
    return config.leafOnly !== false && path.length && branch(path.at(-1)) ? [] : path;
  }
  const getValue = () => committed().map(node => node.id);
  function render() {
    if (signal.aborted) return;
    const levels = [];
    const focus = Array.from(root.children).indexOf(document.activeElement);
    for (let level = 0; level <= path.length; level++) {
      const items = level ? path[level - 1].children : model.roots;
      if (!items.length && level) break;
      const select = level ? create('select','nb-select') : first;
      select.setAttribute('aria-label', name + ' · ' + (level + 1));
      select.replaceChildren(new Option(config.placeholder || 'Choose…',''));
      for (const node of items) {
        const option = new Option(node.label, node.key);
        option.disabled = node.disabled;
        select.append(option);
      }
      select.selectedIndex = items.indexOf(path[level]) + 1;
      select.disabled = host.matches(':disabled');
      select.onchange = () => pick(level, items[select.selectedIndex - 1]);
      levels.push(select);
    }
    const last = path.at(-1);
    status.textContent = path.map(node => node.label).join(' / ') + (model.busy(last) ? ' · Loading…' : '');
    clear.disabled = first.disabled || !path.length;
    root.replaceChildren(...levels, clear, status);
    if (last?.error) root.append(button('Retry', () => loadChoice(last)));
    shell.write(committed().map(node => ({ value: node.id, label: node.label })));
    if (focus >= 0) levels[focus]?.focus();
  }
  function changed(previous) {
    const next = getValue();
    if (previous.length !== next.length || previous.some((value, i) => next[i] !== value)) notify(host, signal);
  }
  async function loadChoice(node) {
    const version = revision;
    const previous = getValue();
    if (await model.load(node) && revision === version && !signal.aborted) changed(previous);
  }
  function pick(level, node) {
    const previous = getValue();
    revision++;
    model.cancelAll();
    path = path.slice(0, level);
    if (node && !node.disabled) path.push(node);
    render();
    changed(previous);
    if (node?.lazy && path.at(-1) === node) loadChoice(node);
  }
  function setValue(values) {
    const version = ++revision;
    model.cancelAll();
    if (signal.aborted || version !== revision) return false;
    path = [];
    const ids = Array.isArray(values) ? values : [];
    function descend(items) {
      while (path.length < ids.length) {
        const key = String(ids[path.length]);
        const node = items.find(item => item.key === key);
        if (!node || node.disabled) break;
        path.push(node);
        if (node.lazy && !host.matches(':disabled')) {
          return model.load(node).then(ok => {
            if (!ok || signal.aborted || version !== revision) return false;
            return descend(node.children);
          });
        }
        items = node.children;
      }
      render();
      return path.length === ids.length;
    }
    return descend(model.roots);
  }
  setValue(initial);
  return {
    target: first, getValue, setValue,
    validate: () => !model.busy(path.at(-1)) || 'Wait for the path to finish loading.', clear: () => setValue([]), reset: () => setValue(initial),
    sync({ cancelPending = false } = {}) {
      if (cancelPending && model.busy(path.at(-1))) path = committed();
      if (cancelPending || host.matches(':disabled')) { revision++; model.cancelAll(); }
      render();
    },
    update(patch) {
      if (!model.replace(patch.options ?? [], patch)) return false;
      Object.assign(config, patch);
      delete config.nodes;
      delete config.options;
      initial = patch.value ?? [];
      return setValue(initial);
    },
    destroy() {
      first.onchange = null;
      root.replaceChildren();
      root.remove();
      shell.destroy();
      model.nodes.clear();
      model.roots.length = path.length = 0;
    }
  };
});
