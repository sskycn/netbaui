import { createListPage } from '../../dist/components/list-page.js';
import { createFormPage } from '../../dist/components/form-page.js';
import { dialog, confirm, toast } from '../../dist/netbaui-core.js';
import { agri, key, main, title, text, anchor, el } from './shell.js';
import { records, state, badge } from './records.js';

const farms = key === 'farms';
const details = farms || key === 'devices';
const group = { plots: '种植作物', farms: '所在地区', devices: '所在位置', members: '分工', users: 'Team', roles: 'Scope', apps: 'Owner' };
let rows = records[key];
const page = createListPage(main, {
  title, description: text('本地示例数据，仅供体验。', 'Fictional records for this demonstration.'),
  actions: farms ? [{ label: '新增农场', variant: 'primary', onClick: () => edit() }] : [],
  table: {
    rowKey: 'id', data: rows, search: { placeholder: text('输入名称或分组', 'Search by name or group') },
    pagination: { pageSize: 5, pageSizes: [5, 10, 20] }, toolbar: { columns: true }, selection: 'multiple',
    labels: agri ? { search: '搜索', refresh: '刷新', clear: '清除筛选', actions: '操作', columns: '列', all: '全部',
      noResults: '没有匹配的记录', empty: '暂无记录', selected: '已选', clearSelection: '取消选择' } : {},
    columns: [
      { field: 'name', title: text('名称', 'Name'), searchable: true, sortable: true,
        render: (name, row) => details ? anchor(name, (farms ? 'farm' : 'device') + '.html?id=' + row.id) : name },
      { field: 'group', title: group[key], searchable: true, sortable: true },
      ...(farms ? [{ field: 'area', title: '面积 (ha)', sortable: true }] : []),
      { field: 'active', title: text('状态', 'Status'), render: badge,
        filter: { type: 'select', options: [true, false].map(value => ({ value, label: state(value) })) } }
    ],
    actions: farms ? [{ label: '编辑', onClick: edit }, { label: '删除', variant: 'danger', async onClick(row) {
      if (await confirm({ title: '删除农场？', message: row.name, confirmText: '删除', cancelText: '取消', variant: 'danger' })) {
        persist(rows.filter(item => item !== row));
      }
    } }] : []
  }
});
function persist(next) {
  sessionStorage.setItem('example.farms', JSON.stringify(next));
  rows = next;
  page.table.setData(rows);
  toast.success('本地记录已更新');
}
function edit(record) {
  const panel = el('dialog', 'nb-dialog');
  const heading = record ? '编辑农场' : '新增农场';
  panel.setAttribute('aria-label', heading);
  document.body.append(panel);
  const modal = dialog.init(panel);
  const editor = createFormPage(panel, {
    title: heading, heading: 2, data: record, submitLabel: '保存', resetLabel: '重置', cancelLabel: '取消',
    onCancel: () => modal.close(),
    form: {
      fields: [
        { name: 'name', label: '农场名称', required: true, maxLength: 80 },
        { name: 'group', label: '所在地区', required: true },
        { name: 'area', label: '面积 (ha)', type: 'number', min: 0, required: true },
        { name: 'active', label: '正常运营', type: 'checkbox', defaultValue: true }
      ],
      onSubmit(values) {
        const row = { ...values, area: Number(values.area), id: record?.id ?? Math.max(0, ...rows.map(item => item.id)) + 1 };
        persist(record ? rows.map(item => item === record ? row : item) : [row, ...rows]);
        return true;
      }
    }
  });
  panel.addEventListener('nb:submitsuccess', () => {
    if (editor.form.getState().submitted) modal.close();
  });
  panel.addEventListener('nb:close', () => { editor.destroy(); modal.destroy(); panel.remove(); }, { once: true });
  modal.open();
}
