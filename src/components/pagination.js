import { addClass, create, emit, focus, options, registry, remember } from '../core/dom.js';
import { integer, pageOptions, pages } from '../data/query.js';

const defaults = {
  pagination: 'Pagination', first: 'First page', previous: 'Previous page', next: 'Next page',
  last: 'Last page', page: 'Page', total: 'of', pageSize: 'Rows per page', jump: 'Go to page'
};

export const createPagination = registry('*', (host, config, signal) => {
  const initial = pageOptions(config);
  const labels = { ...defaults, ...config.labels };
  const format = new Intl.NumberFormat(config.locale).format;
  const cursor = initial.mode === 'cursor';
  let size = initial.pageSize, total = cursor ? 0 : config.total ?? 0;
  function flag(value) {
    if (typeof value !== 'boolean') throw new TypeError('Expected cursor availability');
    return value;
  }
  let hasPrevious = cursor && flag(config.hasPrevious ?? false);
  let hasNext = cursor && flag(config.hasNext ?? false);
  let count = pages(total, size), page = cursor ? 1 : Math.min(initial.page, count);
  if (config.onChange != null && typeof config.onChange !== 'function') throw new TypeError('Invalid onChange');
  const original = [...host.childNodes];
  const restore = remember(host, 'aria-label');
  const nav = host.matches('nav') ? host : create('nav', '');
  host.replaceChildren();
  if (host !== nav) host.append(nav);
  const removeClass = addClass(nav, 'nb-pagination');
  if (!nav.hasAttribute('aria-label')) nav.setAttribute('aria-label', labels.pagination);

  function button(text, label, action) {
    const btn = create('button', 'nb-button nb-button-sm', text);
    btn.type = 'button';
    btn.setAttribute('aria-label', label);
    btn.dataset.page = action;
    return btn;
  }
  const controls = create('div', 'nb-page-buttons');
  const prev = button(cursor ? labels.previous : '‹', labels.previous, 'previous');
  const next = button(cursor ? labels.next : '›', labels.next, 'next');
  let summary, first, last, numbers, jump;
  if (cursor) {
    controls.tabIndex = -1;
    controls.append(prev, next);
  } else {
    summary = create('span', 'nb-secondary');
    summary.dir = 'auto';
    first = button('«', labels.first, 'first');
    last = button('»', labels.last, 'last');
    numbers = create('span', '');
    controls.append(first, prev, numbers, next, last);
    nav.append(summary);
  }
  nav.append(controls);
  const sizes = create('select', 'nb-select nb-select-sm');
  function field(name, control) {
    const label = create('label', '', name);
    label.append(control);
    nav.append(label);
  }
  if (initial.pageSizes.length) field(labels.pageSize, sizes);
  if (!cursor && config.jump) {
    jump = create('input', 'nb-input nb-input-sm');
    jump.type = 'number';
    jump.min = 1;
    field(labels.jump, jump);
  }

  let preferred;
  function render() {
    if (sizes.value !== String(size)) {
      const values = [...new Set([...initial.pageSizes, size])].sort((a, b) => a - b);
      sizes.replaceChildren(...values.map(n => new Option(format(n), n)));
      sizes.value = size;
    }
    if (cursor) {
      const active = document.activeElement;
      if (active === prev || active === next) preferred = active;
      prev.disabled = !hasPrevious;
      next.disabled = !hasNext;
      if (active === controls || active === prev || active === next) {
        focus(preferred && !preferred.disabled ? preferred : hasPrevious ? prev : hasNext ? next : controls);
      }
      return;
    }
    const active = document.activeElement;
    const recover = controls.contains(active);
    const start = total ? (page - 1) * size + 1 : 0;
    const range = create('bdi', '', format(start) + '–' + format(Math.min(total, page * size)));
    range.dir = 'ltr';
    summary.replaceChildren(range, ' ' + labels.total + ' ' + format(total));
    first.disabled = prev.disabled = page === 1;
    last.disabled = next.disabled = page === count;
    const choices = new Set([1, count]);
    for (let i = -1; i <= 1; i++) if (page + i > 0 && page + i <= count) choices.add(page + i);
    if (count <= 5) for (let i = 1; i <= count; i++) choices.add(i);
    let previous = 0, current;
    numbers.replaceChildren();
    for (const n of [...choices].sort((a, b) => a - b)) {
      if (n > previous + 1) numbers.append(create('span', '', '…'));
      const item = button(format(n), labels.page + ' ' + format(n), n);
      if (page === n) {
        current = item;
        item.setAttribute('aria-current', 'page');
        item.classList.add('nb-button-primary');
      }
      numbers.append(item);
      previous = n;
    }
    if (recover && (!active.isConnected || active.disabled)) focus(current);
    if (jump) {
      jump.max = count;
      jump.value = page;
      jump.disabled = count === 1;
    }
  }

  const getState = () => Object.freeze(cursor ? { mode: 'cursor', pageSize: size, hasPrevious, hasNext } :
    { page, pageSize: size, total, pageCount: count });
  let revision = 0;
  function notify(name, source, direction) {
    const current = revision;
    const detail = Object.freeze({ ...getState(), source, ...(direction && { direction }) });
    emit(host, name, detail);
    if (!signal.aborted && current === revision) config.onChange?.(detail);
  }
  function update(patch, source = 'api') {
    if (signal.aborted) return false;
    options(patch);
    const newSize = patch.pageSize === undefined ? size : integer(patch.pageSize);
    const changedSize = size !== newSize;
    let moved = false;
    if (cursor) {
      const previous = flag(patch.hasPrevious ?? (!changedSize && hasPrevious));
      const next = flag(patch.hasNext ?? (!changedSize && hasNext));
      if (!changedSize && previous === hasPrevious && next === hasNext) return false;
      hasPrevious = previous;
      hasNext = next;
    } else {
      const newTotal = patch.total === undefined ? total : integer(patch.total, 0);
      const max = pages(newTotal, newSize);
      const requested = patch.page === undefined ? (changedSize ? 1 : page) : integer(patch.page, Number.MIN_SAFE_INTEGER);
      const target = Math.max(1, Math.min(max, requested));
      moved = page !== target;
      if (!moved && !changedSize && total === newTotal) return false;
      total = newTotal;
      page = target;
      count = max;
    }
    const current = ++revision;
    size = newSize;
    render();
    if (!signal.aborted && current === revision && source !== 'sync' && (changedSize || moved)) {
      notify(changedSize ? 'pagesizechange' : 'pagechange', source);
    }
    return true;
  }
  controls.addEventListener('click', event => {
    const target = event.target.closest('button');
    if (!target || target.disabled) return;
    const id = target.dataset.page;
    if (cursor) return notify('pagechange', 'user', id);
    if (id) update({ page: ({ first: 1, previous: page - 1, next: page + 1, last: count })[id] ?? Number(id) }, 'user');
  }, { signal });
  sizes.addEventListener('change', () => update({ pageSize: Number(sizes.value) }, 'user'), { signal });
  function go() {
    if (Number.isSafeInteger(jump.valueAsNumber)) update({ page: jump.valueAsNumber }, 'user');
    jump.value = page;
  }
  jump?.addEventListener('change', go, { signal });
  jump?.addEventListener('keydown', event => {
    if (event.key === 'Enter') { event.preventDefault(); go(); }
  }, { signal });
  render();
  return {
    getState, update: (patch, { silent = false } = {}) => update(patch, silent ? 'sync' : 'api'),
    setPage: page => update({ page }), setPageSize: pageSize => update({ pageSize }),
    destroy() {
      host.replaceChildren(...original);
      removeClass();
      restore();
    }
  };
}).init;
