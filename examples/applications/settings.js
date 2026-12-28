import { createFormPage } from '../../dist/components/form-page.js';
import { anchor, el, main, text, title } from './shell.js';
main.classList.add('nb-page');
const settings = el('div', 'nb-settings');
const nav = el('nav', 'nb-menu');
nav.setAttribute('aria-label', title);
const sections = el('div', 'nb-stack');
settings.append(nav, sections);
main.append(el('h1', 'nb-heading nb-heading-lg', title), settings);
for (const [id, heading, field] of [
  ['profile', text('个人资料', 'Profile'), { name: 'display', label: text('显示名称', 'Display name'), defaultValue: text('林清', 'Jamie Reed'),
    help: text('用于示例界面中的称呼。', 'The name displayed in examples.'), required: true }],
  ['updates', text('通知', 'Notifications'), { name: 'digest', label: text('每周摘要', 'Weekly digest'), type: 'checkbox' }]
]) {
  const section = el('section', 'nb-card nb-card-body');
  section.id = id;
  section.tabIndex = -1;
  nav.append(anchor(heading, '#' + id, 'nb-menu-item'));
  sections.append(section);
  const status = el('output', 'nb-secondary');
  createFormPage(section, {
    title: heading, heading: 2, description: text('仅保存到当前页面。', 'Changes last for this page only.'),
    sticky: true, submitLabel: text('保存', 'Save'), resetLabel: text('重置', 'Reset'), after: status,
    form: { fields: [field], onSubmit() { status.textContent = text('已保存', 'Saved'); } }
  });
  section.addEventListener('input', () => { status.textContent = ''; });
}
