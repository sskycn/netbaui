import { createMenu } from '@netba/ui/menu';
const current = location.pathname.split('/').pop() || 'index.html';
const menu = createMenu('.nb-menu');
const link = [...document.querySelectorAll('.nb-menu-item')].find(item =>
  item.pathname.endsWith('/' + (current === 'farm.html' ? 'farms.html' : current)));
if (link) menu.setActive(link.getAttribute('href'));
