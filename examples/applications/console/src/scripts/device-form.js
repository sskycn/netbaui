import { codePattern, data, save } from './store.js';
import { pageTitle, signal } from './shell.js';
import { url } from './query.js';
import { editor, nameRule } from './editor.js';
import { findDevice, list } from './records.js';

const form = document.getElementById('device-form');
const editing = form.dataset.mode === 'edit';
const row = editing ? findDevice() : null;
if (!editing || row) {
  const id = row?.id || String(Date.now());
  const detail = url('device', { id });
  const parents = [list];
  if (row) parents.push({ label: row.name, href: detail });
  pageTitle(row ? '编辑设备' : '新建设备', parents);
  document.getElementById('cancel').href = row ? detail : list.href;
  editor(form, {
    data: row,
    rules: {
      name: nameRule, area: nameRule,
      code: { validate(value) {
        const code = value.trim().toUpperCase();
        if (!codePattern.test(code)) return '请输入有效编号，例如 GW-017。';
        return !data.devices.some(item => item.id !== id && item.code === code) || '该设备编号已存在。';
      } }
    },
    onSubmit(values, context) {
      const sameState = row?.state === values.state;
      const next = {
        id, name: values.name.trim(), area: values.area.trim(), code: values.code.trim().toUpperCase(),
        type: values.type, state: values.state, acknowledged: sameState && row.acknowledged,
        last: sameState ? row.last : values.state === 'online' ? '刚刚' : row?.last || '暂无上报'
      };
      const devices = row ? data.devices.map(item => item.id === id ? next : item) : [next, ...data.devices];
      return save({ devices }, context);
    }
  });
  form.addEventListener('nb:submitsuccess', () => location.replace(detail), { signal });
}
