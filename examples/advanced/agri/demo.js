import { createSelect } from '../../../dist/components/select.js';
import { createTreeSelect } from '../../../dist/components/tree-select.js';
import { createCascader } from '../../../dist/components/cascader.js';
import { createDatePicker, createDateRangePicker, createTimePicker } from '../../../dist/netbaui-calendar-core.js';
import { createImageUpload } from '../../../dist/components/image-upload.js';
import { createForm } from '../../../dist/components/form.js';
import { searchFarms, resolveFarms, tags, simulate } from '../data.js';

const records = document.querySelector('#records');
const rows = [
  { device: '北区土壤监测站', farm: 'farm-0', plot: 'n1', category: ['sensor','soil'], tags: ['Soil','Humidity'],
    installed: '2026-02-10', time: '07:30', start: '2026-06-10', end: '2026-06-12' },
  { device: '南区灌溉泵', farm: 'farm-4', plot: 's1', category: ['pump','water'], tags: ['Irrigation'] }
];
const controls = {
  farm: createSelect('#farm', { dataSource: searchFarms, resolveValues: resolveFarms, pageSize: 5, placeholder: '搜索农场' }),
  plot: createTreeSelect('#plot', { leafOnly: true, nodes: [
    { id: 'north', label: '北区', children: [{ id: 'n1', label: '一号田' }] },
    { id: 'south', label: '南区', children: [{ id: 's1', label: '试验温室' }] }
  ] }),
  category: createCascader('#category', { options: [
    { value: 'sensor', label: '传感器', children: [{ value: 'soil', label: '土壤' }] },
    { value: 'pump', label: '水泵', children: [{ value: 'water', label: '灌溉' }] }
  ] }),
  tags: createSelect('#tags', { options: tags, searchable: true, placeholder: '选择监测项目' }),
  installed: createDatePicker('#installed', { locale: 'zh-CN', label: '选择日期' }),
  start: createDateRangePicker('#start', { end: '#end', locale: 'zh-CN', label: '选择维护区间' }),
  time: createTimePicker('#time'),
  image: createImageUpload('#image', { upload: simulate, autoUpload: true, requireSuccess: true })
};
let index;
const status = document.querySelector('output');
const form = createForm('#device', {
  controls, summary: true, messages: { valueMissing: '请填写此项。' },
  onSubmit({ image, ...values }) {
    const previous = rows[index]?.reference;
    if (index < 0) index = rows.length;
    rows[index] = { ...values, reference: controls.image.getResults()[0]?.reference ?? previous };
    refresh();
    status.textContent = '已保存';
  }
});
function refresh() {
  records.replaceChildren(...rows.map((row, i) => new Option(row.device, i)), new Option('新设备', -1));
  records.value = index;
}
function load(next) {
  index = next;
  form.load(rows[index] ?? {});
  status.textContent = rows[index]?.reference ?? '';
  refresh();
}
records.onchange = () => load(Number(records.value));
document.querySelector('#new').onclick = () => load(-1);
load(0);
