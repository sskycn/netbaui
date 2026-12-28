import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkRows, columnsFor, cursorToken, filterValue, pageOptions, pages, snapshot } from '../src/data/query.js';
import { localPage, localProcessor } from '../src/data/local.js';

const rows = Object.freeze([
  { id: 1, name: '北京 East', n: 2, active: false, day: '2024-02-29' },
  { id: 2, name: '北京 West', n: 0, active: false, day: '2024-03-01' },
  { id: 3, name: 'South', n: 2, active: true },
  { id: 4, name: 'North', n: null }, { id: 5, name: 'West' }
].map(Object.freeze));
const fields = columnsFor([
  { field: 'name', searchable: true, format: () => 'other', filter: { type: 'text' } },
  { field: 'active', filter: { type: 'boolean' } },
  { field: 'n', filter: { type: 'number' } },
  { field: 'day', filter: { type: 'date' } }
]);
const processRows = localProcessor(fields, { locale: 'en' });
const query = { page: 1, pageSize: 2, search: '', filters: {}, sort: null };
const ids = changes => processRows(rows, { ...query, ...changes }).map(r => r.id);
const order = (field, direction = 'asc') => ({ field, direction });

test('local search, Unicode, AND filters and underlying values', () => {
  assert.deepEqual(ids({ search: '北京', filters: { active: false }, sort: order('n') }), [2, 1]);
  assert.deepEqual(ids({ search: 'EAST' }), [1]);
  assert.deepEqual(ids({ search: 'other' }), []);
  assert.deepEqual(ids({ search: '.*' }), []);
  assert.deepEqual(ids({ filters: { n: { min: 0, max: 0 } } }), [2]);
  assert.deepEqual(ids({ filters: { day: { min: '2024-02-29', max: '2024-03-01' } } }), [1, 2]);
  assert.deepEqual(ids({ filters: { name: 'West', active: false } }), [2]);
  assert.deepEqual(localProcessor(fields, { caseSensitive: true })(rows, { ...query, search: 'EAST' }), []);
});

test('sorting is stable, nullish values last and original order remains available', () => {
  assert.deepEqual(ids({ sort: order('n') }), [2, 1, 3, 4, 5]);
  assert.deepEqual(ids({ sort: order('n', 'desc') }), [1, 3, 2, 4, 5]);
  assert.deepEqual(ids({ sort: order('name') }).slice(0, 3), [4, 3, 5]);
  assert.deepEqual(ids({}), [1, 2, 3, 4, 5]);
  const custom = localProcessor(columnsFor([{ field: 'code', value: r => r.id, compare: (x, y) => y - x }]));
  assert.equal(custom(rows, { ...query, sort: order('code') })[0].id, 5);
});

test('empty, single, exact, partial, shrinking and large totals', () => {
  for (const [size, page, count] of [[0, 1, 0], [1, 1, 1], [4, 2, 2], [5, 3, 1]]) {
    const result = localPage(rows.slice(0, size), { ...query, page: 99 });
    assert.deepEqual([result.total, result.page, result.rows.length], [size, page, count]);
  }
  assert.equal(pages(Number.MAX_SAFE_INTEGER, 1), Number.MAX_SAFE_INTEGER);
  for (const n of [0, -1, NaN, Infinity, '2', 2.2]) assert.throws(() => pageOptions({ pageSize: n }));
  assert.throws(() => pages(-1, 1));
});

test('cursor queries preserve opaque tokens and keep numbered queries unchanged', () => {
  const { page, ...criteria } = query;
  assert.deepEqual(snapshot(query), query);
  assert.equal('cursor' in snapshot(query), false);
  const initial = snapshot({ ...criteria, cursor: undefined });
  assert.equal(initial.cursor, undefined);
  assert.equal('page' in initial, false);
  assert.ok(Object.isFrozen(initial));
  for (const token of ['0', ' ', ' +/=%?', '示例']) {
    assert.equal(snapshot({ ...criteria, cursor: cursorToken(token) }).cursor, token);
  }
  for (const value of ['', null, undefined]) assert.equal(cursorToken(value), undefined);
  for (const value of [false, 0, {}, ['next']]) assert.throws(() => cursorToken(value), TypeError);
  assert.throws(() => pageOptions({ mode: 'invalid' }), TypeError);
  assert.deepEqual(pageOptions({ mode: 'cursor', pageSize: 10 }), {
    mode: 'cursor', pageSize: 10, pageSizes: [10, 20, 50, 100]
  });
});

