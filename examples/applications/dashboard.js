import { createDashboard } from '../../dist/components/dashboard.js';
import { agri, anchor, main, text, title, el, svg } from './shell.js';
import { records, badge } from './records.js';

const groups = agri ? ['farms', 'plots', 'devices', 'members'] : ['users', 'apps', 'roles', 'organizations'];
const names = agri ? ['农场', '地块', '设备', '团队成员'] : ['Users', 'Applications', 'Roles', 'Organizations'];
const dashboard = createDashboard(main, {
  title, loadingLabel: text('加载中…', 'Loading…'), description: text('青岚农业合作社 · 2026 年 6 月 18 日', 'Atlas workspace · June 18, 2026'),
  actions: [{ label: text('管理农场', 'Manage users'), href: groups[0] + '.html', variant: 'primary' }],
  metrics: groups.map((id, i) => ({ id, label: names[i], loading: true }))
});
const panels = el('div', 'nb-dashboard-grid');
panels.dataset.nbPanels = '';
main.append(panels);
function panel(heading, action) {
  const section = el('section', 'nb-card');
  const head = el('div', 'nb-card-header');
  head.append(el('h2', 'nb-heading nb-heading-sm', heading), action);
  const body = el('div', 'nb-card-body');
  section.append(head, body);
  panels.append(section);
  return body;
}
const chart = panel(text('灌溉用水量', 'Daily sessions'), el('span', 'nb-secondary nb-small', text('近 7 天 · m³', 'Last 7 days')));
chart.parentNode.classList.add('nb-panel-wide');
const values = agri ? [32, 44, 39, 58, 46, 60, 67] : [41, 55, 49, 39, 65, 58, 72];
const figure = svg('svg', { class: 'chart', viewBox: '0 0 600 190', preserveAspectRatio: 'none', role: 'img',
  'aria-label': values.join(', ') });
for (const y of [26, 76, 126, 176]) figure.append(svg('path', { d: 'M0 ' + y + 'h600', stroke: 'var(--nb-color-border)' }));
const points = values.map((v, i) => [6 + 98 * i, 176 - v * 2]);
const line = 'M' + points.join(' L');
figure.append(svg('path', { d: line + ' V176 H6Z', fill: 'currentColor', opacity: .09 }),
  svg('path', { d: line, fill: 'none', stroke: 'currentColor', 'stroke-width': 3, 'stroke-linejoin': 'round' }));
for (const [cx, cy] of points) figure.append(svg('circle', { cx, cy, r: 4, stroke: 'currentColor', 'stroke-width': 3, fill: 'var(--nb-color-surface)' }));
const axis = el('div', 'axis');
values.forEach((v, i) => axis.append(el('span', '', '6/' + (12 + i))));
chart.append(figure, axis);
const quick = panel(text('快捷入口', 'Quick links'), el('span', 'nb-secondary nb-small', text('工作台', 'Directory')));
const links = el('ul', 'nb-status-list');
groups.forEach((id, i) => {
  const li = el('li', '');
  li.append(anchor(names[i], id + '.html'), el('span', 'nb-secondary', '→'));
  links.append(li);
});
quick.append(links);
const id = agri ? 'devices' : 'apps';
const activity = panel(text('设备状态', 'Application status'), anchor(text('查看全部', 'View all'), id + '.html'));
main.append(activity.parentNode);
const list = el('ul', 'nb-status-list');
activity.append(list);
for (const row of records[id].slice(0, 4)) {
  const li = el('li', '');
  li.append(agri ? anchor(row.name + ' · ' + row.group, 'device.html?id=' + row.id) : el('strong', '', row.name), badge(row.active));
  list.append(li);
}
// One local fixture load, no polling.
setTimeout(() => groups.forEach(id => {
  const data = records[id];
  dashboard.update(id, { loading: false, value: data?.length ?? 3,
    trend: data ? data.filter(row => row.active).length + text(' 正常', ' active') : '3 teams', status: 'success' });
}), 180);
