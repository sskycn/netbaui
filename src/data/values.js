import { validDate } from './query.js';

// Decimal strings keep their coefficient until the final division. Do not
// round each line of a report, or convert an exact amount through Number.
function decimal(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const text = String(value).trim();
  const parts = text.length <= 128 && /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:e([+-]?\d+))?$/i.exec(text);
  if (!parts || Math.abs(Number(parts[5] || 0)) > 324) return null;
  const fraction = parts[3] || parts[4] || '';
  const scale = fraction.length - Number(parts[5] || 0);
  const n = BigInt(parts[1] + (parts[2] || '0') + fraction);
  return { n:scale < 0 ? n * 10n ** BigInt(-scale) : n, scale:Math.max(0, scale) };
}
const align = (d, scale) => d.n * 10n ** BigInt(scale - d.scale);
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
function numeric(a, b) {
  const scale = Math.max(a.scale, b.scale);
  return compare(align(a, scale), align(b, scale));
}
function fixed(d, places, divisor, rounding) {
  if (!Number.isInteger(places) || places < 0 || places > 452) throw new RangeError('Invalid decimal places');
  const n = (d.n < 0n ? -d.n : d.n) * 10n ** BigInt(places);
  const den = BigInt(divisor) * 10n ** BigInt(d.scale);
  let q = n / den;
  const r = n % den * 2n;
  if (rounding !== 'truncate' && (r > den || (r === den && (rounding !== 'even' || q % 2n)))) q++;
  const digits = String(q).padStart(places + 1, '0');
  return (d.n < 0n && q ? '-' : '') + (places ? digits.slice(0, -places) + '.' + digits.slice(-places) : digits);
}
// Canonical keys never replace the value the user entered.
export function decimalKey(value) {
  const d = decimal(value);
  if (!d) throw new TypeError('Invalid decimal');
  while (d.scale && d.n % 10n === 0n) {
    d.n /= 10n;
    d.scale--;
  }
  return d.n + ':' + d.scale;
}

// Add and remove unrounded coefficients. Round only for display.
export function decimalTotal(places, rounding) {
  let total = {n:0n, scale:0};
  return {
    add(value, sign = 1) {
      if (value == null || value === '') return;
      const d = decimal(value);
      if (!d) throw new TypeError('Invalid decimal');
      const scale = Math.max(total.scale, d.scale);
      total = {n:align(total, scale) + BigInt(sign) * align(d, scale), scale};
    },
    text() { return fixed(total, places, 1, rounding); }
  };
}

export function aggregate(values, op, { precision, rounding, exact, invalid } = {}) {
  if (op === 'count') return values.length;
  let result, count = 0;
  for (const v of values) {
    if (v == null || v === '') continue;
    const d = decimal(v);
    if (!d) {
      if (invalid === 'error') throw new TypeError('Invalid numeric field');
      continue;
    }
    count++;
    if (!result) result = d;
    else if (op === 'min' || op === 'max') {
      if (numeric(d, result) === (op === 'min' ? -1 : 1)) result = d;
    } else {
      const scale = Math.max(d.scale, result.scale);
      result = { n:align(d, scale) + align(result, scale), scale };
    }
  }
  if (!count && op !== 'sum') return null;
  result ??= { n:0n, scale:0 };
  const avg = op === 'average';
  const out = fixed(result, precision ?? (avg ? Math.max(12, result.scale) : result.scale), avg ? count : 1, rounding);
  return exact || !Number.isFinite(Number(out)) || Math.abs(Number(out)) > Number.MAX_SAFE_INTEGER ? out : Number(out);
}

