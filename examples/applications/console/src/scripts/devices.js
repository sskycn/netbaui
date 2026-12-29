import { createPagination } from '@netba/ui/pagination';
import { data } from './store.js';
import { node, signal } from './shell.js';
import { page, search, sort, state, url } from './query.js';
import { deviceLink, status } from './records.js';

const matching = data.devices.filter(row =>
  [row.name, row.area, row.code].some(value => value.toLowerCase().includes(search.toLowerCase())));
const rows = matching.filter(row => !state || row.state === state);
if (sort) {
  const order = new Intl.Collator('zh-CN', { numeric: true });
  rows.sort((a, b) => order.compare(a.name, b.name) * (sort === 'desc' ? -1 : 1));
}
const pageSize = 6;
const current = Math.min(page, Math.max(1, Math.ceil(rows.length / pageSize)));
const start = (current - 1) * pageSize;
const canonical = url('devices', { page: current });
if (location.search !== new URL(canonical, location.href).search) history.replaceState(null, '', canonical);

for (const link of document.querySelectorAll('[data-state]')) {
  const value = link.dataset.state;
  link.href = url('devices', { state: value, page: 1 });
  if (value === state) link.setAttribute('aria-current', 'page');
  link.querySelector('span').textContent = matching.filter(row => !value || row.state === value).length;
}

const form = document.querySelector('form[role=search]');
form.hidden = false;
form.elements.q.value = search;
for (const [key, value] of Object.entries({ state, sort })) {
  form.elements[key].disabled = !value;
  form.elements[key].value = value;
}
const order = document.getElementById('sort');
order.href = url('devices', { sort: !sort ? 'asc' : sort === 'asc' ? 'desc' : '', page: 1 });
order.textContent += sort === 'asc' ? ' ↑' : sort === 'desc' ? ' ↓' : ' ↕';
order.parentElement.setAttribute('aria-sort', !sort ? 'none' : sort === 'asc' ? 'ascending' : 'descending');
document.getElementById('new').href = url('create', { page: current });

const body = document.querySelector('tbody');
for (const row of rows.slice(start, start + pageSize)) {
  const tr = body.insertRow();
  tr.insertCell().append(deviceLink(row, current));
  tr.insertCell().textContent = row.area;
  tr.insertCell().append(status(row.state));
  tr.insertCell().append(node('span', 'last-report', row.last));
}
// Keep the real link for the keyboard, context menu and modifier clicks.
body.addEventListener('click', event => {
  if (event.target.closest('a') || event.button || event.ctrlKey || event.altKey || event.metaKey ||
      event.shiftKey || !window.getSelection().isCollapsed) return;
  event.target.closest('tr')?.querySelector('a').click();
}, { signal });
if (!rows.length) {
  const empty = document.getElementById('empty');
  empty.hidden = false;
  if (!data.devices.length) {
    empty.querySelector('p').textContent = '暂无设备';
    empty.querySelector('a').hidden = true;
  }
}
if (rows.length > pageSize) {
  const pages = document.getElementById('pages');
  pages.hidden = false;
  const pager = createPagination(pages, {
    page: current, pageSize, pageSizes: [], total: rows.length,
    labels: { first: '首页', previous: '上一页', next: '下一页', last: '末页', total: '/', page: '第' },
    onChange(next) { location.assign(url('devices', { page: next.page })); }
  });
  signal.addEventListener('abort', pager.destroy);
}
