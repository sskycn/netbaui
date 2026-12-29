import { createDashboard } from '@netba/ui/dashboard';
import { data, pending } from './store.js';
import { node, signal } from './shell.js';
import { deviceLink } from './records.js';

const alerts = pending();
const dashboard = createDashboard('#metrics', { locale: 'zh-CN', metrics: [
  { label: '全部设备', value: data.devices.length, unit: '台' },
  { label: '在线设备', value: data.devices.filter(row => row.state === 'online').length, unit: '台' },
  { label: '待处理告警', value: alerts.length, unit: '条' },
  { label: '团队成员', value: data.members.length, unit: '人' }
] });
signal.addEventListener('abort', dashboard.destroy);
const list = document.getElementById('pending');
for (const row of alerts.slice(0, 5)) {
  const li = node('li');
  li.append(deviceLink(row), node('span', 'nb-secondary nb-small', '最后上报 · ' + row.last));
  list.append(li);
}
if (!alerts.length) list.append(node('li', 'nb-secondary', '暂无待处理告警'));
