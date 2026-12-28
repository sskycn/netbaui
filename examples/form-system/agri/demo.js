import { createForm } from '../../../dist/components/form.js';
import { confirm, toast } from '../../../dist/netbaui-core.js';

const rows = [
  { name: '青禾农场', area: 36.5, location: '湖州', zone: 'Asia/Shanghai', status: '运营中',
    auto: true, interval: 8, crops: ['稻谷', '蔬菜'], description: '南区水田与北区温室共用灌溉系统。' },
  { name: '云岭果园', area: 19, location: '大理', zone: 'Asia/Shanghai', status: '筹备中', auto: false, crops: ['水果'] }
];
const records = document.querySelector('#records');
const state = document.querySelector('#state');
let index = 0;
const form = createForm('#farm', {
  summary: true,
  messages: { valueMissing: '请填写此项。', summary: '请检查农场信息' },
  conditions: { interval: { visible: values => values.auto } },
  rules: {
    name: { async validate(value, values, { signal }) {
      await new Promise(resolve => {
        const id = setTimeout(resolve, 280);
        signal.addEventListener('abort', () => { clearTimeout(id); resolve(); }, { once: true });
      });
      return value !== '重名' && !rows.some((row, i) => i !== index && row.name === value) || '该农场名称已存在。';
    } }
  },
  async onSubmit(values, { signal, setErrors }) {
    await new Promise(resolve => setTimeout(resolve, 180));
    if (signal.aborted) return;
    if (values.name === '保留') {
      setErrors({ name: '该名称已由系统保留，请改用其他名称，或在名称中加入所在地区与地块编号后重新提交。' });
      return;
    }
    if (index < 0) index = rows.length;
    rows[index] = values;
    choices();
    toast.success('农场档案已保存');
  }
});
function choices() {
  records.replaceChildren(...rows.map((row, i) => new Option(row.name, i)), new Option('新档案', -1));
  records.value = index;
}
async function select(next) {
  if (form.isDirty() && !await confirm({ title: '放弃修改？', message: '尚未保存的内容将丢失。', confirmText: '放弃', cancelText: '取消' })) {
    records.value = index;
    return;
  }
  index = next;
  form.load(rows[index] ?? { zone: 'Asia/Shanghai', status: '筹备中' });
  records.value = index;
  state.textContent = index < 0 ? '新档案' : '已载入';
}
document.querySelector('#farm').addEventListener('nb:dirtychange', event => {
  state.textContent = event.detail.dirty ? '有未保存的修改' : '无未保存的修改';
});
records.onchange = () => select(Number(records.value));
document.querySelector('#new').onclick = () => select(-1);
choices();
select(0);
