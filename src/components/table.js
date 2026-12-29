import { handle } from '../core/handle.js';
import { delay, emit } from '../core/dom.js';
import { tableView } from '../data/view.js';
import { toolbar } from '../data/controls.js';
import { createPagination } from './pagination.js';
import { checkRows, columnsFor, cursorToken, filterValue, integer, pageOptions, pages, snapshot } from '../data/query.js';
import { localPage, localProcessor } from '../data/local.js';

const defaults = {
  table: 'Records', records: 'records', number: '#', search: 'Search', clear: 'Clear filters', refresh: 'Refresh',
  columns: 'Columns', actions: 'Actions', selected: 'selected', clearSelection: 'Clear selection',
  select: 'Select', selectPage: 'Select this page', all: 'All', yes: 'Yes', no: 'No',
  from: 'from', to: 'to', range: 'Check the range', missing: '—', total: 'of',
  loading: 'Loading…', refreshing: 'Refreshing…', empty: 'No data', noResults: 'No matching records',
  error: 'Unable to load records', retry: 'Retry'
};

function setup(table, config, signal) {
  const labels = { ...defaults, ...config.labels };
  const fields = columnsFor(config.columns);
  const initialVisible = [...fields.values()].map(col => col.visible);
  const process = localProcessor(fields, { caseSensitive: config.search?.caseSensitive, locale: config.locale });
  const paginated = config.pagination !== false;
  const initial = pageOptions(config.pagination || {});
  const cursor = initial.mode === 'cursor';
  if (cursor && !('dataSource' in config)) throw new TypeError('Cursor pagination requires a remote source');
  const selection = config.selection === 'none' ? null :
    typeof config.selection === 'string' ? { mode: config.selection } : config.selection;
  config = { ...config, selection };
  const keyField = config.rowKey;
  const key = typeof keyField === 'function' ? keyField : keyField ? row => row[keyField] : null;
  if (keyField != null && typeof keyField !== 'function' && (typeof keyField !== 'string' || !keyField)) throw new TypeError('Invalid rowKey');
  if (selection && (!key || !['single', 'multiple'].includes(selection.mode) ||
      selection.disabled != null && typeof selection.disabled !== 'function')) throw new TypeError('Expected selection mode and rowKey');
  if (config.actions && (!Array.isArray(config.actions) || config.actions.some(a => !a.label ||
      typeof a.onClick !== 'function' || a.variant && !['primary', 'danger', 'ghost', 'secondary', 'outline'].includes(a.variant)))) {
    throw new TypeError('Invalid actions');
  }
  if (config.toolbar?.content && (!(config.toolbar.content instanceof HTMLElement) ||
      config.toolbar.content.contains(table) || table.contains(config.toolbar.content))) throw new TypeError('Expected separate toolbar element');
  delay(config.search?.debounce ?? 250);
  if (('data' in config) === ('dataSource' in config)) throw new TypeError('Supply either data or dataSource');
  function validateSource(fn) {
    if (!paginated || typeof fn !== 'function') throw new TypeError('Remote tables require pagination and a data source');
  }
  let source = config.dataSource, data = config.data;
  if ('dataSource' in config) validateSource(source);
  else checkRows(data, key);
  // Do not retain the original dataset through the options object.
  delete config.data;
  delete config.dataSource;
  const emptyQuery = () => ({ ...(cursor ? { cursor: undefined } : { page: 1 }),
    pageSize: initial.pageSize, search: '', filters: Object.create(null), sort: null });
  let query = emptyQuery();
  if (cursor) {
    query.cursor = cursorToken(Object.hasOwn(config.initialQuery ?? {}, 'cursor')
      ? config.initialQuery.cursor : config.pagination.cursor);
  } else if (paginated) query.page = initial.page;
  if (config.initialQuery != null) {
    const { search = '', filters = {}, sort } = config.initialQuery;
    if (typeof search !== 'string') throw new TypeError('Expected search text');
    query.search = search.trim();
    for (const [field, value] of Object.entries(filters)) {
      const definition = fields.get(field)?.filter;
      if (!definition) throw new TypeError('Unknown filter');
      const next = filterValue(definition, value);
      if (next !== undefined) query.filters[field] = next;
    }
    if (sort != null) {
      validateSort(sort.field, sort.direction);
      query.sort = { field: sort.field, direction: sort.direction };
    }
    delete config.initialQuery;
  }
  let ordered, rows = [], total = 0, status = 'initial', request, generation = 0;
  // A pending move survives retry. Only a successful render commits it to history.
  const history = [];
  const unavailable = { hasPrevious: false, hasNext: false };
  let navigation = unavailable, pendingMove;
  const selected = new Set();
  let pager, controls;
  const selectedKeys = () => Object.freeze([...selected]);
  const visible = () => Object.freeze([...fields.values()].filter(c => c.visible).map(c => c.field));
  const getState = () => Object.freeze({ ...snapshot(query), ...(cursor ? navigation : { total }), status, mode: source ? 'remote' : 'local',
    selectedKeys: selectedKeys(), visibleColumns: visible() });
  function notify(name, origin) {
    if (!signal.aborted) emit(table, name, Object.freeze({ ...getState(), source: origin }));
  }
  function selectionChanged(origin) {
    view.sync(selected);
    controls.selection(selected.size);
    notify('selectionchange', origin);
  }
  function clearSelection(origin = 'api') {
    if (!selected.size || signal.aborted) return false;
    selected.clear();
    selectionChanged(origin);
    return true;
  }
  function select(id, checked) {
    const current = generation;
    const changes = [];
    for (const row of rows) {
      const value = key(row);
      if ((id === null || value === id) && !selection.disabled?.(row)) {
        changes.push(value);
      }
      if (current !== generation) return;
    }
    if (selection.mode === 'single') selected.clear();
    for (const value of changes) {
      if (checked) selected.add(value);
      else selected.delete(value);
    }
    selectionChanged('user');
  }
  function syncPager() {
    const position = cursor ? navigation : { total, page: query.page };
    pager?.update({ ...position, pageSize: query.pageSize }, { silent: true });
  }
  function render(valid) {
    if (rows.length) {
      view.render(rows, cursor ? 1 : (query.page - 1) * query.pageSize + 1, key, selected);
      if (valid()) view.announce(cursor ? rows.length : total);
    } else view.message(status, snapshot(query));
  }
  function show(result, origin, valid, available) {
    if (!valid()) return false;
    const before = selected.size;
    if (before) {
      const loaded = selection.crossPage ? available : new Set(result.rows.map(key));
      const disabled = [];
      if (selection.disabled) {
        if (selection.crossPage && available) {
          // An explicit local refresh validates selected rows outside the visible page too.
          for (const id of selected) {
            if (available.has(id) && selection.disabled(available.get(id))) disabled.push(id);
            if (!valid()) return false;
          }
        } else {
          for (const row of result.rows) {
            const id = key(row);
            if (selected.has(id) && selection.disabled(row)) disabled.push(id);
            if (!valid()) return false;
          }
        }
      }
      if (!valid()) return false;
      if (loaded) for (const id of selected) if (!loaded.has(id)) selected.delete(id);
      for (const id of disabled) selected.delete(id);
    }
    rows = result.rows;
    if (!cursor) {
      total = result.total;
      query.page = result.page;
    }
    status = rows.length ? 'ready' : query.search || Object.keys(query.filters).length ? 'noResults' : 'empty';
    if (!cursor) syncPager();
    if (!valid()) return false;
    render(valid);
    if (!valid()) return false;
    if (cursor) {
      if (pendingMove?.direction === 'next') history.push(pendingMove.from);
      if (pendingMove?.direction === 'previous') history.pop();
      pendingMove = null;
      navigation = {
        previousCursor: result.previousCursor ?? history.at(-1), nextCursor: result.nextCursor,
        hasPrevious: result.previousCursor !== undefined || history.length > 0,
        hasNext: result.nextCursor !== undefined
      };
      syncPager();
      if (!valid()) return false;
    }
    if (before !== selected.size) selectionChanged(origin);
    if (!valid()) return false;
    notify('load', origin);
    return true;
  }

  function move(direction) {
    pendingMove = { direction, from: query.cursor };
    query.cursor = direction === 'next' ? navigation.nextCursor : navigation.previousCursor;
    return load('pagechange', 'user');
  }
  function pageChange(page, size, origin) {
    integer(size);
    const changed = size !== query.pageSize;
    if (cursor) {
      if (!changed) return false;
      query.pageSize = size;
      return load('pagesizechange', origin);
    }
    integer(page, Number.MIN_SAFE_INTEGER);
    if (!paginated) return false;
    // A local query in progress or recovering from an error has no known bound yet.
    const pending = source ? !total && status === 'loading' : !ordered;
    const max = pending ? Number.MAX_SAFE_INTEGER : pages(total, size);
    page = changed ? 1 : Math.min(max, Math.max(1, page));
    if (!changed && query.page === page) return false;
    query.page = page;
    query.pageSize = size;
    return load(changed ? 'pagesizechange' : 'pagechange', origin);
  }
  function validateSort(field, direction) {
    if (!fields.get(field)?.sortable || !['asc', 'desc'].includes(direction)) throw new TypeError('Invalid sort');
  }
  function sort(field, direction, origin) {
    if (field !== null) validateSort(field, direction);
    if ((query.sort?.field ?? null) === field && (!field || query.sort.direction === direction)) return false;
    query.sort = field === null ? null : { field, direction };
    return load('sortchange', origin);
  }
  function cycle(field) {
    const current = query.sort?.field === field && query.sort.direction;
    sort(current === 'desc' ? null : field, current === 'asc' ? 'desc' : 'asc', 'user');
  }
  function search(value, origin) {
    if (typeof value !== 'string') throw new TypeError('Expected search text');
    controls.cancel();
    const term = value.trim();
    if (query.search === term) {
      controls.query(query, true, false);
      return false;
    }
    query.search = term;
    return load('searchchange', origin);
  }
  function filter(field, value, origin) {
    const definition = fields.get(field)?.filter;
    if (!definition) throw new TypeError('Unknown filter');
    const next = filterValue(definition, value);
    const prior = query.filters[field];
    if (prior === next || prior && next && typeof next === 'object' && next.min === prior.min && next.max === prior.max) return false;
    if (next === undefined) delete query.filters[field];
    else query.filters[field] = next;
    return load('filterchange', origin);
  }
  function clearFilters(origin) {
    controls.query({ filters: {} }, false, true);
    if (!Object.keys(query.filters).length) return false;
    query.filters = Object.create(null);
    return load('filterchange', origin);
  }
  function failure(origin, valid) {
    if (!valid()) return false;
    ordered = null;
    rows = [];
    status = 'error';
    if (cursor) navigation = unavailable;
    if (!source) query.page = Math.min(query.page, pages(total, query.pageSize));
    syncPager();
    if (!valid()) return false;
    view.message(status, snapshot(query));
    if (valid()) notify('error', origin);
    return false;
  }
  function column(field, state, origin) {
    const col = fields.get(field);
    if (!col || typeof state !== 'boolean') throw new TypeError('Invalid visibility');
    if (state === col.visible || !state && visible().length === 1) return false;
    col.visible = state;
    controls.visibility();
    view.headings(query.sort);
    const current = generation;
    const valid = () => current === generation && !signal.aborted;
    try {
      if (rows.length) render(valid);
      else view.resize();
    } catch {
      return failure(origin, valid);
    }
    if (!valid()) return false;
    notify('columnchange', origin);
    return true;
  }

  const view = tableView(table, config, fields, selection, labels, signal, cycle, select, () => load(null, 'user'));
  controls = toolbar(view.root, config, fields, labels, signal, {
    search: value => search(value, 'user'), filter: (field, value) => filter(field, value, 'user'),
    clear: () => clearFilters('user'), refresh: () => load(null, 'user'),
    visible: (field, state) => column(field, state, 'user'), deselect: () => clearSelection('user')
  });
  controls.visibility();
  controls.selection(0);
  controls.query(query, true, true);
  if (paginated) {
    const host = document.createElement('nav');
    view.root.append(host);
    pager = createPagination(host, { ...initial, labels, locale: config.locale, jump: config.pagination?.jump,
      onChange: ({ page, pageSize, direction }) => direction ? move(direction) : pageChange(page, pageSize, 'user') });
    for (const type of ['nb:pagechange', 'nb:pagesizechange']) {
      host.addEventListener(type, e => e.stopPropagation(), { signal });
    }
  }

  function reset(origin, replace = false) {
    query = emptyQuery();
    if (!replace) [...fields.values()].forEach((col, i) => { col.visible = initialVisible[i]; });
    controls.visibility();
    return load(replace ? 'dataset' : 'reset', origin);
  }

  async function load(name, origin) {
    if (signal.aborted) return false;
    const id = ++generation;
    const valid = () => generation === id && !signal.aborted;
    // Invalidate before abort handlers and synchronous change listeners can page.
    if (name && name !== 'pagechange') {
      if (cursor) {
        history.length = 0;
        pendingMove = null;
        query.cursor = undefined;
      } else query.page = 1;
    }
    if (cursor) navigation = unavailable;
    if (name !== 'pagechange' && name !== 'pagesizechange') ordered = null;
    request?.abort();
    if (!valid()) return false;
    const replacing = name === 'dataset' || name === 'reset';
    const refresh = !name && status === 'ready';
    if (replacing || source && name && name !== 'pagechange') total = 0;
    if (replacing) rows = [];
    controls.query(query, replacing || name === 'searchchange', replacing || name === 'filterchange');
    view.headings(query.sort);
    const wasSelected = selected.size;
    if (replacing || name && !selection?.crossPage) selected.clear();
    if (source) {
      rows = [];
      status = refresh ? 'refreshing' : 'loading';
      syncPager();
      if (!valid()) return false;
      view.message(status, snapshot(query));
      if (!valid()) return false;
    }
    if (wasSelected !== selected.size) selectionChanged(origin);
    if (!valid()) return false;
    if (name) {
      if (!replacing) notify(name, origin);
      if (!valid()) return false;
      notify('querychange', origin);
    }
    if (!valid()) return false;
    try {
      if (!source) {
        const recheck = status === 'error' || (!name && status !== 'initial');
        const available = recheck ? checkRows(data, key) : null;
        if (!valid()) return false;
        const candidate = ordered ?? process(data, query);
        if (!valid()) return false;
        ordered = candidate;
        const result = paginated ? localPage(candidate, query) : { rows: candidate, page: 1, total: candidate.length };
        return show(result, origin, valid, available);
      }
      for (let attempt = 0; attempt < 2; attempt++) {
        request = new AbortController();
        const current = snapshot(query);
        const result = await source(current, { signal: request.signal });
        if (!valid()) return false;
        if (!result || !Array.isArray(result.rows)) throw new TypeError('Invalid result');
        if (cursor) {
          if (result.rows.length > current.pageSize) throw new RangeError('Oversized page');
          checkRows(result.rows, key);
          return show({ rows: result.rows.slice(), nextCursor: cursorToken(result.nextCursor),
            previousCursor: cursorToken(result.previousCursor) }, origin, valid);
        }
        const last = pages(result.total, current.pageSize);
        if (current.page > last) {
          if (attempt) throw new RangeError('Total changed twice');
          query.page = last;
          total = result.total;
          syncPager();
          if (!valid()) return false;
          notify('querychange', 'correction');
          if (!valid()) return false;
          continue;
        }
        const remaining = result.total - (current.page - 1) * current.pageSize;
        if (result.rows.length !== Math.min(current.pageSize, remaining)) throw new RangeError('Inconsistent page');
        checkRows(result.rows, key);
        return show({ rows: result.rows.slice(), total: result.total, page: current.page }, origin, valid);
      }
    } catch {
      return failure(origin, valid);
    } finally {
      if (valid()) request = null;
    }
  }
  return {
    getState, refresh: () => load(null, 'api'),
    setData(next) {
      if (cursor) throw new TypeError('Cursor pagination requires a remote source');
      const current = generation;
      checkRows(next, key);
      if (current !== generation) return Promise.resolve(false);
      source = null;
      data = next;
      return reset('api', true);
    },
    setDataSource(next) {
      validateSource(next);
      data = null;
      source = next;
      return reset('api', true);
    },
    setPage: page => pageChange(page, query.pageSize, 'api'),
    setPageSize: size => pageChange(1, size, 'api'),
    setSearch: value => search(value, 'api'),
    setFilter: (field, value) => filter(field, value, 'api'),
    clearFilters: () => clearFilters('api'),
    setSort: (field, direction) => sort(field, direction, 'api'),
    clearSort: () => sort(null, null, 'api'),
    setColumnVisible: (field, state) => column(field, state, 'api'),
    getSelectedKeys: selectedKeys,
    getSelectedRows: () => Object.freeze(selected.size ? (source ? rows : data).filter(row => selected.has(key(row))) : []),
    clearSelection: () => clearSelection(), reset: () => reset('api'),
    destroy() {
      generation++;
      request?.abort();
      request = source = ordered = data = null;
      history.length = 0;
      pendingMove = navigation = null;
      selected.clear();
      rows = [];
      pager?.destroy();
      controls.destroy();
      view.destroy();
    }
  };
}

// Register before the initial load so synchronous callbacks see the same instance.
const init = handle('table', setup);

const started = new WeakSet();
export function createTable(target, config) {
  const instance = init(target, config);
  if (!started.has(instance)) {
    started.add(instance);
    instance.refresh();
  }
  return instance;
}
