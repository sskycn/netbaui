// Application preferences and example data live outside the reusable shell.
import { layout, signal } from './shell.js';
import { data, pending, save, stale } from './store.js';

const app = document.querySelector('.nb-app');
const media = matchMedia('(prefers-color-scheme: dark)');
const theme = document.getElementById('theme');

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
  if (badge) {
    badge.hidden = !count;
    badge.textContent = count || '';
  }
  const bell = document.getElementById('bell');
  bell.toggleAttribute('data-unread', count > 0);
  bell.setAttribute('aria-label', '查看告警，' + count + ' 条待处理');
}

if (app.dataset.section === 'profile') app.querySelector('.account').setAttribute('aria-current', 'page');
if (data.collapsed) layout.collapse();
refreshHeader();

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
