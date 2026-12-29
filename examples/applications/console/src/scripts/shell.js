import { createAppLayout } from '@netba/ui/app-layout';
import { createMenu } from '@netba/ui/menu';
import { createBreadcrumb } from '@netba/ui/breadcrumb';
import { data, pending, save, stale } from './store.js';

const lifetime = new AbortController();
export const signal = lifetime.signal;
const app = document.querySelector('.nb-app');
const section = app.dataset.section;
const media = matchMedia('(prefers-color-scheme: dark)');
const theme = document.getElementById('theme');

export function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text != null) element.textContent = text;
  return element;
}

export function feedback(text) {
  const message = document.getElementById('feedback');
  message.hidden = !text;
  message.textContent = text;
}

export function refreshHeader() {
  document.documentElement.dataset.nbTheme = data.theme;
  document.documentElement.dataset.nbDensity = data.density;
  const dark = data.theme === 'system' ? media.matches : data.theme === 'dark';
  theme.querySelector('use').setAttribute('href', dark ? '#sun' : '#moon');
  theme.setAttribute('aria-label', dark ? '切换为浅色' : '切换为深色');
  theme.hidden = false;
  const owner = data.members[0].name;
  document.querySelector('.avatar').textContent = Array.from(owner)[0];
  for (const item of document.querySelectorAll('[data-person]')) item.textContent = owner;
  for (const item of document.querySelectorAll('[data-workspace]')) item.textContent = data.workspace;
  const count = pending().length;
  const badge = document.getElementById('unread');
  badge.hidden = !count;
  badge.textContent = count || '';
  const bell = document.getElementById('bell');
  bell.toggleAttribute('data-unread', count > 0);
  bell.setAttribute('aria-label', '查看告警，' + count + ' 条待处理');
}

const menu = createMenu(app.querySelector('.nb-menu'), { active: section });
if (section === 'profile') app.querySelector('.account').setAttribute('aria-current', 'page');
const trail = createBreadcrumb(app.querySelector('.nb-breadcrumb'));
refreshHeader();
const layout = createAppLayout(app, { collapsed: data.collapsed, label: '主导航', closeLabel: '关闭导航' });
export function pageTitle(title, parents = []) {
  document.title = title + ' · Netba Console';
  document.querySelector('main h1').textContent = title;
  trail.setItems([...parents, { label: title }]);
}

function remember(event) {
  save({ collapsed: event.detail.collapsed });
}
app.addEventListener('nb:sidebarcollapse', remember, { signal });
app.addEventListener('nb:sidebarexpand', remember, { signal });
media.addEventListener('change', refreshHeader, { signal });
theme.addEventListener('click', () => {
  const dark = data.theme === 'system' ? media.matches : data.theme === 'dark';
  if (save({ theme: dark ? 'light' : 'dark' })) refreshHeader();
}, { signal });

// A restored history entry may predate an edit made on another page.
window.addEventListener('pageshow', event => {
  if (event.persisted && stale()) location.reload();
}, { signal });
window.addEventListener('pagehide', event => {
  layout.closeMobileMenu();
  if (event.persisted) return;
  lifetime.abort();
  trail.destroy();
  menu.destroy();
  layout.destroy();
}, { signal });