test('exact filter scalar types, range validation and immutable snapshots', () => {
  const select = { type: 'select', options: [0, false, ''].map(value => ({ value })) };
  for (const v of [0, false, '']) assert.equal(filterValue(select, v), v);
  assert.throws(() => filterValue(select, '0'));
  assert.equal(filterValue(select, null), undefined);
  for (const min of ['2023-02-29', '2024-13-01', '03/04/25']) assert.throws(() => filterValue({ type: 'date' }, { min }));
  assert.throws(() => filterValue({ type: 'number' }, { min: 10, max: 5 }));
  const range = filterValue({ type: 'number' }, { min: 0 });
  const state = snapshot({ ...query, filters: { n: range }, sort: order('name') });
  assert.throws(() => { state.filters.n.min = 3; });
  assert.throws(() => { state.sort.field = 'n'; });
});

test('row and column identities are explicit', () => {
  checkRows([{ id: 0 }, { id: '0' }], r => r.id);
  for (const id of [NaN, Infinity, null, '', ' ', {}, undefined]) assert.throws(() => checkRows([{ id }], r => r.id));
  assert.throws(() => checkRows([...rows, rows[0]], r => r.id));
  assert.throws(() => columnsFor([{ field: 'a' }, { field: 'a' }]));
  assert.throws(() => columnsFor([{ field: 'a', visible: false }]));
});

test('simple filters normalize like object filters without mutating columns', () => {
  for (const type of ['boolean', 'text', 'number', 'date']) {
    const column = Object.freeze({ field: 'a', filter: type });
    const normalized = columnsFor([column]).get('a');
    assert.deepEqual(normalized.filter, { type });
    assert.equal(column.filter, type);
  }
  assert.throws(() => columnsFor([{ field: 'a', filter: 'select' }]), /Invalid options/);
  assert.throws(() => columnsFor([{ field: 'a', filter: 'unknown' }]), /Invalid filter/);
});

test('standard date ranges validate bounds and rows against the same Gregorian calendar', () => {
  const valid = ['0001-01-01','2000-02-29','2024-02-29','2025-02-28','2026-01-01',
    '2026-04-30','2026-12-31','9999-12-31'];
  const invalid = ['0000-01-01','0000-02-29','0000-12-31','10000-01-01',
    '1900-02-29','2100-02-29','2025-02-29','2026-02-30','2026-02-31','2026-04-31',
    '2026-06-31','2026-09-31','2026-11-31','2026-00-01','2026-13-01','2026-01-00','2026-01-32',
    '2026-1-1','2026/01/01','abc','',20260101,{},new String('2026-01-01')];
  const values = [...valid,...invalid,null,undefined].map(day => ({day}));
  const range = bounds => filterValue({type:'date'},bounds);
  const match = bounds => processRows(values,{...query,filters:{day:range(bounds)}}).map(r=>r.day);
  for (const value of invalid) {
    assert.throws(()=>range({min:value}), RangeError);
    assert.throws(()=>range({max:value}), RangeError);
  }
  assert.equal(range({min:null,max:undefined}),undefined);
  assert.throws(()=>range({min:valid[3],max:valid[2]}),RangeError);
  assert.deepEqual(match({min:valid[0]}),valid);
  assert.deepEqual(match({max:valid.at(-1)}),valid);
  for (const value of valid) assert.deepEqual(match({min:value,max:value}),[value]);
  assert.deepEqual(match({min:'2023-12-31',max:'2026-04-30'}),valid.slice(2,6));
  const custom = localProcessor(columnsFor([{field:'day',filter:{type:'date',predicate:v=>v==='2025-02-29'}}]));
  assert.deepEqual(custom(values,{...query,filters:{day:range({min:'2026-01-01'})}}),[{day:'2025-02-29'}]);
});

test('every month end over a 400-year Gregorian cycle agrees with UTC round trips', () => {
  const input = [];
  for (let year=1800;year<2200;year++) for (let month=1;month<=12;month++) {
    for (let d=28;d<=31;d++) input.push({day:year+'-'+String(month).padStart(2,'0')+'-'+d});
  }
  const expected = input.filter(({day})=>new Date(day+'T00:00:00Z').toISOString().startsWith(day));
  const actual = processRows(input,{...query,filters:{day:{min:'1800-01-01'}}});
  assert.equal(actual.length,expected.length);
  assert.deepEqual(actual,expected);
});
