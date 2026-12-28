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
  let size = initial.pageSize, total = config.total ?? 0;
  let count = pages(total, size), page = Math.min(initial.page, count);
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
  const summary = create('span', 'nb-secondary');
  summary.dir = 'auto';
  const controls = create('div', 'nb-page-buttons');
  const first = button('«', labels.first, 'first');
  const prev = button('‹', labels.previous, 'previous');
  const next = button('›', labels.next, 'next');
  const last = button('»', labels.last, 'last');
  const numbers = create('span', '');
  controls.append(first, prev, numbers, next, last);
  nav.append(summary, controls);
  const sizes = create('select', 'nb-select nb-select-sm');
  const jump = create('input', 'nb-input nb-input-sm');
  function field(name, control) {
    const label = create('label', '', name);
    label.append(control);
    nav.append(label);
  }
  if (initial.pageSizes.length) field(labels.pageSize, sizes);
  if (config.jump) {
    jump.type = 'number';
    jump.min = 1;
    field(labels.jump, jump);
  }

  function render() {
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
    if (sizes.value !== String(size)) {
      const values = [...new Set([...initial.pageSizes, size])].sort((a, b) => a - b);
      sizes.replaceChildren(...values.map(n => new Option(format(n), n)));
      sizes.value = size;
    }
    jump.max = count;
    jump.value = page;
    jump.disabled = count === 1;
  }

  const getState = () => Object.freeze({ page, pageSize: size, total, pageCount: count });
  let revision = 0;
  function update(patch, source = 'api') {
    if (signal.aborted) return false;
    options(patch);
    const newSize = patch.pageSize === undefined ? size : integer(patch.pageSize);
    const newTotal = patch.total === undefined ? total : integer(patch.total, 0);
    const max = pages(newTotal, newSize);
    const changedSize = size !== newSize;
    const requested = patch.page === undefined ? (changedSize ? 1 : page) : integer(patch.page, Number.MIN_SAFE_INTEGER);
    const target = Math.max(1, Math.min(max, requested));
    const moved = page !== target;
    if (!moved && !changedSize && total === newTotal) return false;
    const current = ++revision;
    size = newSize;
    total = newTotal;
    page = target;
    count = max;
    render();
    if (!signal.aborted && current === revision && source !== 'sync' && (changedSize || moved)) {
      const detail = Object.freeze({ ...getState(), source });
      emit(host, changedSize ? 'pagesizechange' : 'pagechange', detail);
      if (!signal.aborted && current === revision) config.onChange?.(detail);
    }
    return true;
  }
  controls.addEventListener('click', event => {
    const id = event.target.closest('button')?.dataset.page;
    if (id) update({ page: ({ first: 1, previous: page - 1, next: page + 1, last: count })[id] ?? Number(id) }, 'user');
  }, { signal });
  sizes.addEventListener('change', () => update({ pageSize: Number(sizes.value) }, 'user'), { signal });
  function go() {
    if (Number.isSafeInteger(jump.valueAsNumber)) update({ page: jump.valueAsNumber }, 'user');
    jump.value = page;
  }
  jump.addEventListener('change', go, { signal });
  jump.addEventListener('keydown', event => {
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
