import { data, save } from './store.js';
import { editor, nameRule } from './editor.js';
import { feedback, refreshHeader, signal } from './shell.js';

const form = document.getElementById('profile');
editor(form, {
  data: data.members[0], rules: { name: nameRule },
  onSubmit(values, context) {
    const [owner, ...others] = data.members;
    return save({ members: [{ ...owner, name: values.name.trim() }, ...others] }, context);
  }
});
form.addEventListener('nb:submitsuccess', () => {
  refreshHeader();
  feedback('已保存个人资料。');
}, { signal });
