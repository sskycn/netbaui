import { createAppLayout, createMenu, createBreadcrumb } from '../../dist/netbaui-layout-core.js';

export const agri = document.body.classList.contains('agri');
export const key = document.body.dataset.page;
export const main = document.querySelector('main');
export const text = (zh, en) => agri ? zh : en;
export function el(tag, className, content) {
  const node = document.createElement(tag);
  node.className = className;
  if (content != null) node.textContent = content;
  return node;
}
export function anchor(label, href, className = 'nb-link') {
  const a = el('a', className, label);
  a.href = href;
  return a;
}
export function svg(tag, attributes) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
}
function icon(d) {
  const node = svg('svg', { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.7, 'stroke-linejoin': 'round' });
  node.append(svg('path', { d }));
  return node;
}
const home = { id: 'index', label: text('运营概览', 'Overview'), href: 'index.html',
  icon: icon('M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z') };
const users = icon('M5 20v-2a6 5 0 0112 0v2M15 7a4 4 0 11-8 0 4 4 0 018 0M17 4q6 3 0 7M18 13q4 1 4 6');
const items = agri ? [home,
  { id: 'land', label: '生产管理', icon: icon('M3 10L12 3l9 7v11H3zM9 21v-8h6v8'), children: [
    { id: 'farms', label: '农场管理', href: 'farms.html' }, { id: 'plots', label: '地块管理', href: 'plots.html' }
  ] },
  { id: 'devices', label: '设备管理', href: 'devices.html', icon: icon('M2 4h20v13H2zM12 17v4M7 21h10') },
  { id: 'members', label: '团队成员', href: 'members.html', icon: users }
] : [home,
  { type: 'heading', label: 'Directory' },
  { id: 'directory', label: 'People & access', icon: users, children: [
    { id: 'users', label: 'Users', href: 'users.html' }, { id: 'organizations', label: 'Organizations', href: 'organizations.html' },
    { id: 'roles', label: 'Roles', href: 'roles.html' }
  ] },
  { id: 'apps', label: 'Applications', href: 'apps.html', icon: icon('M4 4h16v16H4zM4 10h16M10 10v10') }
];
items.push({ type: 'separator' }, { id: 'settings', label: text('偏好设置', 'Settings'), href: 'settings.html',
  icon: icon('M3 7h7m5 0h6M3 17h12m5 0h1M10 4h5v6h-5zM15 14h5v6h-5z') });
if (!agri) items.push({ id: 'layouts', label: 'Example pages', children:
  ['login', '403', '404'].map((id, i) => ({ id, label: ['Sign in', 'Access denied', 'Not found'][i], href: id + '.html' })) });
const active = ({ farm: 'farms', device: 'devices' })[key] || key;
createAppLayout('.nb-app', { label: text('导航', 'Navigation'), closeLabel: text('关闭导航', 'Close navigation') });
const menu = createMenu('.nb-menu', { items, expanded: [text('land', 'directory')], active });
const path = menu.getPath(active);
export const title = path.at(-1).label;
if (key !== active) path.push({ label: key === 'farm' ? '农场详情' : '设备详情' });
if (active !== 'index') path.unshift(home);
createBreadcrumb('.nb-breadcrumb', { items: path });
document.title = path.at(-1).label + ' · ' + text('Agri', 'Atlas');

const theme = document.querySelector('#theme');
theme.hidden = false;
function apply(value) {
  document.documentElement.dataset.nbTheme = value;
  theme.textContent = value === 'dark' ? text('浅色', 'Light') : text('深色', 'Dark');
}
apply(sessionStorage.getItem('example.theme') || 'light');
theme.onclick = () => {
  const value = document.documentElement.dataset.nbTheme === 'dark' ? 'light' : 'dark';
  sessionStorage.setItem('example.theme', value);
  apply(value);
};
