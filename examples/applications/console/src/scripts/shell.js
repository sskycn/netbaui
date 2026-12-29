import { createAppLayout } from '@netba/ui/app-layout';
import { createMenu } from '@netba/ui/menu';
import { createBreadcrumb } from '@netba/ui/breadcrumb';

const lifetime = new AbortController();
export const signal = lifetime.signal;
const app = document.querySelector('.nb-app');
const section = app.dataset.section;
const menu = createMenu(app.querySelector('.nb-menu'), { active: section });
const trail = createBreadcrumb(app.querySelector('.nb-breadcrumb'));
export const layout = createAppLayout(app, { label: '主导航', closeLabel: '关闭导航' });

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

export function pageTitle(title, parents = []) {
  const brand = app.querySelector('.nb-brand')?.textContent.trim();
  document.title = brand ? title + ' · ' + brand : title;
  document.querySelector('main h1').textContent = title;
  trail.setItems([...parents, { label: title }]);
}

window.addEventListener('pagehide', event => {
  layout.closeMobileMenu();
  if (event.persisted) return;
  lifetime.abort();
  trail.destroy();
  menu.destroy();
  layout.destroy();
}, { signal });
