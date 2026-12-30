import { create } from '../core/dom.js';
import { popover } from '../components/popover.js';

export function button(label, variant = 'secondary') {
  const node = create('button', 'nb-button nb-button-sm nb-button-' + variant, label);
  node.type = 'button';
  return node;
}

export function toolbar(root, config, fields, labels, signal, commands) {
  const bar = create('div', 'nb-data-toolbar');
  const opts = config.toolbar || {};
  const format = new Intl.NumberFormat(config.locale).format;
  const syncFilters = [];
  function field(name, node, parent = bar) {
    const label = create('label', 'nb-field', name);
    label.append(node);
    parent.append(label);
  }
  function input(type) {
    const node = create('input', 'nb-input nb-input-sm');
    node.type = type;
    return node;
  }
  function action(text, run) {
    const node = button(text);
    node.addEventListener('click', run, { signal });
    bar.append(node);
    return node;
  }
  let search, composing = false, timer;
  function cancel() { clearTimeout(timer); }
  if (config.search && config.search.enabled !== false) {
    search = input('search');
    search.placeholder = config.search.placeholder ?? labels.search;
    field(labels.search, search);
    function schedule(event) {
      cancel();
      if (composing || event.isComposing) return;
      timer = setTimeout(() => commands.search(search.value), config.search.debounce ?? 250);
    }
    search.addEventListener('compositionstart', () => { composing = true; cancel(); }, { signal });
    search.addEventListener('compositionend', event => { composing = false; schedule(event); }, { signal });
    search.addEventListener('input', schedule, { signal });
    search.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !composing && !event.isComposing) {
        event.preventDefault();
        cancel();
        commands.search(search.value);
      }
    }, { signal });
  }
  for (const col of fields.values()) {
    if (!col.filter) continue;
    const { field: name, title, filter } = col;
    const set = value => commands.filter(name, value);
    if (filter.type === 'select' || filter.type === 'boolean') {
      const select = create('select', 'nb-select nb-select-sm');
      const choices = filter.type === 'select' ? filter.options :
        [{ label: labels.yes, value: true }, { label: labels.no, value: false }];
      select.add(new Option(labels.all, ''));
      choices.forEach((choice, i) => select.add(new Option(choice.label, String(i))));
      field(title, select);
      select.addEventListener('change', () => set(choices[select.selectedIndex - 1]?.value), { signal });
      syncFilters.push(filters => {
        select.selectedIndex = 1 + choices.findIndex(c => c.value === filters[name]);
      });
    } else if (filter.type === 'text') {
      const node = input('text');
      field(title, node);
      node.addEventListener('change', () => set(node.value), { signal });
      syncFilters.push(filters => { node.value = filters[name] ?? ''; });
    } else {
      const min = input(filter.type), max = input(filter.type);
      if (filter.type === 'number') min.step = max.step = 'any';
      else {
        min.min = max.min = '0001-01-01';
        min.max = max.max = '9999-12-31';
      }
      field(title + ' ' + labels.from, min);
      field(title + ' ' + labels.to, max);
      const read = node => node.value === '' ? null : filter.type === 'date' ? node.value : node.valueAsNumber;
      function change() {
        const a = read(min), b = read(max);
        max.setCustomValidity(a != null && b != null && a > b ? labels.range : '');
        if (min.reportValidity() && max.reportValidity()) set({ min: a, max: b });
      }
      for (const node of [min, max]) node.addEventListener('change', change, { signal });
      syncFilters.push(filters => {
        min.value = filters[name]?.min ?? '';
        max.value = filters[name]?.max ?? '';
        max.setCustomValidity('');
      });
    }
  }
  if (syncFilters.length) action(labels.clear, commands.clear);
  if (config.toolbar && opts.refresh !== false) action(labels.refresh, commands.refresh);
  const count = config.selection ? action('', commands.deselect) : null;
  if (count) count.dir = 'auto';
  let panel;
  const toggles = [];
  if (config.toolbar && opts.columns) {
    const trigger = button(labels.columns);
    const list = create('div', 'nb-popover nb-stack');
    list.hidden = true;
    list.setAttribute('role', 'group');
    list.setAttribute('aria-label', labels.columns);
    for (const col of fields.values()) {
      const toggle = create('input', 'nb-checkbox');
      toggle.type = 'checkbox';
      const label = create('label', 'nb-flex');
      label.append(toggle, ' ' + col.title);
      list.append(label);
      toggle.addEventListener('change', () => commands.visible(col.field, toggle.checked), { signal });
      toggles.push([toggle, col]);
    }
    bar.append(trigger, list);
    root.prepend(bar);
    panel = popover.init(trigger, { target: list, placement: 'bottom-end' });
  }
  const custom = opts.content;
  const marker = document.createComment('toolbar');
  if (custom) {
    custom.before(marker);
    bar.append(custom);
  }
  if (bar.childElementCount && !bar.isConnected) root.prepend(bar);
  return {
    cancel,
    query(query, resetSearch, resetFilters) {
      if (resetSearch && search) {
        cancel();
        if (search.value !== query.search) search.value = query.search;
      }
      if (resetFilters) for (const sync of syncFilters) sync(query.filters);
    },
    visibility() {
      const one = toggles.filter(([, col]) => col.visible).length === 1;
      for (const [node, col] of toggles) {
        node.checked = col.visible;
        node.disabled = one && col.visible;
      }
    },
    selection(n) {
      if (!count) return;
      count.textContent = format(n) + ' ' + labels.selected;
      count.disabled = n === 0;
      count.setAttribute('aria-label', count.textContent + ' · ' + labels.clearSelection);
    },
    destroy() {
      cancel();
      panel?.destroy();
      if (custom) {
        if (marker.parentNode) marker.replaceWith(custom);
        else custom.remove();
      }
    }
  };
}
