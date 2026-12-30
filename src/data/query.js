export function integer(value, min = 1) {
  if (!Number.isSafeInteger(value) || value < min) throw new RangeError('Invalid integer');
  return value;
}

export function pages(total, size) {
  return Math.max(1, Math.ceil(integer(total, 0) / integer(size)));
}

export function pageOptions(config = {}) {
  const { mode = 'page', page = 1, pageSize = 20, pageSizes = [10, 20, 50, 100] } = config;
  if (mode !== 'page' && mode !== 'cursor') throw new TypeError('Invalid pagination mode');
  integer(pageSize);
  if (!Array.isArray(pageSizes)) throw new TypeError('Expected page sizes');
  const sizes = [...new Set(pageSizes.map(n => integer(n)))];
  return mode === 'cursor' ? { mode, pageSize, pageSizes: sizes } :
    { page: Math.max(1, integer(page, Number.MIN_SAFE_INTEGER)), pageSize, pageSizes: sizes };
}

export function cursorToken(value) {
  if (value == null || value === '') return undefined;
  if (typeof value !== 'string') throw new TypeError('Expected cursor string');
  return value;
}

export function snapshot({ page, cursor, pageSize, search, filters, sort }) {
  const position = page === undefined ? { cursor } : { page };
  return Object.freeze({ ...position, pageSize, search, filters: Object.freeze({ ...filters }),
    sort: sort && Object.freeze({ ...sort }) });
}

export function checkRows(rows, key) {
  if (!Array.isArray(rows)) throw new TypeError('Expected rows');
  const seen = new Map();
  for (const row of rows) {
    if (row == null || typeof row !== 'object') throw new TypeError('Expected row objects');
    if (!key) continue;
    const id = key(row);
    if (!(typeof id === 'string' && id.trim() || Number.isSafeInteger(id)) || seen.has(id)) {
      throw new TypeError('Invalid or duplicate row key');
    }
    seen.set(id, row);
  }
  return seen;
}

// Read a remote response once. Accessors and row-key callbacks may start
// another query, so the table checks its generation again before committing.
export function remotePage(result, query, key, cursor) {
  const rows = result?.rows;
  if (!Array.isArray(rows)) return null;
  const { page, pageSize } = query;
  const total = cursor ? null : result.total;
  if (cursor) {
    if (rows.length > pageSize) return null;
  } else {
    const last = pages(total, pageSize);
    if (page > last) return { page: last, total };
    if (rows.length !== Math.min(pageSize, total - (page - 1) * pageSize)) return null;
  }
  checkRows(rows, key);
  return cursor
    ? { rows: rows.slice(), nextCursor: cursorToken(result.nextCursor), previousCursor: cursorToken(result.previousCursor) }
    : { rows: rows.slice(), total, page };
}

const datePattern = /^(?!0000)\d{4}-\d{2}-\d{2}$/;
const monthDays = [0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

// Called for every filtered row. Read validated ASCII digits without creating
// a Date or allocating substrings. Native date inputs require a positive year.
function pair(text, start) {
  return (text.charCodeAt(start) - 48) * 10 + text.charCodeAt(start + 1) - 48;
}

export function validDate(value) {
  if (typeof value !== 'string' || !datePattern.test(value)) return false;
  const month = pair(value, 5), day = pair(value, 8);
  if (month === 2 && day === 29) {
    const year = pair(value, 0) * 100 + pair(value, 2);
    return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  }
  return month >= 1 && month <= 12 && day > 0 && day <= monthDays[month];
}

export function filterValue(filter, value) {
  if (value == null) return undefined;
  if (filter.type === 'select') {
    if (filter.options.some(option => option.value === value)) return value;
  } else if (filter.type === 'boolean') {
    if (typeof value === 'boolean') return value;
  } else if (filter.type === 'text') {
    if (typeof value === 'string') return value.trim() || undefined;
  } else if (typeof value === 'object' && !Array.isArray(value)) {
    const { min, max } = value;
    if (min == null && max == null) return undefined;
    const valid = filter.type === 'date' ? validDate : Number.isFinite;
    if (min != null && !valid(min) || max != null && !valid(max) ||
        min != null && max != null && min > max) throw new RangeError('Invalid inclusive range');
    return Object.freeze({ min: min ?? null, max: max ?? null });
  }
  throw new TypeError('Invalid filter value');
}

export function columnsFor(columns) {
  if (!Array.isArray(columns)) throw new TypeError('Expected columns');
  const fields = new Map();
  for (let col of columns) {
    if (typeof col.filter === 'string' && col.filter) col = { ...col, filter: { type: col.filter } };
    const { field, value, align, filter } = col;
    if (typeof field !== 'string' || !field.trim() || fields.has(field) ||
        align && !['start', 'center', 'end'].includes(align)) throw new TypeError('Invalid column');
    for (const fn of [value, col.render, col.format, col.compare, filter?.predicate]) {
      if (fn != null && typeof fn !== 'function') throw new TypeError('Invalid column callback');
    }
    if (filter) {
      if (!['select', 'boolean', 'text', 'number', 'date'].includes(filter.type)) throw new TypeError('Invalid filter');
      if (filter.type === 'select' && (!Array.isArray(filter.options) || filter.options.some(({ value }) =>
        !['string', 'boolean'].includes(typeof value) && !Number.isFinite(value)))) throw new TypeError('Invalid options');
    }
    fields.set(field, { ...col, title: col.title ?? field, value: value ?? (row => row[field]), visible: col.visible !== false });
  }
  if (![...fields.values()].some(col => col.visible)) throw new TypeError('Expected a visible column');
  return fields;
}
