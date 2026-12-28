import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDay, shift, validLocal, validRange, shortcut } from '../src/advanced/dates.js';

test('Gregorian limits, leap centuries and local wall time', () => {
  for (const day of ['0001-01-01','2000-02-29','2024-02-29','9999-12-31']) assert.ok(parseDay(day));
  for (const day of ['0000-01-01','1900-02-29','2100-02-29','2026-02-29','2026-04-31','2026-01-00','2026-13-01','2026-2-1']) {
    assert.equal(parseDay(day), null);
  }
  assert.equal(shift('2026-01-01', -1), '2025-12-31');
  assert.equal(shift('2024-03-31', 0, -1), '2024-02-29');
  assert.equal(shift('2024-02-29', 0, 12), '2025-02-28');
  assert.equal(shift('9999-12-31', 1), null);
  for (const time of ['00:00','12:34:56','23:59:59']) assert.ok(validLocal(time, 'time'));
  for (const time of ['24:00','10:60','10:00:60','10:00Z']) assert.ok(!validLocal(time, 'time'));
  assert.ok(validLocal('2026-03-08T02:30','datetime-local'));
  assert.ok(!validLocal('2026-02-29T02:30','datetime-local'));
});

test('inclusive shortcuts and range restrictions', () => {
  assert.deepEqual(shortcut('lastMonth','2024-03-03'), { start:'2024-02-01', end:'2024-02-29' });
  assert.deepEqual(shortcut('thisMonth','2025-12-20'), { start:'2025-12-01', end:'2025-12-31' });
  assert.equal(shortcut('yesterday','2026-01-01').start, '2025-12-31');
  assert.equal(shortcut('last7Days','2026-01-03').start, '2025-12-28');
  assert.equal(shortcut('last30Days','2026-04-01').start, '2026-03-03');
  const range = { start:'2026-03-07', end:'2026-03-09' };
  assert.ok(validRange(range, { maxDays: 3 }));
  assert.ok(!validRange(range, { maxDays: 2 }));
  assert.ok(!validRange(range, { disabledDate: day => day === '2026-03-08' }));
  assert.ok(!validRange({ start: range.end, end: range.start }));
  assert.ok(!validRange({ start: range.start }));
  assert.ok(validRange({ start: range.start, end: range.start }));
});
