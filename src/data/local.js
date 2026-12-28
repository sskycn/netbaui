import { pages, validDate } from './query.js';

// Keep the filtered ordering for page changes. Rows belong to the caller.
export function localProcessor(fields, { caseSensitive = false, locale } = {}) {
  const collator = new Intl.Collator(locale);
  const searchable = [...fields.values()].filter(c => c.searchable);
  const text = v => caseSensitive ? String(v) : String(v).toLowerCase();

  function matches({ value, filter }, wanted) {
    if (filter.predicate) return row => filter.predicate(value(row), wanted, row);
    if (filter.type === 'text') {
      const term = text(wanted);
      return row => text(value(row) ?? '').includes(term);
    }
    if (filter.type === 'number' || filter.type === 'date') {
      const { min, max } = wanted;
      return row => {
        const v = value(row);
        return (filter.type === 'number' ? Number.isFinite(v) : validDate(v)) &&
          (min == null || v >= min) && (max == null || v <= max);
      };
    }
    return row => value(row) === wanted;
  }

  return (rows, { search, filters, sort }) => {
    let result = rows;
    if (search) {
      const term = text(search);
      result = result.filter(row => {
        for (const col of searchable) if (text(col.value(row) ?? '').includes(term)) return true;
        return false;
      });
    }
    const checks = Object.entries(filters).map(([field, value]) => matches(fields.get(field), value));
    if (checks.length === 1) result = result.filter(checks[0]);
    else if (checks.length) result = result.filter(row => {
      for (const test of checks) if (!test(row)) return false;
      return true;
    });
    if (sort) {
      const { value, compare } = fields.get(sort.field);
      const sign = sort.direction === 'asc' ? 1 : -1;
      if (result === rows) result = rows.slice();
      result.sort((a, b) => {
        const x = value(a), y = value(b);
        if (x == null || y == null) return Number(x == null) - Number(y == null);
        if (compare) return sign * compare(x, y, a, b);
        if (typeof x === 'number' || typeof x === 'boolean' || x instanceof Date) return sign * (x - y);
        return sign * collator.compare(x, y);
      });
    }
    return result;
  };
}

export function localPage(rows, { page, pageSize }) {
  const total = rows.length;
  page = Math.min(page, pages(total, pageSize));
  const start = (page - 1) * pageSize;
  return { page, total, rows: rows.slice(start, start + pageSize) };
}