function key(v, type) {
  if (v == null || v === '') return null;
  if (type === 'decimal') return decimal(v);
  if (type === 'integer') {
    if (typeof v === 'number') return Number.isSafeInteger(v) ? v : null;
    const d = decimal(v);
    if (!d) return null;
    const divisor = 10n ** BigInt(d.scale);
    if (d.n % divisor) return null;
    const n = d.n / divisor;
    return n < -9007199254740991n || n > 9007199254740991n ? null : Number(n);
  }
  if (type === 'number') return decimal(v) && Number.isFinite(+v) ? +v : null;
  if (type === 'boolean') return [true, 'true', 1, '1'].includes(v) ? 1 : [false, 'false', 0, '0'].includes(v) ? 0 : null;
  if (type === 'date' || type === 'datetime') {
    if (typeof v !== 'string' || !validDate(v.slice(0,10))) return null;
    const n = Date.parse(v);
    return Number.isFinite(n) ? n : null;
  }
  return String(v);
}
export function convert(value, field) {
  if (!field) return value;
  if (value == null || value === '') {
    if (value === null && field.nullable) return null;
    if (field.required) throw new TypeError('Required: ' + field.name);
    return value;
  }
  const type = field.kind;
  if (type === 'array') {
    if (!Array.isArray(value)) throw new TypeError('Expected array: ' + field.name);
    if (field.minItems != null && value.length < field.minItems || field.maxItems != null && value.length > field.maxItems) {
      throw new RangeError('Array size: ' + field.name);
    }
    if (!field.items) return value;
    return value.map((v, i) => convert(v, { ...field.items, required:true, name:field.name + '[' + i + ']' }));
  }
  if (type === 'object') {
    if (typeof value !== 'object' || Array.isArray(value)) throw new TypeError('Expected object: ' + field.name);
    const out = { ...value };
    for (const f of field.fields || []) {
      if (!Object.hasOwn(value, f.name) && !f.required) continue;
      const v = Object.hasOwn(value, f.name) ? value[f.name] : undefined;
      Object.defineProperty(out, f.name, {value:convert(v, {...f, name:field.name + '.' + f.name}), enumerable:true, writable:true, configurable:true});
    }
    return out;
  }
  if (Array.isArray(value)) {
    if (field.place === 'query' || !field.kind) return value.map(v => convert(v, field));
    throw new TypeError('Unexpected array: ' + field.name);
  }
  if (typeof value === 'object') throw new TypeError('Unexpected object: ' + field.name);
  const k = key(value, type);
  const size = field.minLength != null || field.maxLength != null ? Array.from(String(value)).length : 0;
  const exceeds = (bound, direction) => {
    if (bound == null) return false;
    return type === 'decimal' && k && decimal(bound) ? numeric(k, decimal(bound)) === direction : compare(+value, +bound) === direction;
  };
  if (k == null || (type === 'integer' && !Number.isSafeInteger(k)) ||
      (field.minLength != null && size < field.minLength) || (field.maxLength != null && size > field.maxLength) ||
      (field.options?.length && !field.options.some(item => String(item) === String(value))) ||
      exceeds(field.min, -1) || exceeds(field.max, 1)) {
    throw new TypeError('Invalid ' + type + ': ' + field.name);
  }
  if (type === 'boolean') return Boolean(k);
  if (type === 'number' || type === 'integer') return k;
  if (type === 'decimal') return String(value);
  return value;
}
// Both the request tester and the page use freshly mapped values.
export function convertParameters(fields, query, body) {
  for (const field of fields || []) {
    if (!['body', 'query', 'path'].includes(field.place)) continue;
    const values = field.place === 'body' ? body : query;
    if (field.required && !values) throw new TypeError('Required: ' + field.name);
    if (values && (field.required || Object.hasOwn(values, field.name))) {
      values[field.name] = convert(values[field.name], field);
    }
  }
}
function comparator(type) {
  const collator = ['natural','string'].includes(type) ? new Intl.Collator(undefined, { numeric:type === 'natural' }) : null;
  return (a, b) => collator ? collator.compare(a, b) : type === 'decimal' ? numeric(a, b) : compare(a, b);
}
export function sortRows(rows, order, read) {
  const steps = order.map(rule => {
    const raw = rows.map(row => read(row, rule.field));
    let type = rule.type;
    if (!type || type === 'auto') type = raw.every(v => v == null || v === '' || decimal(v)) ? 'decimal' : 'natural';
    return { rule, keys:raw.map(v => key(v, type)), cmp:comparator(type) };
  });
  return rows.map((_, i) => i).sort((i, j) => {
    for (const { rule, keys, cmp } of steps) {
      const a = keys[i], b = keys[j];
      if (a == null || b == null) {
        if (a !== b) return (a == null ? 1 : -1) * (rule.nulls === 'first' ? -1 : 1);
      } else {
        const result = cmp(a, b);
        if (result) return rule.desc ? -result : result;
      }
    }
    return 0;
  }).map(i => rows[i]);
}
export function compareField(type) {
  const cmp = comparator(type);
  return (x, y) => {
    const a = key(x, type), b = key(y, type);
    return a == null || b == null ? Number(a == null) - Number(b == null) : cmp(a, b);
  };
}
export function formatted(v, b) {
  if (v == null || v === '') return b.fallback ?? '';
  if (b.format === 'date') {
    const n = key(v, 'date');
    return n == null ? b.fallback ?? '' : new Date(n).toISOString().slice(0, 10);
  }
  if (b.format === 'amount') {
    const d = decimal(v);
    return d ? fixed(d, b.precision ?? 2, 1, b.rounding) : b.fallback ?? '';
  }
  return v;
}

// Keep the product exact until the caller selects a display or settlement scale.
export function product(a, b, places, rounding) {
  const left = decimal(a), right = decimal(b);
  if (!left || !right) throw new TypeError('Invalid decimal factor');
  const scale = left.scale + right.scale;
  return fixed({n:left.n * right.n, scale}, places ?? scale, 1, rounding);
}

// Shared by typed page computations and editable detail columns.
export function calculate(op, left, right, precision, rounding) {
  if (op === 'coalesce') return left == null || left === '' ? right : left;
  if (op === 'concat') return String(left ?? '') + String(right ?? '');
  if (op === 'trim') return String(left ?? '').trim();
  if (op === 'date') {
    const value = String(left).slice(0,10);
    if (!validDate(value)) throw new TypeError('Invalid date');
    return value;
  }
  if (op === 'round') {
    const d = decimal(left);
    if (!d) throw new TypeError('Invalid decimal');
    return fixed(d, precision ?? 2, 1, rounding);
  }
  if (op === 'copy') return left;
  if (op === 'multiply') return product(left, right, precision, rounding);
  const a = decimal(left), b = decimal(right);
  if (!a || !b) throw new TypeError('Expected two decimal values');
  if (op === 'divide' || op === 'percent') {
    if (!b.n) throw new RangeError('Division by zero');
    const n = a.n * 10n ** BigInt(b.scale) * (op === 'percent' ? 100n : 1n);
    return fixed({n:b.n < 0n ? -n : n, scale:a.scale}, precision ?? 2, b.n < 0n ? -b.n : b.n, rounding);
  }
  if (op === 'less') return numeric(a,b) < 0;
  if (op === 'equal') return numeric(a,b) === 0;
  if (!['add','subtract'].includes(op)) throw new TypeError('Unknown calculation');
  const scale = Math.max(a.scale,b.scale);
  const n = align(a,scale) + (op === 'add' ? 1n : -1n) * align(b,scale);
  return fixed({n,scale}, precision ?? scale, 1, rounding);
}
