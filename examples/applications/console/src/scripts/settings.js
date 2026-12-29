import { confirm } from '@netba/ui/components/confirm';
import { data, restore, save } from './store.js';
import { editor, nameRule } from './editor.js';
import { feedback, signal } from './shell.js';
import { refreshHeader } from './app.js';

const form = document.getElementById('settings');
const button = document.getElementById('restore');
const settings = editor(form, {
  data, rules: { workspace: nameRule },
  onSubmit({ workspace, theme, density }, context) {
    return save({ workspace: workspace.trim(), theme, density }, context);
  }
});
// The header applies theme changes immediately. Keep other edits pending.
document.getElementById('theme').addEventListener('click', () => {
  const draft = settings.getChangedValues();
  settings.load(data);
  settings.setValues({ ...draft, theme: data.theme });
}, { signal });
form.addEventListener('nb:submitsuccess', () => {
  refreshHeader();
  feedback('已保存工作区设置。');
}, { signal });
button.hidden = false;
button.addEventListener('click', async () => {
  if (await confirm({
    title: '恢复初始示例？', message: '设备、团队、个人资料和显示偏好将恢复为初始值。本地修改无法找回。',
    confirmText: '恢复', cancelText: '取消', variant: 'danger', trigger: button
  })) {
    settings.reset();
    restore();
  }
}, { signal });
