import { confirm, drawer, notification, tabs } from '../../dist/netbaui.js';

const panel = document.querySelector('#person-panel');
const details = drawer.init(panel);
const views = tabs.init(panel.querySelector('.nb-tabs'));

for (const row of document.querySelectorAll('tbody tr')) {
  const name = row.cells[0].textContent;
  const badge = row.querySelector('.nb-badge');
  const trigger = row.querySelector('button');
  function show() {
    panel.querySelector('h2').textContent = name;
    panel.querySelector('input').value = row.cells[1].textContent;
    panel.querySelector('#access').textContent = 'Account status · ' + badge.textContent;
    views.select(0);
    details.open(trigger);
  }
  row.querySelector('[value="details"]').addEventListener('click', show);
  const change = row.querySelector('[value="status"]');
  change.addEventListener('click', async () => {
    const active = badge.textContent === 'Active';
    if (!await confirm({
      trigger, title: change.textContent + ' ' + name + '?',
      message: 'Only this sample directory will change.',
      confirmText: change.textContent,
      variant: active ? 'danger' : 'primary'
    })) return;
    badge.textContent = active ? 'Inactive' : 'Active';
    badge.classList.toggle('nb-badge-success', !active);
    change.textContent = active ? 'Activate' : 'Deactivate';
    notification.show({
      title: 'Account updated', status: 'success', description: name + ' · ' + badge.textContent,
      action: { label: 'View details', run: show }
    });
  });
}
