import { create, identify, remember } from '../core/dom.js';
import { button, content, notify } from './control.js';
import { panel, requestSlot } from './panel.js';
import { selectShell } from './select-shell.js';

function nativeOptions(select) {
  return Array.from(select.options, option => ({
    label: option.label, value: option.value, disabled: option.matches(':disabled'),
    group: option.closest('optgroup')?.label
  }));
}

export function choices(host, config, signal) {
  const free = host instanceof HTMLInputElement;
  const multiple = !free && (config.multiple ?? host.multiple);
  let editable;
  const locked = () => host.matches(':disabled') || free && host.readOnly;
  const key = value => {
    if (typeof value === 'string' || (typeof value === 'number' && Number.isSafeInteger(value))) return String(value);
    throw new TypeError('Expected a string or safe integer value');
  };
  function normalize(items) {
    const options = new Map();
    function add(raw, group, disabled) {
      if (raw.options) {
        for (const item of raw.options) add(item, raw.label, raw.disabled);
        return;
      }
      const value = config.getValue ? config.getValue(raw) : raw.value;
      const label = String(config.getLabel ? config.getLabel(raw) : raw.label ?? value);
      const id = key(value);
      if (id && !options.has(id)) options.set(id, { id, value, label, group: group ?? raw.group,
        disabled: Boolean(disabled || raw.disabled), raw });
    }
    for (const item of items) add(item);
    return options;
  }
  let source = normalize(config.options ?? (free ? [] : nativeOptions(host)));
  delete config.options;
  let initial = config.value ?? (free ? host.value : Array.from(host.selectedOptions, item => item.value));
  const input = free ? host : create('input', 'nb-input');
  const restore = remember(input, 'role', 'aria-autocomplete', 'aria-activedescendant', 'placeholder');
  const shell = free ? null : selectShell(host, input, multiple, signal);
  const root = create('div', 'nb-combobox');
  const tags = create('div', 'nb-multiselect');
  const popup = create('div', 'nb-popover nb-choice-panel');
  const list = create('div', 'nb-options');
  list.setAttribute('role', 'listbox');
  if (multiple) list.setAttribute('aria-multiselectable', 'true');
  const status = create('div', 'nb-help');
  status.setAttribute('role', 'status');
  const more = button('Load more', () => load(page + 1));
  const retry = button('Retry', () => load(failedPage));
  popup.append(list, status, more, retry);
  const clear = button('×', () => {
    change([...selected.values()].filter(item => item.disabled));
    layer.close();
    input.focus();
  }, 'Clear selection');
  host.after(root);
  if (!free) {
    if (multiple) root.append(tags);
    root.append(input);
  }
  root.append(popup);
  input.setAttribute('role', 'combobox');
  function configure() {
    editable = free || config.searchable || Boolean(config.dataSource);
    list.setAttribute('aria-label', config.listLabel ?? 'Options');
    input.setAttribute('aria-autocomplete', editable ? 'list' : 'none');
    if (config.placeholder != null) input.placeholder = config.placeholder;
    if (!free) {
      input.readOnly = !editable;
      if (config.clearable) root.insertBefore(clear, popup);
      else clear.remove();
    }
  }
  configure();
  const request = requestSlot(signal);
  const resolver = requestSlot(signal);
  const results = new Map();
  let selected = new Map(), visible = [], index = -1;
  let search = '', page = 0, failedPage = 0, hasMore = false, busy = false, timer, composing = false;
  const layer = panel(input, popup, signal, () => {
    clearTimeout(timer);
    request.cancel();
    busy = false;
    input.removeAttribute('aria-activedescendant');
    if (!free) display();
  });
  input.setAttribute('aria-controls', identify(list));

  function getValue() {
    if (free) return host.value;
    const values = Array.from(selected.values(), item => item.value);
    return multiple ? values : values[0] ?? null;
  }
  function display() {
    if (free) return;
    const items = [...selected.values()];
    shell.write(items);
    if (!layer.active()) input.value = multiple ? '' : items[0]?.label ?? '';
    input.placeholder = config.placeholder ?? 'Choose…';
    input.disabled = locked();
    clear.disabled = input.disabled || !items.some(item => !item.disabled);
    tags.replaceChildren();
    if (!multiple) return;
    const count = config.maxTags ?? items.length;
    for (const item of items.slice(0, count)) {
      const tag = create('span', 'nb-tag', item.label);
      const remove = button('×', () => { choose(item); input.focus(); }, 'Remove ' + item.label);
      remove.disabled = item.disabled || input.disabled;
      tag.append(remove);
      tags.append(tag);
    }
    if (items.length > count) tags.append(create('span', 'nb-tag', '+' + (items.length - count)));
  }
  function assign(value, preserve = false) {
    if (free) { input.value = value ?? ''; return; }
    resolver.cancel();
    const values = value == null ? [] : [value].flat();
    const next = new Map();
    const missing = [];
    for (const value of values) {
      if (value === '') continue;
      const id = key(value);
      const item = source.get(id) ?? results.get(id) ?? selected.get(id);
      if (item && (!item.unresolved || !config.resolveValues)) next.set(id, item);
      else if (config.dataSource || config.resolveValues || preserve) {
        next.set(id, { id, value, label: id, unresolved: true });
        missing.push(value);
      }
      if (!multiple && next.size) break;
    }
    selected = next;
    display();
    if (missing.length && config.resolveValues) resolver.run(
      context => config.resolveValues(missing, context),
      (items, current) => {
        const resolved = normalize(items);
        if (!current()) return;
        for (const [id, item] of resolved) if (selected.get(id)?.unresolved) selected.set(id, item);
        display();
      }, () => {}
    );
  }
  function change(items) {
    if (locked()) return;
    const next = new Map(items.map(item => [item.id, item]));
    if (next.size === selected.size && [...next.keys()].every(id => selected.has(id))) return;
    resolver.cancel();
    selected = next;
    display();
    notify(host, signal);
    if (signal.aborted || selected !== next) return;
    if (config.render) return render();
    // Selection does not change the result list. Keep its nodes and scroll position.
    for (let i = 0; i < visible.length; i++) paint(list.children[i], visible[i], true);
    activate(-1);
  }
  function choose(item) {
    if (!item || item.disabled || selected.get(item.id)?.disabled || locked()) return;
    if (free) {
      layer.close();
      if (input.value !== item.label) {
        input.value = item.label;
        committing = true;
        try { notify(host, signal); } finally { committing = false; }
      }
      return;
    }
    if (!multiple) {
      change([item]);
      layer.close();
    } else if (selected.has(item.id)) change([...selected.values()].filter(x => x.id !== item.id));
    else if (selected.size < (config.maxSelections ?? Infinity)) change([...selected.values(), item]);
  }
  function activate(next) {
    if (index >= 0) list.children[index]?.removeAttribute('data-active');
    index = next;
    const option = list.children[index];
    if (!option) { input.removeAttribute('aria-activedescendant'); return; }
    option.dataset.active = '';
    input.setAttribute('aria-activedescendant', option.id);
    option.scrollIntoView({ block: 'nearest' });
  }
  function paint(option, item, mounted = false) {
    const checked = selected.has(item.id);
    const disabled = item.disabled || (!checked && multiple && selected.size >= config.maxSelections);
    if (!mounted || option.getAttribute('aria-disabled') !== String(disabled)) option.setAttribute('aria-disabled', String(disabled));
    if (mounted && option.getAttribute('aria-selected') === String(checked)) return;
    option.setAttribute('aria-selected', String(checked));
    if (checked) {
      const mark = create('span', '', ' ✓');
      mark.setAttribute('aria-hidden', 'true');
      option.append(mark);
    } else if (mounted) option.lastChild.remove();
  }
  function render() {
    const items = visible = [...results.values()];
    const fragment = document.createDocumentFragment();
    for (const item of visible) {
      const option = create('div', 'nb-option');
      option.setAttribute('role', 'option');
      identify(option);
      if (item.group) option.append(create('small', 'nb-secondary', item.group + ' · '));
      const text = create('span', '');
      const output = config.render?.(item.raw) ?? item.label;
      if (signal.aborted || items !== visible) return;
      content(text, output);
      option.append(text);
      paint(option, item);
      option.onclick = () => { choose(selected.get(item.id) ?? item); input.focus(); };
      fragment.append(option);
    }
    list.replaceChildren(fragment);
    activate(-1);
    more.hidden = !hasMore || busy || Boolean(failedPage);
    retry.hidden = !failedPage;
    status.textContent = busy ? 'Loading…' : failedPage ? 'Loading failed' :
      search.length < (config.minLength ?? 0) ? 'Type more characters' :
      visible.length ? visible.length + ' options' : 'No matches';
  }
  function load(number) {
    if (busy || !layer.active() || (number > 1 && !hasMore)) return;
    failedPage = 0;
    const pageSize = config.pageSize ?? (config.dataSource ? 20 : 50);
    const limit = config.maxResults ?? 500;
    if (!config.dataSource) return localResults(number, pageSize);
    return remoteResults(number, pageSize, limit);
  }
  function localResults(number, pageSize) {
    const term = search.toLowerCase();
    const end = number * pageSize;
    results.clear();
    hasMore = false;
    for (const item of source.values()) {
      if (term && !item.label.toLowerCase().includes(term)) continue;
      if (results.size >= end) { hasMore = true; break; }
      results.set(item.id, item);
    }
    page = number;
    render();
  }
  function remoteResults(number, pageSize, limit) {
    busy = true;
    render();
    const query = { search, page: number, pageSize };
    return request.run(context => config.dataSource(query, context), (response, current) => {
      const items = normalize(response.options);
      if (!current()) return;
      for (const [id, item] of items) {
        if (results.size >= limit) break;
        if (!results.has(id)) results.set(id, item);
        if (selected.has(id)) selected.set(id, item);
      }
      hasMore = results.size < limit && (response.total == null ?
        response.options.length >= pageSize : number * pageSize < response.total);
      page = number;
      busy = false;
      display();
      render();
    }, () => { busy = false; failedPage = number; render(); });
  }
  function query(value, wait = false) {
    if (wait && search === value && (busy || page)) return;
    request.cancel();
    clearTimeout(timer);
    search = value;
    results.clear();
    busy = hasMore = false;
    failedPage = page = 0;
    if (value.length < (config.minLength ?? 0)) return render();
    if (wait && config.dataSource && config.debounce !== 0) {
      busy = true;
      render();
      timer = setTimeout(() => { busy = false; load(1); }, config.debounce ?? 200);
    } else return load(1);
  }
  function open(typing = false) {
    if (locked() || composing || !layer.open()) return;
    popup.style.width = Math.max(220, input.getBoundingClientRect().width) + 'px';
    if (!free && !typing && editable) input.value = '';
    if (!typing) query(free ? input.value : '');
  }
  let committing = false;
  input.addEventListener('blur', event => {
    if (event.relatedTarget && !root.contains(event.relatedTarget)) layer.close('tab');
  }, { signal });
  input.addEventListener('click', () => open(), { signal });
  input.addEventListener('compositionstart', () => {
    composing = true;
    busy = false;
    clearTimeout(timer);
    request.cancel();
  }, { signal });
  function typed(event) {
    if (composing || event.isComposing || committing) return;
    open(true);
    query(input.value, true);
  }
  input.addEventListener('compositionend', event => { composing = false; typed(event); }, { signal });
  input.addEventListener('input', typed, { signal });
  input.addEventListener('keydown', event => {
    if (event.isComposing || composing || locked()) return;
    const key = event.key;
    if (key === 'Tab') { if (!hasMore && !failedPage) layer.close('tab'); return; }
    if (key === 'Backspace' && multiple && !input.value) {
      const item = [...selected.values()].reverse().find(item => !item.disabled);
      if (item) choose(item);
      return;
    }
    if (!editable && !layer.active() && (key === 'Enter' || key === ' ')) {
      event.preventDefault();
      open();
      return;
    }
    if (key === 'Enter' && layer.active()) {
      event.preventDefault();
      choose(visible[index]);
      return;
    }
    if (!['ArrowDown','ArrowUp','Home','End'].includes(key) || (editable && ['Home','End'].includes(key))) return;
    event.preventDefault();
    open();
    const direction = ['ArrowUp','End'].includes(key) ? -1 : 1;
    let next = key === 'Home' ? -1 : key === 'End' || index < 0 && direction < 0 ? visible.length : index;
    do { next += direction; } while (list.children[next]?.getAttribute('aria-disabled') === 'true');
    if (visible[next]) activate(next);
  }, { signal });
  list.onmousedown = event => event.preventDefault();
  function setValue(value) {
    layer.close('tab');
    request.cancel();
    clearTimeout(timer);
    assign(value);
  }
  try {
    assign(initial);
  } catch (error) {
    shell?.destroy();
    root.remove();
    restore();
    throw error;
  }
  initial = getValue();
  return {
    target: input, getValue, setValue, clear: () => setValue(null), reset: () => setValue(initial),
    open: () => { input.focus(); open(); }, close: layer.close,
    loadMore: () => load(page + 1), retry: () => failedPage && load(failedPage),
    sync() {
      if (host.matches(':disabled')) { layer.close('tab'); resolver.cancel(); }
      display();
    },
    update(patch) {
      if ('multiple' in patch && patch.multiple !== multiple) throw new TypeError('Recreate Select to change multiple');
      const changed = ('context' in patch && patch.context !== config.context) ||
        ('dataSource' in patch && patch.dataSource !== config.dataSource);
      const value = getValue();
      layer.close('tab');
      request.cancel();
      resolver.cancel();
      results.clear();
      visible = [];
      list.replaceChildren();
      Object.assign(config, patch);
      configure();
      if (patch.options || changed) {
        source = normalize(patch.options ?? []);
        delete config.options;
      }
      if (changed) { selected.clear(); initial = patch.value ?? null; }
      assign('value' in patch ? patch.value : changed ? null : value, true);
    },
    destroy() {
      clearTimeout(timer);
      shell?.destroy();
      root.remove();
      if (!free) input.remove();
      restore();
      visible = [];
      selected.clear();
      results.clear();
      source.clear();
    }
  };
}
