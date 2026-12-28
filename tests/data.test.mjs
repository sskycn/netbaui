import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkRows, columnsFor, filterValue, pageOptions, pages, snapshot } from '../src/data/query.js';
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
