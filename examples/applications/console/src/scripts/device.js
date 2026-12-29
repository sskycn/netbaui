import { createDetailPage } from '@netba/ui/detail-page';
import { confirm } from '@netba/ui/components/confirm';
import { data, save, types } from './store.js';
import { pageTitle, signal } from './shell.js';
import { url } from './query.js';
import { findDevice, list, status } from './records.js';

const row = findDevice();
if (row) {
  pageTitle(row.name, [list]);
  document.querySelector('[data-list]').href = list.href;
  const edit = document.getElementById('edit');
  edit.href = url('edit', { id: row.id });
  edit.hidden = false;
  const details = createDetailPage('#record', {
    data: row,
    sections: [{ title: '设备信息', fields: [
      { label: '设备编号', field: 'code' },
      { label: '设备类型', field: 'type', format: type => types[type] },
      { label: '所在区域', field: 'area' },
      { label: '连接状态', field: 'state', format: status },
      { label: '最后上报', field: 'last' },
      { label: '离线告警', get: item => item.state === 'online' ? '无' : item.acknowledged ? '已确认' : '待处理' }
    ] }]
  });
  signal.addEventListener('abort', details.destroy);
  const remove = document.getElementById('remove');
  remove.parentElement.hidden = false;
  remove.addEventListener('click', async () => {
    const accepted = await confirm({
      title: '删除这台设备？', message: '将删除“' + row.name + '”及其告警，无法撤销。',
      confirmText: '删除', cancelText: '取消', variant: 'danger', trigger: remove
    });
    if (accepted && save({ devices: data.devices.filter(item => item.id !== row.id) })) location.replace(list.href);
  }, { signal });
}
