import { createAppLayout } from '@netba/ui/app-layout';
import { createMenu } from '@netba/ui/menu';

const lifetime = new AbortController();
const { signal } = lifetime;
const app = document.querySelector('.nb-app');
const theme = document.getElementById('theme');
const menu = createMenu(app.querySelector('.nb-menu'), { active: app.dataset.section });
const layout = createAppLayout(app, { label: '主导航', closeLabel: '关闭导航' });

// All pages link to the same home path, including deployments in a subdirectory.
const key = 'netbaui.shell:' + app.querySelector('.nb-brand').pathname;
function restore() {
  let prefs;
  try {
    prefs = JSON.parse(localStorage.getItem(key));
  } catch {
    // Invalid or unavailable storage leaves the defaults intact.
    return;
  }
  theme.value = ['light', 'dark'].includes(prefs?.theme) ? prefs.theme : 'system';
  document.documentElement.dataset.nbTheme = theme.value;
  if (prefs?.collapsed === true) layout.collapse();
  else layout.expand();
}

function save() {
  document.documentElement.dataset.nbTheme = theme.value;
  try {
    localStorage.setItem(key, JSON.stringify({ theme: theme.value, collapsed: layout.getState().collapsed }));
  } catch {
    // Preferences still work for this document when storage is unavailable.
  }
}

restore();
theme.hidden = false;
theme.addEventListener('change', save, { signal });
app.addEventListener('nb:sidebarcollapse', save, { signal });
app.addEventListener('nb:sidebarexpand', save, { signal });
window.addEventListener('pageshow', event => {
  if (event.persisted) restore();
}, { signal });
window.addEventListener('pagehide', event => {
  layout.closeMobileMenu();
  if (event.persisted) return;
  lifetime.abort();
  menu.destroy();
  layout.destroy();
}, { signal });
