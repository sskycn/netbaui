import { data, save } from './store.js';
import { feedback, node, signal } from './shell.js';
import { refreshHeader } from './app.js';
import { deviceLink } from './records.js';

const list = document.getElementById('alerts');
for (const row of data.devices.filter(item => item.state === 'offline')) {
  const li = node('li');
  const actions = node('div', 'nb-actions');
  const button = node('button', 'nb-button nb-button-sm', row.acknowledged ? '已确认' : '确认告警');
  button.disabled = row.acknowledged;
  button.setAttribute('aria-label', button.textContent + ' · ' + row.name);
  button.addEventListener('click', () => {
    const devices = data.devices.map(item => item.id === row.id ? { ...item, acknowledged: true } : item);
    if (save({ devices })) {
      button.disabled = true;
      button.textContent = '已确认';
      button.setAttribute('aria-label', '已确认 · ' + row.name);
      feedback('已确认“' + row.name + '”的离线告警。');
      refreshHeader();
    }
  }, { signal });
  actions.append(node('span', 'nb-secondary nb-small', '最后上报 · ' + row.last), button);
  li.append(deviceLink(row), actions);
  list.append(li);
}
if (!list.children.length) list.append(node('li', 'nb-secondary', '暂无离线告警'));
