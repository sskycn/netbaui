import { createListPage } from '@netba/ui/list-page';
import { devices } from './records.js';
createListPage('#devices', { table: { data: devices, pagination: false, search: true,
  labels: { search: '查找设备' }, columns: [{ field: 'name', title: '设备', searchable: true }, { field: 'state', title: '状态' }] } });
