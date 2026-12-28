import { createDetailPage } from '../../dist/components/detail-page.js';
import { records, badge } from './records.js';
import { key, main, el, anchor } from './shell.js';
const farm = key === 'farm';
const row = records[key + 's'].find(item => item.id === Number(new URLSearchParams(location.search).get('id') || 1));
const href = key + 's.html';
if (row) {
  createDetailPage(main, {
    title: row.name, data: row, actions: [{ label: '返回列表', href }],
    sections: [
      { title: '基本信息', fields: [
        { label: '编号', field: 'id' }, { label: '运营状态', field: 'active', format: badge },
        { label: '位置', field: 'group' }, farm ? { label: '面积 (ha)', field: 'area' } :
          { label: '设备序列号', get: item => 'AG-' + String(item.id).padStart(4, '0') }
      ] },
      { title: farm ? '农场档案' : '维护记录', fields: [
        { label: '负责人', get: item => records.members[item.id % records.members.length].name },
        { label: '最近检查', get: () => '2026-06-18' }
      ] }
    ]
  });
} else {
  const result = el('section', 'nb-result');
  result.append(el('h1', 'nb-heading', '找不到这条记录'), anchor('返回列表', href));
  main.append(result);
}
