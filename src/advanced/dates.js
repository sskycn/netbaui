const pad = value => String(value).padStart(2, '0');

// UTC fields are used only as a proleptic Gregorian calendar scratchpad.
export function calendar(year, month, day) {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  return date;
}

export function iso(date) {
  const year = date.getUTCFullYear();
  if (year < 1 || year > 9999) return null;
  return String(year).padStart(4, '0') + '-' + pad(date.getUTCMonth() + 1) + '-' + pad(date.getUTCDate());
}

export function parseDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(value)) return null;
  const date = calendar(...value.split('-').map(Number));
  return iso(date) === value ? date : null;
}

export function validLocal(value, type) {
  if (typeof value !== 'string') return false;
  if (type === 'date') return Boolean(parseDay(value));
  const [day, time, extra] = value.split('T');
  const validTime = text => /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(text);
  if (type === 'time') return validTime(value);
  return extra === undefined && Boolean(parseDay(day)) && validTime(time);
}

export function shift(value, days = 0, months = 0) {
  if (!parseDay(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  const last = calendar(year, month + months + 1, 0).getUTCDate();
  return iso(calendar(year, month + months, Math.min(day, last) + days));
}

export function localToday() {
  const date = new Date();
  return iso(calendar(date.getFullYear(), date.getMonth() + 1, date.getDate()));
}

export function shortcut(name, today) {
  if (!parseDay(today)) throw new RangeError('Invalid reference date');
  const first = today.slice(0, 8) + '01';
  switch (name) {
    case 'today': return { start: today, end: today };
    case 'yesterday': return { start: shift(today, -1), end: shift(today, -1) };
    case 'last7Days': return { start: shift(today, -6), end: today };
    case 'last30Days': return { start: shift(today, -29), end: today };
    case 'thisMonth': return { start: first, end: shift(first, -1, 1) };
    case 'lastMonth': return { start: shift(first, 0, -1), end: shift(first, -1) };
    default: throw new RangeError('Unknown shortcut');
  }
}

export function permitted(value, options) {
  return Boolean(parseDay(value) && (!options.min || value >= options.min) &&
    (!options.max || value <= options.max) && !options.disabledDate?.(value));
}

export function validRange(range, options = {}) {
  const { start, end } = range;
  if (!permitted(start, options) || !permitted(end, options) || end < start) return false;
  if (options.maxDays && (shift(start, options.maxDays - 1) ?? '9999-12-31') < end) return false;
  if (options.disabledDate) {
    for (let day = shift(start, 1); day && day < end; day = shift(day, 1)) {
      if (options.disabledDate(day)) return false;
    }
  }
  return true;
}
