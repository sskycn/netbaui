import { createDashboard } from '@netba/ui/dashboard';
import { farms, devices } from './records.js';
createDashboard('#metrics', { metrics: [
  { label: '农场总数', value: farms.length, unit: '座', trend: '正常运营', status: 'success' },
  { label: '种植面积', value: farms.reduce((n,f) => n + f.area, 0), unit: '公顷', description: '本季已登记' },
  { label: '监测设备', value: devices.length, unit: '台', trend: '1 台待检修', status: 'warning' },
  { label: '今日灌溉', value: 200, unit: 'm³', description: '较昨日减少 7 m³' }
] });
