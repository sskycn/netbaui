import { addClass, create, focus, identify, remember } from '../core/dom.js';
import { dropdown } from '../components/dropdown.js';
import { button } from './controls.js';
import { loading } from '../components/loading.js';

export { button };

function check(label, single = false) {
  const node = create('input', single ? 'nb-radio' : 'nb-checkbox');
  node.type = single ? 'radio' : 'checkbox';
  node.setAttribute('aria-label', label);
  return node;
}

export function tableView(table, config, fields, selection, labels, signal, onSort, onSelect, retry) {
  const { rowNumbers, sticky, maxHeight, locale } = config;
  const actions = config.actions;
  const format = new Intl.NumberFormat(locale).format;
  const original = [...table.childNodes];
  const restore = remember(table, 'aria-busy');
  const root = create('div', 'nb-datatable');
  const shared = table.parentElement.matches('.nb-table-scroll') && table.parentElement.childElementCount === 1;
  const scroll = shared ? table.parentElement : create('div', 'nb-table-scroll');
  const resetScroll = remember(scroll, 'style', 'role', 'aria-label', 'tabindex');
  const title = config.caption || table.caption?.textContent.trim() || table.getAttribute('aria-label') || labels.table;
  const caption = create('caption', '', title);
  const head = create('thead', '');
  const row = head.insertRow();
  const body = create('tbody', '');
  const status = create('div', 'nb-data-status');
  status.setAttribute('role', 'status');
  const anchor = shared ? scroll : table;
  anchor.before(root);
  root.append(scroll, status);
  if (!shared) scroll.append(table);
  scroll.tabIndex = 0;
  scroll.setAttribute('role', 'region');
  if (!scroll.hasAttribute('aria-label')) scroll.setAttribute('aria-label', caption.textContent);
  if (maxHeight) scroll.style.maxHeight = maxHeight;
  // A scrollTop write can force layout. Only reset a viewport that has moved.
  let moved = shared;
  scroll.addEventListener('scroll', () => { moved = scroll.scrollTop !== 0; }, { signal, passive: true });
  function resetPosition() {
    if (moved) scroll.scrollTop = 0;
    moved = false;
  }
  const removeClass = addClass(table, 'nb-table');
  table.replaceChildren(caption, head, body);
  if (sticky) head.classList.add('nb-sticky');
  const headers = new Map();
  const radioGroup = 'row-' + identify(root);
  function header(text) {
    const th = create('th', '', text);
    th.scope = 'col';
    row.append(th);
    return th;
  }
  let all;
  if (selection) {
    const th = header();
    if (selection.mode === 'multiple') {
      all = check(labels.selectPage);
      th.append(all);
      all.addEventListener('change', () => onSelect(null, all.checked), { signal });
    } else th.textContent = labels.select;
  }
  if (rowNumbers) header(labels.number);
  for (const col of fields.values()) {
    const th = header();
    headers.set(col.field, th);
    if (col.width) th.style.width = col.width;
    if (col.minWidth) th.style.minWidth = col.minWidth;
    if (col.align) th.style.textAlign = col.align;
    if (col.sortable) {
      const btn = button(col.title, 'ghost');
      btn.addEventListener('click', () => onSort(col.field), { signal });
      th.append(btn);
    } else th.textContent = col.title;
  }
  if (actions !== undefined && actions.length) header(labels.actions);
  function headings(sort) {
    for (const [field, th] of headers) {
      th.hidden = !fields.get(field).visible;
      if (sort?.field === field) th.setAttribute('aria-sort', sort.direction === 'asc' ? 'ascending' : 'descending');
      else th.removeAttribute('aria-sort');
    }
  }
  const span = () => [...row.cells].filter(th => !th.hidden).length;
  const callbacks = new WeakMap();
  let entries = [], cleanup = [], retryButton;
  function sync(selected) {
    let enabled = 0, checked = 0;
    for (const { input, key } of entries) {
      if (!input || input.disabled) continue;
      input.checked = selected.has(key);
      enabled++;
      if (input.checked) checked++;
    }
    if (all) {
      all.checked = enabled > 0 && checked === enabled;
      all.indeterminate = checked > 0 && checked < enabled;
      all.disabled = !enabled;
    }
  }
  function dispose(fn) {
    try { fn(); } catch (error) { console.error('Cell cleanup failed', error); }
  }
  function clear() {
    // Retire the old callbacks before running them. A callback can synchronously
    // start another render, which then owns the body and its own cleanup list.
    const previous = cleanup;
    const current = cleanup = [];
    const valid = () => current === cleanup;
    const active = body.contains(document.activeElement);
    entries = [];
    retryButton = null;
    table.removeAttribute('aria-busy');
    for (const fn of previous) dispose(fn);
    if (valid()) body.replaceChildren();
    if (valid() && active && !signal.aborted) focus(scroll);
    function onCleanup(fn) {
      if (typeof fn !== 'function') throw new TypeError('Expected cleanup callback');
      if (valid()) current.push(fn);
      else dispose(fn);
    }
    return { valid, onCleanup };
  }
  function content(cell, output) {
    if (output instanceof Node) cell.append(output);
    else cell.textContent = output == null ? labels.missing : String(output);
  }
  function render(rows, first, keyOf, selected) {
    const { valid, onCleanup } = clear();
    if (!valid()) return;
    const fragment = document.createDocumentFragment();
    const menus = [];
    for (const [index, record] of rows.entries()) {
      const tr = create('tr', '');
      const key = keyOf?.(record);
      if (!valid()) return;
      const entry = { record, key };
      entries.push(entry);
      if (selection) {
        const single = selection.mode === 'single';
        const input = check(labels.select + ' ' + key, single);
        if (single) {
          input.name = radioGroup;
          // Keep native radio navigation without submitting a generated name.
          input.setAttribute('form', root.id);
        }
        input.disabled = !!selection.disabled?.(record);
        if (!valid()) return;
        entry.input = input;
        tr.insertCell().append(input);
      }
      if (rowNumbers) tr.insertCell().textContent = format(first + index);
      for (const col of fields.values()) {
        if (!col.visible) continue;
        const cell = tr.insertCell();
        if (col.align) cell.style.textAlign = col.align;
        const value = col.value(record);
        if (!valid()) return;
        if (col.render) {
          const output = col.render(value, record, onCleanup);
          if (!valid()) return;
          content(cell, output);
        } else {
          const text = col.format ? col.format(value, record) : typeof value === 'number' ? format(value) : value;
          cell.textContent = text == null ? labels.missing : String(text);
        }
        if (!valid()) return;
      }
      if (actions !== undefined && actions.length) {
        const cell = tr.insertCell();
        const available = actions.filter(action => !action.visible || action.visible(record));
        if (available.length) {
          // A single midline ellipsis cannot wrap between dots in a narrow column.
          const trigger = button('⋯');
          trigger.setAttribute('aria-label', labels.actions + ' ' + (key ?? first + index));
          const target = create('div', 'nb-dropdown');
          target.hidden = true;
          for (const action of available) {
            const item = button(action.label, action.variant ?? 'ghost');
            callbacks.set(item, action.onClick);
            item.setAttribute('role', 'menuitem');
            item.disabled = !!action.disabled?.(record);
            const name = typeof action.ariaLabel === 'function' ? action.ariaLabel(record) : action.ariaLabel;
            if (name) item.setAttribute('aria-label', name);
            target.append(item);
          }
          trigger.disabled = !target.querySelector(':enabled');
          cell.append(trigger, target);
          menus.push([trigger, target]);
        }
      }
      if (!valid()) return;
      fragment.append(tr);
    }
    body.append(fragment);
    if (!valid()) return;
    for (const [trigger, target] of menus) {
      const menu = dropdown.init(trigger, { target, placement: 'bottom-end' });
      onCleanup(menu.destroy);
    }
    sync(selected);
    resetPosition();
  }

  body.addEventListener('change', event => {
    const entry = entries[event.target.closest('tr')?.sectionRowIndex];
    if (entry?.input === event.target && !entry.input.disabled) onSelect(entry.key, entry.input.checked);
  }, { signal });
  body.addEventListener('click', event => {
    const btn = event.target.closest('button');
    if (!btn || btn.disabled) return;
    if (btn === retryButton) return retry();
    const entry = entries[btn.closest('tr')?.sectionRowIndex];
    if (entry) callbacks.get(btn)?.(entry.record, btn);
  }, { signal });

  function message(state, query) {
    const { valid, onCleanup } = clear();
    if (!valid()) return;
    sync(new Set());
    const cell = body.insertRow().insertCell();
    cell.colSpan = span();
    const message = create('div', 'nb-data-message');
    cell.append(message);
    // Match the visible scrollport even if the table is wider. Avoid size
    // containment on the whole table, which is costly during frequent updates.
    const observer = new ResizeObserver(([entry]) => {
      message.style.maxInlineSize = entry.contentRect.width + 'px';
    });
    observer.observe(scroll);
    onCleanup(() => observer.disconnect());
    resetPosition();
    if (state === 'loading' || state === 'refreshing') {
      table.setAttribute('aria-busy', 'true');
      status.textContent = '';
      onCleanup(loading.show(message, { text: labels[state] }).hide);
      return;
    }
    if (state !== 'error' && config.renderEmpty) {
      const output = config.renderEmpty(state, query, onCleanup);
      if (!valid()) return;
      content(message, output);
    } else message.textContent = labels[state];
    if (!valid()) return;
    status.textContent = labels[state];
    if (state === 'error' && config.retry !== false) {
      retryButton = button(labels.retry);
      message.append(' ', retryButton);
    }
  }
  return {
    root, scroll, headings, render, message, sync,
    announce(total) { status.textContent = format(total) + ' ' + labels.records; },
    resize() { if (!entries.length && body.rows.length) body.rows[0].cells[0].colSpan = span(); },
    destroy() {
      clear();
      table.replaceChildren(...original);
      removeClass();
      restore();
      resetScroll();
      if (root.parentNode) root.replaceWith(anchor);
      else anchor.remove();
    }
  };
}
